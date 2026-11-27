import type { Point } from '../types/visionTypes';

/** Grid geometry needed to partition dragged points into half-cell equivalence classes. */
export interface DragSnapGrid {
  readonly type?: 'square' | 'hex-horizontal' | 'hex-vertical' | undefined;
  readonly size: number;
  readonly offsetX?: number | undefined;
  readonly offsetY?: number | undefined;
}

/**
 * The fractional part of a coordinate's half cell, as an integer bucket; the modulo wraps 1.0
 * back to 0, so floating-point error at the boundary cannot split an equivalence class.
 */
const BUCKETS = 1e9;

function classKey(point: Point, grid: DragSnapGrid): string {
  const part = (u: number): number => Math.round((u - Math.floor(u)) * BUCKETS) % BUCKETS;
  const half = grid.size / 2;
  const fx = part((point.x - (grid.offsetX ?? 0)) / half);
  const fy = part((point.y - (grid.offsetY ?? 0)) / half);
  return `${fx},${fy}`;
}

/**
 * Picks one anchor point from `points` for a rigid translation against `grid`:
 * partitions points into equivalence classes by their fractional position modulo half a cell,
 * and returns the first point of the largest class (ties broken by first encountered).
 * On non-square or missing grids, falls back to the first point.
 */
export function pickEquivalenceAnchor(points: readonly Point[], grid: DragSnapGrid | null): Point | null {
  if (points.length === 0) return null;
  if (!grid || (grid.type !== undefined && grid.type !== 'square') || !(grid.size > 0)) {
    return points[0] ?? null;
  }
  const counts = new Map<string, number>();
  const anchors = new Map<string, Point>();
  for (const point of points) {
    const key = classKey(point, grid);
    counts.set(key, (counts.get(key) ?? 0) + 1);
    if (!anchors.has(key)) anchors.set(key, point);
  }
  let bestKey: string | null = null;
  let bestCount = 0;
  for (const [candidate, count] of counts) {
    if (count > bestCount) {
      bestKey = candidate;
      bestCount = count;
    }
  }
  return bestKey !== null ? anchors.get(bestKey) ?? null : null;
}

/**
 * Computes the snapped translation delta for a rigid multi-node drag using `anchor` and `snap`.
 */
export function snappedDragDelta(anchor: Point | null, drag: Point, snap: (world: Point) => Point): Point {
  if (!anchor) return drag;
  const target = snap({ x: anchor.x + drag.x, y: anchor.y + drag.y });
  return { x: target.x - anchor.x, y: target.y - anchor.y };
}
