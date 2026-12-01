import io

p = r'src/api/measures.ts'
s = io.open(p, encoding='utf-8').read()

# --- 1. MeasureSeries: register my keeps for later removal, and tell their removal ---
old_keep = """  /** The keep the tool asked for without a local write (a remote view's keep is the GM's entity to make): told as its own event. */
  tellKeep(measure: WireMeasure, tell: (ev: LocalToolEvent) => void): void {
    tell({ tool: 'measure', action: 'keep', series: ++this.seriesSeq, measure });
  }"""
assert old_keep in s, 'tellKeep not found'
new_keep = """  /** The keeps this view told without a local write, by series: what this sender may later remove. */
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
s = s.replace(old_keep, new_keep)

# --- 2. ForeignMarks keep branch: keep the true maker (the plan's by-ownership), not the broadcaster ---
old_by = """          ...(told.aura !== undefined && { follows: told.aura.token, aura: told.aura.reach }),
          by: sender,
        };"""
assert old_by in s, 'keep by not found'
new_by = """          ...(told.aura !== undefined && { follows: told.aura.token, aura: told.aura.reach }),
          // The maker, not the broadcaster: the players' delete UI asks whose measure this is.
          by: told.by ?? sender,
        };"""
s = s.replace(old_by, new_by)

# --- 3. ForeignMarks: hit-test of the kept measures, for the players' delete menu ---
old_keptlist = """  private keptList(): KeptMeasure[] {
    return [...this.senders.values()].flatMap((senderMarks) => [...senderMarks.kept.values()]);
  }"""
assert old_keptlist in s, 'keptList not found'
new_keptlist = """  private keptList(): KeptMeasure[] {
    return [...this.senders.values()].flatMap((senderMarks) => [...senderMarks.kept.values()]);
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
  }"""
s = s.replace(old_keptlist, new_keptlist)

# --- 4. geometry helper ---
old_flat = """function flatPoints(pts: readonly number[]): Point[] {"""
assert old_flat in s, 'flatPoints anchor not found'
new_flat = """/** The distance from `at` to the measure's defining polyline (its segments), or to its single point; null for a measure with no points. */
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

function flatPoints(pts: readonly number[]): Point[] {"""
s = s.replace(old_flat, new_flat, 1)

io.open(p, 'w', encoding='utf-8', newline='').write(s)
print('part 1 applied: series registry, ownership, hit-test')
