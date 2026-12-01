import io

p = r'src/api/measures.ts'
s = io.open(p, encoding='utf-8').read()

# --- the persisted mine store (survives hot reloads and rejoins; the relay's (player,series) -> entity mapping stays reachable) ---
old_series_head = """/** One sender's watch over measurements: where its series stands, and what was told last. */
export class MeasureSeries {
  private seriesSeq = 0;
  private open: number | null = null;
  private points: readonly Point[] = [];
  /** Which series each kept measurement of this view belongs to, by its id. */
  private readonly keptSeries = new Map<string, number>();
  private keptIds = new Set<string>();
  /** What was last told of each kept measurement, so an edited one is told again. */
  private readonly toldWire = new Map<string, WireMeasure>();"""
assert old_series_head in s, 'MeasureSeries head not found'
new_series_head = """/** The keeps this vault's players told without a local write, persisted: the series numbers must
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

/** One sender's watch over measurements: where its series stands, and what was told last. */
export class MeasureSeries {
  private seriesSeq = 0;
  private open: number | null = null;
  private points: readonly Point[] = [];
  /** Which series each kept measurement of this view belongs to, by its id. */
  private readonly keptSeries = new Map<string, number>();
  private keptIds = new Set<string>();
  /** What was last told of each kept measurement, so an edited one is told again. */
  private readonly toldWire = new Map<string, WireMeasure>();"""
s = s.replace(old_series_head, new_series_head)

# --- tellKeep / mySeriesFor / tellRemove: use the persisted store ---
old_keep = """  /** The keeps this view told without a local write, by series: what this sender may later remove. */
  private readonly mine = new Map<number, WireMeasure>();

  /** The keep the tool asked for without a local write (a remote view's keep is the GM's entity to make): told as its own event, and remembered as this sender's. */
  tellKeep(measure: WireMeasure, tell: (ev: LocalToolEvent) => void): void {
    const series = ++this.seriesSeq;
    this.mine.set(series, measure);
    tell({ tool: 'measure', action: 'keep', series, measure });
  }

  /** The series of this sender's keep that told exactly `shape` through `points` (a kept measure as it came back), for the delete UI. */
  mySeriesFor(shape: string, points: readonly Point[]): number | null {
    for (const [series, wire] of this.mine) {
      if (wire.shape !== shape || wire.pts.length !== points.length * 2) continue;
      const same = points.every((point, index) => wire.pts[2 * index] === point.x && wire.pts[2 * index + 1] === point.y);
      if (same) return series;
    }
    return null;
  }

  /** Tells this sender's kept measurement removed, and forgets it. */
  tellRemove(series: number, tell: (ev: LocalToolEvent) => void): void {
    if (!this.mine.has(series)) return;
    this.mine.delete(series);
    tell({ tool: 'measure', action: 'remove', series });
  }"""
assert old_keep in s, 'tellKeep block not found'
new_keep = """  /** The keep the tool asked for without a local write (a remote view's keep is the GM's entity to make): told as its own event, and remembered (persisted) as this sender's. */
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
  }"""
s = s.replace(old_keep, new_keep)

# --- DrawSeries.tellDrawing: share the persisted sequence, so its keep series never collide with the measure keeps' ---
old_draw = """  /** The fixed drawing the tool wrote without a local entity (a remote view): told as its own event. */
  tellDrawing(drawing: WireDrawing, tell: (ev: LocalToolEvent) => void): void {
    tell({ tool: 'draw', action: 'keep', series: ++this.seriesSeq, drawing });
  }"""
assert old_draw in s, 'tellDrawing not found'
new_draw = """  /** The fixed drawing the tool wrote without a local entity (a remote view): told as its own event, on the shared persisted sequence. */
  tellDrawing(drawing: WireDrawing, tell: (ev: LocalToolEvent) => void): void {
    tell({ tool: 'draw', action: 'keep', series: ++mine.seq, drawing });
    saveMine(mine);
  }"""
s = s.replace(old_draw, new_draw)

io.open(p, 'w', encoding='utf-8', newline='').write(s)
print('mine persistence applied')
