import type { GridGeometry } from '../grid/gridDistance';
import type { Point } from '../grid/hexGeometry';
import { isHexGridType } from '../grid/hexGeometry';
import { levelObjects } from '../levels/levelObjects';
import { firstLevelId, onLevel, placedOnViewedLevel } from '../levels/sceneLevels';
import type { ViewState } from '../types/viewState';
import type { WallSegment } from '../types/wallTypes';
import { isRecord } from '../utils/guards';
import { effectiveTerrainIndex } from './effectiveTerrain';
import { resolveStairCells } from './stairGeometry';
import { terrainCoordKey, terrainStairList } from './terrainGrid';

type WallDraft = Pick<ViewState, 'levels' | 'viewedLevel' | 'objects' | 'grid'>;

interface RawEdge {
  readonly orientation: 'h' | 'v';
  readonly fixed: number;
  readonly start: number;
  readonly end: number;
  readonly bottom: number;
  readonly top: number;
}

function edgeKey(a: Point, b: Point): string {
  const ax = Math.round(a.x);
  const ay = Math.round(a.y);
  const bx = Math.round(b.x);
  const by = Math.round(b.y);
  return ax < bx || (ax === bx && ay <= by)
    ? `${ax},${ay}-${bx},${by}`
    : `${bx},${by}-${ax},${ay}`;
}

function mergeCollinearEdges(edges: readonly RawEdge[]): { p1: Point; p2: Point; bottom: number; top: number }[] {
  const groups = new Map<string, RawEdge[]>();
  for (const e of edges) {
    const gk = `${e.orientation}:${Math.round(e.fixed)}:${e.bottom}:${e.top}`;
    const list = groups.get(gk);
    if (list) list.push(e);
    else groups.set(gk, [e]);
  }
  const merged: { p1: Point; p2: Point; bottom: number; top: number }[] = [];
  for (const list of groups.values()) {
    list.sort((a, b) => a.start - b.start);
    let cur = { ...list[0]! };
    for (let i = 1; i < list.length; i++) {
      const next = list[i]!;
      if (Math.abs(next.start - cur.end) <= 1.5) {
        cur.end = Math.max(cur.end, next.end);
      } else {
        merged.push(toSegment(cur));
        cur = { ...next };
      }
    }
    merged.push(toSegment(cur));
  }
  return merged;
}

function toSegment(e: RawEdge): { p1: Point; p2: Point; bottom: number; top: number } {
  return e.orientation === 'h'
    ? { p1: { x: e.start, y: e.fixed }, p2: { x: e.end, y: e.fixed }, bottom: e.bottom, top: e.top }
    : { p1: { x: e.fixed, y: e.start }, p2: { x: e.fixed, y: e.end }, bottom: e.bottom, top: e.top };
}

/**
 * Synchronizes `autoTerrain` walls on the viewed level whenever terrain/contour/stair elevations jump
 * between adjacent square cells without a stair connection.
 * Collinear jumps with the same `[bottomElevation, topElevation]` merge into continuous segments,
 * and exist even beneath solid user walls (hidden in renderer until the solid wall is removed).
 */
export function syncTerrainWalls(draft: WallDraft): void {
  const grid = draft.grid as GridGeometry | undefined;
  if (!grid || !(grid.size > 0) || isHexGridType(grid.type)) return;

  if (!isRecord(draft.objects.walls)) draft.objects.walls = {};
  const wallsRecord = draft.objects.walls;
  const viewed = draft.viewedLevel ?? firstLevelId(draft.levels) ?? '';
  const objects = levelObjects(draft);
  const resolved = effectiveTerrainIndex(grid, objects);

  const stairCellKeys = new Set<string>();
  const contourElev = new Map<string, number>();
  for (const c of Object.values(objects.contours ?? {})) {
    contourElev.set(c.id, c.elevation);
  }
  for (const stair of terrainStairList(objects.terrainStairs)) {
    const startE = contourElev.get(stair.startContourId) ?? 0;
    const endE = contourElev.get(stair.endContourId) ?? 0;
    for (const sc of resolveStairCells(grid, stair.leftRail, stair.rightRail, startE, endE, stair.typeId)) {
      stairCellKeys.add(terrainCoordKey(sc.col, sc.row));
    }
  }

  const elevAt = (col: number, row: number): number =>
    resolved.byCoord.get(terrainCoordKey(col, row))?.elevation ?? 0;

  const rawMap = new Map<string, RawEdge>();
  const offsetX = grid.offsetX ?? 0;
  const offsetY = grid.offsetY ?? 0;
  const s = grid.size;

  const addJump = (
    c1: number, r1: number,
    c2: number, r2: number,
    orientation: 'h' | 'v',
    fixed: number,
    start: number,
    end: number,
  ): void => {
    const k1 = terrainCoordKey(c1, r1);
    const k2 = terrainCoordKey(c2, r2);
    if (stairCellKeys.has(k1) && stairCellKeys.has(k2)) return;
    const h1 = elevAt(c1, r1);
    const h2 = elevAt(c2, r2);
    if (h1 === h2) return;
    const p1 = orientation === 'h' ? { x: start, y: fixed } : { x: fixed, y: start };
    const p2 = orientation === 'h' ? { x: end, y: fixed } : { x: fixed, y: end };
    const key = edgeKey(p1, p2);
    if (!rawMap.has(key)) {
      rawMap.set(key, { orientation, fixed, start, end, bottom: Math.min(h1, h2), top: Math.max(h1, h2) });
    }
  };

  for (const cell of resolved.cells) {
    const x = offsetX + cell.col * s;
    const y = offsetY + cell.row * s;
    addJump(cell.col, cell.row, cell.col, cell.row - 1, 'h', y, x, x + s);
    addJump(cell.col, cell.row, cell.col + 1, cell.row, 'v', x + s, y, y + s);
    addJump(cell.col, cell.row, cell.col, cell.row + 1, 'h', y + s, x, x + s);
    addJump(cell.col, cell.row, cell.col - 1, cell.row, 'v', x, y, y + s);
  }

  const desired = new Map<string, { p1: Point; p2: Point; bottom: number; top: number }>();
  for (const seg of mergeCollinearEdges([...rawMap.values()])) {
    desired.set(edgeKey(seg.p1, seg.p2), seg);
  }

  const existingAuto: [string, WallSegment][] = [];
  for (const [id, wall] of Object.entries(wallsRecord)) {
    if (!isRecord(wall) || !onLevel(wall, viewed, draft.levels)) continue;
    if (wall.autoTerrain) existingAuto.push([id, wall]);
  }

  const matchedKeys = new Set<string>();
  for (const [id, wall] of existingAuto) {
    const k = edgeKey(wall.p1, wall.p2);
    const spec = desired.get(k);
    if (!spec) {
      delete wallsRecord[id];
      continue;
    }
    matchedKeys.add(k);
    if (wall.bottomElevation !== spec.bottom || wall.topElevation !== spec.top || wall.blocksMovement !== false) {
      wallsRecord[id] = {
        ...wall,
        blocksMovement: false,
        bottomElevation: spec.bottom,
        topElevation: spec.top,
      };
    }
  }

  const placed = placedOnViewedLevel(draft);
  for (const [k, spec] of desired.entries()) {
    if (matchedKeys.has(k)) continue;
    const id = `twall_${k}`;
    wallsRecord[id] = {
      id,
      kind: 'wall',
      type: 'solid',
      p1: spec.p1,
      p2: spec.p2,
      blocksMovement: false,
      bottomElevation: spec.bottom,
      topElevation: spec.top,
      autoTerrain: true,
      ...placed,
    };
  }
}
