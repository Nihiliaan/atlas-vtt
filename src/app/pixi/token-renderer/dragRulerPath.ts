import type { Point } from '../../grid/hexGeometry';
import { reaches, type MoveWalls } from '../../online/movement';

const SAME_POINT_PX = 0.5;
const COLLINEAR_TOLERANCE_PX = 0.5;

export function sameRulerPoint(a: Point, b: Point): boolean {
  return Math.abs(a.x - b.x) < SAME_POINT_PX && Math.abs(a.y - b.y) < SAME_POINT_PX;
}

/**
 * Whether `b` lies strictly on the straight line segment between `a` and `c` (within 0.5 px),
 * so removing `b` leaves the exact same path without losing any turn or backtrack.
 */
export function isCollinearBetween(a: Point, b: Point, c: Point): boolean {
  const acx = c.x - a.x;
  const acy = c.y - a.y;
  const lenSq = acx * acx + acy * acy;
  if (lenSq < SAME_POINT_PX * SAME_POINT_PX) return false;
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const dot = abx * acx + aby * acy;
  if (dot <= 0 || dot >= lenSq) return false;
  const cross = Math.abs(abx * acy - aby * acx);
  return cross / Math.sqrt(lenSq) < COLLINEAR_TOLERANCE_PX;
}

/**
 * Removes redundant intermediate waypoints (both automatic and manual) that lie collinearly
 * on the straight line between their neighbors (or between the last waypoint and `landing`),
 * keeping `autoIndices` aligned with the remaining `waypoints`.
 */
export function pruneCollinearWaypoints(
  waypoints: Point[],
  landing: Point | null,
  autoIndices: Set<number>,
): void {
  if (waypoints.length < 2) return;
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 1; i < waypoints.length; i++) {
      const prev = waypoints[i - 1]!;
      const curr = waypoints[i]!;
      const next = i + 1 < waypoints.length ? waypoints[i + 1]! : landing;
      if (!next) continue;
      if (isCollinearBetween(prev, curr, next)) {
        waypoints.splice(i, 1);
        const shifted = new Set<number>();
        for (const idx of autoIndices) {
          if (idx < i) shifted.add(idx);
          else if (idx > i) shifted.add(idx - 1);
        }
        autoIndices.clear();
        for (const idx of shifted) autoIndices.add(idx);
        changed = true;
        break;
      }
    }
  }
}

/**
 * Finds the tightest unobstructed snapped cell around a blocking wall endpoint (corner)
 * that connects `from -> corner -> to` without crossing walls.
 */
export function findWallCornerWaypoint(
  walls: MoveWalls,
  from: Point,
  to: Point,
  snap: (p: Point) => Point,
  gridSize: number,
): Point | null {
  const pad = gridSize * 3;
  const minX = Math.min(from.x, to.x) - pad;
  const maxX = Math.max(from.x, to.x) + pad;
  const minY = Math.min(from.y, to.y) - pad;
  const maxY = Math.max(from.y, to.y) + pad;

  const seen = new Map<string, Point>();
  const offsets = [-0.5, 0.5, -1, 1];
  for (let i = 0; i < walls.lines.length; i += 4) {
    for (let k = 0; k < 2; k++) {
      const ex = walls.lines[i + k * 2]!;
      const ey = walls.lines[i + k * 2 + 1]!;
      if (ex < minX || ex > maxX || ey < minY || ey > maxY) continue;
      for (const dy of offsets) {
        for (const dx of offsets) {
          const cand = snap({ x: ex + dx * gridSize, y: ey + dy * gridSize });
          const key = `${Math.round(cand.x)},${Math.round(cand.y)}`;
          if (!seen.has(key)) seen.set(key, cand);
        }
      }
    }
  }

  let best: Point | null = null;
  let bestLen = Infinity;
  for (const cand of seen.values()) {
    if (sameRulerPoint(cand, from) || sameRulerPoint(cand, to)) continue;
    if (!reaches(walls, from, cand) || !reaches(walls, cand, to)) continue;
    const len = Math.hypot(cand.x - from.x, cand.y - from.y) + Math.hypot(to.x - cand.x, to.y - cand.y);
    if (len < bestLen) {
      bestLen = len;
      best = cand;
    }
  }
  return best;
}
