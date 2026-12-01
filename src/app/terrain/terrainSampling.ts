import type { GridGeometry } from '../grid/gridDistance';
import type { Point } from '../grid/hexGeometry';
import type { SubCellSample, TerrainCell, TerrainContour, TerrainStair } from '../types/terrainTypes';
import type { WallSegment } from '../types/wallTypes';
import { classifyPointInRing, ringBbox, sortContoursByPriority, topContourAtPoint } from './contourRing';
import { effectiveTerrainIndex } from './effectiveTerrain';
import { distancePointToSegment } from './stairGeometry';
import { contourList, terrainAtCell, worldPointToCellCoord } from './terrainGrid';

export interface SubCellCoord {
  /** Half-cell X index (`2 * col + dx`, `dx in {0,1,2}`). */
  readonly sx: number;
  /** Half-cell Y index (`2 * row + dy`, `dy in {0,1,2}`). */
  readonly sy: number;
}

export interface TerrainSamplingSource {
  readonly terrain?: Record<string, TerrainCell> | undefined;
  readonly contours?: Record<string, TerrainContour> | undefined;
  readonly terrainStairs?: Record<string, TerrainStair> | undefined;
  readonly walls?: Record<string, WallSegment> | undefined;
}

const BRUSH_RADIUS_FACTOR = [0.25, 0.5, 0.75, 1.0, 1.5] as const;

/** Canonical key for a half-grid sample coordinate (with optional wall-side disambiguation). */
export function subCellKey(sx: number, sy: number): string {
  return `${sx},${sy}`;
}

/** Circular brush radius in world pixels for `brushSize` (1..5); size 1 = 0.25 cells (edge/corner fine). */
export function subCellBrushRadius(grid: GridGeometry, brushSize: number): number {
  const idx = Math.max(0, Math.min(BRUSH_RADIUS_FACTOR.length - 1, Math.round(brushSize) - 1));
  return grid.size * BRUSH_RADIUS_FACTOR[idx]!;
}

/** Converts a world point to the nearest half-cell lattice coordinate (9 samples per cell). */
export function worldPointToHalfCell(grid: GridGeometry, p: Point): SubCellCoord {
  const half = grid.size * 0.5;
  const offsetX = grid.offsetX ?? 0;
  const offsetY = grid.offsetY ?? 0;
  return {
    sx: Math.round((p.x - offsetX) / half),
    sy: Math.round((p.y - offsetY) / half),
  };
}

/** Converts a half-cell coordinate back to world pixels. */
export function halfCellToWorldPoint(grid: GridGeometry, sub: SubCellCoord): Point {
  const half = grid.size * 0.5;
  return {
    x: (grid.offsetX ?? 0) + sub.sx * half,
    y: (grid.offsetY ?? 0) + sub.sy * half,
  };
}

function segmentsCross(a: Point, b: Point, c: Point, d: Point): boolean {
  const ccw = (p1: Point, p2: Point, p3: Point): number =>
    (p3.y - p1.y) * (p2.x - p1.x) - (p2.y - p1.y) * (p3.x - p1.x);
  const d1 = ccw(c, d, a);
  const d2 = ccw(c, d, b);
  const d3 = ccw(a, b, c);
  const d4 = ccw(a, b, d);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

/** Returns true if any closed wall blocks the line segment between `a` and `b`. */
export function wallBlocksSegment(a: Point, b: Point, walls: readonly WallSegment[]): boolean {
  for (const wall of walls) {
    if ((wall.type === 'door' || wall.type === 'secret-door') && wall.closed === false) continue;
    if (segmentsCross(a, b, wall.p1, wall.p2)) return true;
  }
  return false;
}

/** Returns the unit normal of the first closed wall passing through `p`, or null if none. */
export function wallNormalAtPoint(p: Point, walls: readonly WallSegment[], eps = 0.5): Point | null {
  for (const wall of walls) {
    if ((wall.type === 'door' || wall.type === 'secret-door') && wall.closed === false) continue;
    if (distancePointToSegment(p, wall.p1, wall.p2) <= eps) {
      const dx = wall.p2.x - wall.p1.x;
      const dy = wall.p2.y - wall.p1.y;
      const len = Math.hypot(dx, dy);
      if (len < 1e-3) return null;
      return { x: -dy / len, y: dx / len };
    }
  }
  return null;
}

/** Returns true when point `p` lies directly on a closed wall segment. */
export function pointOnClosedWall(p: Point, walls: readonly WallSegment[], eps = 0.5): boolean {
  return wallNormalAtPoint(p, walls, eps) !== null;
}

function sidePointToward(samplePt: Point, reference: Point): Point {
  const dx = reference.x - samplePt.x;
  const dy = reference.y - samplePt.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-3) return { x: samplePt.x + 1, y: samplePt.y };
  return { x: samplePt.x + dx / len, y: samplePt.y + dy / len };
}

/** Collects all half-grid samples along an open polyline (edge/corner/center line without filling whole cells). */
export function samplesAlongPolyline(
  grid: GridGeometry,
  polyline: readonly Point[],
  walls: readonly WallSegment[] = [],
  referenceSide?: Point,
): SubCellSample[] {
  if (polyline.length < 2 || !(grid.size > 0)) return [];
  const half = grid.size * 0.5;
  const stepPx = Math.max(3, half * 0.25);
  const tol = Math.max(2, half * 0.3);
  const seen = new Map<string, SubCellSample>();

  for (let i = 1; i < polyline.length; i++) {
    const a = polyline[i - 1]!;
    const b = polyline[i]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const steps = Math.max(1, Math.ceil(len / stepPx));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const pt = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      const sub = worldPointToHalfCell(grid, pt);
      const subWorld = halfCellToWorldPoint(grid, sub);
      if (Math.hypot(subWorld.x - pt.x, subWorld.y - pt.y) > tol) continue;
      if (referenceSide && wallBlocksSegment(referenceSide, subWorld, walls)) continue;
      const onWall = walls.length > 0 && pointOnClosedWall(subWorld, walls);
      const side = onWall && referenceSide ? sidePointToward(subWorld, referenceSide) : undefined;
      seen.set(subCellKey(sub.sx, sub.sy), {
        sx: sub.sx,
        sy: sub.sy,
        ...(side !== undefined && { side }),
      });
    }
  }
  return [...seen.values()];
}

/** Collects all half-grid samples inside or on the edge of a closed polygon. */
export function samplesInPolygon(grid: GridGeometry, polygon: readonly Point[]): SubCellSample[] {
  if (polygon.length < 3 || !(grid.size > 0)) return [];
  const box = ringBbox(polygon);
  const minSub = worldPointToHalfCell(grid, { x: box.minX, y: box.minY });
  const maxSub = worldPointToHalfCell(grid, { x: box.maxX, y: box.maxY });
  const out: SubCellSample[] = [];
  for (let sy = minSub.sy - 1; sy <= maxSub.sy + 1; sy++) {
    for (let sx = minSub.sx - 1; sx <= maxSub.sx + 1; sx++) {
      const w = halfCellToWorldPoint(grid, { sx, sy });
      if (classifyPointInRing(w, polygon, 1e-2, box) !== 'outside') {
        out.push({ sx, sy });
      }
    }
  }
  return out;
}

/** Collects all half-grid samples inside a circular brush, respecting closed wall barriers. */
export function samplesInCircle(
  grid: GridGeometry,
  centerWorld: Point,
  radiusPx: number,
  walls: readonly WallSegment[] = [],
): SubCellSample[] {
  if (!(grid.size > 0) || radiusPx <= 0) return [];
  const minSub = worldPointToHalfCell(grid, { x: centerWorld.x - radiusPx, y: centerWorld.y - radiusPx });
  const maxSub = worldPointToHalfCell(grid, { x: centerWorld.x + radiusPx, y: centerWorld.y + radiusPx });
  const out: SubCellSample[] = [];
  for (let sy = minSub.sy; sy <= maxSub.sy; sy++) {
    for (let sx = minSub.sx; sx <= maxSub.sx; sx++) {
      const w = halfCellToWorldPoint(grid, { sx, sy });
      if (Math.hypot(w.x - centerWorld.x, w.y - centerWorld.y) > radiusPx) continue;
      if (walls.length > 0 && wallBlocksSegment(centerWorld, w, walls)) continue;
      const onWall = walls.length > 0 && pointOnClosedWall(w, walls);
      const side = onWall ? sidePointToward(w, centerWorld) : undefined;
      out.push({ sx, sy, ...(side !== undefined && { side }) });
    }
  }
  return out;
}

/** Finds the highest-priority contour hitting `world` (via `samples`, `outer` ring, or `cells`), respecting walls. */
export function findHitContourAtWorld(
  contours: readonly TerrainContour[],
  grid: GridGeometry,
  world: Point,
  walls: readonly WallSegment[] = [],
): TerrainContour | undefined {
  const ordered = sortContoursByPriority(contours);
  const sub = worldPointToHalfCell(grid, world);
  for (let i = ordered.length - 1; i >= 0; i--) {
    const c = ordered[i]!;
    if (c.samples && c.samples.length > 0) {
      const match = c.samples.find((s) => {
        if (Math.abs(s.sx - sub.sx) > 1 || Math.abs(s.sy - sub.sy) > 1) return false;
        const sw = halfCellToWorldPoint(grid, s);
        if (Math.hypot(sw.x - world.x, sw.y - world.y) > grid.size * 0.45) return false;
        if (walls.length > 0 && wallBlocksSegment(world, s.side ?? sw, walls)) return false;
        return true;
      });
      if (match) return c;
    }
  }
  return topContourAtPoint(ordered, grid, world);
}

/**
 * Evaluates terrain elevation at `point` using the 9-point half-grid + wall-limit model:
 * - Only continuous across points not separated by a closed wall (`wallBlocksSegment`).
 * - Stairs take precedence, then highest-priority contour (`samples` / `outer` / `cells`), then painted cell.
 * - `sidePoint` disambiguates left/right limits when `point` lies directly on a wall or grid edge.
 */
export function elevationAtWorldPoint(
  point: Point,
  grid: GridGeometry,
  objects: TerrainSamplingSource,
  sidePoint?: Point,
): number {
  const probe = sidePoint ?? point;
  const walls = objects.walls ? Object.values(objects.walls) : [];
  const contours = contourList(objects.contours);

  const queryPt = walls.length > 0 && sidePoint && (pointOnClosedWall(point, walls) || wallBlocksSegment(sidePoint, point, walls))
    ? sidePoint
    : point;

  // Check explicit half-grid contour samples first (in reverse priority order)
  const ordered = sortContoursByPriority(contours);
  const qSub = worldPointToHalfCell(grid, point);
  for (let i = ordered.length - 1; i >= 0; i--) {
    const contour = ordered[i]!;
    if (!contour.samples || contour.samples.length === 0) continue;
    const hit = contour.samples.find((s) => {
      if (s.sx !== qSub.sx || s.sy !== qSub.sy) return false;
      if (walls.length > 0 && s.side && wallBlocksSegment(probe, s.side, walls)) return false;
      return true;
    });
    if (hit) return contour.elevation;
  }

  const resolved = effectiveTerrainIndex(grid, objects);
  const coord = worldPointToCellCoord(grid, queryPt);
  const cell = terrainAtCell(resolved, coord.col, coord.row);
  if (cell && cell.elevation !== undefined) {
    return cell.elevation;
  }

  const hitContour = topContourAtPoint(ordered, grid, queryPt);
  if (hitContour) {
    const center = {
      x: (grid.offsetX ?? 0) + (coord.col + 0.5) * grid.size,
      y: (grid.offsetY ?? 0) + (coord.row + 0.5) * grid.size,
    };
    if (!wallBlocksSegment(probe, center, walls)) {
      return hitContour.elevation;
    }
  }

  return 0;
}
