import io

# ---- UIRoot: the measure popover mounts on players' views too (v4: their mirrors' editor) ----
p = r'src/app/react/UIRoot.tsx'
s = io.open(p, encoding='utf-8').read()
old = """          {!isPlayerView && <PanelBoundary name="the light settings"><LightPopoverHost /><LightZonePopoverHost /><LevelSurfacePopoverHost /></PanelBoundary>}"""
assert old in s, 'light settings group not found'
new = """          {!isPlayerView && <PanelBoundary name="the light settings"><LightPopoverHost /><LightZonePopoverHost /><LevelSurfacePopoverHost /></PanelBoundary>}
          {/* v4: the measures' popover is every client's editor of the mirrors it holds (a player's own keeps are local entities) — it mounts on players' views as well. */}
          <PanelBoundary name="the measurement's settings"><MeasurePopoverHost /></PanelBoundary>"""
s = s.replace(old, new)
old_host = """          {!isPlayerView && <PanelBoundary name="the selection bar"><SelectionBarHost /></PanelBoundary>}
          {!isPlayerView && <PanelBoundary name="the measurement's settings"><MeasurePopoverHost /></PanelBoundary>}"""
assert old_host in s, 'old host mount not found'
new_host = """          {!isPlayerView && <PanelBoundary name="the selection bar"><SelectionBarHost /></PanelBoundary>}"""
s = s.replace(old_host, new_host)
io.open(p, 'w', encoding='utf-8', newline='').write(s)
print('UIRoot: popover mounts everywhere')

# ---- mayEditMeasure: measures are out of the GM-view's scope ----
p = r'src/app/pixi/measure/measurePopoverGuard.ts'
s = io.open(p, encoding='utf-8').read()
old = """/** A kept measurement's handle and popover need the measurement on the level shown, and the editor's
 * permission: the GM's view of a loaded scene edits anything; on a players' view, a measurement this
 * client's player kept (their mirror, v4) is theirs to edit with the same handles and popover. */
export function mayEditMeasure(state: MeasureEditState, id: string): boolean {
  if (!keptMeasure(state, id) || state.isMapLoading) return false;
  if (state.isGMView && !state.isPlayerView) return true;
  return state.isPlayerView === true && isMirrorMeasure(id);
}"""
assert old in s, 'mayEditMeasure not found'
new = """/** A kept measurement's handle and popover need the measurement on the level shown, and the editor's
 * permission (v4: measures and drawings are out of the GM view's scope — the session view edits them
 * as the GM's view does): a GM's map view edits anything; a players' view edits the mirrors its
 * player keeps. */
export function mayEditMeasure(state: MeasureEditState, id: string): boolean {
  if (!keptMeasure(state, id) || state.isMapLoading) return false;
  if (!state.isPlayerView) return true;
  return isMirrorMeasure(id);
}"""
s = s.replace(old, new)
io.open(p, 'w', encoding='utf-8', newline='').write(s)
print('mayEditMeasure: GM view scope removed')

# ---- the orchestrator: the handles layer shows in the session view too ----
p = r'src/app/PixiRendererOrchestrator.ts'
s = io.open(p, encoding='utf-8').read()
old = "    measure.playersGmLayer = (layer) => this.store.getState().remoteView !== null && (layer as { label?: string }).label === 'measure-handles';"
assert old in s, 'playersGmLayer wiring not found'
new = """    // v4: the handles of kept measures are out of the GM view's scope — they show on a players'
    // view (this player's mirrors) and on this view with the session view on (the GM edits there too).
    measure.playersGmLayer = (layer) => (layer as { label?: string }).label === 'measure-handles'
      && (this.store.getState().remoteView !== null || !this.store.getState().isGMView);"""
s = s.replace(old, new)
io.open(p, 'w', encoding='utf-8', newline='').write(s)
print('orchestrator: session view shows handles')
