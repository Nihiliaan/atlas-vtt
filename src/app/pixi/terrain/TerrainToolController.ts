import type { FederatedPointerEvent } from 'pixi.js';
import type { Viewport } from 'pixi-viewport';
import { fogGridPoint } from '../../fog/fogSnap';
import type { GridGeometry } from '../../grid/gridDistance';
import type { Point } from '../../grid/hexGeometry';
import { levelObjects } from '../../levels/levelObjects';
import type { ViewAtlasStore } from '../../storeFactory';
import { classifyPointInRing, simplifyRing, sortContoursByPriority } from '../../terrain/contourRing';
import { cellsInPolygon } from '../../terrain/stairGeometry';
import {
  contourList,
  terrainAtCell,
  terrainCoordKey,
  terrainIndex,
  terrainList,
  worldPointToCellCoord,
} from '../../terrain/terrainGrid';
import {
  findHitContourAtWorld,
  halfCellToWorldPoint,
  samplesAlongPolyline,
  samplesInCircle,
  samplesInPolygon,
  subCellBrushRadius,
  subCellKey,
  worldPointToHalfCell,
} from '../../terrain/terrainSampling';
import type { SubCellSample, TerrainCellCoord, TerrainCellInput, TerrainContour } from '../../types/terrainTypes';
import type { WallSegment } from '../../types/wallTypes';
import { watchClick } from '../utils/clickRelease';
import { isHandled } from '../utils/handledEvents';
import { isSecondaryPress } from '../utils/pointerButtons';
import type { TerrainLayer } from './TerrainLayer';

/**
 * Handles canvas pointer and keyboard interactions when `activeTool === 'terrain'`.
 * Supports cell brush painting, erasing, circular sub-cell contour brush,
 * half-grid contour lines/polygons (with auto-inherited starting height),
 * and 2-rail stair/slope entities.
 */
export class TerrainToolController {
  private painting = false;
  private paintedKeys = new Set<string>();
  private brushedSamples = new Map<string, SubCellSample>();
  private brushedElevation: number | null = null;
  private contourElevation: number | null = null;
  private activePoints: Point[] = [];
  private leftRail: Point[] | null = null;
  private lastClickTime = 0;
  private lastClickPos: Point | null = null;

  constructor(
    private readonly store: ViewAtlasStore,
    private readonly layer: TerrainLayer,
    private readonly viewport: Viewport,
  ) {
    this.viewport.on('pointerdown', this.onRightDown);
  }

  private readonly onRightDown = (e: FederatedPointerEvent): void => {
    if (!isSecondaryPress(e) || !this.canFinish() || isHandled(e)) return;
    e.stopPropagation();
    watchClick(this.viewport, e, () => this.finishByRightClick());
  };

  onPointerDown(world: Point, event: FederatedPointerEvent): boolean {
    const state = this.store.getState();
    if (state.activeTool !== 'terrain' || !state.isGMView || !state.grid || !(state.grid.size > 0)) return false;

    const { mode } = state.terrainTool;
    if (mode === 'paint' || mode === 'erase' || mode === 'contour-brush') {
      this.painting = true;
      this.paintedKeys.clear();
      this.brushedSamples.clear();
      if (mode === 'contour-brush') {
        const inherited = this.inheritContourHeightAt(world);
        this.brushedElevation = inherited ?? state.terrainTool.elevation;
      }
      this.applyBrushAt(world);
      return true;
    }

    const snapped = mode === 'contour'
      ? this.snapHalfGridVertex(state.grid, world, event.altKey, state.grid.snapToGrid ?? true)
      : this.snapVertex(state.grid, world, event.altKey, state.grid.snapToGrid ?? true);

    if (mode === 'contour' && this.activePoints.length === 0) {
      const inherited = this.inheritContourHeightAt(snapped);
      this.contourElevation = inherited ?? state.terrainTool.elevation;
    }

    const now = Date.now();
    const isDblClick = event.detail >= 2
      || (this.lastClickPos !== null && now - this.lastClickTime < 400
        && Math.hypot(snapped.x - this.lastClickPos.x, snapped.y - this.lastClickPos.y) < 12);
    this.lastClickTime = now;
    this.lastClickPos = { x: snapped.x, y: snapped.y };

    if (isDblClick && this.activePoints.length >= 2) {
      this.lastClickTime = 0;
      this.lastClickPos = null;
      this.finishPolyline();
      return true;
    }

    if (mode === 'contour' && this.activePoints.length >= 3) {
      const first = this.activePoints[0]!;
      if (Math.hypot(snapped.x - first.x, snapped.y - first.y) <= state.grid.size * 0.25) {
        this.commitClosedContour();
        return true;
      }
    }

    this.activePoints.push(snapped);
    this.updatePreview(snapped);
    return true;
  }

  onPointerMove(world: Point): void {
    const state = this.store.getState();
    if (state.activeTool !== 'terrain' || !state.isGMView || !state.grid) return;
    if (this.painting) {
      this.applyBrushAt(world);
      return;
    }
    const { mode } = state.terrainTool;
    if (mode === 'paint' || mode === 'erase' || mode === 'contour-brush') {
      this.updatePreview(world);
      return;
    }
    const snapped = mode === 'contour'
      ? this.snapHalfGridVertex(state.grid, world, false, state.grid.snapToGrid ?? true)
      : this.snapVertex(state.grid, world, false, state.grid.snapToGrid ?? true);
    this.updatePreview(snapped);
  }

  onPointerUp(): void {
    const state = this.store.getState();
    if (this.painting && state.terrainTool.mode === 'contour-brush' && this.brushedSamples.size > 0) {
      state.applyContourRegion([], {
        elevation: this.brushedElevation ?? state.terrainTool.elevation,
        closed: true,
        samples: [...this.brushedSamples.values()],
      });
    }
    this.painting = false;
    this.paintedKeys.clear();
    this.brushedSamples.clear();
    this.brushedElevation = null;
  }

  canFinish(): boolean {
    const state = this.store.getState();
    if (state.activeTool !== 'terrain' || !state.isGMView) return false;
    const mode = state.terrainTool.mode;
    return (mode === 'contour' || mode === 'stairs') && this.activePoints.length >= 2;
  }

  finishByRightClick(): void {
    if (this.canFinish()) this.finishPolyline();
  }

  doubleClick(): void {
    if (this.canFinish()) this.finishPolyline();
  }

  onKeyDown(event: KeyboardEvent): boolean {
    if (this.store.getState().activeTool !== 'terrain') return false;
    if (event.key === 'Escape') {
      this.resetDraft();
      return true;
    }
    if (event.key === 'Backspace' && this.activePoints.length > 0) {
      this.activePoints.pop();
      this.updatePreview();
      return true;
    }
    if (event.key === 'Enter' && this.activePoints.length >= 2) {
      this.finishPolyline();
      return true;
    }
    return false;
  }

  resetDraft(): void {
    this.painting = false;
    this.paintedKeys.clear();
    this.brushedSamples.clear();
    this.brushedElevation = null;
    this.contourElevation = null;
    this.activePoints = [];
    this.leftRail = null;
    this.layer.setPreview(null);
  }

  destroy(): void {
    this.viewport.off('pointerdown', this.onRightDown);
  }

  private inheritContourHeightAt(world: Point): number | null {
    const state = this.store.getState();
    if (!state.grid) return null;
    const objs = levelObjects(state);
    const contours = contourList(objs.contours);
    const walls = objs.walls ? (Object.values(objs.walls) as WallSegment[]) : [];
    const hit = findHitContourAtWorld(contours, state.grid, world, walls);
    if (!hit) return null;
    state.setTerrainTool({ elevation: hit.elevation, applyElevation: true });
    return hit.elevation;
  }

  private applyBrushAt(world: Point): void {
    const state = this.store.getState();
    const grid = state.grid;
    if (!grid) return;
    const tool = state.terrainTool;

    if (tool.mode === 'contour-brush') {
      const objs = levelObjects(state);
      const walls = objs.walls ? (Object.values(objs.walls) as WallSegment[]) : [];
      const radius = subCellBrushRadius(grid, tool.brushSize);
      const hit = samplesInCircle(grid, world, radius, walls);
      for (const s of hit) {
        const sk = s.side ? `${subCellKey(s.sx, s.sy)}@${Math.round(s.side.x)},${Math.round(s.side.y)}` : subCellKey(s.sx, s.sy);
        this.brushedSamples.set(sk, s);
      }
      this.layer.setPreview({
        circle: { center: world, radius },
        samplePoints: [...this.brushedSamples.values()].map((s) => halfCellToWorldPoint(grid, s)),
      });
      return;
    }

    const coords = this.brushCoords(grid, world, tool.brushSize).filter((c) => {
      const key = terrainCoordKey(c.col, c.row);
      if (this.paintedKeys.has(key)) return false;
      this.paintedKeys.add(key);
      return true;
    });
    if (coords.length === 0) return;

    if (tool.mode === 'erase') {
      state.clearTerrainCells(coords);
      return;
    }

    const index = terrainIndex(terrainList(levelObjects(state).terrain));
    const inputs: TerrainCellInput[] = coords.map((c) => {
      const prev = terrainAtCell(index, c.col, c.row);
      return {
        col: c.col,
        row: c.row,
        elevation: tool.applyElevation ? tool.elevation : prev?.elevation,
        typeId: tool.applyType ? tool.typeId : prev?.typeId,
      };
    });
    state.setTerrainCells(inputs);
  }

  private finishPolyline(): void {
    const state = this.store.getState();
    if (!state.grid) return;
    if (state.terrainTool.mode === 'contour') {
      const objs = levelObjects(state);
      const walls = objs.walls ? (Object.values(objs.walls) as WallSegment[]) : [];
      const samples = samplesAlongPolyline(state.grid, this.activePoints, walls, this.activePoints[0]);
      state.applyContourRegion([], {
        elevation: this.contourElevation ?? state.terrainTool.elevation,
        closed: true,
        samples,
      });
      this.resetDraft();
      return;
    }

    if (state.terrainTool.mode === 'stairs') {
      if (!this.leftRail) {
        this.leftRail = [...this.activePoints];
        this.activePoints = [];
        this.updatePreview();
      } else {
        this.commitStairs(this.leftRail, [...this.activePoints]);
      }
    }
  }

  private commitClosedContour(): void {
    const state = this.store.getState();
    if (!state.grid) return;
    const cells = cellsInPolygon(state.grid, this.activePoints);
    const samples = samplesInPolygon(state.grid, this.activePoints);
    state.applyContourRegion(cells, {
      elevation: this.contourElevation ?? state.terrainTool.elevation,
      closed: true,
      outer: simplifyRing(this.activePoints),
      samples,
    });
    this.resetDraft();
  }

  private commitStairs(leftRail: readonly Point[], rightRail: readonly Point[]): void {
    const state = this.store.getState();
    const grid = state.grid;
    if (!grid || leftRail.length < 2 || rightRail.length < 2) {
      this.resetDraft();
      return;
    }
    const contours = contourList(levelObjects(state).contours);
    const l0 = leftRail[0]!;
    const l1 = leftRail[leftRail.length - 1]!;
    const r0 = rightRail[0]!;
    const r1 = rightRail[rightRail.length - 1]!;
    const alignedRight = Math.hypot(l0.x - r0.x, l0.y - r0.y) + Math.hypot(l1.x - r1.x, l1.y - r1.y)
      <= Math.hypot(l0.x - r1.x, l0.y - r1.y) + Math.hypot(l1.x - r0.x, l1.y - r0.y)
      ? rightRail
      : [...rightRail].reverse();

    const startOutward = this.outwardProbePoint(grid, l0, leftRail[1]!);
    const startOutwardR = this.outwardProbePoint(grid, alignedRight[0]!, alignedRight[1]!);
    const endOutward = this.outwardProbePoint(grid, l1, leftRail[leftRail.length - 2]!);
    const endOutwardR = this.outwardProbePoint(grid, alignedRight[alignedRight.length - 1]!, alignedRight[alignedRight.length - 2]!);

    const startContourId = this.findContourAtEndpoints(grid, contours, startOutward, startOutwardR)
      ?? this.findContourAtEndpoints(grid, contours, l0, alignedRight[0]!);
    const endContourId = this.findContourAtEndpoints(grid, contours, endOutward, endOutwardR)
      ?? this.findContourAtEndpoints(grid, contours, l1, alignedRight[alignedRight.length - 1]!);
    if (startContourId && endContourId) {
      const tool = state.terrainTool;
      state.addTerrainStair({
        startContourId,
        endContourId,
        leftRail: [...leftRail],
        rightRail: [...alignedRight],
        typeId: tool.applyType && tool.typeId ? tool.typeId : 'stairs',
      });
    }
    this.resetDraft();
  }

  private outwardProbePoint(grid: GridGeometry, endpoint: Point, neighbor: Point): Point {
    const dx = endpoint.x - neighbor.x;
    const dy = endpoint.y - neighbor.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-3) return endpoint;
    const step = grid.size * 0.35;
    return { x: endpoint.x + (dx / len) * step, y: endpoint.y + (dy / len) * step };
  }

  private findContourAtEndpoints(
    grid: GridGeometry,
    contours: readonly TerrainContour[],
    a: Point,
    b: Point,
  ): string | undefined {
    const ordered = sortContoursByPriority(contours);
    for (const ptWorld of [a, b]) {
      for (let i = ordered.length - 1; i >= 0; i--) {
        const contour = ordered[i]!;
        if (contour.outer && contour.outer.length >= 3 && classifyPointInRing(ptWorld, contour.outer) !== 'outside') {
          return contour.id;
        }
        if (contour.samples && contour.samples.some((s) => {
          const w = halfCellToWorldPoint(grid, s);
          return Math.hypot(w.x - ptWorld.x, w.y - ptWorld.y) <= grid.size * 0.45;
        })) {
          return contour.id;
        }
      }
    }

    const candidates = [worldPointToCellCoord(grid, a), worldPointToCellCoord(grid, b)];
    for (const pt of candidates) {
      for (let i = ordered.length - 1; i >= 0; i--) {
        const contour = ordered[i]!;
        if (contour.cells.some((c) => c.col === pt.col && c.row === pt.row)) return contour.id;
      }
    }
    for (const pt of candidates) {
      for (let i = ordered.length - 1; i >= 0; i--) {
        const contour = ordered[i]!;
        if (contour.cells.some((c) => Math.abs(c.col - pt.col) <= 1 && Math.abs(c.row - pt.row) <= 1)) {
          return contour.id;
        }
      }
    }
    return undefined;
  }

  private brushCoords(grid: GridGeometry, world: Point, brushSize: number): TerrainCellCoord[] {
    const center = worldPointToCellCoord(grid, world);
    if (brushSize <= 1) return [center];
    const size = Math.max(1, Math.round(brushSize));
    let startCol: number;
    let startRow: number;
    if (size % 2 === 1) {
      const half = (size - 1) / 2;
      startCol = center.col - half;
      startRow = center.row - half;
    } else {
      const offsetX = grid.offsetX ?? 0;
      const offsetY = grid.offsetY ?? 0;
      const fracX = (world.x - offsetX) / grid.size - center.col;
      const fracY = (world.y - offsetY) / grid.size - center.row;
      startCol = center.col - (fracX < 0.5 ? size / 2 : size / 2 - 1);
      startRow = center.row - (fracY < 0.5 ? size / 2 : size / 2 - 1);
    }
    const coords: TerrainCellCoord[] = [];
    for (let dy = 0; dy < size; dy++) {
      for (let dx = 0; dx < size; dx++) {
        coords.push({ col: startCol + dx, row: startRow + dy });
      }
    }
    return coords;
  }

  private snapVertex(grid: GridGeometry, world: Point, altKey: boolean, snapEnabled: boolean): Point {
    if (altKey || !snapEnabled) return { x: world.x, y: world.y };
    return fogGridPoint(grid, world) ?? { x: world.x, y: world.y };
  }

  private snapHalfGridVertex(grid: GridGeometry, world: Point, altKey: boolean, snapEnabled: boolean): Point {
    if (altKey || !snapEnabled) return { x: world.x, y: world.y };
    return halfCellToWorldPoint(grid, worldPointToHalfCell(grid, world));
  }

  private updatePreview(cursorWorld?: Point): void {
    const state = this.store.getState();
    const grid = state.grid;
    if (!grid) return;
    const { mode, brushSize } = state.terrainTool;
    if (mode === 'contour-brush') {
      if (!cursorWorld) {
        this.layer.setPreview(null);
        return;
      }
      const radius = subCellBrushRadius(grid, brushSize);
      const objs = levelObjects(state);
      const walls = objs.walls ? (Object.values(objs.walls) as WallSegment[]) : [];
      const hit = samplesInCircle(grid, cursorWorld, radius, walls);
      this.layer.setPreview({
        circle: { center: cursorWorld, radius },
        samplePoints: hit.map((s) => halfCellToWorldPoint(grid, s)),
      });
      return;
    }
    if (mode === 'paint' || mode === 'erase') {
      this.layer.setPreview(cursorWorld ? { brushCells: this.brushCoords(grid, cursorWorld, brushSize) } : null);
      return;
    }
    const previewPts = cursorWorld ? [...this.activePoints, cursorWorld] : this.activePoints;
    const polylines = this.leftRail ? [this.leftRail] : [];
    this.layer.setPreview({ polylines, activePoints: previewPts });
  }
}
