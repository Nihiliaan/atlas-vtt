import type { GridGeometry } from '../grid/gridDistance';
import type { Point } from '../grid/hexGeometry';
import type { TerrainContour } from '../types/terrainTypes';
import { distancePointToSegment } from './stairGeometry';

export interface RingBbox {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

export type RingClassification = 'outside' | 'on-edge' | 'inside';

/** Computes the axis-aligned bounding box of a closed polygon ring. */
export function ringBbox(ring: readonly Point[]): RingBbox {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const pt of ring) {
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
  }
  return { minX, minY, maxX, maxY };
}

/** Removes collinear intermediate vertices from a closed ring. */
export function simplifyRing(ring: readonly Point[], eps = 0.5): Point[] {
  if (ring.length <= 3) return ring.map((p) => ({ x: p.x, y: p.y }));
  const out: Point[] = [];
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const prev = ring[(i - 1 + n) % n]!;
    const curr = ring[i]!;
    const next = ring[(i + 1) % n]!;
    if (distancePointToSegment(curr, prev, next) > eps) {
      out.push({ x: curr.x, y: curr.y });
    }
  }
  return out.length >= 3 ? out : ring.map((p) => ({ x: p.x, y: p.y }));
}

/**
 * Fast 3-step point-in-ring test:
 * 1. AABB bounding-box rejection
 * 2. Exact on-edge check (with fast orthogonal shortcut)
 * 3. Ray-casting odd/even parity test
 */
export function classifyPointInRing(
  p: Point,
  ring: readonly Point[],
  eps = 1e-2,
  bbox?: RingBbox,
): RingClassification {
  const n = ring.length;
  if (n < 3) return 'outside';
  const box = bbox ?? ringBbox(ring);
  if (p.x < box.minX - eps || p.x > box.maxX + eps || p.y < box.minY - eps || p.y > box.maxY + eps) {
    return 'outside';
  }

  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const a = ring[j]!;
    const b = ring[i]!;

    // Fast on-edge check
    if (Math.abs(a.x - b.x) <= eps) {
      if (Math.abs(p.x - a.x) <= eps && p.y >= Math.min(a.y, b.y) - eps && p.y <= Math.max(a.y, b.y) + eps) {
        return 'on-edge';
      }
    } else if (Math.abs(a.y - b.y) <= eps) {
      if (Math.abs(p.y - a.y) <= eps && p.x >= Math.min(a.x, b.x) - eps && p.x <= Math.max(a.x, b.x) + eps) {
        return 'on-edge';
      }
    } else if (distancePointToSegment(p, a, b) <= eps) {
      return 'on-edge';
    }

    // Ray-casting along +X
    if ((a.y > p.y) !== (b.y > p.y)) {
      const intersectX = Math.abs(a.x - b.x) <= eps
        ? a.x
        : a.x + ((p.y - a.y) * (b.x - a.x)) / (b.y - a.y);
      if (p.x < intersectX) inside = !inside;
    }
  }

  return inside ? 'inside' : 'outside';
}

/** Sorts contours by ascending priority (lowest first, highest/latest last). */
export function sortContoursByPriority(contours: readonly TerrainContour[]): TerrainContour[] {
  return [...contours].sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0));
}

/**
 * Returns the highest-priority contour containing `p` (inside or on-edge),
 * checking `outer` ring first and falling back to `cells` when `outer` is absent.
 */
export function topContourAtPoint(
  contours: readonly TerrainContour[],
  grid: GridGeometry,
  p: Point,
): TerrainContour | undefined {
  const ordered = sortContoursByPriority(contours);
  const offsetX = grid.offsetX ?? 0;
  const offsetY = grid.offsetY ?? 0;
  const size = grid.size;
  for (let i = ordered.length - 1; i >= 0; i--) {
    const contour = ordered[i]!;
    if (contour.outer && contour.outer.length >= 3) {
      if (classifyPointInRing(p, contour.outer) !== 'outside') return contour;
      continue;
    }
    const col = Math.floor((p.x - offsetX) / size);
    const row = Math.floor((p.y - offsetY) / size);
    if (contour.cells.some((c) => c.col === col && c.row === row)) return contour;
  }
  return undefined;
}
