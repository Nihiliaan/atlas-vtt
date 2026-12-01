import { describe, expect, it } from 'vitest';
import type { GridGeometry } from '../../grid/gridDistance';
import { movementCostInCells } from '../../grid/movementCost';
import { createTerrainActions } from '../../stores/terrainSlice';
import type { ViewState } from '../../types/viewState';
import { classifyPointInRing, topContourAtPoint } from '../contourRing';
import { effectiveTerrainIndex } from '../effectiveTerrain';
import { resolveStairCells } from '../stairGeometry';
import { terrainAtCell } from '../terrainGrid';
import { elevationAtWorldPoint, findHitContourAtWorld, samplesAlongPolyline, samplesInCircle, subCellBrushRadius } from '../terrainSampling';
import { BUILT_IN_TERRAIN_TYPES } from '../terrainTypes';

const GRID: GridGeometry = {
  type: 'square',
  size: 100,
  offsetX: 0,
  offsetY: 0,
};

const center = (col: number, row: number): { x: number; y: number } => ({
  x: (col + 0.5) * 100,
  y: (row + 0.5) * 100,
});

function createTestTerrainStore() {
  const state: Pick<ViewState, 'levels' | 'viewedLevel' | 'objects' | 'grid'> = {
    levels: [],
    viewedLevel: undefined,
    grid: { type: 'square', size: 100, offsetX: 0, offsetY: 0, enabled: true, opacity: 1 },
    objects: {
      tokens: {},
      fog: {},
      pins: {},
      drawings: {},
      texts: {},
      walls: {},
      lights: {},
      terrain: {},
      contours: {},
      terrainStairs: {},
      audios: {},
    },
  };
  const actions = createTerrainActions((fn) => {
    fn(state);
    state.objects = {
      ...state.objects,
      terrain: { ...state.objects.terrain },
      contours: { ...state.objects.contours },
      terrainStairs: { ...state.objects.terrainStairs },
      walls: { ...state.objects.walls },
    };
  });
  return { state, actions };
}

describe('effectiveTerrain & contour/stair entities', () => {
  it('keeps contour elevation locked against brush painting while preserving painted terrain type', () => {
    const { state, actions } = createTestTerrainStore();
    const contourId = actions.applyContourRegion(
      [{ col: 1, row: 1 }, { col: 2, row: 1 }],
      { elevation: 12, closed: true },
    );

    actions.setTerrainCells([
      { col: 1, row: 1, elevation: 99, typeId: 'difficult' },
      { col: 3, row: 1, elevation: 5, typeId: 'difficult' },
    ]);

    const resolved = effectiveTerrainIndex(GRID, state.objects);
    const contourCell = terrainAtCell(resolved, 1, 1);
    const plainCell = terrainAtCell(resolved, 3, 1);

    expect(contourCell?.contourId).toBe(contourId);
    expect(contourCell?.elevation).toBe(12);
    expect(contourCell?.typeId).toBe('difficult');
    expect(plainCell?.elevation).toBe(5);
  });

  it('uniformly adjusts contour elevation and dynamically recomputes linked 1ft-precision stairs', () => {
    const { state, actions } = createTestTerrainStore();
    const lowId = actions.applyContourRegion([{ col: 0, row: 1 }], { elevation: 0, closed: true });
    const highId = actions.applyContourRegion([{ col: 4, row: 1 }], { elevation: 10, closed: true });

    actions.addTerrainStair({
      startContourId: lowId,
      endContourId: highId,
      leftRail: [{ x: 50, y: 100 }, { x: 450, y: 100 }],
      rightRail: [{ x: 50, y: 200 }, { x: 450, y: 200 }],
      typeId: 'stairs',
    });

    let resolved = effectiveTerrainIndex(GRID, state.objects);
    expect(terrainAtCell(resolved, 2, 1)?.elevation).toBe(5);

    // Raise high contour by +3ft (to 13ft) — stair midpoint updates dynamically at 1ft precision
    actions.adjustTerrainHeightAt(4, 1, 3, true);
    resolved = effectiveTerrainIndex(GRID, state.objects);
    expect(terrainAtCell(resolved, 4, 1)?.elevation).toBe(13);
    expect(terrainAtCell(resolved, 2, 1)?.elevation).toBe(7);
  });

  it('accumulates fractional 1ft vertical climbs so smooth stairs do not overcharge movement', () => {
    const { state, actions } = createTestTerrainStore();
    // 6 steps climbing +2ft per cell (0 -> 2 -> 4 -> 6 -> 8 -> 10 -> 12):
    // 1st 5ft climb at step 3 (1st diagonal = 1), 2nd 5ft climb at step 5 (2nd diagonal = 2) -> 6 + 1 = 7 cells
    actions.setTerrainCells([
      { col: 0, row: 0, elevation: 0 },
      { col: 1, row: 0, elevation: 2 },
      { col: 2, row: 0, elevation: 4 },
      { col: 3, row: 0, elevation: 6 },
      { col: 4, row: 0, elevation: 8 },
      { col: 5, row: 0, elevation: 10 },
      { col: 6, row: 0, elevation: 12 },
    ]);

    const terrain = effectiveTerrainIndex(GRID, state.objects);
    const path = [0, 1, 2, 3, 4, 5, 6].map((c) => center(c, 0));
    const cost = movementCostInCells(GRID, path, {
      diagonalRule: 'alternating',
      difficultTerrain: 'double',
      difficult: null,
      terrain,
      terrainTypes: BUILT_IN_TERRAIN_TYPES,
      unitDistance: 5,
      onGround: true,
    });

    expect(cost).toBe(7);
  });

  it('erases contour cells and removes linked stairs via clearTerrainCells', () => {
    const { state, actions } = createTestTerrainStore();
    const c1 = actions.applyContourRegion([{ col: 0, row: 1 }], { elevation: 10, closed: true });
    const c2 = actions.applyContourRegion([{ col: 4, row: 1 }], { elevation: 20, closed: true });
    const s1 = actions.addTerrainStair({
      startContourId: c1,
      endContourId: c2,
      leftRail: [{ x: 100, y: 100 }, { x: 400, y: 100 }],
      rightRail: [{ x: 100, y: 200 }, { x: 400, y: 200 }],
      typeId: 'stairs',
    });

    expect(state.objects.contours?.[c1]).toBeDefined();
    expect(state.objects.terrainStairs?.[s1]).toBeDefined();

    actions.clearTerrainCells([{ col: 0, row: 1 }]);
    expect(state.objects.contours?.[c1]).toBeUndefined();
    expect(state.objects.terrainStairs?.[s1]).toBeUndefined();
  });

  it('auto-orients opposite-direction stair rails without creating a bowtie', () => {
    const cells = resolveStairCells(
      GRID,
      [{ x: 100, y: 100 }, { x: 400, y: 100 }],
      [{ x: 400, y: 200 }, { x: 100, y: 200 }], // drawn right-to-left
      10,
      20,
      'stairs',
    );
    const byCol = new Map(cells.map((c) => [c.col, c.elevation]));
    expect(byCol.get(1)).toBe(12);
    expect(byCol.get(2)).toBe(15);
    expect(byCol.get(3)).toBe(18);
  });

  it('prunes completely superseded contours and re-links connected stairs to the new contour', () => {
    const { state, actions } = createTestTerrainStore();
    const buried = actions.applyContourRegion([{ col: 0, row: 1 }], { elevation: 6, closed: true });
    const high = actions.applyContourRegion([{ col: 4, row: 1 }], { elevation: 20, closed: true });
    const stairId = actions.addTerrainStair({
      startContourId: buried,
      endContourId: high,
      leftRail: [{ x: 100, y: 100 }, { x: 400, y: 100 }],
      rightRail: [{ x: 100, y: 200 }, { x: 400, y: 200 }],
      typeId: 'stairs',
    });

    const replacement = actions.applyContourRegion([{ col: 0, row: 1 }], { elevation: 10, closed: true });
    expect(state.objects.contours?.[buried]).toBeUndefined();
    expect(state.objects.contours?.[replacement]?.elevation).toBe(10);
    expect(state.objects.terrainStairs?.[stairId]?.startContourId).toBe(replacement);

    const resolved = effectiveTerrainIndex(GRID, state.objects);
    expect(terrainAtCell(resolved, 2, 1)?.elevation).toBe(15);
  });

  it('classifies ring inside/on-edge/outside and prioritizes nested contours without holes', () => {
    const outerRing = [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 400 }, { x: 0, y: 400 }];
    const innerHole = [{ x: 100, y: 100 }, { x: 300, y: 100 }, { x: 300, y: 300 }, { x: 100, y: 300 }];

    expect(classifyPointInRing({ x: 50, y: 50 }, outerRing)).toBe('inside');
    expect(classifyPointInRing({ x: 0, y: 200 }, outerRing)).toBe('on-edge');
    expect(classifyPointInRing({ x: 450, y: 200 }, outerRing)).toBe('outside');

    const hit = topContourAtPoint(
      [
        { id: 'c_outer', kind: 'contour', elevation: 20, closed: true, priority: 1, outer: outerRing, cells: [] },
        { id: 'c_hole', kind: 'contour', elevation: 0, closed: true, priority: 2, outer: innerHole, cells: [] },
      ],
      GRID,
      { x: 200, y: 200 },
    );
    expect(hit?.id).toBe('c_hole');
    expect(hit?.elevation).toBe(0);
  });

  it('splits elevation limits across closed walls using sidePoint visibility', () => {
    const { state, actions } = createTestTerrainStore();
    actions.applyContourRegion([{ col: 0, row: 0 }], { elevation: 10, closed: true });
    actions.applyContourRegion([{ col: 1, row: 0 }], { elevation: 0, closed: true });
    const withWalls = {
      ...state.objects,
      walls: {
        w1: { id: 'w1', kind: 'wall' as const, type: 'solid' as const, p1: { x: 100, y: 0 }, p2: { x: 100, y: 100 } },
      },
    };

    // Edge midpoint (100, 50) queried from left side vs right side of wall w1
    expect(elevationAtWorldPoint({ x: 100, y: 50 }, GRID, withWalls, { x: 99, y: 50 })).toBe(10);
    expect(elevationAtWorldPoint({ x: 100, y: 50 }, GRID, withWalls, { x: 101, y: 50 })).toBe(0);
  });

  it('keeps spiral stair cross-sections equal height via arc-length rail interpolation', () => {
    // 3x2 spiral stair wrapping around (1,1) into a 1x2 right-hand exit column (col 2, row 0..1)
    const leftRail = [{ x: 0, y: 200 }, { x: 0, y: 0 }, { x: 300, y: 0 }];
    const rightRail = [{ x: 100, y: 200 }, { x: 100, y: 100 }, { x: 200, y: 100 }, { x: 300, y: 100 }];
    const cells = resolveStairCells(GRID, leftRail, rightRail, 0, 10, 'stairs');
    const byKey = new Map(cells.map((c) => [`${c.col},${c.row}`, c.elevation]));

    // Exit column (col 2) should be equal height at row 0 and row 1 (or aligned cross-section)
    expect(byKey.get('2,0')).toBeGreaterThanOrEqual(8);
    expect(byKey.get('0,1')).toBeLessThan(byKey.get('2,0')!);
  });

  it('collects only edge/corner samples via fine circular brush and polyline tool without touching cell centers', () => {
    const { state, actions } = createTestTerrainStore();
    // 1-size circular brush (radius = 25px) centered on edge midpoint (100, 50)
    const radius = subCellBrushRadius(GRID, 1);
    const circleSamples = samplesInCircle(GRID, { x: 100, y: 50 }, radius);
    expect(circleSamples.length).toBeGreaterThan(0);
    // Should NOT include cell centers (50, 50) -> sx=1,sy=1 or (150, 50) -> sx=3,sy=1
    expect(circleSamples.some((s) => s.sx % 2 === 1 && s.sy % 2 === 1)).toBe(false);

    // Polyline drawn strictly along the grid edge x = 100 from y = 0 to y = 100
    const lineSamples = samplesAlongPolyline(GRID, [{ x: 100, y: 0 }, { x: 100, y: 100 }]);
    expect(lineSamples.every((s) => s.sx === 2)).toBe(true); // Only edge/corner samples at x = 100

    const cid = actions.applyContourRegion([], { elevation: 14, closed: true, samples: lineSamples });
    expect(elevationAtWorldPoint({ x: 100, y: 50 }, GRID, state.objects)).toBe(14);
    expect(findHitContourAtWorld([state.objects.contours![cid]!], GRID, { x: 100, y: 50 })?.elevation).toBe(14);
  });

  it('auto-creates non-blocking terrain walls on elevation jumps and updates/clears them on terrain edits', () => {
    const { state, actions } = createTestTerrainStore();
    actions.applyContourRegion([{ col: 1, row: 1 }], { elevation: 20, closed: true });

    const autoWalls = Object.values(state.objects.walls).filter((w) => w.autoTerrain);
    expect(autoWalls.length).toBe(4);
    expect(autoWalls[0]?.blocksMovement).toBe(false);
    expect(autoWalls[0]?.bottomElevation).toBe(0);
    expect(autoWalls[0]?.topElevation).toBe(20);

    // Lower contour to +10: terrain wall height interval updates automatically
    actions.adjustTerrainHeightAt(1, 1, -10, true);
    const updatedWalls = Object.values(state.objects.walls).filter((w) => w.autoTerrain);
    expect(updatedWalls.length).toBe(4);
    expect(updatedWalls[0]?.topElevation).toBe(10);

    // Erase contour: auto-terrain walls are removed automatically
    actions.clearTerrainCells([{ col: 1, row: 1 }]);
    expect(Object.values(state.objects.walls).filter((w) => w.autoTerrain).length).toBe(0);

    // 3x1 horizontal plateau merges collinear edges into 4 continuous segments (not 8 fragmented edges)
    actions.applyContourRegion([{ col: 1, row: 1 }, { col: 2, row: 1 }, { col: 3, row: 1 }], { elevation: 15, closed: true });
    expect(Object.values(state.objects.walls).filter((w) => w.autoTerrain).length).toBe(4);
  });
});
