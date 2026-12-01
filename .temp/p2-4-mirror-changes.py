import io

p = r'src/api/measures.ts'
s = io.open(p, encoding='utf-8').read()

def sub(old, new):
    global s
    assert old in s, 'sub anchor missing: ' + old[:70]
    s = s.replace(old, new, 1)

# ---- mirrorChanges helper (beside flatPoints) ----
sub("""function flatPoints(pts: readonly number[]): Point[] {
  return Array.from({ length: pts.length / 2 }, (_, index) => ({ x: pts[2 * index]!, y: pts[2 * index + 1]! }));
}""",
"""function flatPoints(pts: readonly number[]): Point[] {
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
}""")

# ---- MeasureChanges import ----
sub("import type { KeptMeasure } from '../app/measure/measureTypes';",
    "import type { KeptMeasure, MeasureChanges } from '../app/measure/measureTypes';")

# ---- SenderMarks: the kept map is gone (mirrors live in the store) ----
sub("""/** What one sender has open and kept on one view. */
interface SenderMarks {
  /** The series under way, by number: its kind, its points so far, and what its drawing looks like. */
  readonly open: Map<number, { kind: 'measure' | 'drag' | 'draw'; shape: string; points: Point[]; cells: number; snaps: boolean; draw?: { type: LiveDrawing['type']; look: WireDrawLook } }>;
  /** The stroke under way, for drawings. */
  stroke: LiveStroke | null;
  /** The drag ruler, for drags. */
  ruler: DragRulerView | null;
  /** The kept measurements, by series number. */
  readonly kept: Map<number, KeptMeasure>;
}""",
"""/** What one sender has open on one view: the process of a call, whose result mirrors elsewhere. */
interface SenderMarks {
  /** The series under way, by number: its kind, its points so far, and what its drawing looks like. */
  readonly open: Map<number, { kind: 'measure' | 'drag' | 'draw'; shape: string; points: Point[]; cells: number; snaps: boolean; draw?: { type: LiveDrawing['type']; look: WireDrawLook } }>;
  /** The stroke under way, for drawings. */
  stroke: LiveStroke | null;
  /** The drag ruler, for drags. */
  ruler: DragRulerView | null;
}""")

# ---- begin(): no kept ----
sub("""  private begin(sender: string): SenderMarks {
    const marks: SenderMarks = { open: new Map(), stroke: null, ruler: null, kept: new Map() };
    this.senders.set(sender, marks);
    return marks;
  }

  private keptList(): KeptMeasure[] {
    return [...this.senders.values()].flatMap((senderMarks) => [...senderMarks.kept.values()]);
  }

""",
"""  private begin(sender: string): SenderMarks {
    const marks: SenderMarks = { open: new Map(), stroke: null, ruler: null };
    this.senders.set(sender, marks);
    return marks;
  }

""")

# ---- drop(): no kept ----
sub("""  private drop(sender: string): void {
    const senderMarks = this.senders.get(sender);
    if (!senderMarks) return;
    for (const series of [...senderMarks.open.keys()]) this.close(sender, senderMarks, series);
    senderMarks.stroke?.clear();
    senderMarks.ruler?.clear();
    senderMarks.kept.clear();
    this.ensure()?.setKept(this.keptList());
    this.senders.delete(sender);
  }""",
"""  private drop(sender: string): void {
    const senderMarks = this.senders.get(sender);
    if (!senderMarks) return;
    for (const series of [...senderMarks.open.keys()]) this.close(sender, senderMarks, series);
    senderMarks.stroke?.clear();
    senderMarks.ruler?.clear();
    this.senders.delete(sender);
  }""")

io.open(p, 'w', encoding='utf-8', newline='').write(s)
print('mirrorChanges + SenderMarks cleanup done')
