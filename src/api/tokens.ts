import { snapDroppedToken } from '../app/clipboard/mapObjectPlacement';
import { loadedMapSize } from '../app/services/viewMapSize';
import { runHistoryTransaction, runUntracked } from '../app/stores/history';
import type { TokenEntity, TokenPermissionLock } from '../app/types';
import { isLoaded, isRemoteView } from './viewInfo';
import type { ViewTracker } from './viewTracker';
import type { Point, ViewId } from './types/common';
import type { TokenLockInput, TokenMove, TokenMoveOptions, TokenMoveResult, TokenPlayerPatch, TokensApi } from './types/tokens';
import { tokenDrag, type TokenDragPhase, type TokenDragResult } from './tokenDrag';

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** Farthest a position may be from the origin, so no arithmetic on it later can overflow. */
const MAX_COORDINATE = 1e9;

const isCoordinate = (value: unknown): value is number => isFiniteNumber(value) && Math.abs(value) <= MAX_COORDINATE;

const frozenPoint = ({ x, y }: Point): Readonly<Point> => Object.freeze({ x, y });

/** The size the drag snaps by; a malformed size reads as 1, as `size || 1` does for a missing one. */
const footprint = (token: TokenEntity): number => (isFiniteNumber(token.size) && token.size > 0 ? token.size : 1);

const clamp = (value: number, max: number): number => Math.min(Math.max(value, 0), max);

/** `value` pulled at least `inset` away from both edges of `[0, max]` (to the middle when they would cross). */
const inset = (value: number, margin: number, max: number): number => (2 * margin >= max ? max / 2 : Math.min(Math.max(value, margin), max - margin));

/**
 * Where `target` lands when the final position must lie on the map: where it snaps, or, when that is off the
 * map, the nearest snapped position inside it (the target is pulled inward in half-cell steps until it snaps
 * inside). The GM's own drag does not clamp; this is the API's extra. A map too small for any snapped position
 * gets the target clamped, unsnapped.
 */
function landOnMap(snapAt: (point: Point) => Point, target: Point, map: { width: number; height: number }, pitch: number, reach: number): Point {
  const onMap = (p: Point): boolean => p.x >= 0 && p.x <= map.width && p.y >= 0 && p.y <= map.height;
  const direct = snapAt(target);
  if (onMap(direct)) return direct;
  const base = { x: clamp(target.x, map.width), y: clamp(target.y, map.height) };
  for (let margin = 0; margin <= reach; margin += pitch / 2) {
    const landed = snapAt({ x: inset(base.x, margin, map.width), y: inset(base.y, margin, map.height) });
    if (onMap(landed)) return landed;
  }
  return base;
}

/** The options with every flag settled; throws on a malformed one. */
function settled(options: unknown): Required<TokenMoveOptions> {
  if (options !== undefined && (typeof options !== 'object' || options === null || Array.isArray(options))) {
    throw new Error('tokens.move: "options" must be an object.');
  }
  const given = (options ?? {}) as Record<string, unknown>;
  const flag = (name: keyof TokenMoveOptions, fallback: boolean): boolean => {
    const value = given[name];
    if (value === undefined) return fallback;
    if (typeof value !== 'boolean') throw new Error(`tokens.move: "${name}" must be true or false.`);
    return value;
  };
  return { snap: flag('snap', true), clampToMap: flag('clampToMap', true), allowHidden: flag('allowHidden', false) };
}

/** Each token's last move; an entry that is not an object, or names no token, is kept under a name no token has. */
function lastMoves(moves: unknown): Map<string, Partial<TokenMove>> {
  if (!Array.isArray(moves)) throw new Error('tokens.move: "moves" must be a list of { tokenId, x, y }.');
  const byToken = new Map<string, Partial<TokenMove>>();
  for (const move of moves as unknown[]) {
    const entry = (typeof move === 'object' && move !== null ? move : {}) as Partial<TokenMove>;
    byToken.set(typeof entry.tokenId === 'string' ? entry.tokenId : '', entry);
  }
  return byToken;
}

export function tokensApi(tracker: ViewTracker): TokensApi {
  return Object.freeze({
    snapPoint: (viewId: ViewId, point: Point, tokenSize: number): Readonly<Point> => {
      if (typeof point !== 'object' || point === null || !isFiniteNumber(point.x) || !isFiniteNumber(point.y)) {
        throw new Error('tokens.snapPoint: "point" must be { x, y } numbers.');
      }
      if (!isFiniteNumber(tokenSize) || tokenSize <= 0) throw new Error('tokens.snapPoint: "tokenSize" must be a number above 0.');
      const view = tracker.view(viewId);
      if (!view) return frozenPoint(point);
      return frozenPoint(snapDroppedToken(view.atlasStore.getState().grid, { x: point.x, y: point.y }, tokenSize));
    },
    drag: (viewId: ViewId, tokenId: string, x: number, y: number, phase: TokenDragPhase): TokenDragResult =>
      tokenDrag(tracker, viewId, tokenId, x, y, phase),
    move: (viewId: ViewId, moves: readonly TokenMove[], options?: TokenMoveOptions): TokenMoveResult => {
      const { snap, clampToMap, allowHidden } = settled(options);
      const wanted = lastMoves(moves);
      const view = tracker.view(viewId);
      // A remote view is read-only: its owner decides where its tokens stand (`onTokenDrop`).
      if (!view || !isLoaded(view.atlasStore.getState()) || isRemoteView(view)) return { ok: false, reason: 'not-loaded' };
      const state = view.atlasStore.getState();
      // Own keys only: "constructor" or "__proto__" must never read as a token.
      const known = (id: string): TokenEntity | null => (Object.hasOwn(state.objects.tokens, id) ? (state.objects.tokens[id] ?? null) : null);
      const entries = [...wanted].map(([id, move]) => ({ id, move, token: known(id) }));
      if (entries.some(({ token }) => !token)) return { ok: false, reason: 'unknown-token' };
      if (!allowHidden && entries.some(({ token }) => token?.isHidden)) return { ok: false, reason: 'hidden' };
      const map = loadedMapSize(view);
      const bounded = clampToMap && map.width > 0 && map.height > 0;
      const landings: Array<{ id: string; x: number; y: number }> = [];
      for (const { id, move, token } of entries) {
        if (!token || !isCoordinate(move.x) || !isCoordinate(move.y)) return { ok: false, reason: 'invalid-position' };
        const target = { x: move.x, y: move.y };
        const snapAt = (point: Point): Point => (snap ? snapDroppedToken(state.grid, point, footprint(token)) : point);
        const pitch = state.grid && state.grid.size > 0 ? state.grid.size : 1;
        const landed = bounded ? landOnMap(snapAt, target, map, pitch, pitch * (footprint(token) + 2)) : snapAt(target);
        if (!isCoordinate(landed.x) || !isCoordinate(landed.y)) return { ok: false, reason: 'invalid-position' };
        landings.push({ id, x: landed.x, y: landed.y });
      }
      if (landings.length > 0) runHistoryTransaction(view.atlasStore, () => view.atlasStore.getState().dropTokens(landings));
      const positions = Object.fromEntries(landings.map(({ id, x, y }) => [id, frozenPoint({ x, y })]));
      return { ok: true, positions: Object.freeze(positions) };
    },
    setLock: (viewId: ViewId, tokenId: string, lock: TokenLockInput | undefined): boolean => {
      const view = tracker.view(viewId);
      if (!view || !isLoaded(view.atlasStore.getState()) || isRemoteView(view)) return false;
      const state = view.atlasStore.getState();
      if (!Object.hasOwn(state.objects.tokens, tokenId)) return false;
      const normalized: TokenPermissionLock | undefined = lock
        ? {
          secret: String(lock.secret),
          epochs: {
            sight: Math.max(1, Math.floor(lock.epochs.sight)),
            inspect: Math.max(1, Math.floor(lock.epochs.inspect)),
            edit: Math.max(1, Math.floor(lock.epochs.edit)),
            move: Math.max(1, Math.floor(lock.epochs.move)),
          },
        }
        : undefined;
      runUntracked(view.atlasStore, () => {
        view.atlasStore.getState().updateTokens([{ id: tokenId, changes: { lock: normalized } }]);
      });
      return true;
    },
    patchToken: (viewId: ViewId, tokenId: string, changes: TokenPlayerPatch): boolean => {
      const view = tracker.view(viewId);
      if (!view || !isLoaded(view.atlasStore.getState()) || isRemoteView(view)) return false;
      const state = view.atlasStore.getState();
      if (!Object.hasOwn(state.objects.tokens, tokenId)) return false;
      const safeChanges: Record<string, unknown> = {};
      if (Array.isArray(changes.conditions)) safeChanges.conditions = changes.conditions.filter((c): c is string => typeof c === 'string');
      if (changes.resources && typeof changes.resources === 'object') safeChanges.resources = changes.resources;
      if (typeof changes.rotation === 'number' && Number.isFinite(changes.rotation)) safeChanges.rotation = changes.rotation;
      if (typeof changes.ringColor === 'string') safeChanges.ringColor = changes.ringColor;
      if (typeof changes.showNameplate === 'boolean') safeChanges.showNameplate = changes.showNameplate;
      if (Object.keys(safeChanges).length === 0) return true;
      runHistoryTransaction(view.atlasStore, () => {
        view.atlasStore.getState().updateTokens([{ id: tokenId, changes: safeChanges }]);
      });
      return true;
    },
  });
}