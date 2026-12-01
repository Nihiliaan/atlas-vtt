import type { GridGeometry } from '../grid/gridDistance';
import { axialToPixel, createHexLayout, hexCircumradius, isHexGridType, type Point } from '../grid/hexGeometry';
import type { TerrainCell, TerrainCellCoord } from '../types/terrainTypes';
import { terrainCoordKey, terrainIndex, terrainList } from './terrainGrid';

const SQUARE_NEIGHBORS: readonly TerrainCellCoord[] = [
  { col: 1, row: 0 },
  { col: -1, row: 0 },
  { col: 0, row: 1 },
  { col: 0, row: -1 },
];

const HEX_NEIGHBORS: readonly TerrainCellCoord[] = [
  { col: 1, row: 0 },
  { col: 1, row: -1 },
  { col: 0, row: -1 },
  { col: -1, row: 0 },
  { col: -1, row: 1 },
  { col: 0, row: 1 },
];

/** Neighbor offsets for the active grid topology (4-connected square, 6-connected hex). */
export function gridNeighborOffsets(isHex: boolean): readonly TerrainCellCoord[] {
  return isHex ? HEX_NEIGHBORS : SQUARE_NEIGHBORS;
}

/**
 * Finds all existing `contourId`s on the level that overlap or touch `coords` AND share the
 * same `targetElevation`, so same-height contours auto-merge while different-height contours
 * can nest cleanly inside one another.
 */
export function findTouchingContourIds(
  cells: readonly TerrainCell[],
  coords: readonly TerrainCellCoord[],
  isHex: boolean,
  targetElevation?: number,
): Set<string> {
  const index = terrainIndex(cells);
  const neighbors = gridNeighborOffsets(isHex);
  const touching = new Set<string>();
  const matchesElev = (cell: TerrainCell | undefined): boolean =>
    targetElevation === undefined || (cell?.elevation ?? 0) === targetElevation;

  for (const { col, row } of coords) {
    const direct = index.byCoord.get(terrainCoordKey(col, row));
    if (direct?.contourId && matchesElev(direct)) touching.add(direct.contourId);
    for (const d of neighbors) {
      const neighbor = index.byCoord.get(terrainCoordKey(col + d.col, row + d.row));
      if (neighbor?.contourId && matchesElev(neighbor)) touching.add(neighbor.contourId);
    }
  }
  return touching;
}

/**
 * Computes the merged outer boundary segments (world pixels) for a set of cells belonging to
 * the same contour region. Internal shared edges between cells in the region are omitted so
 * merged contours automatically replace the old overlapping edges with the new outer boundary.
 */
export function contourBoundarySegments(
  grid: GridGeometry,
  coords: readonly TerrainCellCoord[],
): Array<{ readonly a: Point; readonly b: Point }> {
  if (coords.length === 0 || !(grid.size > 0)) return [];
  const occupied = new Set<string>(coords.map((c) => terrainCoordKey(c.col, c.row)));
  const segments: Array<{ readonly a: Point; readonly b: Point }> = [];

  if (isHexGridType(grid.type)) {
    const layout = createHexLayout(grid.type, grid.size, grid.offsetX ?? 0, grid.offsetY ?? 0);
    const isPointy = layout.orientation === 'pointy';
    const radius = hexCircumradius(layout.size);
    // Axial neighbor order matching the 6 hex edges
    const hexDirs: readonly TerrainCellCoord[] = [
      { col: 1, row: 0 },
      { col: 1, row: -1 },
      { col: 0, row: -1 },
      { col: -1, row: 0 },
      { col: -1, row: 1 },
      { col: 0, row: 1 },
    ];
    for (const { col, row } of coords) {
      const center = axialToPixel(layout, { q: col, r: row });
      const corners: Point[] = [];
      for (let i = 0; i < 6; i++) {
        const angle = (Math.PI / 180) * (60 * i - (isPointy ? 30 : 0));
        corners.push({ x: center.x + radius * Math.cos(angle), y: center.y + radius * Math.sin(angle) });
      }
      const edgeNeighbors: readonly TerrainCellCoord[] = [
        hexDirs[0]!, hexDirs[5]!, hexDirs[4]!, hexDirs[3]!, hexDirs[2]!, hexDirs[1]!,
      ];
      for (let i = 0; i < 6; i++) {
        const d = edgeNeighbors[i]!;
        if (!occupied.has(terrainCoordKey(col + d.col, row + d.row))) {
          segments.push({ a: corners[i]!, b: corners[(i + 1) % 6]! });
        }
      }
    }
    return segments;
  }

  const ox = grid.offsetX ?? 0;
  const oy = grid.offsetY ?? 0;
  const s = grid.size;
  for (const { col, row } of coords) {
    const x0 = ox + col * s;
    const y0 = oy + row * s;
    const x1 = x0 + s;
    const y1 = y0 + s;
    if (!occupied.has(terrainCoordKey(col, row - 1))) segments.push({ a: { x: x0, y: y0 }, b: { x: x1, y: y0 } });
    if (!occupied.has(terrainCoordKey(col + 1, row))) segments.push({ a: { x: x1, y: y0 }, b: { x: x1, y: y1 } });
    if (!occupied.has(terrainCoordKey(col, row + 1))) segments.push({ a: { x: x1, y: y1 }, b: { x: x0, y: y1 } });
    if (!occupied.has(terrainCoordKey(col - 1, row))) segments.push({ a: { x: x0, y: y1 }, b: { x: x0, y: y0 } });
  }
  return segments;
}

/** Collects all cells on a level belonging to `contourId`. */
export function cellsInContour(record: Record<string, TerrainCell> | undefined, contourId: string): TerrainCell[] {
  return terrainList(record).filter((cell) => cell.contourId === contourId);
}
