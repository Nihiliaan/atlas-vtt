import type { GridGeometry } from '../grid/gridDistance';
import type { TerrainCell, TerrainContour, TerrainStair } from '../types/terrainTypes';
import { resolveStairCells } from './stairGeometry';
import { contourList, terrainCellId, terrainCoordKey, terrainIndex, terrainList, terrainStairList, type TerrainIndex } from './terrainGrid';

export interface EffectiveTerrainSource {
  readonly terrain?: Record<string, TerrainCell> | undefined;
  readonly contours?: Record<string, TerrainContour> | undefined;
  readonly terrainStairs?: Record<string, TerrainStair> | undefined;
}

/**
 * Resolves the effective terrain index for a level by layering:
 * 1. Base painted `terrain` cells (terrain types + non-contour heights)
 * 2. Persistent `contours` entities (elevation-only, authoritative over painted heights)
 * 3. Persistent `terrainStairs` entities (1ft-precision dynamic interpolation between connected contours)
 */
export function effectiveTerrainIndex(
  grid: GridGeometry | null | undefined,
  objects: EffectiveTerrainSource,
): TerrainIndex {
  const baseCells = terrainList(objects.terrain);
  const contours = contourList(objects.contours);
  const stairs = terrainStairList(objects.terrainStairs);

  if (contours.length === 0 && stairs.length === 0) {
    return terrainIndex(baseCells);
  }

  const merged = new Map<string, TerrainCell>();
  for (const cell of baseCells) {
    merged.set(terrainCoordKey(cell.col, cell.row), cell);
  }

  const contourById = new Map<string, TerrainContour>();
  // Apply contour entities (elevation-only: preserves any existing cell typeId)
  for (const contour of contours) {
    contourById.set(contour.id, contour);
    for (const coord of contour.cells) {
      const key = terrainCoordKey(coord.col, coord.row);
      const prev = merged.get(key);
      merged.set(key, {
        id: prev?.id ?? terrainCellId(coord.col, coord.row, contour.level),
        kind: 'terrain',
        col: coord.col,
        row: coord.row,
        elevation: contour.elevation,
        contourId: contour.id,
        ...(prev?.typeId !== undefined && { typeId: prev.typeId }),
        ...(contour.level !== undefined && { level: contour.level }),
      });
    }
    if (contour.cells.length === 0 && contour.samples) {
      for (const s of contour.samples) {
        if (s.sx % 2 === 0 || s.sy % 2 === 0) continue;
        const col = (s.sx - 1) / 2;
        const row = (s.sy - 1) / 2;
        const key = terrainCoordKey(col, row);
        const prev = merged.get(key);
        merged.set(key, {
          id: prev?.id ?? terrainCellId(col, row, contour.level),
          kind: 'terrain',
          col,
          row,
          elevation: contour.elevation,
          contourId: contour.id,
          ...(prev?.typeId !== undefined && { typeId: prev.typeId }),
          ...(contour.level !== undefined && { level: contour.level }),
        });
      }
    }
  }

  // Apply stair entities dynamically from their connected contour elevations (1ft precision)
  if (grid && grid.size > 0) {
    for (const stair of stairs) {
      const startContour = contourById.get(stair.startContourId);
      const endContour = contourById.get(stair.endContourId);
      if (!startContour || !endContour) continue;
      const resolved = resolveStairCells(
        grid,
        stair.leftRail,
        stair.rightRail,
        startContour.elevation,
        endContour.elevation,
        stair.typeId,
      );
      for (const cell of resolved) {
        const key = terrainCoordKey(cell.col, cell.row);
        const prev = merged.get(key);
        merged.set(key, {
          id: prev?.id ?? terrainCellId(cell.col, cell.row, stair.level),
          kind: 'terrain',
          col: cell.col,
          row: cell.row,
          elevation: cell.elevation,
          ...(cell.typeId !== undefined ? { typeId: cell.typeId } : prev?.typeId !== undefined ? { typeId: prev.typeId } : {}),
          ...(stair.level !== undefined && { level: stair.level }),
        });
      }
    }
  }

  return terrainIndex([...merged.values()]);
}
