import type { Disposer, ViewId } from './common';
import type { Point } from './common';

/** One token's new position: world pixels. */
export interface TokenMove {
  tokenId: string;
  x: number;
  y: number;
}

export interface TokenMoveOptions {
  /** Snap each landing as the GM's drag does (default true). */
  snap?: boolean;
  /** Pull a landing that would leave the map back onto it (default true). */
  clampToMap?: boolean;
  /** Allow moving hidden tokens (default false). */
  allowHidden?: boolean;
}

/** Why `move` wrote nothing; a frozen copy. */
export type TokenMoveResult =
  | { readonly ok: true; readonly positions: Readonly<Record<string, Readonly<Point>>> }
  | { readonly ok: false; readonly reason: 'not-loaded' | 'unknown-token' | 'hidden' | 'invalid-position' };

export interface TokensApi {
  /**
   * Where a token of `tokenSize` cells dropped at `point` lands, as the GM's drag puts it: a cell centre, or where
   * cells meet for an even footprint, also on a grid that is hidden or switched off; unchanged without a grid, with
   * snapping off, or for an unknown view. Returns a frozen point. Throws when `point` is not finite { x, y } numbers
   * or `tokenSize` is not a number above 0.
   */
  snapPoint(viewId: ViewId, point: Point, tokenSize: number): Readonly<Point>;
  /**
   * Moves tokens as one undo step, like a GM drop: the moved tokens rise to the top of the stack and are no longer
   * held. Checked in this order, and nothing is written when any move fails: the map is loaded (`not-loaded`), every
   * token exists (`unknown-token`), none is hidden unless `allowHidden` (`hidden`), every position is a number within
   * 1e9 of the origin (`invalid-position`, also when snapping would not give one). A token named twice moves to its
   * last position. Throws when `moves` is not a list or `options` is malformed.
   */
  move(viewId: ViewId, moves: readonly TokenMove[], options?: TokenMoveOptions): TokenMoveResult;
  /**
   * Follows one player's drag of a token live, as the GM's own drag runs (`holdTokens`, wall-stopped
   * on a lit scene, the whole drag one undo step): `start` takes the token (refused while the GM holds
   * one), `move` carries it towards the point, `end` puts it down as a GM drop would (snapped, stacked,
   * committed) and `cancel` puts it back where it was taken from (nothing committed). Beyond the vendor
   * shape (a deliberate superset, recorded as a deviation). Throws when any argument is malformed;
   * semantic refusals read `ok: false` with a `reason`.
   */
  drag(viewId: ViewId, tokenId: string, x: number, y: number, phase: TokenDragPhase): TokenDragResult;
  /**
   * Stores or clears the O(1) capability lock (`{ secret, epochs }`) on a GM view's token without
   * creating an undo step. Returns true if the token exists on a loaded GM view.
   */
  setLock?(viewId: ViewId, tokenId: string, lock: TokenLockInput | undefined): boolean;
  /**
   * Applies player-editable fields (`conditions`, `resources`, `light`, `rotation`, `ringColor`,
   * `showNameplate`) to a token on a loaded GM view in one undo step.
   */
  patchToken?(viewId: ViewId, tokenId: string, changes: TokenPlayerPatch): boolean;
}

export interface TokenLockInput {
  readonly secret: string;
  readonly epochs: {
    readonly sight: number;
    readonly inspect: number;
    readonly edit: number;
    readonly move: number;
  };
}

export interface TokenPlayerPatch {
  readonly conditions?: readonly string[];
  readonly resources?: Readonly<Record<string, { value: number; max?: number }>>;
  readonly rotation?: number;
  readonly ringColor?: string;
  readonly showNameplate?: boolean;
}

/** The phases of a player's drag the GM follows. */
export type TokenDragPhase = 'start' | 'move' | 'end' | 'cancel';

/** Whether the phase was written; a refusal says nothing about other tokens. */
export type TokenDragResult = { readonly ok: true } | { readonly ok: false; readonly reason: 'not-loaded' | 'unknown-token' | 'hidden' | 'held' | 'invalid-position' | 'no-place' | 'foreign' };

export type { Disposer };
