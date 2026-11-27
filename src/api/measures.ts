/**
 * The `measures` namespace, v3: tool-call events into local tools. The sending side derives one
 * event at a time from what a view's own tools do — measurements from the measure renderer's
 * records, the drag ruler from where it is drawn, a drawing from the tool's own under-way — and
 * the receiving side puts other people's events into the same components, so nothing is drawn
 * twice and nothing is drawn by a stranger: an extra measure layer per view (Atlas's own, beside
 * the local one), one ruler per dragger (Atlas's own ruler view), one stroke per painter (Atlas's
 * own stroke under way). The renderer's parts are read by their shape, as the online mode reads
 * them (`atlasLighting.ts`): a build without a part sends nothing rather than failing.
 *
 * A drawing's events are the stroke under way alone: what the stroke becomes travels with the
 * scene, and the receiver's preview dies with the series — the event stream never creates an
 * entity. A drag's events are the ruler alone: the token itself travels with the scene and the
 * drag the GM follows (`tokens.drag`), never as events.
 */
import type { DisposerSet } from './disposers';
import type { TrackedMapView, ViewTracker } from './viewTracker';
import type { Disposer, ViewId } from './types/common';
import type { LocalToolEvent, MeasuresApi, ToolEvent, WireDrawing, WireDrawLook, WireMeasure } from './types/measures';
import { Container } from 'pixi.js';
import { cssColorToHexNumber, getObsidianAccentColor } from '../app/pixi/utils/colorUtils';
import { MeasureLayer } from '../app/pixi/measure/MeasureLayer';
import { isIgnoredMeasure, markForeignMeasure, markGrantedMeasure, markMineMeasure, markOwnerMeasure, mirrorCameBack, mirrorTier } from '../app/measure/mirrorMeasures';
import { boxFrame, ellipseOf, rectangleOf } from '../app/annotations/shapeOutlines';
import { setAnnotationPlayerId } from '../app/annotations/mirrorAnnotations';
import { AnnotationSync, gmAllowsPlayerAnnotationEdit, restoreClearedFields } from './annotationSync';
import { createMeasuresActions } from '../app/stores/measuresSlice';
import { produce } from 'immer';
import { DragRulerView } from '../app/pixi/token-renderer/DragRulerView';
import { LiveStroke } from '../app/pixi/annotations/LiveStroke';
import type { LiveDrawing } from '../app/annotations/madeDrawing';
import type { UnderWaySource } from '../app/annotations/underWay';
import { GM_AUDIENCE_ID, type KeptMeasure, type MeasureChanges } from '../app/measure/measureTypes';
import type { DrawingInput } from '../app/annotations/annotationTypes';
import type { AreaMap } from '../app/measure/areaOnMap';
import { areaMapOf } from '../app/measure/areaOnMap';
import type { GridGeometry } from '../app/grid/gridDistance';
import type { MeasurementSettings } from '../app/grid/measurementFormat';
import { formatDistance, resolveMeasurementSettings } from '../app/grid/measurementFormat';
import { dragPathCells } from '../app/online/marks/RemoteDrags';
import { computeTokenPixelSize } from '../app/pixi/token-renderer/tokenSizing';
import { difficultCells } from '../app/mapFeatures/featureIndex';
import { mapFeatureList } from '../app/mapFeatures/mapFeatures';
import { levelObjects } from '../app/levels/levelObjects';
import { mapTokens } from '../app/tokens/offMap';
import { requestRender } from '../app/pixi/RenderScheduler';
import type { Point } from '../app/types/visionTypes';

const NO_WALLS: readonly never[] = [];

/** The renderer's measuring parts, as the facade reads them; null where the build has none. */
interface RendererMeasures {
  readonly measurements: {
    get(): { live: { readonly hidden?: true; readonly shape: string; readonly points: readonly Point[]; readonly width?: number; readonly color?: string } | null; kept: readonly KeptMeasure[] };
    subscribe(listener: (next: unknown, previous: unknown) => void): () => void;
  };
  readonly measurementSettingsProvider?: () => MeasurementSettings | null;
  areaMap(): AreaMap | null;
}

const isFunction = (value: unknown): value is (...args: never[]) => unknown => typeof value === 'function';

function partOf(renderer: unknown, name: string): unknown {
  if (typeof renderer !== 'object' || renderer === null) return undefined;
  return (renderer as Record<string, unknown>)[name];
}

function measureRendererOf(renderer: unknown): RendererMeasures | null {
  // The renderer hands its parts out through methods: read the method, then call it.
  const get = partOf(renderer, 'getMeasureRenderer');
  if (!isFunction(get)) return null;
  const measure = get.call(renderer);
  if (typeof measure !== 'object' || measure === null) return null;
  const record = measure as Record<string, unknown>;
  const source = record.measurements;
  if (typeof source !== 'object' || source === null
    || !isFunction((source as Record<string, unknown>).get)
    || !isFunction((source as Record<string, unknown>).subscribe)
    || !isFunction(record.areaMap)) return null;
  const provider = record.measurementSettingsProvider;
  return {
    measurements: source as RendererMeasures['measurements'],
    areaMap: (record.areaMap as () => AreaMap | null).bind(measure),
    ...(isFunction(provider) ? { measurementSettingsProvider: provider as () => MeasurementSettings | null } : {}),
  };
}

function gridOptionsOf(renderer: unknown): GridGeometry | null {
  const get = partOf(renderer, 'getGridOptions');
  if (!isFunction(get)) return null;
  return (get.call(renderer) as GridGeometry | null | undefined) ?? null;
}

function viewportOf(renderer: unknown): Container | null {
  const get = partOf(renderer, 'getViewportInstance');
  if (!isFunction(get)) return null;
  const viewport = get.call(renderer) as Container | null | undefined;
  return viewport ?? null;
}

/** The drag ruler of the view's own drag, as it is drawn (`TokenRenderer.dragRulerPath`), with its token's size and snap. */
function dragOf(view: TrackedMapView, renderer: unknown): { readonly key: string; readonly path: readonly Point[]; readonly cells: number; readonly snaps: boolean } | null {
  const get = partOf(renderer, 'getTokenRenderer');
  const tokens = isFunction(get) ? get.call(renderer) : null;
  if (typeof tokens !== 'object' || tokens === null || !isFunction((tokens as Record<string, unknown>).dragRulerPath)) return null;
  const path = (tokens as { dragRulerPath: () => unknown }).dragRulerPath();
  if (typeof path !== 'object' || path === null) return null;
  const { tokenId, points } = path as { tokenId?: unknown; points?: unknown };
  if (typeof tokenId !== 'string' || !Array.isArray(points) || points.length < 2) return null;
  const state = view.atlasStore.getState();
  const token = mapTokens(levelObjects(state))[tokenId];
  if (token === undefined) return null;
  return { key: tokenId, path: points as readonly Point[], cells: token.size || 1, snaps: state.grid?.snapToGrid ?? true };
}

/** The view's event bus, read by its shape (`AtlasView.serviceManager.getEventBus`); null where the build has none. */
function eventBusOf(view: TrackedMapView): { on(event: string, listener: (data: unknown) => void): unknown; off(event: string, listener: (data: unknown) => void): void; emit(event: string, data: unknown): void } | null {
  const serviceManager = partOf(view, 'serviceManager');
  if (typeof serviceManager !== 'object' || serviceManager === null) return null;
  const get = (serviceManager as Record<string, unknown>).getEventBus;
  if (!isFunction(get)) return null;
  const bus = get.call(serviceManager);
  if (typeof bus !== 'object' || bus === null || !isFunction((bus as Record<string, unknown>).on) || !isFunction((bus as Record<string, unknown>).emit)) return null;
  return bus as { on(event: string, listener: (data: unknown) => void): unknown; off(event: string, listener: (data: unknown) => void): void; emit(event: string, data: unknown): void };
}

/** The tool's finished drawing, in the wire's words: what a player's fixed drawing tells the GM. */
function wireOfDrawing(raw: unknown): WireDrawing {
  const data = raw as {
    type: string; points: ReadonlyArray<{ x: number; y: number }>; anchors?: ReadonlyArray<{ x: number; y: number }>;
    holes?: ReadonlyArray<ReadonlyArray<{ x: number; y: number }>>; color: string; width: number; opacity?: number;
    fill?: 'soft' | 'solid'; dash?: 'dashed' | 'dotted'; ends?: 'end' | 'both'; icon?: string;
  };
  const wire = { type: data.type as WireDrawing['type'], pts: data.points.flatMap(({ x, y }) => [x, y]), color: data.color, width: data.width } as WireDrawing;
  if (data.anchors !== undefined) (wire as unknown as { anchors?: number[] }).anchors = data.anchors.flatMap(({ x, y }) => [x, y]);
  if (data.holes !== undefined) (wire as unknown as { holes?: number[][] }).holes = data.holes.map((hole) => hole.flatMap(({ x, y }) => [x, y]));
  if (data.opacity !== undefined && data.opacity !== 1) (wire as { opacity?: number }).opacity = data.opacity;
  if (data.fill !== undefined) (wire as { fill?: 'soft' | 'solid' }).fill = data.fill;
  if (data.dash !== undefined) (wire as { dash?: 'dashed' | 'dotted' }).dash = data.dash;
  if (data.ends !== undefined) (wire as { ends?: 'end' | 'both' }).ends = data.ends;
  if (data.icon !== undefined) (wire as { icon?: string }).icon = data.icon;
  return wire;
}

/** The drawing the view's own Draw tool has under way, as the tool tells it; null while none is. */
function underWayOf(renderer: unknown): { readonly serial: number; readonly drawings: ReadonlyArray<LiveDrawing>; readonly made: boolean } | null {
  const get = partOf(renderer, 'getAnnotationsRenderer');
  const annotations = isFunction(get) ? get.call(renderer) : null;
  const underWay = typeof annotations === 'object' && annotations !== null ? (annotations as Record<string, unknown>).underWay : undefined;
  if (typeof underWay !== 'object' || underWay === null || !isFunction((underWay as Record<string, unknown>).get)) return null;
  const told = (underWay as UnderWaySource).get();
  if (told === null || told.drawings.length === 0) return null;
  return { serial: told.serial, drawings: told.drawings, made: told.made };
}

// ---------------------------------------------------------------------------
// The sending side: one view's own tool calls, derived one event at a time.
// ---------------------------------------------------------------------------

/** One sender's watch over measurements: where its series stands, and what was told last. */
export class MeasureSeries {
  private seriesSeq = 0;
  private open: number | null = null;
  private points: readonly Point[] = [];
  /** Which series each kept measurement of this view belongs to, by its id. */
  private readonly keptSeries = new Map<string, number>();
  private keptIds = new Set<string>();
  /** What was last told of each kept measurement, so an edited one is told again. */
  private readonly toldWire = new Map<string, WireMeasure>();
  /** When each kept measurement was last emitted by this view, to ignore lagging echoes during a live drag. */
  private readonly localEditAt = new Map<string, number>();

  derive(live: { readonly shape: string; readonly points: readonly Point[] } | null, kept: readonly KeptMeasure[], tell: (ev: LocalToolEvent) => void): void {
    // The series a measurement being released belongs to, captured before the release closes it.
    let ended: number | null = null;
    if (this.open === null && live !== null) {
      const series = ++this.seriesSeq;
      this.open = series;
      this.points = live.points;
      tell({ tool: 'measure', action: 'start', series, shape: live.shape as 'ruler', x: live.points[0]!.x, y: live.points[0]!.y });
      const last = live.points[live.points.length - 1]!;
      if (live.points.length > 1) tell({ tool: 'measure', action: 'move', series, x: last.x, y: last.y });
    } else if (this.open !== null && live !== null) {
      if (live.points.length > this.points.length) {
        const corner = live.points[this.points.length - 1]!;
        tell({ tool: 'measure', action: 'waypoint', series: this.open, x: corner.x, y: corner.y });
      }
      const last = live.points[live.points.length - 1]!;
      const was = this.points[this.points.length - 1]!;
      if (live.points.length !== this.points.length || last.x !== was.x || last.y !== was.y) {
        tell({ tool: 'measure', action: 'move', series: this.open, x: last.x, y: last.y });
      }
      this.points = live.points;
    } else if (this.open !== null && live === null) {
      const last = this.points[this.points.length - 1]!;
      ended = this.open;
      tell({ tool: 'measure', action: 'end', series: this.open, x: last.x, y: last.y });
      this.open = null;
      this.points = [];
    }
    // What the sender keeps is its own event: whole records in, removals by series. A keep that
    // arrives in the same breath as its series ended belongs to that series, not to a new one.
    const ids = new Set(kept.map((measure) => measure.id));
    for (const measure of kept) {
      const wire = keptWireOf(measure);
      const known = this.toldWire.get(measure.id);
      if (known !== undefined && sameWire(known, wire)) continue;
      if (!this.keptSeries.has(measure.id)) this.keptSeries.set(measure.id, ended ?? ++this.seriesSeq);
      this.keptIds.add(measure.id);
      this.toldWire.set(measure.id, wire);
      this.localEditAt.set(measure.id, Date.now());
      tell({ tool: 'measure', action: 'keep', series: this.keptSeries.get(measure.id)!, measure: wire });
    }
    for (const [id, series] of this.keptSeries) {
      if (ids.has(id)) continue;
      this.keptSeries.delete(id);
      this.keptIds.delete(id);
      this.toldWire.delete(id);
      // A mirror its reader hid locally (their popover's ignore) goes without a word: the entity
      // on the table stands, and the next update brings the mirror back.
      if (isIgnoredMeasure(id)) continue;
      tell({ tool: 'measure', action: 'remove', series, id });
    }
  }

  /** Whether this client recently emitted a local edit for `id` (within `windowMs`), so a lagging echo does not rewind a live drag. */
  isRecentLocalEdit(id: string, windowMs = 350): boolean {
    const at = this.localEditAt.get(id);
    return at !== undefined && Date.now() - at < windowMs;
  }

  /** Records a measurement written from the network so the next beat does not echo it back as a local edit. */
  ackRemote(id: string, measure: KeptMeasure): void {
    if (!this.keptSeries.has(id)) this.keptSeries.set(id, ++this.seriesSeq);
    this.keptIds.add(id);
    this.toldWire.set(id, keptWireOf(measure));
  }

  /** Clears a measurement removed from the network so the next beat does not emit a duplicate remove. */
  ackRemoved(id: string): void {
    this.keptSeries.delete(id);
    this.keptIds.delete(id);
    this.toldWire.delete(id);
  }

  /** Says the series as it stands now, for a reader that lost events: the open one told from its start, every kept one whole. */
  restate(live: { readonly shape: string; readonly points: readonly Point[] } | null, kept: readonly KeptMeasure[], tell: (ev: LocalToolEvent) => void): void {
    if (this.open !== null && live !== null) {
      tell({ tool: 'measure', action: 'start', series: this.open, shape: live.shape as 'ruler', x: live.points[0]!.x, y: live.points[0]!.y });
      const last = live.points[live.points.length - 1]!;
      if (live.points.length > 1) tell({ tool: 'measure', action: 'move', series: this.open, x: last.x, y: last.y });
    }
    for (const measure of kept) {
      const series = this.keptSeries.get(measure.id);
      if (series !== undefined) tell({ tool: 'measure', action: 'keep', series, measure: keptWireOf(measure) });
    }
  }
}

/** A kept measurement in the wire's words: its own colour and aura with it, its points flat. */
function keptWireOf(measure: KeptMeasure): WireMeasure {
  return {
    shape: measure.shape,
    pts: measure.points.flatMap(({ x, y }) => [x, y]),
    ...(measure.width !== undefined && { width: measure.width }),
    ...(measure.walls === false && { free: true as const }),
    ...(measure.color !== undefined && { color: measure.color }),
    ...(measure.effect !== undefined && { effect: measure.effect }),
    ...(measure.follows !== undefined && measure.aura !== undefined && { aura: { token: measure.follows, reach: measure.aura } }),
    ...(measure.grants !== undefined && { grants: measure.grants }),
    ...(measure.id !== undefined && { id: measure.id }),
    ...(measure.by !== undefined && { by: measure.by }),
  };
}

const sameWire = (a: WireMeasure, b: WireMeasure): boolean => JSON.stringify(a) === JSON.stringify(b);

export class DragSeries {
  private seriesSeq = 0;
  private open: number | null = null;
  private points: readonly Point[] = [];
  private token: string | null = null;
  private cells = 1;
  private snaps = true;

  derive(drag: { readonly key: string; readonly path: readonly Point[]; readonly cells: number; readonly snaps: boolean } | null, tell: (ev: LocalToolEvent) => void): void {
    if (this.open !== null && drag !== null && drag.key !== this.token) {
      // Another token taken while one was under way: the old ruler is let go where it stood.
      const last = this.points[this.points.length - 1]!;
      tell({ tool: 'drag', action: 'end', series: this.open, x: last.x, y: last.y });
      this.open = null;
    }
    if (this.open === null && drag !== null) {
      const series = ++this.seriesSeq;
      this.open = series;
      this.points = drag.path;
      this.token = drag.key;
      this.cells = drag.cells;
      this.snaps = drag.snaps;
      tell({ tool: 'drag', action: 'start', series, token: drag.key, cells: drag.cells, snaps: drag.snaps, x: drag.path[0]!.x, y: drag.path[0]!.y });
      const last = drag.path[drag.path.length - 1]!;
      if (drag.path.length > 1) tell({ tool: 'drag', action: 'move', series, x: last.x, y: last.y });
      return;
    }
    if (this.open !== null && drag !== null) {
      if (drag.path.length > this.points.length) {
        const corner = drag.path[this.points.length - 1]!;
        tell({ tool: 'drag', action: 'waypoint', series: this.open, x: corner.x, y: corner.y });
      }
      const last = drag.path[drag.path.length - 1]!;
      const was = this.points[this.points.length - 1]!;
      if (drag.path.length !== this.points.length || last.x !== was.x || last.y !== was.y) {
        tell({ tool: 'drag', action: 'move', series: this.open, x: last.x, y: last.y });
      }
      this.points = drag.path;
      this.cells = drag.cells;
      this.snaps = drag.snaps;
      return;
    }
    if (this.open !== null && drag === null) {
      const last = this.points[this.points.length - 1]!;
      tell({ tool: 'drag', action: 'end', series: this.open, x: last.x, y: last.y });
      this.open = null;
      this.points = [];
      this.token = null;
    }
  }

  /** Says the drag as it stands now, for a reader that lost events. */
  restate(drag: { readonly key: string; readonly path: readonly Point[]; readonly cells: number; readonly snaps: boolean } | null, tell: (ev: LocalToolEvent) => void): void {
    if (this.open !== null && drag !== null) {
      tell({ tool: 'drag', action: 'start', series: this.open, token: drag.key, cells: drag.cells, snaps: drag.snaps, x: drag.path[0]!.x, y: drag.path[0]!.y });
      const last = drag.path[drag.path.length - 1]!;
      if (drag.path.length > 1) tell({ tool: 'drag', action: 'move', series: this.open, x: last.x, y: last.y });
    }
  }
}

function liveShapeEndpoints(drawing: LiveDrawing): { start: Point; end: Point } {
  const pts = drawing.points;
  const start = pts[0]!;
  if (drawing.type === 'rectangle' && pts.length >= 3) {
    return { start, end: pts[2]! };
  }
  if (drawing.type === 'circle' && pts.length >= 49) {
    const cx = (pts[0]!.x + pts[32]!.x) / 2;
    const cy = (pts[16]!.y + pts[48]!.y) / 2;
    return { start, end: { x: 2 * cx - start.x, y: 2 * cy - start.y } };
  }
  return { start, end: pts[pts.length - 1] ?? start };
}

export class DrawSeries {
  private seriesSeq = 0;
  private open: number | null = null;
  private serial = -1;
  private points = 0;
  private startPt: Point | null = null;
  private last: Point | null = null;
  /** The serial whose made state was already told done; the same state is never told again. */
  private doneSerial = -1;

  derive(underWay: { readonly serial: number; readonly drawings: ReadonlyArray<LiveDrawing>; readonly made: boolean } | null, tell: (ev: LocalToolEvent) => void): void {
    // One drawing at a time: a cell fill tells a list of areas, whose parts are not one gesture —
    // their entities travel with the scene, and their process is not told here.
    const drawing = underWay === null || underWay.drawings.length !== 1 || underWay.serial === this.doneSerial ? null : underWay.drawings[0]!;
    if (drawing === null) {
      if (this.open !== null) {
        const last = this.last;
        if (last) tell({ tool: 'draw', action: 'end', series: this.open, x: last.x, y: last.y });
        this.open = null;
        this.serial = -1;
        this.points = 0;
        this.startPt = null;
        this.last = null;
      }
      return;
    }
    const isBoxShape = drawing.type === 'rectangle' || drawing.type === 'circle';
    if (this.open === null || underWay === null || underWay.serial !== this.serial) {
      if (this.open !== null) {
        const last = this.last;
        if (last) tell({ tool: 'draw', action: 'end', series: this.open, x: last.x, y: last.y });
      }
      const series = ++this.seriesSeq;
      this.open = series;
      this.serial = underWay!.serial;
      this.points = drawing.points.length;
      const box = liveShapeEndpoints(drawing);
      this.startPt = box.start;
      this.last = box.end;
      tell({
        tool: 'draw', action: 'start', series, drawType: drawing.type as 'pen',
        look: { color: drawing.color, width: drawing.width, ...(drawing.opacity !== 1 && { opacity: drawing.opacity }), ...('fill' in drawing && drawing.fill ? { fill: drawing.fill } : {}) },
        x: box.start.x, y: box.start.y,
      });
      if (isBoxShape) {
        if (box.end.x !== box.start.x || box.end.y !== box.start.y) {
          tell({ tool: 'draw', action: 'move', series, x: box.end.x, y: box.end.y });
        }
      } else {
        for (let i = 1; i < drawing.points.length; i++) {
          const pt = drawing.points[i]!;
          tell({ tool: 'draw', action: 'move', series, x: pt.x, y: pt.y });
        }
      }
      return;
    }
    if (isBoxShape) {
      const pts = drawing.points;
      const start = this.startPt ?? pts[0]!;
      const end = drawing.type === 'rectangle' && pts.length >= 3
        ? pts[2]!
        : drawing.type === 'circle' && pts.length >= 49
          ? { x: (pts[0]!.x + pts[32]!.x) - start.x, y: (pts[16]!.y + pts[48]!.y) - start.y }
          : (pts[pts.length - 1] ?? start);
      if (this.last === null || end.x !== this.last.x || end.y !== this.last.y) {
        tell({ tool: 'draw', action: 'move', series: this.open, x: end.x, y: end.y });
        this.last = end;
      }
    } else {
      const last = drawing.points[drawing.points.length - 1] ?? null;
      if (drawing.points.length > this.points) {
        for (let i = this.points; i < drawing.points.length; i++) {
          const pt = drawing.points[i]!;
          tell({ tool: 'draw', action: 'move', series: this.open, x: pt.x, y: pt.y });
        }
        this.points = drawing.points.length;
        this.last = last;
      } else if (last && (this.last === null || last.x !== this.last.x || last.y !== this.last.y)) {
        tell({ tool: 'draw', action: 'move', series: this.open, x: last.x, y: last.y });
        this.last = last;
      }
    }
    if (underWay.made) {
      // The gesture is over and left its drawing on the map: the process is told done once, and
      // the same made state is never told again until another gesture begins.
      const done = this.open!;
      this.open = null;
      this.doneSerial = underWay.serial;
      this.serial = -1;
      this.points = 0;
      this.startPt = null;
      const at = this.last ?? { x: 0, y: 0 };
      this.last = null;
      tell({ tool: 'draw', action: 'end', series: done, x: at.x, y: at.y });
    }
  }

  /** The fixed drawing the tool wrote without a local entity (a remote view): told as its own event. */
  tellDrawing(drawing: WireDrawing, tell: (ev: LocalToolEvent) => void): void {
    tell({ tool: 'draw', action: 'keep', series: ++this.seriesSeq, drawing });
  }

  /** Says the drawing under way as it stands now, for a reader that lost events. */
  restate(underWay: { readonly serial: number; readonly drawings: ReadonlyArray<LiveDrawing>; readonly made: boolean } | null, tell: (ev: LocalToolEvent) => void): void {
    const drawing = underWay !== null && this.open !== null && underWay.serial === this.serial && underWay.drawings.length === 1 ? underWay.drawings[0]! : null;
    if (drawing === null) return;
    tell({ tool: 'draw', action: 'start', series: this.open!, drawType: drawing.type as 'pen', look: { color: drawing.color, width: drawing.width, ...(drawing.opacity !== 1 && { opacity: drawing.opacity }) }, x: drawing.points[0]!.x, y: drawing.points[0]!.y });
    const last = drawing.points[drawing.points.length - 1] ?? null;
    if (drawing.points.length > 1 && last) tell({ tool: 'draw', action: 'move', series: this.open!, x: last.x, y: last.y });
  }
}

// ---------------------------------------------------------------------------
// The receiving side: other people's events into this view's own tools.
// ---------------------------------------------------------------------------

/** What one sender has open on one view: the process of a call, whose result mirrors elsewhere. */
interface SenderMarks {
  /** The series under way, by number: its kind, its points so far, and what its drawing looks like. */
  readonly open: Map<number, { kind: 'measure' | 'drag' | 'draw'; shape: string; points: Point[]; cells: number; snaps: boolean; draw?: { type: LiveDrawing['type']; look: WireDrawLook } }>;
  /** The stroke under way, for drawings. */
  stroke: LiveStroke | null;
  /** The drag ruler, for drags. */
  ruler: DragRulerView | null;
}

/** The look a measure is drawn by, as this view's own measures read it. */
interface ForeignLook {
  zoom: number;
  grid: GridGeometry;
  settings: MeasurementSettings;
  accent: number;
  map: AreaMap;
  tokens: () => Record<string, never>;
  ringScale: number;
}

/** One view's foreign marks: its own extra measure layer beside the local one, and per sender's parts. */
class ForeignMarks {
  /** The layers, built the first time the view has a viewport — a remote view joins before its scene arrives. */
  private layer: MeasureLayer | null = null;
  private drawingsLayer: Container | null = null;
  private readonly senders = new Map<string, SenderMarks>();
  private readonly stops: Array<() => void> = [];

  constructor(
    private readonly view: TrackedMapView,
    private readonly gm: boolean,
    private readonly onRemote?: {
      write(id: string, measure: KeptMeasure): void;
      remove(id: string): void;
      isRecentLocalEdit?(id: string): boolean;
    },
  ) {}

  /** The layers, made with the viewport first appears; null while the view has none to draw into. */
  private ensure(): MeasureLayer | null {
    if (this.layer !== null) return this.layer;
    const viewport = viewportOf(this.view.renderer as unknown);
    if (viewport === null) return null;
    // The bodies of measured areas lie in the map itself, under its tokens and its lighting.
    const layer = new MeasureLayer(viewport, () => this.look(), noDrawings(), this.gm ? {} : { gmOutlines: false as const });
    const drawings = new Container({ label: 'foreign-drawings', eventMode: 'none', interactiveChildren: false });
    viewport.addChild(drawings);
    const store = this.view.atlasStore;
    // A token or a wall moved, or another level shown: the auras among the kept measurements follow, and the areas are cut again.
    // Guarded: on a view still being fed (no grid yet) the look is not knowable — the throw must
    // die here, never reach the store's setter, whose caller is the scene feed itself.
    this.stops.push(store.subscribe((state, previous) => {
      try {
        if (state.objects.tokens !== previous.objects.tokens || state.viewedLevel !== previous.viewedLevel || state.levels !== previous.levels) layer.aurasMoved();
        if (state.objects.walls !== previous.objects.walls || state.mapPath !== previous.mapPath) layer.wallsChanged();
      } catch {
        // The scene is not measurable yet (a feed under way, a view being restored): the next
        // change after the grid arrives redraws everything anyway.
      }
    }));
    this.layer = layer;
    this.drawingsLayer = drawings;
    return layer;
  }

  /** What everything here is drawn by: the same source this view's own measures read. */
  private look(): ForeignLook {
    const renderer = this.view.renderer as unknown;
    const measure = measureRendererOf(renderer);
    const grid = gridOptionsOf(renderer);
    const viewport = viewportOf(renderer);
    const state = this.view.atlasStore.getState();
    if (grid === null || viewport === null) throw new Error('no grid');
    const settings = measure?.measurementSettingsProvider?.() ?? resolveMeasurementSettings(undefined, state.grid);
    const areas = measure?.areaMap() ?? null;
    return {
      zoom: viewport.scale.x,
      grid,
      settings,
      accent: cssColorToHexNumber(getObsidianAccentColor()),
      map: areas ?? areaMapOf(grid, settings, state.grid?.snapToGrid ?? true, NO_WALLS),
      tokens: () => ({}),
      ringScale: state.tokenSettings?.tokenRingSize ?? 1,
    };
  }

  private difficult(): ((point: Point) => boolean) | null {
    return difficultCells(mapFeatureList(levelObjects(this.view.atlasStore.getState()).mapFeatures));
  }

  /** One tool call in: by tool family first, then by what happens. `tier` (v4) is what this
   * client's player may do with the measurement the call keeps (`owner`/`write`/`visible`). */
  apply(sender: string, color: string | undefined, ev: ToolEvent, tier: 'owner' | 'write' | 'visible' = 'visible'): void {
    console.info('[e2e] foreign.apply', sender, 'tool' in ev ? ev.tool : '(all)', ev.action, 'series', 'series' in ev ? ev.series : null);
    if (this.ensure() === null) return; // No viewport yet: the event is dropped, the next one after the map loads draws.
    // A drawing's keep never arrives here: the GM makes the entity (createDrawing), and the drawing
    // reaches everyone through scene sync. A measurement's keep DOES — it is mirrored here (v4), a
    // local entity the client's own measure layer draws, and its popover edits by permission.
    if (ev.action === 'clear') {
      this.drop(sender);
      return;
    }
    if (ev.tool === 'measure') {
      if (ev.action === 'keep') {
        const told = ev.measure;
        // v4: global entity id — every client holds the same id, so updates and removals land
        // directly in place without id-mapping or content-matching guesses.
        const id = told.id ?? `${sender}:${ev.series}`;
        const state = this.view.atlasStore.getState();
        const existing = state.objects.measures?.[id];
        if (existing !== undefined) {
          if (tier === 'owner') {
            if (mirrorTier(id) !== 'mine') markOwnerMeasure(id);
          } else if (tier === 'write') {
            if (mirrorTier(id) !== 'mine') markGrantedMeasure(id);
          } else {
            markForeignMeasure(id);
          }
          if (this.onRemote?.isRecentLocalEdit?.(id)) return;
          state.updateMeasure(id, mirrorChanges(told, color));
          if (tier === 'owner' || tier === 'write' || mirrorTier(id) === 'mine') {
            const updated = this.view.atlasStore.getState().objects.measures?.[id];
            if (updated !== undefined) this.onRemote?.write(id, updated);
          } else {
            this.onRemote?.remove(id);
          }
          return;
        }
        const maker = told.by ?? sender;
        const createdId = state.addMeasure({
          id,
          shape: told.shape,
          points: flatPoints(told.pts),
          ...(told.width !== undefined && { width: told.width }),
          ...(told.free === true ? { walls: false as const } : {}),
          ...(told.color !== undefined ? { color: told.color } : color !== undefined ? { color } : {}),
          ...(told.effect !== undefined && { effect: told.effect }),
          ...(told.aura !== undefined && { follows: told.aura.token, aura: told.aura.reach }),
          ...(told.grants !== undefined && { grants: told.grants }),
          by: maker,
        });
        if (createdId === null) return;
        mirrorCameBack(createdId);
        if (tier === 'owner') markOwnerMeasure(createdId);
        else if (tier === 'write') markGrantedMeasure(createdId);
        else markForeignMeasure(createdId);
        if (tier === 'owner' || tier === 'write') {
          const created = this.view.atlasStore.getState().objects.measures?.[createdId];
          if (created !== undefined) this.onRemote?.write(createdId, created);
        }
        return;
      }
      if (ev.action === 'remove') {
        const id = ev.id ?? `${sender}:${ev.series}`;
        const state = this.view.atlasStore.getState();
        const existing = state.objects.measures?.[id];
        if (existing !== undefined) {
          const currentTier = mirrorTier(id);
          if ((currentTier === 'mine' || currentTier === 'owner') && existing.grants?.[GM_AUDIENCE_ID] === 'hidden') return;
          state.deleteMeasure(id);
          this.onRemote?.remove(id);
        }
        return;
      }
      this.applyMeasure(sender, color, ev);
      return;
    }
    if (ev.tool === 'drag') {
      this.applyDrag(sender, color, ev);
      return;
    }
    if (ev.tool === 'draw') {
      this.applyDraw(sender, color, ev);
      return;
    }
  }

  /** A measurement's live series: start opens it (and abandons the sender's open one), moves and corners grow it, the end closes it. */
  private applyMeasure(sender: string, color: string | undefined, ev: Extract<ToolEvent, { tool: 'measure' }>): void {
    const senderMarks = this.senders.get(sender) ?? this.begin(sender);
    if (ev.action === 'start') {
      this.abandon(sender, senderMarks, 'measure');
      senderMarks.open.set(ev.series, { kind: 'measure', shape: ev.shape, points: [{ x: ev.x, y: ev.y }], cells: 1, snaps: true });
    }
    const state = senderMarks.open.get(ev.series);
    if (state === undefined) return; // A series that never started here is dropped.
    if (ev.action === 'move') {
      if (state.points.length === 1) state.points.push({ x: ev.x, y: ev.y });
      else state.points[state.points.length - 1] = { x: ev.x, y: ev.y };
    } else if (ev.action === 'waypoint') {
      // The corner joins before the moving end, which goes on moving.
      const moving = state.points.length > 1 ? state.points.pop()! : null;
      state.points.push({ x: ev.x, y: ev.y });
      if (moving) state.points.push(moving);
    } else if (ev.action === 'end') {
      if (state.points.length === 1) state.points.push({ x: ev.x, y: ev.y });
      else state.points[state.points.length - 1] = { x: ev.x, y: ev.y };
    }
    this.show(sender, senderMarks, ev.series, color);
    if (ev.action === 'end') {
      this.close(sender, senderMarks, ev.series);
      senderMarks.open.delete(ev.series);
    }
  }

  /** A drag's ruler: the same series shape as a measurement's, with the token's size and snap. */
  private applyDrag(sender: string, color: string | undefined, ev: Extract<ToolEvent, { tool: 'drag' }>): void {
    const senderMarks = this.senders.get(sender) ?? this.begin(sender);
    if (ev.action === 'start') {
      this.abandon(sender, senderMarks, 'drag');
      senderMarks.open.set(ev.series, { kind: 'drag', shape: 'ruler', points: [{ x: ev.x, y: ev.y }], cells: ev.cells, snaps: ev.snaps });
    }
    const state = senderMarks.open.get(ev.series);
    if (state === undefined) return;
    if (ev.action === 'move') {
      if (state.points.length === 1) state.points.push({ x: ev.x, y: ev.y });
      else state.points[state.points.length - 1] = { x: ev.x, y: ev.y };
    } else if (ev.action === 'waypoint') {
      const moving = state.points.length > 1 ? state.points.pop()! : null;
      state.points.push({ x: ev.x, y: ev.y });
      if (moving) state.points.push(moving);
    } else if (ev.action === 'end') {
      if (state.points.length === 1) state.points.push({ x: ev.x, y: ev.y });
      else state.points[state.points.length - 1] = { x: ev.x, y: ev.y };
    }
    this.show(sender, senderMarks, ev.series, color);
    if (ev.action === 'end') {
      this.close(sender, senderMarks, ev.series);
      senderMarks.open.delete(ev.series);
    }
  }

  /** A drawing under way: the stroke grows with the moves and dies with the end — the entity is never ours to make. */
  private applyDraw(sender: string, color: string | undefined, ev: Extract<ToolEvent, { tool: 'draw' }>): void {
    const senderMarks = this.senders.get(sender) ?? this.begin(sender);
    if (ev.action === 'start') {
      this.abandon(sender, senderMarks, 'draw');
      senderMarks.open.set(ev.series, { kind: 'draw', shape: 'ruler', points: [{ x: ev.x, y: ev.y }], cells: 1, snaps: true, draw: { type: ev.drawType, look: ev.look } });
    }
    const state = senderMarks.open.get(ev.series);
    if (state === undefined) return;
    const isPen = state.draw?.type === 'pen';
    if (ev.action === 'move') {
      if (isPen) state.points.push({ x: ev.x, y: ev.y });
      else if (state.points.length === 1) state.points.push({ x: ev.x, y: ev.y });
      else state.points[state.points.length - 1] = { x: ev.x, y: ev.y };
    } else if (ev.action === 'end') {
      if (isPen) {
        const tail = state.points[state.points.length - 1];
        if (!tail || tail.x !== ev.x || tail.y !== ev.y) state.points.push({ x: ev.x, y: ev.y });
      } else if (state.points.length === 1) {
        state.points.push({ x: ev.x, y: ev.y });
      } else {
        state.points[state.points.length - 1] = { x: ev.x, y: ev.y };
      }
    }
    this.show(sender, senderMarks, ev.series, color);
    if (ev.action === 'end') {
      this.close(sender, senderMarks, ev.series);
      senderMarks.open.delete(ev.series);
    }
  }

  /** A new series of a tool abandons the sender's open one of that tool (the ruler is let go where it stood). */
  private abandon(sender: string, senderMarks: SenderMarks, kind: 'measure' | 'drag' | 'draw'): void {
    for (const [series, state] of [...senderMarks.open]) {
      if (state.kind === kind) this.close(sender, senderMarks, series);
    }
  }

  /** Draws the series as it stands now, with this view's own components. */
  private show(sender: string, senderMarks: SenderMarks, series: number, color: string | undefined): void {
    const state = senderMarks.open.get(series);
    if (state === undefined) { console.info('[e2e] show: no state for', sender, series); return; }
    const layer = this.ensure();
    if (layer === null) return; // No viewport yet: nothing to draw into.
    if (state.kind === 'measure') {
      // A fresh array per draw: the area memo compares its cached ask against the points it is
      // given, and an array mutated in place would vouch for the stale answer forever.
      layer.drawRemoteLive(`${sender}:${series}`, { shape: state.shape as 'ruler', points: [...state.points] }, color ?? null);
      return;
    }
    if (state.kind === 'draw') {
      const told = state.draw!;
      const stroke = senderMarks.stroke ?? (senderMarks.stroke = new LiveStroke());
      const pts = state.points;
      const renderedPoints = told.type === 'rectangle' && pts.length >= 2
        ? rectangleOf(boxFrame(pts[0]!, pts[pts.length - 1]!))
        : told.type === 'circle' && pts.length >= 2
          ? ellipseOf(boxFrame(pts[0]!, pts[pts.length - 1]!))
          : [...pts];
      const drawing: LiveDrawing = {
        type: told.type, points: renderedPoints, color: told.look.color, width: told.look.width,
        opacity: told.look.opacity ?? 1, ...('fill' in told.look && told.look.fill ? { fill: told.look.fill } : {}),
      } as LiveDrawing;
      stroke.show(this.drawingsLayer!, drawing, this.look().zoom);
      return;
    }
    // A drag: the ruler as Atlas draws its own, its distance by this map's rules.
    const ruler = senderMarks.ruler ?? (senderMarks.ruler = this.newRuler());
    const look = this.look();
    const radius = computeTokenPixelSize(look.grid.size, state.cells) / 2;
    const cells = dragPathCells({ grid: look.grid, measurement: look.settings, difficult: this.difficult() }, state.points, state.cells, state.snaps);
    ruler.draw(state.points, formatDistance(cells, look.settings), radius, look.grid.size);
  }

  private close(sender: string, senderMarks: SenderMarks, series: number): void {
    const state = senderMarks.open.get(series);
    if (state?.kind === 'measure') this.ensure()?.drawRemoteLive(`${sender}:${series}`, null, null);
    if (state?.kind === 'draw') senderMarks.stroke?.clear();
    if (state?.kind === 'drag') senderMarks.ruler?.clear();
  }

  /** The scene this view shows is another: every open series is let go; what was kept stays. */
  interrupt(): void {
    for (const [sender, senderMarks] of [...this.senders]) {
      for (const series of [...senderMarks.open.keys()]) this.close(sender, senderMarks, series);
      senderMarks.open.clear();
    }
  }

  private drop(sender: string): void {
    const senderMarks = this.senders.get(sender);
    if (!senderMarks) return;
    for (const series of [...senderMarks.open.keys()]) this.close(sender, senderMarks, series);
    senderMarks.stroke?.clear();
    senderMarks.ruler?.clear();
    this.senders.delete(sender);
  }

  private begin(sender: string): SenderMarks {
    const marks: SenderMarks = { open: new Map(), stroke: null, ruler: null };
    this.senders.set(sender, marks);
    return marks;
  }

  private newRuler(): DragRulerView {
    const viewport = viewportOf(this.view.renderer as unknown) as Container;
    const tokenLayer = viewport.children.find((child) => child.label === 'tokenContainer') as Container | undefined;
    return new DragRulerView(viewport as never, tokenLayer ?? viewport);
  }

  destroy(): void {
    for (const stop of this.stops.splice(0)) stop();
    for (const sender of [...this.senders.keys()]) this.drop(sender);
    this.layer?.destroy();
    this.drawingsLayer?.destroy();
  }
}


function flatPoints(pts: readonly number[]): Point[] {
  return Array.from({ length: pts.length / 2 }, (_, index) => ({ x: pts[2 * index]!, y: pts[2 * index + 1]! }));
}

/** A told measurement as the changes its mirror takes: told whole, so every field not named is
 * removed (an area that no longer says "free" stops at walls again, an aura that is gone is gone). */
function mirrorChanges(told: WireMeasure, color: string | undefined): MeasureChanges {
  return {
    shape: told.shape,
    points: flatPoints(told.pts),
    width: told.width,
    walls: told.free === true ? false : undefined,
    color: told.color ?? color,
    effect: told.effect,
    follows: told.aura?.token,
    aura: told.aura?.reach,
    grants: told.grants,
  };
}

/** The view keeps nothing of what is shown to players: no visibility bookkeeping runs on the foreign layer. */
function noDrawings(): { kept(): void; forgotten(): void; marked(): void } {
  return { kept: () => undefined, forgotten: () => undefined, marked: () => undefined };
}

// ---------------------------------------------------------------------------
// The per-view hosts and the namespace.
// ---------------------------------------------------------------------------

/** One view's marks: its own taps on the sending side, its foreign layer on the receiving side. */
interface ViewMarks {
  readonly foreign: ForeignMarks;
  readonly measureSeries: MeasureSeries;
  readonly dragSeries: DragSeries;
  readonly drawSeries: DrawSeries;
  /** Every `onLocal` listener there is on this view: a restatement tells them its present state. */
  readonly tells: Set<(ev: LocalToolEvent) => void>;
  /** Says one event to every listener (the beat's and the players' delete menu's mouth). */
  readonly tell: (ev: LocalToolEvent) => void;
  dragTimer: ReturnType<typeof setInterval> | null;
  lastDrag: string;
}

/** One host per tracked view, made with the first tap or event to ask for it. */
const viewMarks = new Map<string, ViewMarks>();

function marksOf(tracker: ViewTracker, view: TrackedMapView, disposers: DisposerSet): ViewMarks {
  const known = viewMarks.get(view.viewId);
  if (known) return known;
  // The GM reads where an area is cut by walls; a players' page asks for none of that.
  const gm = view.atlasStore.getState().isPlayerView !== true;
  const measureSeries = new MeasureSeries();
  const marks: ViewMarks = {
    foreign: new ForeignMarks(view, gm, {
      write: (id, measure) => measureSeries.ackRemote(id, measure),
      remove: (id) => measureSeries.ackRemoved(id),
      isRecentLocalEdit: (id) => measureSeries.isRecentLocalEdit(id),
    }), // The layers build lazily, when the viewport appears.
    measureSeries,
    dragSeries: new DragSeries(),
    drawSeries: new DrawSeries(),
    tells: new Set(),
    tell: (ev) => { for (const listener of marks.tells) guarded('A measures listener failed', () => listener(ev)); },
    dragTimer: null,
    lastDrag: '',
  };
  // A remote view is a players' own (v4): the measures they keep are mirrors — local entities
  // their own measure layer draws and their own popover edits (`mayEditMeasure` reads the mirror
  // registry the beat marks). The store's actions serve them as they are; a build that
  // intercepted them (v3: keeps told as events without a local write) is restored to the
  // pristine ones, or a surviving interception would keep the tool's keeps from landing.
  if (view.atlasStore.getState().remoteView !== null) {
    // The measures actions are rebuilt here (immer recipes over this store) in case a build that
    // intercepted them (v3) left its versions installed: a surviving interception would keep the
    // tool's keeps from landing as mirrors.
    const set = (fn: (draft: never) => void): void => { view.atlasStore.setState(produce(fn) as never); };
    const pristine = createMeasuresActions(set);
    view.atlasStore.setState({
      addMeasure: pristine.addMeasure,
      updateMeasure: pristine.updateMeasure,
      deleteMeasure: pristine.deleteMeasure,
      clearMeasures: pristine.clearMeasures,
      setTokenAuras: pristine.setTokenAuras,
    });
  }
  viewMarks.set(view.viewId, marks);
  disposers.add(tracker.onClose(view.viewId, () => {
    const entry = viewMarks.get(view.viewId);
    viewMarks.delete(view.viewId);
    if (!entry) return;
    if (entry.dragTimer !== null) clearInterval(entry.dragTimer);
    entry.foreign.destroy();
  }));
  return marks;
}

function marksOnView(tracker: ViewTracker, viewId: ViewId, disposers: DisposerSet): { view: TrackedMapView; marks: ViewMarks } | null {
  const view = tracker.view(viewId);
  if (!view) return null;
  return { view, marks: marksOf(tracker, view, disposers) };
}

/** An extension's callback must never throw into the view's render loop. */
function guarded(notice: string, run: () => void): void {
  try {
    run();
  } catch (error) {
    console.error(`[Atlas API] ${notice}:`, error);
  }
}

const DRAG_POLL_MS = 1000 / 30;

export function measuresApi(tracker: ViewTracker, disposers: DisposerSet): MeasuresApi {
  const withView = (viewId: ViewId, run: (view: TrackedMapView, marks: ViewMarks) => void): void => {
    const found = marksOnView(tracker, viewId, disposers);
    if (found) run(found.view, found.marks);
  };
  const api: MeasuresApi = {
    onLocal: (viewId, listener): Disposer => {
      const found = marksOnView(tracker, viewId, disposers);
      if (!found) return disposers.add(() => undefined);
      const { view, marks } = found;
      marks.tells.add(listener);
      const stops: Array<() => void> = [];
      // Every leg is read fresh on one beat, never subscribed once: the renderer's parts appear
      // with the fed scene and are rebuilt with every map change, so a subscription made at
      // attach time either finds nothing (a remote view joins before its scene arrives) or hangs
      // on a dead instance — and the sender then never emits again. The series objects dedup:
      // derive tells a change only, so the beat keeps the single-broadcast discipline.
      const tell = marks.tell;
      const beat = (): void => {
        // Measurements: the renderer's own records, as they stand now. On a players' view every
        // kept record is a mirror (measures never ride the scene sync): one whose classification
        // is yet unset was this client's own tool's keep just now — theirs; only the ones this
        // client edits (its own, or granted at the write tier) are told to the table — the rest
        // are applied, never re-told.
        const measure = measureRendererOf(view.renderer as unknown);
        if (measure !== null) {
          const told = measure.measurements.get() as { live: { readonly hidden?: true; readonly shape: string; readonly points: readonly Point[] } | null; kept: readonly KeptMeasure[] };
          const live = told.live !== null && told.live.hidden !== true ? told.live as { readonly shape: string; readonly points: readonly Point[] } : null;
          const remote = view.atlasStore.getState().remoteView !== null;
          const own = remote
            ? told.kept.filter((mirror) => {
                if (mirrorTier(mirror.id) === null) markMineMeasure(mirror.id);
                const tier = mirrorTier(mirror.id);
                if (tier !== 'mine' && tier !== 'owner' && tier !== 'granted') return false;
                if ((tier === 'mine' || tier === 'owner') && (mirror.hidden === true || mirror.grants?.[GM_AUDIENCE_ID] === 'hidden')) return false;
                return true;
              })
            : told.kept;
          guarded('The measures could not be derived', () => marks.measureSeries.derive(live, remote ? own : told.kept, tell));
        }
        // Drawings: the Draw tool's own under-way, as it stands now (only when public / non-owner visible is on).
        const liveDraw = view.atlasStore.getState().drawTool.players ? underWayOf(view.renderer as unknown) : null;
        guarded('The drawing could not be derived', () => marks.drawSeries.derive(liveDraw, tell));
        // The drag ruler: read where it is drawn; a change is an event, and so is its end.
        const drag = dragOf(view, view.renderer as unknown);
        const key = JSON.stringify(drag);
        if (key !== marks.lastDrag) {
          marks.lastDrag = key;
          guarded('A drag listener failed', () => marks.dragSeries.derive(drag, tell));
        }
      };
      beat();
      if (marks.dragTimer === null) marks.dragTimer = setInterval(beat, DRAG_POLL_MS);
      // A remote view's fixed drawings and texts: store writes are diffed against Scene Sync
      // writes so player-created or player-edited annotations sync back to the GM.
      if (view.atlasStore.getState().remoteView !== null) {
        const initial = view.atlasStore.getState().objects;
        const annotationSync = new AnnotationSync(initial.drawings, initial.texts);
        stops.push(view.atlasStore.subscribe((state) => {
          guarded('An annotation sync failed', () => annotationSync.step(view.atlasStore, state.objects.drawings, state.objects.texts, tell));
        }));
      }
      return disposers.add(() => {
        marks.tells.delete(listener);
        for (const stop of stops.splice(0)) stop();
        if (marks.tells.size === 0 && marks.dragTimer !== null) {
          clearInterval(marks.dragTimer);
          marks.dragTimer = null;
          marks.lastDrag = '';
        }
      });
    },
    apply: (viewId, sender, color, ev, tier): void => withView(viewId, (view, marks) => {
      guarded('A tool event could not be applied', () => marks.foreign.apply(sender, color, ev, tier));
      // The canvas renders on demand: the foreign layer's drawing is invisible until a render is asked for.
      if (view.renderer?.getAppInstance) guarded('The render could not be requested', () => requestRender(view.renderer!.getAppInstance!() as never));
    }),
    /** The scene the view shows is another: every open series of the old one is let go; what was kept stays. */
    interrupt: (viewId): void => withView(viewId, (view, marks) => {
      guarded('The open series could not be let go', () => marks.foreign.interrupt());
      if (view.renderer?.getAppInstance) guarded('The render could not be requested', () => requestRender(view.renderer!.getAppInstance!() as never));
    }),
    /** The player's keep becomes this view's scene fact, `by` its maker; the view's own tools broadcast it to everyone. */
    create: (viewId, by, measure, colorFallback): string | null => {
      const view = tracker.view(viewId);
      if (!view) return null;
      let id: string | null = null;
      guarded('The kept measurement could not be made', () => {
        id = view.atlasStore.getState().addMeasure({
          ...(measure.id !== undefined && { id: measure.id }),
          shape: measure.shape,
          points: measure.pts.flatMap((_, index) => (index % 2 === 0 ? [{ x: measure.pts[index]!, y: measure.pts[index + 1]! }] : [])),
          ...(measure.width !== undefined && { width: measure.width }),
          ...(measure.free === true ? { walls: false as const } : {}),
          ...(measure.color !== undefined ? { color: measure.color } : colorFallback !== undefined ? { color: colorFallback } : {}),
          ...(measure.effect !== undefined && { effect: measure.effect }),
          ...(measure.aura !== undefined && { follows: measure.aura.token, aura: measure.aura.reach }),
          by,
        });
      });
      return id;
    },
    removeById: (viewId, id): void => {
      const view = tracker.view(viewId);
      if (!view) return;
      guarded('The kept measurement could not be removed', () => view.atlasStore.getState().deleteMeasure(id));
    },
    /** v4: who is at the table of `viewId` — the audience the permission editor of a kept measurement grants tiers to. */
    setAudience: (viewId, audience, selfId): void => {
      const view = tracker.view(viewId);
      if (!view) return;
      if (selfId !== undefined) setAnnotationPlayerId(selfId);
      guarded('The audience could not be set', () => view.atlasStore.setState({ measureAudience: Object.freeze(audience.map((member) => ({ id: member.id, name: member.name }))) }));
    },
    /** Updates the view's kept measurement `id` to `measure` (v4: an editor's change, told whole). */
    updateById: (viewId, id, measure, colorFallback): void => {
      const view = tracker.view(viewId);
      if (!view) return;
      guarded('The kept measurement could not be updated', () => {
        view.atlasStore.getState().updateMeasure(id, {
          shape: measure.shape,
          points: flatPoints(measure.pts),
          width: measure.width,
          // A field given as undefined is removed: an area that no longer says "free" stops at walls again.
          walls: measure.free === true ? false : undefined,
          color: measure.color ?? colorFallback,
          effect: measure.effect,
          follows: measure.aura?.token,
          aura: measure.aura?.reach,
          grants: measure.grants,
        });
      });
    },
    /** The id of the view's kept measurement that `by` made with exactly this shape and points, or
     * null: how a re-told keep after the sender's renumbering (a reload of Atlas) finds its entity
     * instead of making a second one. */
    idOfContent: (viewId, by, shape, pts): string | null => {
      const view = tracker.view(viewId);
      if (!view) return null;
      let found: string | null = null;
      guarded('The measurement could not be looked up', () => {
        const measures = view.atlasStore.getState().objects.measures;
        if (measures === undefined) return;
        for (const measure of Object.values(measures)) {
          if (measure === undefined || measure.by !== by || measure.shape !== shape || measure.points.length * 2 !== pts.length) continue;
          const same = measure.points.every((point, index) => pts[2 * index] === point.x && pts[2 * index + 1] === point.y);
          if (same) { found = measure.id; break; }
        }
      });
      return found;
    },
    /** The player's fixed drawing becomes this view's scene fact, `by` its maker; scene sync shows it to everyone. */
    createDrawing: (viewId, by, drawing): string | null => {
      const view = tracker.view(viewId);
      if (!view) return null;
      let id: string | null = null;
      guarded('The drawing could not be made', () => {
        const input: DrawingInput & { id?: string; grants?: Record<string, 'hidden' | 'visible' | 'write' | 'owner'> } = {
          ...(drawing.id !== undefined && { id: drawing.id }),
          type: drawing.type,
          points: drawing.pts.flatMap((_, index) => (index % 2 === 0 ? [{ x: drawing.pts[index]!, y: drawing.pts[index + 1]! }] : [])),
          color: drawing.color,
          width: drawing.width,
          opacity: drawing.opacity ?? 1,
          ...(drawing.grants !== undefined && { grants: { ...drawing.grants } }),
          by,
        };
        if (drawing.anchors !== undefined) (input as unknown as { anchors: { x: number; y: number }[] }).anchors = drawing.anchors.flatMap((_, index) => (index % 2 === 0 ? [{ x: drawing.anchors![index]!, y: drawing.anchors![index + 1]! }] : []));
        if (drawing.holes !== undefined) (input as unknown as { holes: { x: number; y: number }[][] }).holes = drawing.holes.map((hole) => hole.flatMap((_, index) => (index % 2 === 0 ? [{ x: hole[index]!, y: hole[index + 1]! }] : [])));
        if (drawing.opacity !== undefined) (input as unknown as { opacity: number }).opacity = drawing.opacity;
        if (drawing.fill !== undefined) (input as unknown as { fill: 'soft' | 'solid' }).fill = drawing.fill;
        if (drawing.dash !== undefined) (input as unknown as { dash: 'dashed' | 'dotted' }).dash = drawing.dash;
        if (drawing.ends !== undefined) (input as unknown as { ends: 'end' | 'both' }).ends = drawing.ends;
        if (drawing.icon !== undefined) (input as unknown as { icon: string }).icon = drawing.icon;
        id = view.atlasStore.getState().addDrawing(input);
      });
      return id;
    },
    createText: (viewId, by, text): string | null => {
      const view = tracker.view(viewId);
      if (!view) return null;
      let id: string | null = null;
      guarded('The text could not be made', () => {
        const input = { ...text, by } as Parameters<ReturnType<typeof view.atlasStore.getState>['addText']>[0];
        id = view.atlasStore.getState().addText(input);
      });
      return id;
    },
    updateAnnotations: (viewId, by, ids, changes, places): void => {
      const view = tracker.view(viewId);
      if (!view) return;
      guarded('The annotations could not be updated', () => {
        const state = view.atlasStore.getState();
        const allowed = ids.filter((id) => gmAllowsPlayerAnnotationEdit(state.objects.drawings[id] ?? state.objects.texts[id], by));
        if (allowed.length === 0) return;
        const clean = restoreClearedFields(changes);
        if (Object.keys(clean).length > 0) state.updateAnnotations(allowed, clean as never);
        if (places) {
          const allowedPlaces: Record<string, never> = {};
          for (const id of allowed) {
            if (places[id]) allowedPlaces[id] = restoreClearedFields(places[id]!) as never;
          }
          if (Object.keys(allowedPlaces).length > 0) state.placeAnnotations(allowedPlaces);
        }
      });
    },
    removeAnnotations: (viewId, by, ids): void => {
      const view = tracker.view(viewId);
      if (!view) return;
      guarded('The annotations could not be removed', () => {
        const state = view.atlasStore.getState();
        const allowed = ids.filter((id) => gmAllowsPlayerAnnotationEdit(state.objects.drawings[id] ?? state.objects.texts[id], by));
        if (allowed.length > 0) state.deleteAnnotations(allowed);
      });
    },
    /** Says the view's own tool calls as they stand now — a reader that lost events asks for this. */
    restate: (viewId): void => withView(viewId, (view, marks) => {
      const tell = (ev: LocalToolEvent): void => {
        for (const listener of marks.tells) guarded('A measures listener failed', () => listener(ev));
      };
      const measure = measureRendererOf(view.renderer as unknown);
      const source = measure?.measurements.get() as { live: { readonly hidden?: true; readonly shape: string; readonly points: readonly Point[] } | null; kept: readonly KeptMeasure[] } | undefined;
      const live = source?.live !== undefined && source.live !== null && source.live.hidden !== true ? source.live as { readonly shape: string; readonly points: readonly Point[] } : null;
      guarded('The measures could not be restated', () => marks.measureSeries.restate(live, source?.kept ?? [], tell));
      guarded('The drag could not be restated', () => marks.dragSeries.restate(dragOf(view, view.renderer as unknown), tell));
      guarded('The drawing could not be restated', () => marks.drawSeries.restate(underWayOf(view.renderer as unknown), tell));
    }),
  };
  return Object.freeze(api);
}
