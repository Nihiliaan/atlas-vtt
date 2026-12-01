import type { GridGeometry } from '../grid/gridDistance';
import type { Point } from '../grid/hexGeometry';
import type { TerrainCellCoord, TerrainCellInput } from '../types/terrainTypes';
import { pointInPolygon } from '../vision/visibility';
import { cellCoordToWorldCenter, terrainCoordKey, worldPointToCellCoord } from './terrainGrid';

/** Shortest Euclidean distance from point `p` to segment `a-b`. */
export function distancePointToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Shortest Euclidean distance from point `p` to an open polyline. */
export function distancePointToPolyline(p: Point, polyline: readonly Point[]): number {
  if (polyline.length === 0) return Infinity;
  if (polyline.length === 1) return Math.hypot(p.x - polyline[0]!.x, p.y - polyline[0]!.y);
  let best = Infinity;
  for (let i = 1; i < polyline.length; i++) {
    const d = distancePointToSegment(p, polyline[i - 1]!, polyline[i]!);
    if (d < best) best = d;
  }
  return best;
}

/**
 * Returns all grid cells whose centres lie inside `polygon` (closed world-pixel polygon).
 * Works for both square and hex grids.
 */
export function cellsInPolygon(grid: GridGeometry, polygon: readonly Point[]): TerrainCellCoord[] {
  if (polygon.length < 3 || !(grid.size > 0)) return [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const pt of polygon) {
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
  }

  const topLeft = worldPointToCellCoord(grid, { x: minX - grid.size, y: minY - grid.size });
  const bottomRight = worldPointToCellCoord(grid, { x: maxX + grid.size, y: maxY + grid.size });
  const minCol = Math.min(topLeft.col, bottomRight.col) - 1;
  const maxCol = Math.max(topLeft.col, bottomRight.col) + 1;
  const minRow = Math.min(topLeft.row, bottomRight.row) - 1;
  const maxRow = Math.max(topLeft.row, bottomRight.row) + 1;

  const polyCopy = [...polygon];
  const result: TerrainCellCoord[] = [];
  for (let row = minRow; row <= maxRow; row++) {
    for (let col = minCol; col <= maxCol; col++) {
      const center = cellCoordToWorldCenter(grid, col, row);
      if (pointInPolygon(center, polyCopy)) result.push({ col, row });
    }
  }
  return result;
}

/**
 * Collects a 1-cell-deep strip along one side (`sideSign`: 1 or -1) of an open contour polyline.
 */
export function cellsAlongOpenContour(
  grid: GridGeometry,
  polyline: readonly Point[],
  sideSign: 1 | -1,
): TerrainCellCoord[] {
  if (polyline.length < 2 || !(grid.size > 0)) return [];
  const seen = new Map<string, TerrainCellCoord>();
  const stepPx = Math.max(4, grid.size / 4);
  for (let i = 1; i < polyline.length; i++) {
    const a = polyline[i - 1]!;
    const b = polyline[i]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len === 0) continue;
    const nx = (-dy / len) * sideSign * (grid.size * 0.5);
    const ny = (dx / len) * sideSign * (grid.size * 0.5);
    const samples = Math.max(2, Math.ceil(len / stepPx));
    for (let s = 0; s < samples; s++) {
      const t = (s + 0.5) / samples;
      const coord = worldPointToCellCoord(grid, {
        x: a.x + dx * t + nx,
        y: a.y + dy * t + ny,
      });
      seen.set(terrainCoordKey(coord.col, coord.row), coord);
    }
  }
  return [...seen.values()];
}

export interface StairSlopeOptions {
  readonly bottomEdge: readonly Point[];
  readonly topEdge: readonly Point[];
  readonly leftRail: readonly Point[];
  readonly rightRail: readonly Point[];
  readonly startElevation: number;
  readonly endElevation: number;
  /** Optional step increment (e.g. `unitDistance` = 5ft) to snap interpolated heights to discrete steps. */
  readonly stepSize?: number | undefined;
  readonly typeId?: string | undefined;
}

function orientEdgeFrom(anchor: Point, edge: readonly Point[]): Point[] {
  const first = edge[0]!;
  const last = edge[edge.length - 1]!;
  const dFirst = Math.hypot(first.x - anchor.x, first.y - anchor.y);
  const dLast = Math.hypot(last.x - anchor.x, last.y - anchor.y);
  return dFirst <= dLast ? [...edge] : [...edge].reverse();
}

function polylineArcTable(pts: readonly Point[]): { cum: number[]; total: number } {
  const cum = [0];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    total += Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y);
    cum.push(total);
  }
  return { cum, total };
}

function pointAtArcFraction(pts: readonly Point[], table: { cum: number[]; total: number }, u: number): Point {
  if (pts.length === 0) return { x: 0, y: 0 };
  if (pts.length === 1 || table.total <= 0) return pts[0]!;
  const target = Math.max(0, Math.min(1, u)) * table.total;
  for (let i = 1; i < pts.length; i++) {
    if (target <= table.cum[i]! || i === pts.length - 1) {
      const segLen = table.cum[i]! - table.cum[i - 1]!;
      const t = segLen > 0 ? (target - table.cum[i - 1]!) / segLen : 0;
      const a = pts[i - 1]!;
      const b = pts[i]!;
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }
  }
  return pts[pts.length - 1]!;
}

/**
 * Builds a closed stair/slope region from two contour ends (`bottomEdge`, `topEdge`) and two
 * arbitrary side rails (`leftRail`, `rightRail`), auto-orienting each edge so the loop never
 * self-intersects, then interpolates every enclosed cell's height using arc-length cross-sections
 * `leftRail(u) <-> rightRail(u)` (`u in [0, 1]`). Supports straight, curved, and spiral stairs.
 */
export function interpolateStairCells(grid: GridGeometry, options: StairSlopeOptions): TerrainCellInput[] {
  const { bottomEdge, topEdge, leftRail, rightRail, startElevation, endElevation, stepSize, typeId } = options;
  if (bottomEdge.length < 2 || topEdge.length < 2 || leftRail.length < 2 || rightRail.length < 2) return [];

  // Auto-orient rails and topEdge so they chain cleanly without creating a bowtie self-intersection
  const bEnd = bottomEdge[bottomEdge.length - 1]!;
  const bStart = bottomEdge[0]!;
  const r1DistToEnd = Math.min(
    Math.hypot(rightRail[0]!.x - bEnd.x, rightRail[0]!.y - bEnd.y),
    Math.hypot(rightRail[rightRail.length - 1]!.x - bEnd.x, rightRail[rightRail.length - 1]!.y - bEnd.y),
  );
  const l1DistToEnd = Math.min(
    Math.hypot(leftRail[0]!.x - bEnd.x, leftRail[0]!.y - bEnd.y),
    Math.hypot(leftRail[leftRail.length - 1]!.x - bEnd.x, leftRail[leftRail.length - 1]!.y - bEnd.y),
  );
  const firstRailRaw = r1DistToEnd <= l1DistToEnd ? rightRail : leftRail;
  const secondRailRaw = r1DistToEnd <= l1DistToEnd ? leftRail : rightRail;

  const firstRail = orientEdgeFrom(bEnd, firstRailRaw);
  const orientedTop = orientEdgeFrom(firstRail[firstRail.length - 1]!, topEdge);
  const secondRailStart = orientEdgeFrom(orientedTop[orientedTop.length - 1]!, secondRailRaw);
  const secondRail = Math.hypot(secondRailStart[secondRailStart.length - 1]!.x - bStart.x, secondRailStart[secondRailStart.length - 1]!.y - bStart.y)
    <= Math.hypot(secondRailStart[0]!.x - bStart.x, secondRailStart[0]!.y - bStart.y)
    ? secondRailStart
    : [...secondRailStart].reverse();

  const polygon: Point[] = [
    ...bottomEdge,
    ...firstRail,
    ...orientedTop,
    ...secondRail,
  ];

  // Parameterize both rails in the start->end direction for arc-length cross-section sampling
  const railA = firstRail;
  const railB = [...secondRail].reverse();
  const tableA = polylineArcTable(railA);
  const tableB = polylineArcTable(railB);
  const maxLen = Math.max(tableA.total, tableB.total);
  const samples = Math.max(24, Math.ceil(maxLen / Math.max(4, grid.size * 0.2)));
  const sections: { u: number; a: Point; b: Point }[] = [];
  for (let i = 0; i <= samples; i++) {
    const u = i / samples;
    sections.push({
      u,
      a: pointAtArcFraction(railA, tableA, u),
      b: pointAtArcFraction(railB, tableB, u),
    });
  }

  const cells = cellsInPolygon(grid, polygon);
  return cells.map(({ col, row }) => {
    const p = cellCoordToWorldCenter(grid, col, row);
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < sections.length; i++) {
      const s = sections[i]!;
      const d = distancePointToSegment(p, s.a, s.b);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    const u = sections[bestIdx]!.u;
    const raw = startElevation + (endElevation - startElevation) * u;
    const elevation = stepSize && stepSize > 0
      ? Math.round(raw / stepSize) * stepSize
      : Math.round(raw * 100) / 100;
    return {
      col,
      row,
      elevation,
      ...(typeId !== undefined && { typeId }),
    };
  });
}

/**
 * Computes interpolated stair cells (1ft precision) from a persistent `TerrainStair`
 * entity (`leftRail`, `rightRail`) and its two connected contour elevations.
 */
export function resolveStairCells(
  grid: GridGeometry,
  leftRail: readonly Point[],
  rightRail: readonly Point[],
  startElevation: number,
  endElevation: number,
  typeId?: string,
): TerrainCellInput[] {
  if (leftRail.length < 2 || rightRail.length < 2) return [];
  // Auto-orient rightRail to run in the same start->end direction as leftRail so
  // bottomEdge and topEdge never cross into a bowtie regardless of draw direction.
  const lStart = leftRail[0]!;
  const lEnd = leftRail[leftRail.length - 1]!;
  const rStart = rightRail[0]!;
  const rEnd = rightRail[rightRail.length - 1]!;
  const sameDirDist = Math.hypot(lStart.x - rStart.x, lStart.y - rStart.y)
    + Math.hypot(lEnd.x - rEnd.x, lEnd.y - rEnd.y);
  const flippedDirDist = Math.hypot(lStart.x - rEnd.x, lStart.y - rEnd.y)
    + Math.hypot(lEnd.x - rStart.x, lEnd.y - rStart.y);
  const orientedRight = sameDirDist <= flippedDirDist ? rightRail : [...rightRail].reverse();

  const bottomEdge: Point[] = [leftRail[0]!, orientedRight[0]!];
  const topEdge: Point[] = [leftRail[leftRail.length - 1]!, orientedRight[orientedRight.length - 1]!];
  return interpolateStairCells(grid, {
    bottomEdge,
    topEdge,
    leftRail,
    rightRail: orientedRight,
    startElevation,
    endElevation,
    stepSize: 1,
    typeId,
  });
}
