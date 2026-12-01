import io

p = r'src/api/measures.ts'
s = io.open(p, encoding='utf-8').read()

# --- import MeasureHandles ---
old_imp = "import { MeasureLayer } from '../app/pixi/measure/MeasureLayer';"
assert old_imp in s, 'MeasureLayer import not found'
new_imp = "import { MeasureLayer } from '../app/pixi/measure/MeasureLayer';\nimport { MeasureHandles } from '../app/pixi/measure/MeasureHandles';"
s = s.replace(old_imp, new_imp, 1)

# --- ForeignMarks: handles field + owns callback ---
old_head = """/** One view's foreign marks: its own extra measure layer beside the local one, and per sender's parts. */
class ForeignMarks {
  /** The layers, built the first time the view has a viewport — a remote view joins before its scene arrives. */
  private layer: MeasureLayer | null = null;
  private drawingsLayer: Container | null = null;
  private readonly senders = new Map<string, SenderMarks>();
  private readonly stops: Array<() => void> = [];

  constructor(private readonly view: TrackedMapView, private readonly gm: boolean) {}"""
assert old_head in s, 'ForeignMarks head not found'
new_head = """/** One view's foreign marks: its own extra measure layer beside the local one, and per sender's parts. */
class ForeignMarks {
  /** The layers, built the first time the view has a viewport — a remote view joins before its scene arrives. */
  private layer: MeasureLayer | null = null;
  private drawingsLayer: Container | null = null;
  /** The handle badges of this sender's own kept measurements (the players' delete affordance), built with the layers. */
  private handles: MeasureHandles | null = null;
  /** Whether a kept measurement is this view's sender's own (content-matched); set by the namespace host. */
  owns: ((measure: KeptMeasure) => boolean) | null = null;
  private readonly senders = new Map<string, SenderMarks>();
  private readonly stops: Array<() => void> = [];

  constructor(private readonly view: TrackedMapView, private readonly gm: boolean) {}"""
s = s.replace(old_head, new_head)

# --- ensure(): build the handles after the layer, wire zoom + token moves ---
old_ensure_tail = """    this.layer = layer;
    this.drawingsLayer = drawings;
    return layer;
  }"""
assert old_ensure_tail in s, 'ensure tail not found'
new_ensure_tail = """    // The handle badges of the sender's own kept measurements, drawn as the GM's are (the same
    // component, the same look): the players' delete affordance, visible on the map.
    const handles = new MeasureHandles(viewport, () => viewportOf(this.view.renderer as unknown)?.scale.x ?? 1);
    const onZoom = (): void => handles.redraw();
    (viewport as unknown as { on(event: string, listener: () => void): unknown }).on('zoomed', onZoom);
    this.stops.push(() => (viewport as unknown as { off(event: string, listener: () => void): void }).off('zoomed', onZoom));
    this.handles = handles;
    this.layer = layer;
    this.drawingsLayer = drawings;
    return layer;
  }

  /** Gives the handle badges the kept measurements this view's sender owns, in order. */
  private refreshHandles(): void {
    if (this.handles === null || this.owns === null) return;
    this.handles.setKept(this.keptList().filter((measure) => this.owns!(measure)));
  }"""
s = s.replace(old_ensure_tail, new_ensure_tail)

# --- store subscription: tokens moved -> handles follow (inside the guarded try) ---
old_sub = """      try {
        if (state.objects.tokens !== previous.objects.tokens || state.viewedLevel !== previous.viewedLevel || state.levels !== previous.levels) layer.aurasMoved();
        if (state.objects.walls !== previous.objects.walls || state.mapPath !== previous.mapPath) layer.wallsChanged();
      } catch {"""
assert old_sub in s, 'subscription body not found'
new_sub = """      try {
        if (state.objects.tokens !== previous.objects.tokens || state.viewedLevel !== previous.viewedLevel || state.levels !== previous.levels) { layer.aurasMoved(); this.handles?.moved(); }
        if (state.objects.walls !== previous.objects.walls || state.mapPath !== previous.mapPath) layer.wallsChanged();
      } catch {"""
s = s.replace(old_sub, new_sub)

# --- keep branch: refresh handles after setKept ---
old_keep = """        senderMarks.kept.set(ev.series, kept);
        this.ensure()?.setKept(this.keptList());
        return;"""
assert old_keep in s, 'keep setKept not found'
new_keep = """        senderMarks.kept.set(ev.series, kept);
        this.ensure()?.setKept(this.keptList());
        this.refreshHandles();
        return;"""
s = s.replace(old_keep, new_keep)

# --- remove branch ---
old_remove = """        if (senderMarks) {
          senderMarks.kept.delete(ev.series);
          this.ensure()?.setKept(this.keptList());
        }
        return;"""
assert old_remove in s, 'remove setKept not found'
new_remove = """        if (senderMarks) {
          senderMarks.kept.delete(ev.series);
          this.ensure()?.setKept(this.keptList());
          this.refreshHandles();
        }
        return;"""
s = s.replace(old_remove, new_remove)

# --- drop(): refresh handles ---
old_drop = """    senderMarks.kept.clear();
    this.ensure()?.setKept(this.keptList());
    this.senders.delete(sender);"""
assert old_drop in s, 'drop setKept not found'
new_drop = """    senderMarks.kept.clear();
    this.ensure()?.setKept(this.keptList());
    this.refreshHandles();
    this.senders.delete(sender);"""
s = s.replace(old_drop, new_drop)

# --- destroy(): handles ---
old_destroy = """    this.layer?.destroy();
    this.drawingsLayer?.destroy();
  }"""
assert old_destroy in s, 'destroy not found'
new_destroy = """    this.handles?.destroy();
    this.layer?.destroy();
    this.drawingsLayer?.destroy();
  }"""
s = s.replace(old_destroy, new_destroy)

# --- marksOf: wire the ownership matcher ---
old_marks_set = """  viewMarks.set(view.viewId, marks);"""
assert old_marks_set in s, 'viewMarks.set not found'
new_marks_set = """  // The handle badges answer "whose measurement is this" by content: the keeps this view told.
  marks.foreign.owns = (measure) => marks.measureSeries.mySeriesFor(measure.shape, measure.points) !== null;
  viewMarks.set(view.viewId, marks);"""
s = s.replace(old_marks_set, new_marks_set)

# --- the delete menu: hit the badge first, then the polyline ---
old_hit = """          const hit = marks.foreign.keptAt({ x: at.x, y: at.y }, 12 / zoom);
          if (hit === null) return;
          const series = marks.measureSeries.mySeriesFor(hit.measure.shape, hit.measure.points);
          if (series === null) return; // Somebody else's: not ours to remove."""
assert old_hit in s, 'hit block not found'
new_hit = """          // The badge of one's own kept measurement, then the drawn line: either opens the removal.
          const badge = marks.foreign.badgeAt({ x: at.x, y: at.y });
          const hit = badge ?? marks.foreign.keptAt({ x: at.x, y: at.y }, 12 / zoom);
          if (hit === null) return;
          const series = marks.measureSeries.mySeriesFor(hit.measure.shape, hit.measure.points);
          if (series === null) return; // Somebody else's: not ours to remove."""
s = s.replace(old_hit, new_hit)

# --- ForeignMarks.badgeAt ---
old_keptat = """  /** The kept measurement nearest `at` (world pixels) within `reach`, with its key; null for none. */
  keptAt(at: Point, reach: number): { readonly key: string; readonly measure: KeptMeasure } | null {"""
assert old_keptat in s, 'keptAt not found'
new_keptat = """  /** The own kept measurement whose handle badge takes `at` (world pixels); null for none. */
  badgeAt(at: Point): { readonly key: string; readonly measure: KeptMeasure } | null {
    const ref = this.handles?.hitTest(at) ?? null;
    if (ref === null) return null;
    const measure = this.keptList().find((candidate) => candidate.id === ref.id);
    return measure ? { key: ref.id, measure } : null;
  }

  /** The kept measurement nearest `at` (world pixels) within `reach`, with its key; null for none. */
  keptAt(at: Point, reach: number): { readonly key: string; readonly measure: KeptMeasure } | null {"""
s = s.replace(old_keptat, new_keptat)

io.open(p, 'w', encoding='utf-8', newline='').write(s)
print('own-handles patch applied')
