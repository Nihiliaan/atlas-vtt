import io

p = r'src/api/measures.ts'
s = io.open(p, encoding='utf-8').read()

# --- ForeignMarks: lazy layer construction (a remote view joins before its scene arrives) ---
old_ctor = """/** One view's foreign marks: its own extra measure layer beside the local one, and per sender's parts. */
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
    // Guarded: on a view still being fed (no grid yet) the look is not knowable — the throw must
    // die here, never reach the store's setter, whose caller is the scene feed itself.
    this.stops.push(store.subscribe((state, previous) => {
      try {
        if (state.objects.tokens !== previous.objects.tokens || state.viewedLevel !== previous.viewedLevel || state.levels !== previous.levels) this.layer.aurasMoved();
        if (state.objects.walls !== previous.objects.walls || state.mapPath !== previous.mapPath) this.layer.wallsChanged();
      } catch {
        // The scene is not measurable yet (a feed under way, a view being restored): the next
        // change after the grid arrives redraws everything anyway.
      }
    }));
  }"""
assert old_ctor in s, 'ForeignMarks ctor not found'
new_ctor = """/** One view's foreign marks: its own extra measure layer beside the local one, and per sender's parts. */
class ForeignMarks {
  /** The layers, built the first time the view has a viewport — a remote view joins before its scene arrives. */
  private layer: MeasureLayer | null = null;
  private drawingsLayer: Container | null = null;
  private readonly senders = new Map<string, SenderMarks>();
  private readonly stops: Array<() => void> = [];

  constructor(private readonly view: TrackedMapView, private readonly gm: boolean) {}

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
  }"""
s = s.replace(old_ctor, new_ctor)

# apply(): ensure first
old_apply_head = """  /** One tool call in: by tool family first, then by what happens. */
  apply(sender: string, color: string | undefined, ev: ToolEvent): void {
    console.info('[e2e] foreign.apply', sender, 'tool' in ev ? ev.tool : '(all)', ev.action, 'series', 'series' in ev ? ev.series : null);"""
assert old_apply_head in s, 'apply head not found'
new_apply_head = """  /** One tool call in: by tool family first, then by what happens. */
  apply(sender: string, color: string | undefined, ev: ToolEvent): void {
    console.info('[e2e] foreign.apply', sender, 'tool' in ev ? ev.tool : '(all)', ev.action, 'series', 'series' in ev ? ev.series : null);
    if (this.ensure() === null) return; // No viewport yet: the event is dropped, the next one after the map loads draws."""
s = s.replace(old_apply_head, new_apply_head)

# destroy(): layers may be null
old_destroy = """  destroy(): void {
    for (const stop of this.stops.splice(0)) stop();
    for (const sender of [...this.senders.keys()]) this.drop(sender);
    this.layer.destroy();
    this.drawingsLayer.destroy();
  }"""
assert old_destroy in s, 'destroy not found'
new_destroy = """  destroy(): void {
    for (const stop of this.stops.splice(0)) stop();
    for (const sender of [...this.senders.keys()]) this.drop(sender);
    this.layer?.destroy();
    this.drawingsLayer?.destroy();
  }"""
s = s.replace(old_destroy, new_destroy)

# marksOf: never throws into the API caller
old_marks = """function marksOf(tracker: ViewTracker, view: TrackedMapView, disposers: DisposerSet): ViewMarks {
  const known = viewMarks.get(view.viewId);
  if (known) return known;
  // The GM reads where an area is cut by walls; a players' page asks for none of that.
  const gm = view.atlasStore.getState().isPlayerView !== true;
  const marks: ViewMarks = {
    foreign: new ForeignMarks(view, gm),"""
assert old_marks in s, 'marksOf head not found'
new_marks = """function marksOf(tracker: ViewTracker, view: TrackedMapView, disposers: DisposerSet): ViewMarks {
  const known = viewMarks.get(view.viewId);
  if (known) return known;
  // The GM reads where an area is cut by walls; a players' page asks for none of that.
  const gm = view.atlasStore.getState().isPlayerView !== true;
  const marks: ViewMarks = {
    foreign: new ForeignMarks(view, gm), // The layers build lazily, when the viewport appears."""
s = s.replace(old_marks, new_marks)

io.open(p, 'w', encoding='utf-8', newline='').write(s)
print('lazy ForeignMarks applied')
