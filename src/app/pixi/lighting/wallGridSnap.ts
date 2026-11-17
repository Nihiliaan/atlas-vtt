import type { Point } from '../../types/visionTypes';

/**
 * Where a wall's corner lands: on the wall end close by where there is one, else on the nearest
 * crossing of the map's square grid, as the rooms mode snaps a room's corners with Shift. Hex
 * grids have no crossings to snap to; on them corners land where the pointer puts them.
 */

/** What of a scene's grid a wall's corners snap to. */
export interface WallGridState {
  /** The map has a grid; only `false` says it has none. */
  readonly enabled?: boolean | undefined;
  /** Wall corners snap to it; only `false` switches that off. */
  readonly snapToGrid?: boolean | undefined;
  readonly type?: 'square' | 'hex-horizontal' | 'hex-vertical' | undefined;
  readonly size: number;
  readonly offsetX?: number | undefined;
  readonly offsetY?: number | undefined;
}

/** The grid wall corners snap to, or null where nothing snaps. */
export function wallSnapGrid(grid: WallGridState | null | undefined): Grid | null {
  if (!grid || grid.enabled === false || grid.snapToGrid === false || !Number.isFinite(grid.size) || !(grid.size > 0)) return null;
  if (grid.type !== undefined && grid.type !== 'square') return null;
  return grid;
}

export interface Grid {
  readonly size: number;
  readonly offsetX?: number | undefined;
  readonly offsetY?: number | undefined;
}

/** A corner on the nearest crossing of `grid`, or the point itself where nothing snaps. */
export function snapWallCorner(grid: Grid | null, point: Point, free = false): Point {
  if (!grid || free) return { x: point.x, y: point.y };
  const offsetX = grid.offsetX ?? 0;
  const offsetY = grid.offsetY ?? 0;
  return {
    x: offsetX + Math.round((point.x - offsetX) / grid.size) * grid.size,
    y: offsetY + Math.round((point.y - offsetY) / grid.size) * grid.size,
  };
}
