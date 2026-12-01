import type { GridGeometry } from '../grid/gridDistance';
import { axialRound, axialToPixel, createHexLayout, isHexGridType, pixelToAxial, type Point } from '../grid/hexGeometry';
import type { SubCellSample, TerrainCell, TerrainCellCoord, TerrainContour, TerrainStair } from '../types/terrainTypes';
import { isRecord } from '../utils/guards';

const lists = new WeakMap<object, TerrainCell[]>();
const indexes = new WeakMap<readonly TerrainCell[], TerrainIndex>();
const NONE: TerrainCell[] = [];

export interface TerrainIndex {
  readonly cells: readonly TerrainCell[];
  readonly byCoord: ReadonlyMap<string, TerrainCell>;
}

/** Canonical coordinate key for a grid cell (`col,row` for square, `q,r` for hex). */
export function terrainCoordKey(col: number, row: number): string {
  return `${col},${row}`;
}

/** Canonical object id for a terrain cell on `level` ('' for base/single-level). */
export function terrainCellId(col: number, row: number, level?: string): string {
  return level ? `terrain:${level}:${col},${row}` : `terrain:${col},${row}`;
}

/** Converts a world pixel point to its grid cell coordinate (`col,row` or hex `q,r`). */
export function worldPointToCellCoord(grid: GridGeometry, point: Point): TerrainCellCoord {
  if (isHexGridType(grid.type)) {
    const layout = createHexLayout(grid.type, grid.size, grid.offsetX ?? 0, grid.offsetY ?? 0);
    const hex = axialRound(pixelToAxial(layout, point));
    return { col: hex.q, row: hex.r };
  }
  const offsetX = grid.offsetX ?? 0;
  const offsetY = grid.offsetY ?? 0;
  return {
    col: Math.floor((point.x - offsetX) / grid.size),
    row: Math.floor((point.y - offsetY) / grid.size),
  };
}

/** Returns the world pixel centre of a grid cell coordinate. */
export function cellCoordToWorldCenter(grid: GridGeometry, col: number, row: number): Point {
  if (isHexGridType(grid.type)) {
    const layout = createHexLayout(grid.type, grid.size, grid.offsetX ?? 0, grid.offsetY ?? 0);
    return axialToPixel(layout, { q: col, r: row });
  }
  return {
    x: (grid.offsetX ?? 0) + (col + 0.5) * grid.size,
    y: (grid.offsetY ?? 0) + (row + 0.5) * grid.size,
  };
}

/** Whether a terrain cell carries any non-default state worth persisting. */
export function isNonEmptyTerrainCell(cell: Pick<TerrainCell, 'elevation' | 'typeId' | 'contourId'>): boolean {
  return (cell.elevation !== undefined && cell.elevation !== 0) || cell.typeId !== undefined || cell.contourId !== undefined;
}

function readTerrainCell(id: string, value: unknown): TerrainCell | null {
  if (!isRecord(value)) return null;
  const { col, row, elevation, typeId, contourId, level } = value;
  if (typeof col !== 'number' || !Number.isInteger(col) || typeof row !== 'number' || !Number.isInteger(row)) return null;
  const validElev = typeof elevation === 'number' && Number.isFinite(elevation) && elevation !== 0 ? elevation : undefined;
  const validType = typeof typeId === 'string' && typeId.length > 0 ? typeId : undefined;
  const validContour = typeof contourId === 'string' && contourId.length > 0 ? contourId : undefined;
  if (validElev === undefined && validType === undefined && validContour === undefined) return null;
  return {
    id,
    kind: 'terrain',
    col,
    row,
    ...(validElev !== undefined && { elevation: validElev }),
    ...(validType !== undefined && { typeId: validType }),
    ...(validContour !== undefined && { contourId: validContour }),
    ...(typeof level === 'string' && { level }),
  };
}

/** Reads and caches valid terrain cells from a level's record. */
export function terrainList(record: Record<string, TerrainCell> | undefined): TerrainCell[] {
  if (!isRecord(record)) return NONE;
  let list = lists.get(record);
  if (!list) {
    list = [];
    for (const [id, value] of Object.entries(record)) {
      const cell = readTerrainCell(id, value);
      if (cell) list.push(cell);
    }
    lists.set(record, list);
  }
  return list;
}

/** Builds and caches an O(1) coordinate lookup index for `cells`. */
export function terrainIndex(cells: readonly TerrainCell[]): TerrainIndex {
  let index = indexes.get(cells);
  if (!index) {
    const byCoord = new Map<string, TerrainCell>();
    for (const cell of cells) byCoord.set(terrainCoordKey(cell.col, cell.row), cell);
    index = { cells, byCoord };
    indexes.set(cells, index);
  }
  return index;
}

/** Looks up the terrain cell at `(col, row)`, or undefined if plain ground. */
export function terrainAtCell(index: TerrainIndex, col: number, row: number): TerrainCell | undefined {
  return index.byCoord.get(terrainCoordKey(col, row));
}

/** Returns the absolute ground elevation at `(col, row)` in game units (0 if unset). */
export function terrainElevationAtCell(index: TerrainIndex, col: number, row: number): number {
  return index.byCoord.get(terrainCoordKey(col, row))?.elevation ?? 0;
}

/** Validates persisted `objects.terrain` from a map file, keeping it untouched if valid. */
export function terrainFromFile(value: unknown): Record<string, TerrainCell> | undefined {
  return isRecord(value) ? (value as Record<string, TerrainCell>) : undefined;
}

/** Validates persisted `objects.contours` from a map file. */
export function contoursFromFile(value: unknown): Record<string, TerrainContour> | undefined {
  return isRecord(value) ? (value as Record<string, TerrainContour>) : undefined;
}

/** Validates persisted `objects.terrainStairs` from a map file. */
export function terrainStairsFromFile(value: unknown): Record<string, TerrainStair> | undefined {
  return isRecord(value) ? (value as Record<string, TerrainStair>) : undefined;
}

/** Reads valid `TerrainContour` entities from a level's record. */
export function contourList(record: Record<string, TerrainContour> | undefined): TerrainContour[] {
  if (!isRecord(record)) return [];
  const out: TerrainContour[] = [];
  for (const [id, raw] of Object.entries(record)) {
    if (!isRecord(raw) || typeof raw.elevation !== 'number' || !Array.isArray(raw.cells)) continue;
    out.push({
      id,
      kind: 'contour',
      elevation: raw.elevation,
      closed: raw.closed !== false,
      cells: raw.cells as TerrainCellCoord[],
      ...(Array.isArray(raw.outer) && { outer: raw.outer as Point[] }),
      ...(typeof raw.priority === 'number' && { priority: raw.priority }),
      ...(Array.isArray(raw.samples) && { samples: raw.samples as SubCellSample[] }),
      ...(Array.isArray(raw.polyline) && { polyline: raw.polyline as Point[] }),
      ...(raw.sideSign === 1 || raw.sideSign === -1 ? { sideSign: raw.sideSign } : {}),
      ...(typeof raw.level === 'string' && { level: raw.level }),
    });
  }
  return out;
}

/** Reads valid `TerrainStair` entities from a level's record. */
export function terrainStairList(record: Record<string, TerrainStair> | undefined): TerrainStair[] {
  if (!isRecord(record)) return [];
  const out: TerrainStair[] = [];
  for (const [id, raw] of Object.entries(record)) {
    if (
      !isRecord(raw)
      || typeof raw.startContourId !== 'string'
      || typeof raw.endContourId !== 'string'
      || !Array.isArray(raw.leftRail)
      || !Array.isArray(raw.rightRail)
    ) continue;
    out.push({
      id,
      kind: 'terrain-stair',
      startContourId: raw.startContourId,
      endContourId: raw.endContourId,
      leftRail: raw.leftRail as Point[],
      rightRail: raw.rightRail as Point[],
      ...(typeof raw.typeId === 'string' && { typeId: raw.typeId }),
      ...(typeof raw.level === 'string' && { level: raw.level }),
    });
  }
  return out;
}
