/**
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
