import { pickEquivalenceAnchor, snappedDragDelta } from '../../grid/gridDragSnap';
import type { Point } from '../../types/visionTypes';
import { snapWallCorner, type Grid } from './wallGridSnap';

/**
 * What a dragged set of walls does about the grid. Walls only ever translate, so whether a
 * translation can put endpoints on the grid's centres, corners and edge middles at once is a
 * matter of their class: the fractional part of `(x - offsetX) / half` and of y, half a cell.
 * Endpoints of one class — each pair differing by whole half-cells — land on those points
 * together, under one translation; classes of different fractional parts never do. The drag always
 * snaps, by the largest class of its endpoints — the first met where classes tie: it rides the
 * points for the whole drag, and the walls follow at the translation that keeps it there. Alt
 * frees the drag of the grid.
 */

/** How the walls follow the pointer: the translation to move them all by. */
export interface WallDragSnap {
  delta(pressed: Point, pointer: Point): Point;
}

const FREE: WallDragSnap = {
  delta(pressed, pointer) {
    return { x: pointer.x - pressed.x, y: pointer.y - pressed.y };
  },
};

/**
 * Decides once, from every endpoint the drag moves: its largest class rides the grid's crossings
 * while the walls follow the pointer. Without a grid, every drag is free.
 */
export function wallDragSnap(endpoints: readonly Point[], grid: Grid | null): WallDragSnap {
  if (!grid) return FREE;
  const anchor = pickEquivalenceAnchor(endpoints, grid);
  if (!anchor) return FREE;
  return {
    delta(pressed, pointer) {
      return snappedDragDelta(anchor, { x: pointer.x - pressed.x, y: pointer.y - pressed.y }, (world) => snapWallCorner(grid, world));
    },
  };
}
