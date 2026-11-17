/**
 * Audiences besides the player window that an extension registers (`presentation.addTarget`):
 * while one is active, presenting opens no player window, since its players already see the
 * scene. A self-contained registry: a target's callbacks run guarded, so a throwing extension
 * never breaks Atlas's own presentation flow.
 */

export interface PresentationTargetEntry {
  /** Non-empty; unique among one owner's targets. */
  id: string;
  /** Names the audience in the eye's tooltip, e.g. "the second screen". */
  label: string;
  /** While any target is active, the presented scene is shown there and no window opens. */
  isActive(): boolean;
}

interface Listed { owner: string; item: PresentationTargetEntry }

let entries: readonly Listed[] = [];
const listeners = new Set<() => void>();

/** The targets registered so far, each with the extension id that added it. */
export function presentationTargetList(): readonly Listed[] {
  return entries;
}

/** Adds an audience for `owner`; returns the removal (idempotent). The same object added twice changes nothing. */
export function addPresentationTarget(target: PresentationTargetEntry, owner: string): () => void {
  if (entries.some((entry) => entry.item === target)) return () => undefined;
  entries = [...entries, { owner, item: target }];
  for (const listener of [...listeners]) listener();
  let removed = false;
  return (): void => {
    if (removed) return;
    removed = true;
    entries = entries.filter((entry) => entry.item !== target);
    for (const listener of [...listeners]) listener();
  };
}

/** Runs `ask` guarded: a throw or a non-boolean reads as `fallback`, and is logged once per target. */
export function targetActive(entry: Listed, ask: (item: PresentationTargetEntry) => unknown, fallback: boolean): boolean {
  let value: unknown;
  try {
    value = ask(entry.item);
  } catch (error) {
    console.error(`[Atlas API] ${entry.owner}: presentation target "${entry.item.id}" isActive failed:`, error);
    return fallback;
  }
  return value === true;
}

/** The first active target, which decides whether presenting opens a player window; null when only the window watches. */
export function activePresentationTarget(): PresentationTargetEntry | null {
  for (const entry of entries) {
    if (targetActive(entry, (item) => item.isActive(), false)) return entry.item;
  }
  return null;
}

/** Subscribe to target changes (added, removed); for React and tests. */
export function subscribePresentationTargets(listener: () => void): () => void {
  listeners.add(listener);
  return (): void => { listeners.delete(listener); };
}
