import type { Point } from '../grid/hexGeometry';
import { isHexGridType } from '../grid/hexGeometry';
import { levelObjects } from '../levels/levelObjects';
import { firstLevelId, onLevel, placedOnViewedLevel } from '../levels/sceneLevels';
import { gridNeighborOffsets } from '../terrain/contourMerge';
import { simplifyRing } from '../terrain/contourRing';
import { resolveStairCells } from '../terrain/stairGeometry';
import { cellCoordToWorldCenter, contourList, isNonEmptyTerrainCell, terrainCellId, terrainCoordKey } from '../terrain/terrainGrid';
import { halfCellToWorldPoint, subCellKey } from '../terrain/terrainSampling';
import { syncTerrainWalls } from '../terrain/terrainWalls';
import type { SubCellSample, TerrainCell, TerrainCellCoord, TerrainCellInput, TerrainContour, TerrainStair } from '../types/terrainTypes';
import type { ViewState } from '../types/viewState';
import { isRecord } from '../utils/guards';
import { newId } from '../utils/ids';

export interface ContourRegionOptions {
  readonly elevation?: number | undefined;
  readonly elevationDelta?: number | undefined;
  readonly contourId?: string | undefined;
  readonly closed?: boolean | undefined;
  readonly outer?: readonly Point[] | undefined;
  readonly samples?: readonly SubCellSample[] | undefined;
  readonly polyline?: readonly Point[] | undefined;
  readonly sideSign?: (1 | -1) | undefined;
}

export interface TerrainStairInput {
  readonly startContourId: string;
  readonly endContourId: string;
  readonly leftRail: readonly Point[];
  readonly rightRail: readonly Point[];
  readonly typeId?: string | undefined;
}

export interface TerrainSlice {
  /** Upserts terrain cells on the viewed level (contour-governed elevations remain locked). */
  setTerrainCells: (inputs: readonly TerrainCellInput[]) => void;
  /** Clears non-contour terrain cells at `coords` on the viewed level. */
  clearTerrainCells: (coords: readonly TerrainCellCoord[]) => void;
  /**
   * Creates or merges a persistent elevation-only `TerrainContour` entity over `coords`.
   * Same-elevation touching/overlapping contours merge automatically; different heights nest.
   */
  applyContourRegion: (coords: readonly TerrainCellCoord[], options: ContourRegionOptions) => string;
  /** Adjusts elevation of the contour entity containing `(col, row)`, or a standalone cell. */
  adjustTerrainHeightAt: (col: number, row: number, delta: number, followContour?: boolean) => void;
  /** Creates a persistent `TerrainStair` entity linking two contour entities. */
  addTerrainStair: (input: TerrainStairInput) => string;
  /** Removes a persistent `TerrainContour` entity by id. */
  deleteContour: (id: string) => void;
  /** Removes a persistent `TerrainStair` entity by id. */
  deleteTerrainStair: (id: string) => void;
}

type TerrainDraft = Pick<ViewState, 'levels' | 'viewedLevel' | 'objects' | 'grid'>;
type ImmerSet = (fn: (draft: TerrainDraft) => void) => void;

function upsertCell(
  record: Record<string, TerrainCell>,
  placed: { level?: string | undefined },
  input: TerrainCellInput,
): void {
  const id = terrainCellId(input.col, input.row, input.level ?? placed.level);
  const next: TerrainCell = {
    id,
    kind: 'terrain',
    col: input.col,
    row: input.row,
    ...(input.elevation !== undefined && input.elevation !== 0 && { elevation: input.elevation }),
    ...(input.typeId !== undefined && { typeId: input.typeId }),
    ...(input.contourId !== undefined && { contourId: input.contourId }),
    ...((input.level ?? placed.level) !== undefined && { level: input.level ?? placed.level }),
  };
  if (isNonEmptyTerrainCell(next)) record[id] = next;
  else delete record[id];
}

function contourCellsSet(contours: readonly TerrainContour[]): Map<string, TerrainContour> {
  const map = new Map<string, TerrainContour>();
  for (const c of contours) {
    for (const coord of c.cells) map.set(terrainCoordKey(coord.col, coord.row), c);
  }
  return map;
}

export function createTerrainActions(set: ImmerSet): TerrainSlice {
  return {
    setTerrainCells: (inputs) => {
      if (inputs.length === 0) return;
      set((draft) => {
        if (!isRecord(draft.objects.terrain)) draft.objects.terrain = {};
        const placed = placedOnViewedLevel(draft);
        const lockedByContour = contourCellsSet(contourList(levelObjects(draft).contours));
        for (const input of inputs) {
          const locked = lockedByContour.get(terrainCoordKey(input.col, input.row));
          // Contour cells keep their entity-driven elevation; brush only sets typeId there.
          upsertCell(draft.objects.terrain, placed, locked ? { ...input, elevation: undefined } : input);
        }
        syncTerrainWalls(draft);
      });
    },

    clearTerrainCells: (coords) => {
      if (coords.length === 0) return;
      set((draft) => {
        const coordSet = new Set(coords.map((c) => terrainCoordKey(c.col, c.row)));
        const viewed = draft.viewedLevel ?? firstLevelId(draft.levels) ?? '';

        const record = draft.objects.terrain;
        if (isRecord(record)) {
          for (const [id, cell] of Object.entries(record)) {
            if (!isRecord(cell)) continue;
            if (!onLevel(cell, viewed, draft.levels)) continue;
            if (coordSet.has(terrainCoordKey(cell.col, cell.row))) delete record[id];
          }
        }

        const removedContourIds = new Set<string>();
        const contours = draft.objects.contours;
        if (isRecord(contours)) {
          const grid = draft.grid;
          for (const [id, contour] of Object.entries(contours)) {
            if (!isRecord(contour) || !onLevel(contour, viewed, draft.levels)) continue;
            const remainingCells = contour.cells.filter((c) => !coordSet.has(terrainCoordKey(c.col, c.row)));
            const remainingSamples = contour.samples && grid && grid.size > 0
              ? contour.samples.filter((s) => {
                const w = halfCellToWorldPoint(grid, s);
                return !coords.some((c) => {
                  const cc = cellCoordToWorldCenter(grid, c.col, c.row);
                  return Math.abs(w.x - cc.x) <= grid.size * 0.55 && Math.abs(w.y - cc.y) <= grid.size * 0.55;
                });
              })
              : contour.samples;
            const emptyCells = remainingCells.length === 0;
            const emptySamples = !remainingSamples || remainingSamples.length === 0;
            if (emptyCells && emptySamples) {
              delete contours[id];
              removedContourIds.add(id);
            } else if (remainingCells.length !== contour.cells.length || remainingSamples?.length !== contour.samples?.length) {
              contours[id] = {
                ...contour,
                cells: remainingCells,
                ...(remainingSamples !== undefined && { samples: remainingSamples }),
                outer: undefined,
              };
            }
          }
        }

        const stairs = draft.objects.terrainStairs;
        if (isRecord(stairs)) {
          const grid = draft.grid;
          for (const [id, stair] of Object.entries(stairs)) {
            if (!isRecord(stair) || !onLevel(stair, viewed, draft.levels)) continue;
            if (removedContourIds.has(stair.startContourId) || removedContourIds.has(stair.endContourId)) {
              delete stairs[id];
              continue;
            }
            if (grid && grid.size > 0) {
              const stairCells = resolveStairCells(grid, stair.leftRail, stair.rightRail, 0, 0);
              if (stairCells.some((c) => coordSet.has(terrainCoordKey(c.col, c.row)))) {
                delete stairs[id];
              }
            }
          }
        }
        syncTerrainWalls(draft);
      });
    },

    applyContourRegion: (coords, options) => {
      const targetId = options.contourId ?? newId('contour');
      const incomingSamples = options.samples ?? [];
      if (coords.length === 0 && incomingSamples.length === 0) return targetId;
      set((draft) => {
        if (!isRecord(draft.objects.contours)) draft.objects.contours = {};
        const record = draft.objects.contours;
        const viewedContours = contourList(levelObjects(draft).contours);
        const isHex = isHexGridType(draft.grid?.type);
        const neighbors = gridNeighborOffsets(isHex);
        const targetElev = options.elevation ?? 0;

        const coordMap = new Map<string, TerrainCellCoord>();
        for (const c of coords) coordMap.set(terrainCoordKey(c.col, c.row), c);
        const sampleKeyMap = new Map<string, SubCellSample>();
        for (const s of incomingSamples) {
          const sk = s.side ? `${subCellKey(s.sx, s.sy)}@${Math.round(s.side.x)},${Math.round(s.side.y)}` : subCellKey(s.sx, s.sy);
          sampleKeyMap.set(sk, s);
        }

        const toMerge: TerrainContour[] = [];
        let maxPriority = 0;
        for (const existing of viewedContours) {
          if ((existing.priority ?? 0) > maxPriority) maxPriority = existing.priority ?? 0;
          if (existing.elevation !== targetElev) continue;
          const touchesCells = existing.cells.some((ec) => {
            if (coordMap.has(terrainCoordKey(ec.col, ec.row))) return true;
            return neighbors.some((d) => coordMap.has(terrainCoordKey(ec.col + d.col, ec.row + d.row)));
          });
          const touchesSamples = (existing.samples ?? []).some((es) =>
            incomingSamples.some((ns) => Math.abs(es.sx - ns.sx) <= 1 && Math.abs(es.sy - ns.sy) <= 1));
          if (touchesCells || touchesSamples) toMerge.push(existing);
        }

        const mergedCells = new Map<string, TerrainCellCoord>();
        for (const c of coords) mergedCells.set(terrainCoordKey(c.col, c.row), c);
        const mergedSamples = new Map<string, SubCellSample>(sampleKeyMap);
        const replacedIds = new Set<string>();
        for (const old of toMerge) {
          for (const c of old.cells) mergedCells.set(terrainCoordKey(c.col, c.row), c);
          for (const s of old.samples ?? []) {
            const sk = s.side ? `${subCellKey(s.sx, s.sy)}@${Math.round(s.side.x)},${Math.round(s.side.y)}` : subCellKey(s.sx, s.sy);
            mergedSamples.set(sk, s);
          }
          delete record[old.id];
          replacedIds.add(old.id);
        }
        // Prune older different-height contours that are 100% covered by the new contour
        for (const existing of viewedContours) {
          if (existing.elevation === targetElev) continue;
          const cellsCovered = existing.cells.length === 0
            ? false
            : existing.cells.every((ec) => mergedCells.has(terrainCoordKey(ec.col, ec.row)));
          const samplesCovered = existing.cells.length === 0 && (existing.samples?.length ?? 0) > 0
            && existing.samples!.every((es) => mergedSamples.has(subCellKey(es.sx, es.sy)));
          if (cellsCovered || samplesCovered) {
            delete record[existing.id];
            replacedIds.add(existing.id);
          }
        }

        const mergedId = toMerge.length === 1 ? toMerge[0]!.id : targetId;
        if (replacedIds.size > 0 && isRecord(draft.objects.terrainStairs)) {
          const viewed = draft.viewedLevel ?? firstLevelId(draft.levels) ?? '';
          for (const [sid, stair] of Object.entries(draft.objects.terrainStairs)) {
            if (!isRecord(stair) || !onLevel(stair, viewed, draft.levels)) continue;
            const nextStart = replacedIds.has(stair.startContourId) ? mergedId : stair.startContourId;
            const nextEnd = replacedIds.has(stair.endContourId) ? mergedId : stair.endContourId;
            if (nextStart !== stair.startContourId || nextEnd !== stair.endContourId) {
              draft.objects.terrainStairs[sid] = {
                ...stair,
                startContourId: nextStart,
                endContourId: nextEnd,
              };
            }
          }
        }
        const placed = placedOnViewedLevel(draft);
        record[mergedId] = {
          id: mergedId,
          kind: 'contour',
          elevation: targetElev,
          closed: true,
          priority: maxPriority + 1,
          ...(options.outer && toMerge.length === 0 && { outer: simplifyRing(options.outer) }),
          cells: [...mergedCells.values()],
          ...(mergedSamples.size > 0 && { samples: [...mergedSamples.values()] }),
          ...placed,
        };
        syncTerrainWalls(draft);
      });
      return targetId;
    },

    adjustTerrainHeightAt: (col, row, delta, followContour = true) => {
      if (delta === 0) return;
      set((draft) => {
        const viewedContours = contourList(levelObjects(draft).contours);
        const key = terrainCoordKey(col, row);
        let hitContour: TerrainContour | undefined;
        for (let i = viewedContours.length - 1; i >= 0; i--) {
          if (viewedContours[i]!.cells.some((cell) => terrainCoordKey(cell.col, cell.row) === key)) {
            hitContour = viewedContours[i];
            break;
          }
        }
        if (followContour && hitContour && isRecord(draft.objects.contours)) {
          const existing = draft.objects.contours[hitContour.id];
          if (existing) {
            draft.objects.contours[hitContour.id] = { ...existing, elevation: existing.elevation + delta };
          }
          syncTerrainWalls(draft);
          return;
        }
        if (!isRecord(draft.objects.terrain)) draft.objects.terrain = {};
        const placed = placedOnViewedLevel(draft);
        const id = terrainCellId(col, row, placed.level);
        const prev = draft.objects.terrain[id];
        upsertCell(draft.objects.terrain, placed, {
          col,
          row,
          elevation: (prev?.elevation ?? 0) + delta,
          typeId: prev?.typeId,
          level: placed.level,
        });
        syncTerrainWalls(draft);
      });
    },

    addTerrainStair: (input) => {
      const id = newId('stair');
      set((draft) => {
        if (!isRecord(draft.objects.terrainStairs)) draft.objects.terrainStairs = {};
        const placed = placedOnViewedLevel(draft);
        draft.objects.terrainStairs[id] = {
          id,
          kind: 'terrain-stair',
          startContourId: input.startContourId,
          endContourId: input.endContourId,
          leftRail: [...input.leftRail],
          rightRail: [...input.rightRail],
          ...(input.typeId !== undefined && { typeId: input.typeId }),
          ...placed,
        };
        syncTerrainWalls(draft);
      });
      return id;
    },

    deleteContour: (id) => {
      set((draft) => {
        if (isRecord(draft.objects.contours)) delete draft.objects.contours[id];
        syncTerrainWalls(draft);
      });
    },

    deleteTerrainStair: (id) => {
      set((draft) => {
        if (isRecord(draft.objects.terrainStairs)) delete draft.objects.terrainStairs[id];
        syncTerrainWalls(draft);
      });
    },
  };
}
