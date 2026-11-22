import type { Point } from '../../types/visionTypes';

/**
 * Where a wall's corner lands: on the wall end close by where there is one, else on the nearest of
 * the map's square grid's centres, corners and edge middles — every point half a cell apart, as
 * the Draw tool's points do. Hex grids have no crossings to snap to; on them corners land where
 * the pointer puts them.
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

/** A corner on the nearest of `grid`'s centres, corners and edge middles, or the point itself where nothing snaps. */
export function snapWallCorner(grid: Grid | null, point: Point, free = false): Point {
  if (!grid || free) return { x: point.x, y: point.y };
  const offsetX = grid.offsetX ?? 0;
  const offsetY = grid.offsetY ?? 0;
  const half = grid.size / 2;
  return {
    x: offsetX + Math.round((point.x - offsetX) / half) * half,
    y: offsetY + Math.round((point.y - offsetY) / half) * half,
  };
}

/** A zone's corner on the nearest of `grid`'s crossings, or the point itself where nothing snaps. */
export function snapGridCrossing(grid: WallGridState | null | undefined, point: Point): Point {
  const grid2 = wallSnapGrid(grid);
  if (!grid2) return { x: point.x, y: point.y };
  const offsetX = grid2.offsetX ?? 0;
  const offsetY = grid2.offsetY ?? 0;
  return {
    x: offsetX + Math.round((point.x - offsetX) / grid2.size) * grid2.size,
    y: offsetY + Math.round((point.y - offsetY) / grid2.size) * grid2.size,
  };
}
