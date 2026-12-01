import type { Point } from '../types/visionTypes';
import type { WallChannel, WallSegment } from '../types/wallTypes';
import { blocksFrom } from './wallReach';

/** Vertical span `[bottom, top]` of a wall in game units. */
export interface WallElevationInterval {
  readonly bottom: number;
  readonly top: number;
}

/** 3D point in world XY pixels and game-unit Z elevation. */
export interface Point3D extends Point {
  readonly z: number;
}

const EPS = 1e-5;

/**
 * Returns the `[bottom, top]` vertical interval of `wall` in game units, or `null` when the wall
 * is full-height (unbounded vertically).
 */
export function wallElevationInterval(wall: Pick<WallSegment, 'bottomElevation' | 'topElevation' | 'height'>): WallElevationInterval | null {
  const hasBottom = typeof wall.bottomElevation === 'number' && Number.isFinite(wall.bottomElevation);
  const hasTop = typeof wall.topElevation === 'number' && Number.isFinite(wall.topElevation);
  if (hasBottom || hasTop) {
    const rawBottom = hasBottom ? wall.bottomElevation! : -Infinity;
    const rawTop = hasTop ? wall.topElevation! : Infinity;
    return rawBottom <= rawTop ? { bottom: rawBottom, top: rawTop } : { bottom: rawTop, top: rawBottom };
  }
  if (typeof wall.height === 'number' && Number.isFinite(wall.height)) {
    return wall.height >= 0 ? { bottom: 0, top: wall.height } : { bottom: wall.height, top: 0 };
  }
  return null;
}

/** True when `wall` occupies a finite vertical span (terrain cliff, low wall, or elevated gap wall). */
export function isFiniteHeightWall(wall: Pick<WallSegment, 'bottomElevation' | 'topElevation' | 'height'>): boolean {
  return wallElevationInterval(wall) !== null;
}

/**
 * Returns the 2D intersection parameter `u` along `S -> T` (`0 < u < 1`) if segment `ST` crosses
 * `wall.p1 -> wall.p2`, or `null` when they do not cross.
 */
function segmentCrossingParam(sx: number, sy: number, tx: number, ty: number, wall: WallSegment): number | null {
  const rx = tx - sx;
  const ry = ty - sy;
  const wx = wall.p2.x - wall.p1.x;
  const wy = wall.p2.y - wall.p1.y;
  const denom = rx * wy - ry * wx;
  if (Math.abs(denom) < 1e-9) return null;
  const dx = wall.p1.x - sx;
  const dy = wall.p1.y - sy;
  const u = (dx * wy - dy * wx) / denom;
  const v = (dx * ry - dy * rx) / denom;
  if (u <= EPS || u >= 1 - EPS || v < -EPS || v > 1 + EPS) return null;
  return u;
}

/**
 * True when `wall` blocks the 3D ray from `origin` to `target` for `channel`.
 * A finite-height wall blocks iff the interpolated ray elevation `z(u)` at the crossing falls
 * within `[bottom, top]`.
 */
export function rayBlocksIn3D(origin: Point3D, target: Point3D, wall: WallSegment, channel?: WallChannel): boolean {
  if (!blocksFrom(wall, origin, channel)) return false;
  const u = segmentCrossingParam(origin.x, origin.y, target.x, target.y, wall);
  if (u === null) return false;
  const interval = wallElevationInterval(wall);
  if (!interval) return true;
  const zAtWall = origin.z + u * (target.z - origin.z);
  return zAtWall >= interval.bottom - EPS && zAtWall <= interval.top + EPS;
}

/** True when no wall in `walls` blocks the 3D line of sight from `origin` to `target` for `channel`. */
export function losClear3D(origin: Point3D, target: Point3D, walls: readonly WallSegment[], channel?: WallChannel): boolean {
  for (const wall of walls) {
    if (rayBlocksIn3D(origin, target, wall, channel)) return false;
  }
  return true;
}
