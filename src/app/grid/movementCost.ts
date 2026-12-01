/**
 * What a token's move costs, in cells: walks the path step by step across square or hex cells,
 * combining horizontal movement with terrain elevation changes (when on the ground) under the
 * collection's `DiagonalRule`, then multiplies each step by the token's own terrain cost
 * multiplier (taking the maximum across newly entered footprint cells for large tokens).
 */

import type { DiagonalRule, DifficultTerrainRule } from '../types/collectionSettingsTypes';
import type { TerrainTypeDefinition } from '../types/terrainTypes';
import { terrainAtCell, terrainCoordKey, terrainElevationAtCell, type TerrainIndex } from '../terrain/terrainGrid';
import { BUILT_IN_TERRAIN_TYPES } from '../terrain/terrainTypes';
import { cellStepMultiplier, type TokenMovementProfile } from '../terrain/tokenMovementProfile';
import { pathLengthInCells, type GridGeometry } from './gridDistance';
import { axialDistance, axialRound, axialToPixel, createHexLayout, isHexGridType, pixelToAxial, type HexLayout, type Point } from './hexGeometry';

/** Whether a cell, named by its centre in world pixels, is difficult terrain (legacy map features). */
export type DifficultCells = (cellCentre: Point) => boolean;

/** What the cost of a move goes by: rules, terrain layer, token ground state, size, and token profile. */
export interface MovementRules {
  readonly diagonalRule: DiagonalRule;
  readonly difficultTerrain?: DifficultTerrainRule | undefined;
  /** Null where the map has no legacy difficult-terrain features. */
  readonly difficult: DifficultCells | null;
  /** Indexed terrain cells on the active level. */
  readonly terrain?: TerrainIndex | undefined;
  /** Active terrain type definitions for the collection. */
  readonly terrainTypes?: readonly TerrainTypeDefinition[] | undefined;
  /** Game units per grid cell, used to convert terrain elevation changes into cells. */
  readonly unitDistance?: number | undefined;
  /** Whether the moving token is on the ground (false = flying/climbing/burrowing, ignores terrain). */
  readonly onGround?: boolean | undefined;
  /** Stored token size multiplier (e.g. 1 = Medium, 1.5 = Large) for terrain size thresholds. */
  readonly tokenSize?: number | undefined;
  /** Per-token movement cost profile (templates, gear, buffs); unset uses collection default. */
  readonly movementProfile?: TokenMovementProfile | undefined;
}

/** Nudges a hex line off the edges between hexes, so its rounding never wavers (Red Blob Games). */
const HEX_NUDGE = 1e-6;
const WHOLE_TOLERANCE = 1e-6;

function wholeIfClose(value: number): number {
  const whole = Math.round(value);
  return Math.abs(value - whole) < WHOLE_TOLERANCE ? whole : value;
}

/**
 * Computes the base cost (in cells) of a single step with horizontal diagonal flag and vertical
 * rise `dz` (in cells), updating the path-wide `diagonals` counter for `alternating` (5-10-5).
 */
function stepBaseCost(
  diagonalRule: DiagonalRule,
  flatDiagonal: boolean,
  dz: number,
  state: { diagonals: number; climbAccum: number },
  flatShare: number,
): number {
  const rawClimb = Number.isFinite(dz) ? wholeIfClose(Math.abs(dz)) : 0;
  if (diagonalRule === 'euclidean') {
    const flatDist = flatShare > 0 ? flatShare : (flatDiagonal ? Math.SQRT2 : 1);
    return rawClimb === 0 ? flatDist : Math.hypot(flatDist, rawClimb);
  }

  // Accumulate fractional 1ft climbs so smooth ramps only count a vertical step per full cell climbed.
  state.climbAccum += rawClimb;
  const climb = Math.floor(state.climbAccum + WHOLE_TOLERANCE);
  if (climb > 0) state.climbAccum = Math.max(0, state.climbAccum - climb);
  const isDiag = flatDiagonal || climb > 0;

  switch (diagonalRule) {
    case 'equidistant':
      return Math.max(1, climb);
    case 'manhattan':
      return (flatDiagonal ? 2 : 1) + climb;
    case 'alternating': {
      if (!isDiag) return 1;
      const isSecond = state.diagonals % 2 === 1;
      state.diagonals++;
      if (climb <= 1) return isSecond ? 2 : 1;
      return climb + (isSecond ? 1 : 0);
    }
  }
}

/**
 * The cost in cells of moving through `points` (cell centres the footprint starts from, as the drag
 * ruler measures), for a footprint `footprint` cells across.
 */
export function movementCostInCells(grid: GridGeometry, points: readonly Point[], rules: MovementRules, footprint = 1): number {
  if (points.length < 2 || !(grid.size > 0)) {
    return pathLengthInCells(grid, points, rules.diagonalRule);
  }
  const hasTerrainRules = Boolean(rules.terrain && rules.terrain.cells.length > 0) || Boolean(rules.movementProfile);
  if (!hasTerrainRules && (rules.difficultTerrain !== 'double' || !rules.difficult)) {
    return pathLengthInCells(grid, points, rules.diagonalRule);
  }

  return isHexGridType(grid.type)
    ? hexMovementCost(createHexLayout(grid.type, grid.size, grid.offsetX ?? 0, grid.offsetY ?? 0), points, rules)
    : squareMovementCost(grid, points, rules, Math.max(1, Math.round(footprint)));
}

function cellMultiplier(
  col: number,
  row: number,
  center: Point,
  rules: MovementRules,
): number {
  if (rules.onGround === false) return 1;
  const cell = rules.terrain ? terrainAtCell(rules.terrain, col, row) : undefined;
  const legacyDiff = rules.difficult ? rules.difficult(center) : false;
  return cellStepMultiplier(
    rules.movementProfile,
    cell,
    rules.terrainTypes ?? BUILT_IN_TERRAIN_TYPES,
    legacyDiff,
    rules.tokenSize ?? 1,
    rules.difficultTerrain ?? 'none',
  );
}

/**
 * Computes total cost of one grid step with `multiplier` (e.g. 2 = entering difficult terrain
 * counts as 2 consecutive steps, so an alternating diagonal costs 1 + 2 = 3 cells / 15ft).
 */
function multipliedStepCost(
  diagonalRule: DiagonalRule,
  flatDiagonal: boolean,
  dz: number,
  diagState: { diagonals: number; climbAccum: number },
  flatShare: number,
  multiplier: number,
): number {
  if (multiplier <= 0) return 0;
  if (multiplier < 1) {
    return stepBaseCost(diagonalRule, flatDiagonal, dz, diagState, flatShare) * multiplier;
  }
  const whole = Math.floor(multiplier);
  const frac = multiplier - whole;
  let cost = 0;
  for (let k = 0; k < whole; k++) {
    cost += stepBaseCost(diagonalRule, flatDiagonal, dz, diagState, flatShare);
  }
  if (frac > 1e-6) {
    const peekState = { diagonals: diagState.diagonals, climbAccum: diagState.climbAccum };
    cost += stepBaseCost(diagonalRule, flatDiagonal, dz, peekState, flatShare) * frac;
  }
  return cost;
}

function hexMovementCost(layout: HexLayout, points: readonly Point[], rules: MovementRules): number {
  const unitDist = rules.unitDistance && rules.unitDistance > 0 ? rules.unitDistance : 0;
  const useElev = rules.onGround !== false && rules.terrain !== undefined && unitDist > 0;
  const diagState = { diagonals: 0, climbAccum: 0 };
  let total = 0;

  for (let i = 1; i < points.length; i++) {
    const from = pixelToAxial(layout, points[i - 1]!);
    const to = pixelToAxial(layout, points[i]!);
    const steps = axialDistance(from, to);
    if (steps === 0) continue;
    let prevCol = from.q;
    let prevRow = from.r;
    for (let step = 1; step <= steps; step++) {
      const share = step / steps;
      const hex = axialRound({ q: from.q + (to.q - from.q) * share + HEX_NUDGE, r: from.r + (to.r - from.r) * share + HEX_NUDGE });
      const dz = useElev
        ? Math.abs(terrainElevationAtCell(rules.terrain!, hex.q, hex.r) - terrainElevationAtCell(rules.terrain!, prevCol, prevRow)) / unitDist
        : 0;
      const mult = cellMultiplier(hex.q, hex.r, axialToPixel(layout, hex), rules);
      total += multipliedStepCost(rules.diagonalRule, false, dz, diagState, 1, mult);
      prevCol = hex.q;
      prevRow = hex.r;
    }
  }
  return total;
}

function squareMovementCost(grid: GridGeometry, points: readonly Point[], rules: MovementRules, footprint: number): number {
  const { size } = grid;
  const offsetX = grid.offsetX ?? 0;
  const offsetY = grid.offsetY ?? 0;
  const low = -(Math.ceil(footprint / 2) - 1);
  const high = Math.floor(footprint / 2);
  const unitDist = rules.unitDistance && rules.unitDistance > 0 ? rules.unitDistance : 0;
  const useElev = rules.onGround !== false && rules.terrain !== undefined && unitDist > 0;

  const footprintMaxElevation = (col: number, row: number): number => {
    if (!useElev) return 0;
    let maxElev = -Infinity;
    for (let dy = low; dy <= high; dy++) {
      for (let dx = low; dx <= high; dx++) {
        const elev = terrainElevationAtCell(rules.terrain!, col + dx, row + dy);
        if (elev > maxElev) maxElev = elev;
      }
    }
    return maxElev === -Infinity ? 0 : maxElev;
  };

  const footprintCells = (col: number, row: number): Array<{ col: number; row: number }> => {
    const list: Array<{ col: number; row: number }> = [];
    for (let dy = low; dy <= high; dy++) {
      for (let dx = low; dx <= high; dx++) list.push({ col: col + dx, row: row + dy });
    }
    return list;
  };

  const diagState = { diagonals: 0, climbAccum: 0 };
  let total = 0;

  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const col0 = Math.floor((a.x - offsetX) / size);
    const row0 = Math.floor((a.y - offsetY) / size);
    const cols = Math.floor((b.x - offsetX) / size) - col0;
    const rows = Math.floor((b.y - offsetY) / size) - row0;
    const steps = Math.max(Math.abs(cols), Math.abs(rows));
    if (steps === 0) continue;
    const flatShare = rules.diagonalRule === 'euclidean' ? pathLengthInCells(grid, [a, b], 'euclidean') / steps : 0;

    let col = col0;
    let row = row0;
    let prevElev = footprintMaxElevation(col, row);
    let prevKeys = new Set(footprintCells(col, row).map((c) => terrainCoordKey(c.col, c.row)));

    for (let step = 1; step <= steps; step++) {
      const nextCol = col0 + Math.round((cols * step) / steps);
      const nextRow = row0 + Math.round((rows * step) / steps);
      const flatDiagonal = nextCol !== col && nextRow !== row;
      const nextElev = footprintMaxElevation(nextCol, nextRow);
      const dz = useElev ? Math.abs(nextElev - prevElev) / unitDist : 0;
      const nextList = footprintCells(nextCol, nextRow);
      const newlyEntered = nextList.filter((c) => !prevKeys.has(terrainCoordKey(c.col, c.row)));
      const checked = newlyEntered.length > 0 ? newlyEntered : nextList;
      let maxMult = 0;
      for (const c of checked) {
        const center = { x: offsetX + (c.col + 0.5) * size, y: offsetY + (c.row + 0.5) * size };
        const mult = cellMultiplier(c.col, c.row, center, rules);
        if (mult > maxMult) maxMult = mult;
      }
      total += multipliedStepCost(rules.diagonalRule, flatDiagonal, dz, diagState, flatShare, maxMult > 0 ? maxMult : 1);

      col = nextCol;
      row = nextRow;
      prevElev = nextElev;
      prevKeys = new Set(nextList.map((c) => terrainCoordKey(c.col, c.row)));
    }
  }
  return total;
}
