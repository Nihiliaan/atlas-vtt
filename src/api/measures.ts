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
import type { LocalToolEvent, MeasuresApi, ToolEvent, WireDrawLook, WireMeasure } from './types/measures';
import { Container } from 'pixi.js';
import { cssColorToHexNumber, getObsidianAccentColor } from '../app/pixi/utils/colorUtils';
import { MeasureLayer } from '../app/pixi/measure/MeasureLayer';
import { DragRulerView } from '../app/pixi/token-renderer/DragRulerView';
import { LiveStroke } from '../app/pixi/annotations/LiveStroke';
import type { LiveDrawing } from '../app/annotations/madeDrawing';
import type { UnderWaySource } from '../app/annotations/underWay';
import type { KeptMeasure } from '../app/measure/measureTypes';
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
  const measure = partOf(renderer, 'getMeasureRenderer');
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
  const tokens = partOf(renderer, 'getTokenRenderer');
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

/** The drawing the view's own Draw tool has under way, as the tool tells it; null while none is. */
function underWayOf(renderer: unknown): { readonly serial: number; readonly drawings: ReadonlyArray<LiveDrawing>; readonly made: boolean } | null {
  const annotations = partOf(renderer, 'getAnnotationsRenderer');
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

  derive(live: { readonly shape: string; readonly points: readonly Point[] } | null, kept: readonly KeptMeasure[], tell: (ev: LocalToolEvent) => void): void {
    // The series a measurement being released belongs to, captured before the release closes it.
    let ended: number | null = null;
    if (this.open === null && live !== null) {
      const series = ++this.seriesSeq;
      this.open = series;
      this.points = live.points;
      tell({ k: 'measure-start', series, shape: live.shape as 'ruler', x: live.points[0]!.x, y: live.points[0]!.y });
      const last = live.points[live.points.length - 1]!;
      if (live.points.length > 1) tell({ k: 'measure-move', series, x: last.x, y: last.y });
    } else if (this.open !== null && live !== null) {
      if (live.points.length > this.points.length) {
        const corner = live.points[this.points.length - 1]!;
        tell({ k: 'measure-waypoint', series: this.open, x: corner.x, y: corner.y });
      }
      const last = live.points[live.points.length - 1]!;
      const was = this.points[this.points.length - 1]!;
      if (live.points.length !== this.points.length || last.x !== was.x || last.y !== was.y) {
        tell({ k: 'measure-move', series: this.open, x: last.x, y: last.y });
      }
      this.points = live.points;
    } else if (this.open !== null && live === null) {
      const last = this.points[this.points.length - 1]!;
      ended = this.open;
      tell({ k: 'measure-end', series: this.open, x: last.x, y: last.y });
      this.open = null;
      this.points = [];
    }
    // What the sender keeps is its own event: whole records in, removals by series. A keep that
    // arrives in the same breath as its series ended belongs to that series, not to a new one.
    const ids = new Set(kept.map((measure) => measure.id));
    for (const measure of kept) {
      if (this.keptIds.has(measure.id)) continue;
      if (!this.keptSeries.has(measure.id)) this.keptSeries.set(measure.id, ended ?? ++this.seriesSeq);
      this.keptIds.add(measure.id);
      tell({ k: 'measure-keep', series: this.keptSeries.get(measure.id)!, measure: keptWireOf(measure) });
    }
    for (const [id, series] of this.keptSeries) {
      if (ids.has(id)) continue;
      this.keptSeries.delete(id);
      this.keptIds.delete(id);
      tell({ k: 'measure-remove', series });
    }
  }

  /** Says the series as it stands now, for a reader that lost events: the open one told from its start, every kept one whole. */
  restate(live: { readonly shape: string; readonly points: readonly Point[] } | null, kept: readonly KeptMeasure[], tell: (ev: LocalToolEvent) => void): void {
    if (this.open !== null && live !== null) {
      tell({ k: 'measure-start', series: this.open, shape: live.shape as 'ruler', x: live.points[0]!.x, y: live.points[0]!.y });
      const last = live.points[live.points.length - 1]!;
      if (live.points.length > 1) tell({ k: 'measure-move', series: this.open, x: last.x, y: last.y });
    }
    for (const measure of kept) {
      const series = this.keptSeries.get(measure.id);
      if (series !== undefined) tell({ k: 'measure-keep', series, measure: keptWireOf(measure) });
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
  };
}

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
      tell({ k: 'drag-end', series: this.open, x: last.x, y: last.y });
      this.open = null;
    }
    if (this.open === null && drag !== null) {
      const series = ++this.seriesSeq;
      this.open = series;
      this.points = drag.path;
      this.token = drag.key;
      this.cells = drag.cells;
      this.snaps = drag.snaps;
      tell({ k: 'drag-start', series, token: drag.key, cells: drag.cells, snaps: drag.snaps, x: drag.path[0]!.x, y: drag.path[0]!.y });
      const last = drag.path[drag.path.length - 1]!;
      if (drag.path.length > 1) tell({ k: 'drag-move', series, x: last.x, y: last.y });
      return;
    }
    if (this.open !== null && drag !== null) {
      if (drag.path.length > this.points.length) {
        const corner = drag.path[this.points.length - 1]!;
        tell({ k: 'drag-waypoint', series: this.open, x: corner.x, y: corner.y });
      }
      const last = drag.path[drag.path.length - 1]!;
      const was = this.points[this.points.length - 1]!;
      if (drag.path.length !== this.points.length || last.x !== was.x || last.y !== was.y) {
        tell({ k: 'drag-move', series: this.open, x: last.x, y: last.y });
      }
      this.points = drag.path;
      this.cells = drag.cells;
      this.snaps = drag.snaps;
      return;
    }
    if (this.open !== null && drag === null) {
      const last = this.points[this.points.length - 1]!;
      tell({ k: 'drag-end', series: this.open, x: last.x, y: last.y });
      this.open = null;
      this.points = [];
      this.token = null;
    }
  }

  /** Says the drag as it stands now, for a reader that lost events. */
  restate(drag: { readonly key: string; readonly path: readonly Point[]; readonly cells: number; readonly snaps: boolean } | null, tell: (ev: LocalToolEvent) => void): void {
    if (this.open !== null && drag !== null) {
      tell({ k: 'drag-start', series: this.open, token: drag.key, cells: drag.cells, snaps: drag.snaps, x: drag.path[0]!.x, y: drag.path[0]!.y });
      const last = drag.path[drag.path.length - 1]!;
      if (drag.path.length > 1) tell({ k: 'drag-move', series: this.open, x: last.x, y: last.y });
    }
  }
}

export class DrawSeries {
  private seriesSeq = 0;
  private open: number | null = null;
  private serial = -1;
  private points = 0;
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
        if (last) tell({ k: 'draw-end', series: this.open, x: last.x, y: last.y });
        this.open = null;
        this.serial = -1;
        this.points = 0;
        this.last = null;
      }
      return;
    }
    if (this.open === null || underWay === null || underWay.serial !== this.serial) {
      if (this.open !== null) {
        const last = this.last;
        if (last) tell({ k: 'draw-end', series: this.open, x: last.x, y: last.y });
      }
      const series = ++this.seriesSeq;
      this.open = series;
      this.serial = underWay!.serial;
      this.points = drawing.points.length;
      this.last = drawing.points[drawing.points.length - 1] ?? null;
      tell({
        k: 'draw-start', series, type: drawing.type as 'pen',
        look: { color: drawing.color, width: drawing.width, ...(drawing.opacity !== 1 && { opacity: drawing.opacity }), ...('fill' in drawing && drawing.fill ? { fill: drawing.fill } : {}) },
        x: drawing.points[0]!.x, y: drawing.points[0]!.y,
      });
      return;
    }
    const last = drawing.points[drawing.points.length - 1] ?? null;
    if (drawing.points.length > this.points && last) {
      tell({ k: 'draw-move', series: this.open, x: last.x, y: last.y });
      this.points = drawing.points.length;
      this.last = last;
    }
    if (underWay.made) {
      // The gesture is over and left its drawing on the map: the process is told done once, and
      // the same made state is never told again until another gesture begins.
      const done = this.open!;
      this.open = null;
      this.doneSerial = underWay.serial;
      this.serial = -1;
      this.points = 0;
      this.last = null;
      const at = last ?? { x: 0, y: 0 };
      tell({ k: 'draw-end', series: done, x: at.x, y: at.y });
    }
  }

  /** Says the drawing under way as it stands now, for a reader that lost events. */
  restate(underWay: { readonly serial: number; readonly drawings: ReadonlyArray<LiveDrawing>; readonly made: boolean } | null, tell: (ev: LocalToolEvent) => void): void {
    const drawing = underWay !== null && this.open !== null && underWay.serial === this.serial && underWay.drawings.length === 1 ? underWay.drawings[0]! : null;
    if (drawing === null) return;
    tell({ k: 'draw-start', series: this.open!, type: drawing.type as 'pen', look: { color: drawing.color, width: drawing.width, ...(drawing.opacity !== 1 && { opacity: drawing.opacity }) }, x: drawing.points[0]!.x, y: drawing.points[0]!.y });
    const last = drawing.points[drawing.points.length - 1] ?? null;
    if (drawing.points.length > 1 && last) tell({ k: 'draw-move', series: this.open!, x: last.x, y: last.y });
  }
}

// ---------------------------------------------------------------------------
// The receiving side: other people's events into this view's own tools.
// ---------------------------------------------------------------------------

/** What one sender has open and kept on one view. */
interface SenderMarks {
  /** The series under way, by number: its kind, its points so far, and what its drawing looks like. */
  readonly open: Map<number, { kind: 'measure' | 'drag' | 'draw'; shape: string; points: Point[]; cells: number; snaps: boolean; draw?: { type: LiveDrawing['type']; look: WireDrawLook } }>;
  /** The stroke under way, for drawings. */
  stroke: LiveStroke | null;
  /** The drag ruler, for drags. */
  ruler: DragRulerView | null;
  /** The kept measurements, by series number. */
  readonly kept: Map<number, KeptMeasure>;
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
  private readonly layer: MeasureLayer;
  private readonly drawingsLayer: Container;
  private readonly senders = new Map<string, SenderMarks>();
  private readonly stops: Array<() => void> = [];

  constructor(private readonly view: TrackedMapView, gm: boolean) {
    const viewport = viewportOf(view.renderer as unknown);
    if (viewport === null) throw new Error('no viewport');
    // The bodies of measured areas lie in the map itself, under its tokens and its lighting.
    this.layer = new MeasureLayer(viewport, () => this.look(), noDrawings(), gm ? {} : { gmOutlines: false as const });
    this.drawingsLayer = new Container({ label: 'foreign-drawings', eventMode: 'none', interactiveChildren: false });
    viewport.addChild(this.drawingsLayer);
    const store = view.atlasStore;
    // A token or a wall moved, or another level shown: the auras among the kept measurements follow, and the areas are cut again.
    this.stops.push(store.subscribe((state, previous) => {
      if (state.objects.tokens !== previous.objects.tokens || state.viewedLevel !== previous.viewedLevel || state.levels !== previous.levels) this.layer.aurasMoved();
      if (state.objects.walls !== previous.objects.walls || state.mapPath !== previous.mapPath) this.layer.wallsChanged();
    }));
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

  apply(sender: string, color: string | undefined, ev: ToolEvent): void {
    const senderMarks = this.senders.get(sender) ?? this.begin(sender);
    if (ev.k === 'clear') {
      this.drop(sender);
      return;
    }
    if (ev.k === 'measure-remove') {
      senderMarks.kept.delete(ev.series);
      this.layer.setKept(this.keptList());
      return;
    }
    if (ev.k === 'measure-keep') {
      const told = ev.measure;
      const kept: KeptMeasure = {
        id: `${sender}:${ev.series}`, kind: 'measure', shape: told.shape, points: flatPoints(told.pts),
        ...(told.width !== undefined && { width: told.width }),
        ...(told.free === true ? { walls: false as const } : {}),
        ...(told.color !== undefined ? { color: told.color } : color !== undefined ? { color } : {}),
        ...(told.effect !== undefined && { effect: told.effect }),
        ...(told.aura !== undefined && { follows: told.aura.token, aura: told.aura.reach }),
        by: sender,
      };
      senderMarks.kept.set(ev.series, kept);
      this.layer.setKept(this.keptList());
      return;
    }
    if (ev.k.endsWith('-start')) {
      // A new series abandons the sender's open one of the same kind (the ruler is let go where it stood).
      const kind = ev.k.split('-')[0] as 'measure' | 'drag' | 'draw';
      for (const [number, state] of [...senderMarks.open]) {
        if (state.kind === kind) this.close(sender, senderMarks, number);
      }
      senderMarks.open.set(ev.series, openStateOf(ev, [{ x: ev.x, y: ev.y }]));
    }
    const state = senderMarks.open.get(ev.series);
    if (state === undefined) return; // A series that never started here is dropped.
    if (ev.k === 'measure-move' || ev.k === 'drag-move' || ev.k === 'draw-move') {
      if (state.points.length === 1) state.points.push({ x: ev.x, y: ev.y });
      else state.points[state.points.length - 1] = { x: ev.x, y: ev.y };
    } else if (ev.k === 'measure-waypoint' || ev.k === 'drag-waypoint') {
      // The corner joins before the moving end, which goes on moving.
      const moving = state.points.length > 1 ? state.points.pop()! : null;
      state.points.push({ x: ev.x, y: ev.y });
      if (moving) state.points.push(moving);
    } else if (ev.k === 'measure-end' || ev.k === 'drag-end' || ev.k === 'draw-end') {
      if (state.points.length === 1) state.points.push({ x: ev.x, y: ev.y });
      else state.points[state.points.length - 1] = { x: ev.x, y: ev.y };
    }
    this.show(sender, senderMarks, ev.series, color);
    if (ev.k === 'measure-end' || ev.k === 'drag-end' || ev.k === 'draw-end') {
      this.close(sender, senderMarks, ev.series);
      senderMarks.open.delete(ev.series);
    }
  }

  /** Draws the series as it stands now, with this view's own components. */
  private show(sender: string, senderMarks: SenderMarks, series: number, color: string | undefined): void {
    const state = senderMarks.open.get(series);
    if (state === undefined) return;
    if (state.kind === 'measure') {
      this.layer.drawRemoteLive(`${sender}:${series}`, { shape: state.shape as 'ruler', points: state.points }, color ?? null);
      return;
    }
    if (state.kind === 'draw') {
      const told = state.draw!;
      const stroke = senderMarks.stroke ?? (senderMarks.stroke = new LiveStroke());
      const drawing: LiveDrawing = {
        type: told.type, points: state.points, color: told.look.color, width: told.look.width,
        opacity: told.look.opacity ?? 1, ...('fill' in told.look && told.look.fill ? { fill: told.look.fill } : {}),
      } as LiveDrawing;
      stroke.show(this.drawingsLayer, drawing, this.look().zoom);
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
    if (state?.kind === 'measure') this.layer.drawRemoteLive(`${sender}:${series}`, null, null);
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
    senderMarks.kept.clear();
    this.layer.setKept(this.keptList());
    this.senders.delete(sender);
  }

  private begin(sender: string): SenderMarks {
    const marks: SenderMarks = { open: new Map(), stroke: null, ruler: null, kept: new Map() };
    this.senders.set(sender, marks);
    return marks;
  }

  private keptList(): KeptMeasure[] {
    return [...this.senders.values()].flatMap((senderMarks) => [...senderMarks.kept.values()]);
  }

  private newRuler(): DragRulerView {
    const viewport = viewportOf(this.view.renderer as unknown) as Container;
    const tokenLayer = viewport.children.find((child) => child.label === 'tokenContainer') as Container | undefined;
    return new DragRulerView(viewport as never, tokenLayer ?? viewport);
  }

  destroy(): void {
    for (const stop of this.stops.splice(0)) stop();
    for (const sender of [...this.senders.keys()]) this.drop(sender);
    this.layer.destroy();
    this.drawingsLayer.destroy();
  }
}

function openStateOf(ev: ToolEvent, points: Point[]): { kind: 'measure' | 'drag' | 'draw'; shape: string; points: Point[]; cells: number; snaps: boolean; draw?: { type: LiveDrawing['type']; look: WireDrawLook } } {
  if (ev.k === 'measure-start') return { kind: 'measure', shape: ev.shape, points, cells: 1, snaps: true };
  if (ev.k === 'drag-start') return { kind: 'drag', shape: 'ruler', points, cells: ev.cells, snaps: ev.snaps };
  if (ev.k === 'draw-start') return { kind: 'draw', shape: 'ruler', points, cells: 1, snaps: true, draw: { type: ev.type, look: ev.look } };
  throw new Error(`not a start: ${ev.k}`);
}

function flatPoints(pts: readonly number[]): Point[] {
  return Array.from({ length: pts.length / 2 }, (_, index) => ({ x: pts[2 * index]!, y: pts[2 * index + 1]! }));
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
  const marks: ViewMarks = {
    foreign: new ForeignMarks(view, gm),
    measureSeries: new MeasureSeries(),
    dragSeries: new DragSeries(),
    drawSeries: new DrawSeries(),
    tells: new Set(),
    dragTimer: null,
    lastDrag: '',
  };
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
      // Measurements: the renderer's own records, as they change.
      const measure = measureRendererOf(view.renderer as unknown);
      if (measure !== null) {
        stops.push(measure.measurements.subscribe((next: unknown) => {
          const told = next as { live: { readonly hidden?: true } | null; kept: readonly KeptMeasure[] };
          const live = told.live !== null && told.live.hidden !== true ? told.live as { readonly shape: string; readonly points: readonly Point[] } : null;
          guarded('A measures listener failed', () => marks.measureSeries.derive(live, told.kept, listener));
        }));
      }
      // Drawings: the Draw tool's own under-way.
      const annotations = partOf(view.renderer as unknown, 'getAnnotationsRenderer');
      const underWay = typeof annotations === 'object' && annotations !== null ? (annotations as Record<string, unknown>).underWay : undefined;
      if (typeof underWay === 'object' && underWay !== null && isFunction((underWay as Record<string, unknown>).subscribe)) {
        stops.push((underWay as UnderWaySource).subscribe(() => guarded('A drawing listener failed', () => marks.drawSeries.derive(underWayOf(view.renderer as unknown), listener))));
      }
      // The drag ruler: read where it is drawn, on a steady beat; a change is an event, and so is its end.
      const poll = (): void => {
        const drag = dragOf(view, view.renderer as unknown);
        const key = JSON.stringify(drag);
        if (key === marks.lastDrag) return;
        marks.lastDrag = key;
        guarded('A drag listener failed', () => marks.dragSeries.derive(drag, listener));
      };
      poll();
      if (marks.dragTimer === null) marks.dragTimer = setInterval(poll, DRAG_POLL_MS);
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
    apply: (viewId, sender, color, ev): void => withView(viewId, (_view, marks) => {
      guarded('A tool event could not be applied', () => marks.foreign.apply(sender, color, ev));
    }),
    /** The scene the view shows is another: every open series of the old one is let go; what was kept stays. */
    interrupt: (viewId): void => withView(viewId, (_view, marks) => {
      guarded('The open series could not be let go', () => marks.foreign.interrupt());
    }),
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
