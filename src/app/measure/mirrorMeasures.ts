/**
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
const owner = new Set<string>();
const granted = new Set<string>();
const foreign = new Set<string>();
const ignored = new Set<string>();

/** Marks a kept measurement as this client's player's own (they kept it here): theirs to edit, and theirs whose changes are told to the table. */
export function markMineMeasure(id: string): void {
  mine.add(id);
  owner.delete(id);
  granted.delete(id);
  foreign.delete(id);
}

/** Marks a kept measurement as granted to this client's player at the owner tier: theirs to edit and manage permissions on. */
export function markOwnerMeasure(id: string): void {
  owner.add(id);
  granted.delete(id);
  foreign.delete(id);
}

/** Marks a kept measurement as granted to this client's player at the write tier: theirs to edit, and their edits are told. */
export function markGrantedMeasure(id: string): void {
  granted.add(id);
  owner.delete(id);
  foreign.delete(id);
}

/** Marks a kept measurement as this client's to look at alone (read-only: the popover shows ignoring it). */
export function markForeignMeasure(id: string): void {
  foreign.add(id);
  mine.delete(id);
  owner.delete(id);
  granted.delete(id);
}

/** Whether this client's player may edit the kept measurement `id` (a mirror of theirs, kept here or granted at write/owner tier). */
export function isMirrorMeasure(id: string): boolean {
  return mine.has(id) || owner.has(id) || granted.has(id);
}

/** What this client's player is to the kept measurement `id`: its maker (`mine`), an `owner`-tier
 * co-owner, a `write`-tier editor, a read-only looker (`foreign`), or nothing yet (null). */
export function mirrorTier(id: string): 'mine' | 'owner' | 'granted' | 'foreign' | null {
  if (mine.has(id)) return 'mine';
  if (owner.has(id)) return 'owner';
  if (granted.has(id)) return 'granted';
  if (foreign.has(id)) return 'foreign';
  return null;
}

/** Whether the kept measurement `id` is one this client's player hid locally (its mirror is gone until its next update). */
export function isIgnoredMeasure(id: string): boolean {
  return ignored.has(id);
}

/** Hides the kept measurement `id` locally: its mirror is let go, and the next update brings it back. */
export function ignoreMeasure(id: string): void {
  ignored.add(id);
  mine.delete(id);
  owner.delete(id);
  granted.delete(id);
  foreign.delete(id);
}

/** The mirror of `id` came back (its update arrived): it is seen again. */
export function mirrorCameBack(id: string): void {
  ignored.delete(id);
}
