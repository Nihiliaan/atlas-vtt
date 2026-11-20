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

/** The fractional part of a coordinate's half cell, as an integer bucket; the modulo wraps 1.0 back to 0, so float error at the boundary cannot split a class. */
const BUCKETS = 1e9;

function classKey(point: Point, grid: Grid): string {
  const part = (u: number): number => Math.round((u - Math.floor(u)) * BUCKETS) % BUCKETS;
  const fx = part((point.x - (grid.offsetX ?? 0)) / (grid.size / 2));
  const fy = part((point.y - (grid.offsetY ?? 0)) / (grid.size / 2));
  return `${fx},${fy}`;
}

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
  const counts = new Map<string, number>();
  const anchors = new Map<string, Point>();
  for (const point of endpoints) {
    const key = classKey(point, grid);
    counts.set(key, (counts.get(key) ?? 0) + 1);
    if (!anchors.has(key)) anchors.set(key, point);
  }
  let key: string | null = null;
  let best = 0;
  for (const [candidate, count] of counts) {
    if (count > best) {
      key = candidate;
      best = count;
    }
  }
  const anchor = key !== null ? anchors.get(key) : null;
  if (!anchor) return FREE;
  return {
    delta(pressed, pointer) {
      const target = snapWallCorner(grid, { x: anchor.x + pointer.x - pressed.x, y: anchor.y + pointer.y - pressed.y });
      return { x: target.x - anchor.x, y: target.y - anchor.y };
    },
  };
}
