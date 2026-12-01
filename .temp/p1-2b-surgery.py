import io

p = r'src/api/measures.ts'
s = io.open(p, encoding='utf-8').read()

def sub(old, new):
    global s
    assert old in s, 'sub anchor missing: ' + old[:70]
    s = s.replace(old, new, 1)

sub("""import { Menu } from 'obsidian';
import { Container } from 'pixi.js';
import { cssColorToHexNumber, getObsidianAccentColor } from '../app/pixi/utils/colorUtils';
import { MeasureLayer } from '../app/pixi/measure/MeasureLayer';
import { MeasureHandles } from '../app/pixi/measure/MeasureHandles';
""",
"""import { Container } from 'pixi.js';
import { cssColorToHexNumber, getObsidianAccentColor } from '../app/pixi/utils/colorUtils';
import { MeasureLayer } from '../app/pixi/measure/MeasureLayer';
import { markMirrorMeasure } from '../app/measure/mirrorMeasures';
import { createMeasuresActions } from '../app/stores/measuresSlice';
""")

sub("""/** The keeps this vault's players told without a local write, persisted: the series numbers must
 * survive a hot reload of Atlas (the relay maps (player, series) -> its entity, so a series that
 * reset would collide with an old one, and a registry that died would leave old keeps undeletable). */
const MINE_KEY = 'atlas-vtt-measures-mine';

interface MineStore {
  /** The last series number told for a keep or a drawing-keep, never reset. */
  seq: number;
  /** The keeps this sender may remove, by series. */
  keeps: Record<string, WireMeasure>;
}

function loadMine(): MineStore {
  try {
    const raw = localStorage.getItem(MINE_KEY);
    if (raw !== null) {
      const told = JSON.parse(raw) as MineStore;
      if (typeof told.seq === 'number' && typeof told.keeps === 'object' && told.keeps !== null) return told;
    }
  } catch {
    // A broken or missing record: start fresh.
  }
  return { seq: 0, keeps: {} };
}

function saveMine(store: MineStore): void {
  try {
    localStorage.setItem(MINE_KEY, JSON.stringify(store));
  } catch {
    // Persistence is best-effort: the keeps still work this session.
  }
}

const mine = loadMine();

""", "")

sub("""
  /** The keep the tool asked for without a local write (a remote view's keep is the GM's entity to make): told as its own event, and remembered (persisted) as this sender's. */
  tellKeep(measure: WireMeasure, tell: (ev: LocalToolEvent) => void): void {
    const series = ++mine.seq;
    mine.keeps[String(series)] = measure;
    saveMine(mine);
    tell({ tool: 'measure', action: 'keep', series, measure });
  }

  /** The series of this sender's keep that told exactly `shape` through `points` (a kept measure as it came back), for the delete UI. */
  mySeriesFor(shape: string, points: readonly Point[]): number | null {
    for (const [series, wire] of Object.entries(mine.keeps)) {
      if (wire.shape !== shape || wire.pts.length !== points.length * 2) continue;
      const same = points.every((point, index) => wire.pts[2 * index] === point.x && wire.pts[2 * index + 1] === point.y);
      if (same) return Number(series);
    }
    return null;
  }

  /** Tells this sender's kept measurement removed, and forgets it. */
  tellRemove(series: number, tell: (ev: LocalToolEvent) => void): void {
    if (mine.keeps[String(series)] === undefined) return;
    delete mine.keeps[String(series)];
    saveMine(mine);
    tell({ tool: 'measure', action: 'remove', series });
  }
""", "")

sub("""  /** The fixed drawing the tool wrote without a local entity (a remote view): told as its own event, on the shared persisted sequence. */
  tellDrawing(drawing: WireDrawing, tell: (ev: LocalToolEvent) => void): void {
    tell({ tool: 'draw', action: 'keep', series: ++mine.seq, drawing });
    saveMine(mine);
  }""",
"""  /** The fixed drawing the tool wrote without a local entity (a remote view): told as its own event. */
  tellDrawing(drawing: WireDrawing, tell: (ev: LocalToolEvent) => void): void {
    tell({ tool: 'draw', action: 'keep', series: ++this.seriesSeq, drawing });
  }""")

sub("""  /** The layers, built the first time the view has a viewport — a remote view joins before its scene arrives. */
  private layer: MeasureLayer | null = null;
  private drawingsLayer: Container | null = null;
  /** The handle badges of this sender's own kept measurements (the players' delete affordance), built with the layers. */
  private handles: MeasureHandles | null = null;
  /** Whether a kept measurement is this view's sender's own (content-matched); set by the namespace host. */
  owns: ((measure: KeptMeasure) => boolean) | null = null;
  private readonly senders""",
"""  /** The layers, built the first time the view has a viewport — a remote view joins before its scene arrives. */
  private layer: MeasureLayer | null = null;
  private drawingsLayer: Container | null = null;
  private readonly senders""")

sub("""    // The handle badges of the sender's own kept measurements, drawn as the GM's are (the same
    // component, the same look): the players' delete affordance, visible on the map.
    const handles = new MeasureHandles(viewport, () => viewportOf(this.view.renderer as unknown)?.scale.x ?? 1);
    const onZoom = (): void => handles.redraw();
    (viewport as unknown as { on(event: string, listener: () => void): unknown }).on('zoomed', onZoom);
    this.stops.push(() => (viewport as unknown as { off(event: string, listener: () => void): void }).off('zoomed', onZoom));
    this.handles = handles;
    this.layer = layer;
""",
"""    this.layer = layer;
""")

sub("""        if (state.objects.tokens !== previous.objects.tokens || state.viewedLevel !== previous.viewedLevel || state.levels !== previous.levels) { layer.aurasMoved(); this.handles?.moved(); }""",
"""        if (state.objects.tokens !== previous.objects.tokens || state.viewedLevel !== previous.viewedLevel || state.levels !== previous.levels) layer.aurasMoved();""")

sub("""  /** Gives the handle badges the kept measurements this view's sender owns, in order. */
  private refreshHandles(): void {
    if (this.handles === null || this.owns === null) return;
    this.handles.setKept(this.keptList().filter((measure) => this.owns!(measure)));
  }

""", "")

sub("""      if (ev.action === 'keep') {
        const told = ev.measure;
        const senderMarks = this.senders.get(sender) ?? this.begin(sender);""",
"""      if (ev.action === 'keep') {
        const told = ev.measure;
        // v4: a mirror of one's own measures this client's store — the echo the GM's broadcast
        // sends back is already drawn by the local layer, and is skipped here.
        if (this.isLocalMirror(told)) return;
        const senderMarks = this.senders.get(sender) ?? this.begin(sender);""")

sub("""        senderMarks.kept.set(ev.series, kept);
        this.ensure()?.setKept(this.keptList());
        this.refreshHandles();
        return;""",
"""        senderMarks.kept.set(ev.series, kept);
        this.ensure()?.setKept(this.keptList());
        return;""")

sub("""        if (senderMarks) {
          senderMarks.kept.delete(ev.series);
          this.ensure()?.setKept(this.keptList());
          this.refreshHandles();
        }
        return;""",
"""        if (senderMarks) {
          senderMarks.kept.delete(ev.series);
          this.ensure()?.setKept(this.keptList());
        }
        return;""")

sub("""    senderMarks.kept.clear();
    this.ensure()?.setKept(this.keptList());
    this.refreshHandles();
    this.senders.delete(sender);""",
"""    senderMarks.kept.clear();
    this.ensure()?.setKept(this.keptList());
    this.senders.delete(sender);""")

sub("""  /** The own kept measurement whose handle badge takes `at` (world pixels); null for none. */
  badgeAt(at: Point): { readonly key: string; readonly measure: KeptMeasure } | null {
    const ref = this.handles?.hitTest(at) ?? null;
    if (ref === null) return null;
    const measure = this.keptList().find((candidate) => candidate.id === ref.id);
    return measure ? { key: ref.id, measure } : null;
  }

  /** The kept measurement nearest `at` (world pixels) within `reach`, with its key; null for none. */
  keptAt(at: Point, reach: number): { readonly key: string; readonly measure: KeptMeasure } | null {
    let best: { readonly key: string; readonly measure: KeptMeasure } | null = null;
    let bestDist = reach;
    for (const senderMarks of this.senders.values()) {
      for (const [series, measure] of senderMarks.kept) {
        const distance = distanceToMeasure(at, measure);
        if (distance !== null && distance < bestDist) {
          bestDist = distance;
          best = { key: `${series}`, measure };
        }
      }
    }
    return best;
  }

""",
"""  /** Whether `told` is the echo of a kept measurement this client already holds (its own mirror): the
   * shape and the exact points of any local one. Measures never ride the scene sync to a players'
   * view, so every local one there is this client's own. */
  private isLocalMirror(told: WireMeasure): boolean {
    const measures = this.view.atlasStore.getState().objects.measures;
    if (measures === undefined) return false;
    for (const measure of Object.values(measures)) {
      if (measure === undefined || measure.shape !== told.shape || measure.points.length * 2 !== told.pts.length) continue;
      const same = measure.points.every((point, index) => told.pts[2 * index] === point.x && told.pts[2 * index + 1] === point.y);
      if (same) return true;
    }
    return false;
  }

""")

sub("""/** The distance from `at` to the measure's defining polyline (its segments), or to its single point; null for a measure with no points. */
function distanceToMeasure(at: Point, measure: KeptMeasure): number | null {
  const points = measure.points;
  if (points.length === 0) return null;
  if (points.length === 1) return Math.hypot(at.x - points[0]!.x, at.y - points[0]!.y);
  let best = Infinity;
  for (let index = 0; index < points.length - 1; index += 1) {
    const a = points[index]!;
    const b = points[index + 1]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = dx * dx + dy * dy;
    const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((at.x - a.x) * dx + (at.y - a.y) * dy) / length));
    const distance = Math.hypot(at.x - (a.x + t * dx), at.y - (a.y + t * dy));
    if (distance < best) best = distance;
  }
  return best;
}

/** The view's map canvas, by its shape (`renderer.getCanvasElement`); null where the build has none. */
function canvasOf(renderer: unknown): HTMLCanvasElement | null {
  const get = partOf(renderer, 'getCanvasElement');
  if (!isFunction(get)) return null;
  return (get.call(renderer) as HTMLCanvasElement | null) ?? null;
}

""", "")

sub("""    this.handles?.destroy();
    this.layer?.destroy();""",
"""    this.layer?.destroy();""")

io.open(p, 'w', encoding='utf-8', newline='').write(s)
print('surgery part A done')
