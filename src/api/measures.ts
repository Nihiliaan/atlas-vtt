/**
 * The `measures` namespace: the online mode's own marks architecture (`app/online/marks`) drawn
 * over a view's map — one `MarkOverlay` per view, made with the first marks to show, torn down
 * when the view closes — and the view's own measurements and drag ruler handed on in the wire's
 * words (`app/online/protocol/marks.ts` is the reference those words come from). The renderer's
 * parts are read by their shape, as the online mode reads them (`atlasLighting.ts`): a build
 * without a part measures nothing rather than failing.
 */
import type { DisposerSet } from './disposers';
import type { TrackedMapView, ViewTracker } from './viewTracker';
import type { Disposer, ViewId } from './types/common';
import type { MeasuresApi, SenderMeasures, WireDrag, WireMeasures } from './types/measures';
import { MARKS_INTERVAL_MS } from '../app/online/protocol/marks';
import { MarkOverlay, type OverlayHost } from '../app/online/marks/MarkOverlay';
import { measureInFull, type ToldMeasure } from '../app/online/marks/measureWords';
import type { MeasureRules, RemoteMeasure } from '../app/online/marks/remoteMeasurePorts';
import type { RemoteDrag } from '../app/online/marks/RemoteDrags';
import type { Measurements } from '../app/pixi/measure/measurements';
import type { KeptMeasure } from '../app/measure/measureTypes';
import type { AreaMap } from '../app/measure/areaOnMap';
import type { GridGeometry } from '../app/grid/gridDistance';
import type { MeasurementSettings } from '../app/grid/measurementFormat';
import { resolveMeasurementSettings } from '../app/grid/measurementFormat';
import { difficultCells } from '../app/mapFeatures/featureIndex';
import { mapFeatureList } from '../app/mapFeatures/mapFeatures';
import { levelObjects } from '../app/levels/levelObjects';
import { mapTokens } from '../app/tokens/offMap';
import { placeUnderTokens } from '../app/pixi/measure/MeasureLayer';
import type { Container } from 'pixi.js';

/** The viewport the marks overlay follows, as `pixi-viewport`'s own is read. */
interface MarksViewport {
  readonly x: number;
  readonly y: number;
  readonly scale: { readonly x: number; readonly y: number };
  readonly destroyed?: boolean;
  on(event: 'moved' | 'zoomed', listener: () => void): unknown;
  off(event: 'moved' | 'zoomed', listener: () => void): unknown;
}

/** The renderer's measuring parts, as the facade reads them; null where the build has none. */
interface RendererMeasures {
  readonly measurements: {
    get(): Measurements;
    subscribe(listener: (next: Measurements, previous: Measurements) => void): () => void;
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

function canvasOf(renderer: unknown): HTMLCanvasElement | null {
  const get = partOf(renderer, 'getCanvasElement');
  if (!isFunction(get)) return null;
  return (get.call(renderer) as HTMLCanvasElement | null) ?? null;
}

function viewportOf(renderer: unknown): MarksViewport | null {
  const get = partOf(renderer, 'getViewportInstance');
  if (!isFunction(get)) return null;
  return (get.call(renderer) as MarksViewport | null | undefined) ?? null;
}

function dragRulerOf(renderer: unknown): { readonly tokenId: string; readonly points: ReadonlyArray<{ x: number; y: number }> } | null {
  const tokens = partOf(renderer, 'getTokenRenderer');
  if (typeof tokens !== 'object' || tokens === null || !isFunction((tokens as Record<string, unknown>).dragRulerPath)) return null;
  const path = (tokens as { dragRulerPath: () => unknown }).dragRulerPath();
  if (typeof path !== 'object' || path === null) return null;
  const { tokenId, points } = path as { tokenId?: unknown; points?: unknown };
  if (typeof tokenId !== 'string' || !Array.isArray(points) || points.length < 2) return null;
  return { tokenId, points: points as ReadonlyArray<{ x: number; y: number }> };
}

/** A view's own measurements in the wire's words: the live one the GM keeps to themselves is left out. */
export function wireMeasuresOf({ live, kept }: Measurements): WireMeasures {
  const keptTold = (m: KeptMeasure): ToldMeasure => ({
    shape: m.shape,
    points: m.points,
    ...(m.width !== undefined && { width: m.width }),
    ...(m.walls === false && { walls: false as const }),
    ...(m.color !== undefined && { color: m.color }),
    ...(m.effect !== undefined && { effect: m.effect }),
    ...(m.follows !== undefined && m.aura !== undefined && { aura: { token: m.follows, reach: m.aura } }),
  });
  return {
    live: live && live.hidden !== true ? measureInFull(live) ?? null : null,
    kept: kept.flatMap((m) => {
      if (m.hidden === true) return [];
      const full = measureInFull(keptTold(m));
      return full ? [full] : [];
    }),
  };
}

/** Colours a sender with no colour of its own, steadily by its name. */
const SENDER_COLOURS = ['#e5484d', '#30a46c', '#6e56cf', '#f76b15', '#0090ff', '#c9a227', '#d6409f', '#0ea5a4'] as const;

export function senderColor(who: string, color: string | undefined): string {
  if (color !== undefined && /^#[0-9a-f]{6}$/i.test(color)) return color;
  let hash = 0;
  for (const character of who) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return SENDER_COLOURS[hash % SENDER_COLOURS.length]!;
}

/** The drag under way on a view, as its drag ruler measures it: the token's size and snap with it. */
function dragOf(view: TrackedMapView, renderer: unknown): WireDrag | null {
  const ruler = dragRulerOf(renderer);
  if (ruler === null) return null;
  const state = view.atlasStore.getState();
  const token = mapTokens(levelObjects(state))[ruler.tokenId];
  if (token === undefined) return null;
  return { key: ruler.tokenId, path: ruler.points.map(({ x, y }) => ({ x, y })), cells: token.size || 1, snaps: state.grid?.snapToGrid ?? true };
}

/** One view's marks: its overlay, and the drag listeners its beat tells. */
interface ViewMarks {
  readonly overlay: MarkOverlay;
  readonly host: () => OverlayHost | null;
  readonly drags: Set<(drag: WireDrag | null) => void>;
  dragTimer: ReturnType<typeof setInterval> | null;
  lastDrag: string;
}

/** One overlay per tracked view, made with the first marks or tap to ask for it. */
const viewMarks = new Map<string, ViewMarks>();

function marksOf(tracker: ViewTracker, view: TrackedMapView, disposers: DisposerSet): ViewMarks {
  const known = viewMarks.get(view.viewId);
  if (known) return known;
  // The GM reads where an area is cut by walls; a players' page asks for none of that.
  const gm = view.atlasStore.getState().isPlayerView !== true;
  const rules = (): MeasureRules | null => {
    const renderer = view.renderer as unknown;
    const measure = measureRendererOf(renderer);
    const grid = gridOptionsOf(renderer);
    if (measure === null || grid === null) return null;
    const state = view.atlasStore.getState();
    const settings = measure.measurementSettingsProvider?.() ?? resolveMeasurementSettings(undefined, state.grid);
    const difficult = difficultCells(mapFeatureList(levelObjects(state).mapFeatures));
    const areas = measure.areaMap();
    return { grid, measurement: settings, difficult, ...(areas !== null ? { areas } : {}) };
  };
  const overlay = new MarkOverlay(rules, { gmOutlines: gm });
  const marks: ViewMarks = {
    overlay,
    host: (): OverlayHost | null => {
      const renderer = view.renderer as unknown;
      const canvas = canvasOf(renderer);
      const viewport = viewportOf(renderer);
      if (canvas === null || viewport === null) return null;
      // The bodies of measured areas lie in the map itself, under its tokens and its lighting.
      return { canvas, viewport, layBodies: (layer) => placeUnderTokens(viewport as unknown as Container, layer) };
    },
    drags: new Set(),
    dragTimer: null,
    lastDrag: '',
  };
  viewMarks.set(view.viewId, marks);
  disposers.add(tracker.onClose(view.viewId, () => {
    const entry = viewMarks.get(view.viewId);
    viewMarks.delete(view.viewId);
    if (!entry) return;
    if (entry.dragTimer !== null) clearInterval(entry.dragTimer);
    entry.overlay.dispose();
  }));
  return marks;
}

/** The view and its marks, or nothing for a viewId that names no open map view. */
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

export function measuresApi(tracker: ViewTracker, disposers: DisposerSet): MeasuresApi {
  const withView = (viewId: ViewId, run: (view: TrackedMapView, marks: ViewMarks) => void): void => {
    const found = marksOnView(tracker, viewId, disposers);
    if (found) run(found.view, found.marks);
  };
  const api: MeasuresApi = {
    onLocal: (viewId, listener): Disposer => {
      const found = marksOnView(tracker, viewId, disposers);
      if (!found) return disposers.add(() => undefined);
      const measure = measureRendererOf(found.view.renderer as unknown);
      if (measure === null) return disposers.add(() => undefined);
      return disposers.add(measure.measurements.subscribe((next) => guarded('A measures listener failed', () => listener(wireMeasuresOf(next)))));
    },
    show: (viewId, measures): void => withView(viewId, (_view, marks) => {
      const host = marks.host();
      if (host === null) return;
      const told: RemoteMeasure[] = measures.map(({ who, color, span, live, kept }) => ({
        who, color: senderColor(who, color), live: null, kept: [], full: { live: live ?? null, kept: kept ?? [] },
        ...(span !== undefined && { span }),
      }));
      marks.overlay.show({ lasers: [], measures: told }, host);
    }),
    onLocalDrag: (viewId, listener): Disposer => {
      const found = marksOnView(tracker, viewId, disposers);
      if (!found) return disposers.add(() => undefined);
      const { view, marks } = found;
      marks.drags.add(listener);
      // The drag ruler is read where it is drawn, on the senders' beat: a change is told, and once
      // no drag is under way, so is that. Nothing is asked while nobody listens.
      if (marks.dragTimer === null) {
        marks.dragTimer = setInterval(() => {
          const drag = dragOf(view, view.renderer as unknown);
          const key = JSON.stringify(drag);
          if (key === marks.lastDrag) return;
          marks.lastDrag = key;
          for (const tell of marks.drags) guarded('A drag ruler listener failed', () => tell(drag));
        }, MARKS_INTERVAL_MS);
      }
      return disposers.add(() => {
        marks.drags.delete(listener);
        if (marks.drags.size === 0 && marks.dragTimer !== null) {
          clearInterval(marks.dragTimer);
          marks.dragTimer = null;
          marks.lastDrag = '';
        }
      });
    },
    showDrags: (viewId, drags): void => withView(viewId, (_view, marks) => {
      const host = marks.host();
      if (host === null) return;
      const drawn: RemoteDrag[] = drags.map(({ key, path, cells, snaps }) => ({ key, path: [...path], cells, snaps }));
      marks.overlay.show({ lasers: [], measures: [], drags: drawn }, host);
    }),
  };
  return Object.freeze(api);
}
