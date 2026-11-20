/**
 * Follows one player's drag of a token live on the GM's map, as Atlas's own drag runs
 * (`playerDrags.ts` in the online mode is the reference): the first message takes the token
 * (`holdTokens`, so sight waits for the drop), every message moves it through the store —
 * wall-stopped on a lit scene (`landing`), free where the scene shows unlit — and the drop
 * puts it down as the GM's own drop would (`dropPlace`, stacked with `placeTokens`). Every
 * drag open on the view at once shares one undo step; a cancel puts the token back where it
 * was taken from, and where it is the last drag to end it commits nothing.
 */
import type { ViewTracker } from './viewTracker';
import type { TokenDragPhase, TokenDragResult } from './types/tokens';
export type { TokenDragPhase, TokenDragResult };
import { isLoaded, isRemoteView } from './viewInfo';
import { loadedMapSize } from '../app/services/viewMapSize';
import { levelObjects } from '../app/levels/levelObjects';
import { holdTokens } from '../app/lighting/sightOnDrop';
import { dropPlace, landing, sceneWalls, type MapSize } from '../app/online/gm/moveCheck';
import { abandonHistoryTransaction, beginHistoryTransaction, endHistoryTransaction } from '../app/stores/history';
import type { ViewAtlasState, ViewAtlasStore } from '../app/storeFactory';
import type { Point } from './types/common';
import type { TokenEntity } from '../app/types';

/** One drag being followed, by token id: where it was taken from, and where it last stood. */
interface LiveDrag {
  readonly start: Point;
  last: Point;
}

/** The drags being followed on one view: the open ones by token id, and whether the undo step is open. */
interface ViewDrags {
  readonly drags: Map<string, LiveDrag>;
  txnOpen: boolean;
  /** The walls the moves stop at, built once per change of what they are built from. */
  cachedWalls: { from: unknown; lit: boolean; map: MapSize | null; built: ReturnType<typeof sceneWalls> } | null;
}

/** The drags being followed, by view id. A new map or load clears the view's entry (`dragsOf`). */
const live = new Map<string, ViewDrags>();

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** The drags of `view`, or an empty fresh one; the store's subscription clears it when the scene changes under it. */
function dragsOf(viewId: string, store: ViewAtlasStore): ViewDrags {
  let entry = live.get(viewId);
  if (!entry) {
    entry = { drags: new Map(), txnOpen: false, cachedWalls: null };
    live.set(viewId, entry);
    store.subscribe((state, previous) => {
      // A new map (or a load) is another scene: nothing followed for the last one stands in.
      if (state.mapPath !== previous.mapPath || state.isMapLoading !== previous.isMapLoading) {
        const current = live.get(viewId);
        if (current && current.txnOpen) {
          abandonHistoryTransaction(store);
          holdTokens(store, []);
          current.txnOpen = false;
        }
        current?.drags.clear();
        if (current) current.cachedWalls = null;
      }
    });
  }
  return entry;
}

/** The walls the moves stop at on `state`'s scene, rebuilt only when what they are built from changes. */
function wallsOf(viewId: string, store: ViewAtlasStore, state: ViewAtlasState, map: MapSize | null): ReturnType<typeof sceneWalls> {
  const entry = dragsOf(viewId, store);
  const walls = levelObjects(state).walls;
  const lit = state.lighting.enabled;
  if (entry.cachedWalls && entry.cachedWalls.from === walls && entry.cachedWalls.lit === lit && entry.cachedWalls.map === map) {
    return entry.cachedWalls.built;
  }
  const built = sceneWalls(walls, lit, map);
  entry.cachedWalls = { from: walls, lit, map, built };
  return built;
}

/** Writes the store so `tokenId` stands at `point` (as the GM's own drag writes it, per move). */
function moveTo(store: ViewAtlasStore, tokenId: string, point: Point): void {
  store.getState().setTokenPositions([{ id: tokenId, x: point.x, y: point.y }]);
}

/** The token's own record (own keys only), or null. */
function tokenOf(state: ViewAtlasState, tokenId: string): TokenEntity | null {
  return Object.hasOwn(state.objects.tokens, tokenId) ? state.objects.tokens[tokenId] ?? null : null;
}

/** Releases the followed token and, where it was the last one, closes the undo step the way `commit` says. */
function finish(entry: ViewDrags, store: ViewAtlasStore, tokenId: string, commit: 'end' | 'abandon'): void {
  // The GM's drop writer clears every hold: the drags still open hold their tokens where they stand now.
  holdTokens(store, [...entry.drags.keys()]);
  if (entry.drags.size === 0 && entry.txnOpen) {
    if (commit === 'end') endHistoryTransaction(store);
    else abandonHistoryTransaction(store);
    entry.txnOpen = false;
  }
}

/** Follows one phase of a player's drag; the caller has checked the arguments' shapes. */
function followPhase(tracker: ViewTracker, viewId: string, tokenId: string, x: number, y: number, phase: TokenDragPhase): TokenDragResult {
  const view = tracker.view(viewId);
  if (!view) {
    // The view is gone: nothing of its drags stands (its entry goes with it).
    live.delete(viewId);
    return { ok: false, reason: 'not-loaded' };
  }
  // The GM's view follows; a remote view is fed from outside and follows nobody.
  if (isRemoteView(view)) return { ok: false, reason: 'not-loaded' };
  const store = view.atlasStore;
  const state = store.getState();
  if (!isLoaded(state)) return { ok: false, reason: 'not-loaded' };
  const token = tokenOf(state, tokenId);
  if (!token) return { ok: false, reason: 'unknown-token' };
  if (token.isHidden) return { ok: false, reason: 'hidden' };
  const entry = dragsOf(viewId, store);

  if (phase === 'start') {
    // Following the same token again is nothing (a repeated start the owner sent twice).
    if (entry.drags.has(tokenId)) return { ok: true };
    // A held token the GM (or an untracked holder) has taken stops the follow: their drag owns the view.
    const held = Object.keys(state.heldTokens);
    if (held.some((id) => !entry.drags.has(id))) return { ok: false, reason: 'held' };
    if (entry.drags.size === 0) beginHistoryTransaction(store);
    entry.txnOpen = true;
    holdTokens(store, [...held, tokenId]);
    const heldAt = store.getState().heldTokens[tokenId] ?? { x: token.x, y: token.y };
    const map = loadedMapSize(view);
    const to = landing({ walls: wallsOf(viewId, store, store.getState(), map), map }, store.getState(), tokenId, heldAt, { x, y });
    moveTo(store, tokenId, to);
    entry.drags.set(tokenId, { start: { x: heldAt.x, y: heldAt.y }, last: to });
    return { ok: true };
  }

  // A move or an end for a drag nothing started follows nothing: the owner may have missed the start.
  const drag = entry.drags.get(tokenId);
  if (!drag) return phase === 'move' ? followPhase(tracker, viewId, tokenId, x, y, 'start') : { ok: false, reason: 'unknown-token' };

  if (phase === 'move') {
    const map = loadedMapSize(view);
    const to = landing({ walls: wallsOf(viewId, store, store.getState(), map), map }, store.getState(), tokenId, drag.last, { x, y });
    moveTo(store, tokenId, to);
    drag.last = to;
    return { ok: true };
  }

  // The drag ends: the token is released, and the last one out closes the shared undo step.
  entry.drags.delete(tokenId);

  if (phase === 'cancel') {
    moveTo(store, tokenId, drag.start);
    finish(entry, store, tokenId, entry.drags.size === 0 ? 'abandon' : 'end');
    return { ok: true };
  }

  // 'end': put down as the GM's own drop would (wall-stopped, snapped, on the map, stacked).
  const map = loadedMapSize(view);
  const place = dropPlace({ walls: wallsOf(viewId, store, store.getState(), map), map }, store.getState(), token, { x, y });
  if (place === null) {
    moveTo(store, tokenId, drag.start);
    finish(entry, store, tokenId, entry.drags.size === 0 ? 'abandon' : 'end');
    return { ok: false, reason: 'no-place' };
  }
  // The GM's own drop writer (stacking, stairs, the audio flag): the open undo step folds it in.
  store.getState().dropTokens([{ id: tokenId, x: place.x, y: place.y }]);
  finish(entry, store, tokenId, 'end');
  return { ok: true };
}

/** The shape checks of `tokens.drag`; the phases' semantics are `followPhase`'s. */
export function tokenDrag(tracker: ViewTracker, viewId: string, tokenId: string, x: number, y: number, phase: TokenDragPhase): TokenDragResult {
  if (typeof tokenId !== 'string' || tokenId.length === 0) throw new Error('tokens.drag: "tokenId" must be a non-empty string.');
  if (!isFiniteNumber(x) || !isFiniteNumber(y)) throw new Error('tokens.drag: "x" and "y" must be finite numbers.');
  if (phase !== 'start' && phase !== 'move' && phase !== 'end' && phase !== 'cancel') {
    throw new Error('tokens.drag: "phase" must be "start", "move", "end" or "cancel".');
  }
  return followPhase(tracker, viewId, tokenId, x, y, phase);
}
