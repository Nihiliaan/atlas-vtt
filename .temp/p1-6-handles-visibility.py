import io

# ---- MeasurePartsVisibility: the players-gm-layer exception ----
p = r'src/app/pixi/measurePartsVisibility.ts'
s = io.open(p, encoding='utf-8').read()

sub_old = """  /** `gmLayers` are the layers only the GM's view of the canvas shows: the handles of the kept measurements and the areas' unlit outlines. */
  constructor(private readonly live: LiveMeasureParts, private readonly view: () => MeasurePlayersView | null, private readonly gmLayers: readonly HideableLayer[]) {
    live.pin.visible = false;
  }"""
assert sub_old in s, 'constructor not found'
sub_new = """  /** `gmLayers` are the layers only the GM's view of the canvas shows: the handles of the kept measurements and the areas' unlit outlines. `playersGmLayer` (v4) names the ones a players'
   * view may show after all — the handles of the mirrors its player keeps, which are theirs to edit. */
  constructor(private readonly live: LiveMeasureParts, private readonly view: () => MeasurePlayersView | null, private readonly gmLayers: readonly HideableLayer[], private readonly playersGmLayer: ((layer: HideableLayer) => boolean) | null = null) {
    live.pin.visible = false;
  }"""
s = s.replace(sub_old, sub_new)

old_show = """  /** The GM's own layers show on the GM's view of the canvas alone (`seen` is null there). */
  private showGmLayers({ seen }: Viewer): void {
    const shown = seen === null;
    for (const layer of this.gmLayers) {
      if (layer.visible !== shown) layer.visible = shown;
    }
  }"""
assert old_show in s, 'showGmLayers not found'
new_show = """  /** The GM's own layers show on the GM's view of the canvas alone (`seen` is null there) — except
   * the ones `playersGmLayer` names (v4: the handles of a players' own mirrors), which show always. */
  private showGmLayers({ seen }: Viewer): void {
    for (const layer of this.gmLayers) {
      const shown = seen === null || this.playersGmLayer?.(layer) === true;
      if (layer.visible !== shown) layer.visible = shown;
    }
  }"""
s = s.replace(old_show, new_show)

old_pv = """  /** Every part as a players' frame shows it, by what they see (`seen`). */
  playerViewLayers(seen: TokenSeen): LayerVisibility[] {
    const layers = this.layers({ seen });
    if (this.live.pin.visible) layers.push({ layer: this.live.pin, visible: false });
    return [...layers, ...this.gmLayers.map((layer) => ({ layer, visible: false }))];
  }"""
assert old_pv in s, 'playerViewLayers not found'
new_pv = """  /** Every part as a players' frame shows it, by what they see (`seen`): the GM's layers stay out
   * of a picture — even the ones a players' view shows live (handles are UI, not scene). */
  playerViewLayers(seen: TokenSeen): LayerVisibility[] {
    const layers = this.layers({ seen });
    if (this.live.pin.visible) layers.push({ layer: this.live.pin, visible: false });
    return [...layers, ...this.gmLayers.map((layer) => ({ layer, visible: false }))];
  }"""
s = s.replace(old_pv, new_pv)

io.open(p, 'w', encoding='utf-8', newline='').write(s)
print('measurePartsVisibility patched')

# ---- MeasureRenderer: the pass-through field ----
p = r'src/app/pixi/measure/MeasureRenderer.ts'
s = io.open(p, encoding='utf-8').read()
old = "    this.parts = new MeasurePartsVisibility(this.layer.liveParts, () => this.view, this.gmLayers);"
assert old in s, 'parts construction not found'
new = "    this.parts = new MeasurePartsVisibility(this.layer.liveParts, () => this.view, this.gmLayers, (layer) => this.playersGmLayer?.(layer) === true);"
s = s.replace(old, new)

old_field = """  /** The measurements as data, for whoever passes them on: the live one and the kept ones players may see. */
  public readonly measurements = new MeasurementsSource();"""
assert old_field in s, 'measurements field not found'
new_field = """  /** The measurements as data, for whoever passes them on: the live one and the kept ones players may see. */
  public readonly measurements = new MeasurementsSource();
  /** v4: which of the GM's own layers a players' view may show — the handles of the mirrors its
   * player keeps. Set by the view's wiring; null (nothing) is the GM-only default. */
  public playersGmLayer: ((layer: Container) => boolean) | null = null;"""
s = s.replace(old_field, new_field)

io.open(p, 'w', encoding='utf-8', newline='').write(s)
print('MeasureRenderer patched')

# ---- PixiRendererOrchestrator: wire the players' handles exception ----
p = r'src/app/PixiRendererOrchestrator.ts'
s = io.open(p, encoding='utf-8').read()
old = """    const rules = rulesLookup(this.obsApp);
    measure.measurementSettingsProvider = () => mapMeasurementSettings(rules, this.store.getState());"""
assert old in s, 'wire anchor not found'
new = """    const rules = rulesLookup(this.obsApp);
    measure.measurementSettingsProvider = () => mapMeasurementSettings(rules, this.store.getState());
    // v4: on a remote view the handles layer holds this player's own mirrors — theirs to see and edit.
    measure.playersGmLayer = (layer) => this.store.getState().remoteView !== null && layer.label === 'measure-handles';"""
s = s.replace(old, new)
io.open(p, 'w', encoding='utf-8', newline='').write(s)
print('orchestrator wired')
