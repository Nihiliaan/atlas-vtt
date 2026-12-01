import io

# ---------- 1. the mirror registry (shared layer) ----------
io.open(r'src/app/measure/mirrorMeasures.ts', 'w', encoding='utf-8', newline='').write("""/**
 * The kept measurements a remote view's player mirrored locally (v4: a player's own keeps are
 * local entities, drawn and edited by this client's own measure layer) — the ids their edit gate
 * allows. Module state: measure ids are unique across stores, and the views that hold mirrors
 * are in-memory (a remote store never persists), so a flat set of ids is enough; an id left here
 * after its measure is gone is inert (the edit gate asks the store first).
 */
const mirrors = new Set<string>();

/** Marks a kept measurement as this client's own mirror (its player kept it here). */
export function markMirrorMeasure(id: string): void {
  mirrors.add(id);
}

/** Whether this client's player may edit the kept measurement `id`: one they kept here. */
export function isMirrorMeasure(id: string): boolean {
  return mirrors.has(id);
}
""")
print('1. mirrorMeasures.ts written')

# ---------- 2. the popover guard: creator mirrors are editable ----------
p = r'src/app/pixi/measure/measurePopoverGuard.ts'
s = io.open(p, encoding='utf-8').read()
old_imp = "import { levelObjects } from '../../levels/levelObjects';"
assert old_imp in s
s = s.replace(old_imp, old_imp + "\nimport { isMirrorMeasure } from '../../measure/mirrorMeasures';")
old_gate = """/** A kept measurement's handle and popover need the measurement on the level shown, and the GM's view of a loaded scene. */
export function mayEditMeasure(state: MeasureEditState, id: string): boolean {
  return !!keptMeasure(state, id) && state.isGMView && !state.isPlayerView && !state.isMapLoading;
}"""
assert old_gate in s, 'mayEditMeasure not found'
new_gate = """/** A kept measurement's handle and popover need the measurement on the level shown, and the editor's
 * permission: the GM's view of a loaded scene edits anything; on a players' view, a measurement this
 * client's player kept (their mirror, v4) is theirs to edit with the same handles and popover. */
export function mayEditMeasure(state: MeasureEditState, id: string): boolean {
  if (!keptMeasure(state, id) || state.isMapLoading) return false;
  if (state.isGMView && !state.isPlayerView) return true;
  return state.isPlayerView === true && isMirrorMeasure(id);
}"""
s = s.replace(old_gate, new_gate)
io.open(p, 'w', encoding='utf-8', newline='').write(s)
print('2. mayEditMeasure extended')

# ---------- 3. the mirror registry docs above the store write ----------
p = r'src/app/stores/measuresSlice.ts'
s = io.open(p, encoding='utf-8').read()
old_doc = """ * scene object (`addMeasure`, one undo step) or fades after `MEASURE_FADE_MS`, during which the pin"""
print('3. measuresSlice untouched (by is a MeasureInput field already)')
