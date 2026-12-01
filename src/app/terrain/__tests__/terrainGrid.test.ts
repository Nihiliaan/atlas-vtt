import { describe, expect, it } from 'vitest';
import {
  cellCoordToWorldCenter,
  isNonEmptyTerrainCell,
  terrainAtCell,
  terrainCellId,
  terrainElevationAtCell,
  terrainFromFile,
  terrainIndex,
  terrainList,
  worldPointToCellCoord,
} from '../terrainGrid';
import { BUILT_IN_TERRAIN_TYPES, collectionTerrainTypes, terrainTypeById } from '../terrainTypes';

const SQUARE = { type: 'square' as const, size: 70, offsetX: 0, offsetY: 0 };
const HEX = { type: 'hex-vertical' as const, size: 50, offsetX: 0, offsetY: 0 };

describe('terrainGrid', () => {
  it('maps world points to square and hex cell coordinates and back', () => {
    expect(worldPointToCellCoord(SQUARE, { x: 105, y: 175 })).toEqual({ col: 1, row: 2 });
    expect(cellCoordToWorldCenter(SQUARE, 1, 2)).toEqual({ x: 105, y: 175 });

    const center = cellCoordToWorldCenter(HEX, 2, -1);
    expect(worldPointToCellCoord(HEX, center)).toEqual({ col: 2, row: -1 });
  });

  it('builds deterministic cell ids per level', () => {
    expect(terrainCellId(3, 4)).toBe('terrain:3,4');
    expect(terrainCellId(3, 4, 'lvl-2')).toBe('terrain:lvl-2:3,4');
  });

  it('filters out empty or malformed terrain entries and indexes valid ones', () => {
    const raw = {
      a: { id: 'a', kind: 'terrain', col: 1, row: 2, elevation: 10, typeId: 'snow' },
      b: { id: 'b', kind: 'terrain', col: 3, row: 4, elevation: 0 },
      bad: { id: 'bad', kind: 'terrain', col: 'x', row: 0 },
    };
    const list = terrainList(terrainFromFile(raw));
    expect(list).toHaveLength(1);
    const idx = terrainIndex(list);
    expect(terrainAtCell(idx, 1, 2)?.typeId).toBe('snow');
    expect(terrainElevationAtCell(idx, 1, 2)).toBe(10);
    expect(terrainElevationAtCell(idx, 9, 9)).toBe(0);
    expect(isNonEmptyTerrainCell({ elevation: 0, typeId: undefined, contourId: undefined })).toBe(false);
    expect(isNonEmptyTerrainCell({ elevation: 5 })).toBe(true);
  });

  it('resolves built-in and custom terrain types', () => {
    expect(collectionTerrainTypes(undefined)).toEqual(BUILT_IN_TERRAIN_TYPES);
    const custom = [{ id: 'lava', name: 'Lava', color: '#ef4444', difficult: true, difficultMaxSize: 1 }];
    const active = collectionTerrainTypes({ terrainTypes: custom });
    expect(terrainTypeById(active, 'lava')?.difficultMaxSize).toBe(1);
  });
});
