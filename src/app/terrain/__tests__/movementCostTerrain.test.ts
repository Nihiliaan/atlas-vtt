import { describe, expect, it } from 'vitest';
import { movementCostInCells } from '../../grid/movementCost';
import { groundHeightAtFootprint, isTokenOnGround, manualHeightPatch, onGroundPatch } from '../../measure/tokenHeight';
import { terrainIndex } from '../terrainGrid';
import { BUILT_IN_TERRAIN_TYPES } from '../terrainTypes';
import { composeMovementProfile } from '../tokenMovementProfile';
import type { TerrainCell } from '../../types/terrainTypes';

const SQUARE = { type: 'square' as const, size: 70, offsetX: 0, offsetY: 0 };
const center = (col: number, row: number) => ({ x: (col + 0.5) * 70, y: (row + 0.5) * 70 });

function cell(col: number, row: number, elevation?: number, typeId?: string): TerrainCell {
  return {
    id: `terrain:${col},${row}`,
    kind: 'terrain',
    col,
    row,
    ...(elevation !== undefined && { elevation }),
    ...(typeId !== undefined && { typeId }),
  };
}

describe('3D terrain movementCostInCells & token profiles', () => {
  it('computes vertical diagonal steps under equidistant (5e) and alternating (PF2e)', () => {
    const terrain = terrainIndex([
      cell(1, 0, 5),
      cell(2, 0, 10),
    ]);
    const path = [center(0, 0), center(1, 0), center(2, 0)];

    // 5e equidistant: stepping +1 cell up while moving 1 cell across still costs 1 per step -> 2 cells
    expect(movementCostInCells(SQUARE, path, {
      diagonalRule: 'equidistant',
      difficultTerrain: 'double',
      difficult: null,
      terrain,
      terrainTypes: BUILT_IN_TERRAIN_TYPES,
      unitDistance: 5,
      onGround: true,
    })).toBe(2);

    // PF2e alternating: 2 vertical diagonals -> 1 + 2 = 3 cells
    expect(movementCostInCells(SQUARE, path, {
      diagonalRule: 'alternating',
      difficultTerrain: 'double',
      difficult: null,
      terrain,
      terrainTypes: BUILT_IN_TERRAIN_TYPES,
      unitDistance: 5,
      onGround: true,
    })).toBe(3);

    // Euclidean: each step is hypot(1, 1) = sqrt(2)
    expect(movementCostInCells(SQUARE, path, {
      diagonalRule: 'euclidean',
      difficultTerrain: 'double',
      difficult: null,
      terrain,
      terrainTypes: BUILT_IN_TERRAIN_TYPES,
      unitDistance: 5,
      onGround: true,
    })).toBeCloseTo(2 * Math.SQRT2, 6);
  });

  it('counts a difficult diagonal as 2 consecutive diagonals (1 + 2 = 3 cells / 15ft)', () => {
    const terrain = terrainIndex([
      cell(1, 0, 5, 'stairs'),
      cell(2, 0, 10, 'stairs'),
    ]);
    const path = [center(0, 0), center(1, 0), center(2, 0)];

    // PF2e alternating: each difficult diagonal step = 2 consecutive diagonals (1+2=3 cells / 15ft) -> total 6 cells (30ft)
    expect(movementCostInCells(SQUARE, path, {
      diagonalRule: 'alternating',
      difficultTerrain: 'double',
      difficult: null,
      terrain,
      terrainTypes: BUILT_IN_TERRAIN_TYPES,
      unitDistance: 5,
      onGround: true,
    })).toBe(6);

    // 1st flat diagonal into difficult terrain on flat ground -> 3 cells (15ft)
    const flatDiagTerrain = terrainIndex([cell(1, 1, 0, 'general')]);
    expect(movementCostInCells(SQUARE, [center(0, 0), center(1, 1)], {
      diagonalRule: 'alternating',
      difficultTerrain: 'double',
      difficult: null,
      terrain: flatDiagTerrain,
      terrainTypes: BUILT_IN_TERRAIN_TYPES,
      unitDistance: 5,
      onGround: true,
    })).toBe(3);
  });

  it('respects terrain difficultMaxSize threshold per token size', () => {
    const terrain = terrainIndex([cell(1, 0, 0, 'brush')]);
    const customTypes = [
      ...BUILT_IN_TERRAIN_TYPES,
      { id: 'brush', name: 'Low Brush', color: '#84cc16', difficult: true, difficultMaxSize: 1 },
    ];
    const path = [center(0, 0), center(1, 0)];

    // Medium (size 1) -> blocked (2 cells)
    expect(movementCostInCells(SQUARE, path, {
      diagonalRule: 'equidistant',
      difficultTerrain: 'double',
      difficult: null,
      terrain,
      terrainTypes: customTypes,
      unitDistance: 5,
      onGround: true,
      tokenSize: 1,
    })).toBe(2);

    // Large (size 1.5) -> ignores brush (1 cell)
    expect(movementCostInCells(SQUARE, path, {
      diagonalRule: 'equidistant',
      difficultTerrain: 'double',
      difficult: null,
      terrain,
      terrainTypes: customTypes,
      unitDistance: 5,
      onGround: true,
      tokenSize: 1.5,
    })).toBe(1);
  });

  it('applies token movement profiles (snowshoes 1.5x, ice skates 1x on ice / 2x off ice, feather step 1x)', () => {
    const terrain = terrainIndex([
      cell(1, 0, 0, 'snow'),
      cell(2, 0, 0, 'ice'),
    ]);
    const path = [center(0, 0), center(1, 0), center(2, 0)];

    // Snowshoes: snow = 1.5, ice = 2 -> 3.5
    expect(movementCostInCells(SQUARE, path, {
      diagonalRule: 'equidistant',
      difficultTerrain: 'double',
      difficult: null,
      terrain,
      terrainTypes: BUILT_IN_TERRAIN_TYPES,
      unitDistance: 5,
      onGround: true,
      movementProfile: composeMovementProfile(['snowshoes']),
    })).toBe(3.5);

    // Ice skates: snow (non-ice, 2x) = 2, ice (1x) = 1 -> 3
    expect(movementCostInCells(SQUARE, path, {
      diagonalRule: 'equidistant',
      difficultTerrain: 'double',
      difficult: null,
      terrain,
      terrainTypes: BUILT_IN_TERRAIN_TYPES,
      unitDistance: 5,
      onGround: true,
      movementProfile: composeMovementProfile(['ice-skates']),
    })).toBe(3);

    // Feather step: ignores all difficult -> 2
    expect(movementCostInCells(SQUARE, path, {
      diagonalRule: 'equidistant',
      difficultTerrain: 'double',
      difficult: null,
      terrain,
      terrainTypes: BUILT_IN_TERRAIN_TYPES,
      unitDistance: 5,
      onGround: true,
      movementProfile: composeMovementProfile(['feather-step']),
    })).toBe(2);
  });

  it('ignores ground terrain when onGround is false (e.g. hovering at ground height)', () => {
    const terrain = terrainIndex([cell(1, 0, 10, 'snow')]);
    const path = [center(0, 0), center(1, 0)];

    expect(movementCostInCells(SQUARE, path, {
      diagonalRule: 'alternating',
      difficultTerrain: 'double',
      difficult: null,
      terrain,
      terrainTypes: BUILT_IN_TERRAIN_TYPES,
      unitDistance: 5,
      onGround: false,
    })).toBe(1);
  });

  it('tracks large token max ground elevation and onGround/manualHeight patches', () => {
    const terrain = terrainIndex([cell(1, 0, 15)]);
    // 2x2 token centered at (70, 70) covers (0,0), (1,0), (0,1), (1,1)
    expect(groundHeightAtFootprint(SQUARE, { x: 70, y: 70 }, 1.5, terrain, true)).toBe(15);

    expect(isTokenOnGround({ elevation: 0 })).toBe(true);
    expect(isTokenOnGround({ elevation: 15 })).toBe(false);
    expect(isTokenOnGround({ elevation: 15, onGround: true })).toBe(true);
    expect(isTokenOnGround({ elevation: 0, onGround: false })).toBe(false);
    expect(manualHeightPatch(15)).toEqual({ elevation: 15, onGround: false });
    expect(onGroundPatch(15)).toEqual({ elevation: 15, onGround: true });
  });
});
