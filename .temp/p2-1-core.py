import io

# ---- measureTypes.ts: MeasureGrant + KeptMeasure.grants ----
p = r'src/app/measure/measureTypes.ts'
s = io.open(p, encoding='utf-8').read()
old = """  /** The look an area is drawn with, in its own colour; unset, the plain wash. */
  effect?: MeasureEffect;
}"""
assert old in s, 'KeptMeasure tail not found'
new = """  /** The look an area is drawn with, in its own colour; unset, the plain wash. */
  effect?: MeasureEffect;
  /**
   * v4: who besides its maker and the GM may do what with this measurement, by session id. A
   * session named here sees it at the tier given (`hidden`: not at all; `visible`: read-only;
   * `write`: theirs to edit); one not named sees it read-only. The maker and the GM always have
   * everything. Kept whole by the events that carry the measurement, so every client's mirror
   * knows the same table.
   */
  grants?: Record<string, MeasureGrant>;
}

/** What a session may do with an entity it can see (v4): nothing (`hidden`), look (`visible`), or look and edit (`write`). */
export type MeasureGrant = 'hidden' | 'visible' | 'write';"""
s = s.replace(old, new)
io.open(p, 'w', encoding='utf-8', newline='').write(s)
print('measureTypes: grants in')

# ---- viewState.ts: the audience the permission panel reads ----
p = r'src/app/types/viewState.ts'
s = io.open(p, encoding='utf-8').read()
old = "   * The remote view's own part (`src/app/remote-view/remoteViewState.ts`), fed by the extension that"
assert old in s, 'viewState anchor not found'
# find the remoteView field block to append after — locate the field declaration end
import re
m = re.search(r'( +remoteView\?: RemoteViewState \| null;)', s)
assert m, 'remoteView field not found'
insert_at = m.end()
audience = """
  /**
   * v4: who is at this view's table, by session id and name — the audience the permission editor
   * of a kept measurement (or a drawing) grants tiers to. Written by the measures API when the
   * session's roster changes; nothing of the scene, and never persisted with it.
   */
  measureAudience?: ReadonlyArray<{ readonly id: string; readonly name: string }>;"""
s = s[:insert_at] + audience + s[insert_at:]
io.open(p, 'w', encoding='utf-8', newline='').write(s)
print('viewState: measureAudience in')

# ---- mirrorMeasures.ts: four sets (mine / granted / foreign / ignored) ----
p = r'src/app/measure/mirrorMeasures.ts'
s = io.open(p, encoding='utf-8').read()
new_content = """/**
 * The kept measurements a remote view's player holds as local mirrors (v4: every entity a client
 * sees is an entity on its own store, drawn and edited by its own measure layer), and what this
 * client's player may do with each: the ones they kept themselves (`mine`), the ones granted to
 * them at the `write` tier (`granted`), and the ones they only look at (`foreign`, read-only).
 * An `ignored` mirror is one the reader hid locally (their popover's only option) until its next
 * update. Module state: measure ids are unique across stores, and the views that hold mirrors are
 * in-memory (a remote store never persists); an id left here after its measure is gone is inert
 * (the edit gate asks the store first).
 */
const mine = new Set<string>();
const granted = new Set<string>();
const foreign = new Set<string>();
const ignored = new Set<string>();

/** Marks a kept measurement as this client's player's own (they kept it here): theirs to edit, and theirs whose changes are told to the table. */
export function markMineMeasure(id: string): void {
  mine.add(id);
  granted.delete(id);
  foreign.delete(id);
}

/** Marks a kept measurement as granted to this client's player at the write tier: theirs to edit, and their edits are told. */
export function markGrantedMeasure(id: string): void {
  granted.add(id);
  foreign.delete(id);
}

/** Marks a kept measurement as this client's to look at alone (read-only: the popover shows ignoring it). */
export function markForeignMeasure(id: string): void {
  foreign.add(id);
  mine.delete(id);
  granted.delete(id);
}

/** Whether this client's player may edit the kept measurement `id` (a mirror of theirs, kept here or granted at the write tier). */
export function isMirrorMeasure(id: string): boolean {
  return mine.has(id) || granted.has(id);
}

/** Whether the kept measurement `id` is one this client's player hid locally (its mirror is gone until its next update). */
export function isIgnoredMeasure(id: string): boolean {
  return ignored.has(id);
}

/** Hides the kept measurement `id` locally: its mirror is let go, and the next update brings it back. */
export function ignoreMeasure(id: string): void {
  ignored.add(id);
  mine.delete(id);
  granted.delete(id);
  foreign.delete(id);
}

/** The mirror of `id` came back (its update arrived): it is seen again. */
export function mirrorCameBack(id: string): void {
  ignored.delete(id);
}
"""
io.open(p, 'w', encoding='utf-8', newline='').write(new_content)
print('mirrorMeasures: four sets')

# ---- measurePopoverGuard: isMirrorMeasure still the edit gate (unchanged semantics) ----
print('guard unchanged (isMirrorMeasure covers mine+granted)')
