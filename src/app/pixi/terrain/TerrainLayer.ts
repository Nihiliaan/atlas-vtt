import { Container, Graphics, Text } from 'pixi.js';
import type { GridGeometry } from '../../grid/gridDistance';
import { axialToPixel, createHexLayout, hexCircumradius, isHexGridType, type Point } from '../../grid/hexGeometry';
import { levelObjects } from '../../levels/levelObjects';
import type { ViewAtlasStore } from '../../storeFactory';
import { contourBoundarySegments } from '../../terrain/contourMerge';
import { sortContoursByPriority } from '../../terrain/contourRing';
import { effectiveTerrainIndex } from '../../terrain/effectiveTerrain';
import { contourList, terrainStairList } from '../../terrain/terrainGrid';
import { halfCellToWorldPoint } from '../../terrain/terrainSampling';
import { BUILT_IN_TERRAIN_TYPES, terrainTypeById } from '../../terrain/terrainTypes';
import type { TerrainTypeDefinition } from '../../types/terrainTypes';
import { MAP_LAYER_Z } from '../mapLayerOrder';
import { cssColorToHexNumber } from '../utils/colorUtils';
import { destroyTree } from '../utils/destroyTree';

const DEFAULT_HIGH_COLOR = 0xf59e0b;
const DEFAULT_LOW_COLOR = 0x38bdf8;
const CONTOUR_STROKE_COLOR = 0xfacc15;
const STAIR_RAIL_COLOR = 0x38bdf8;
const PREVIEW_STROKE_COLOR = 0x22d3ee;

function elevationFillColor(elev: number): number {
  if (elev < 0) return DEFAULT_LOW_COLOR;
  if (elev <= 5) return 0x34d399;
  if (elev <= 10) return 0xfacc15;
  if (elev <= 15) return 0xf59e0b;
  if (elev <= 20) return 0xf97316;
  return 0xef4444;
}

/**
 * Edit-only PixiJS v8 layer for terrain cells, contour entities, stair rails, and live drawing previews.
 * Visible whenever `activeTool === 'terrain' || activeTool === 'wall'` in GM view.
 */
export class TerrainLayer {
  readonly container = new Container({
    label: 'terrain-editor',
    zIndex: MAP_LAYER_Z.annotationsOnMap,
    eventMode: 'none',
    interactiveChildren: false,
  });

  private readonly cellsGraphics = new Graphics();
  private readonly contoursGraphics = new Graphics();
  private readonly previewGraphics = new Graphics();
  private readonly labels = new Container({ label: 'terrain-labels', eventMode: 'none', interactiveChildren: false });
  private readonly unsubscribe: () => void;
  private terrainTypes: readonly TerrainTypeDefinition[] = BUILT_IN_TERRAIN_TYPES;

  constructor(private readonly store: ViewAtlasStore) {
    this.container.addChild(this.cellsGraphics, this.contoursGraphics, this.labels, this.previewGraphics);
    this.container.visible = false;

    this.unsubscribe = store.subscribe((state, prev) => {
      const active = (state.activeTool === 'terrain' || state.activeTool === 'wall') && state.isGMView;
      const wasActive = (prev.activeTool === 'terrain' || prev.activeTool === 'wall') && prev.isGMView;
      if (active !== wasActive) {
        this.container.visible = active;
        if (active) this.redraw();
        return;
      }
      if (!active) return;
      if (
        state.objects.terrain !== prev.objects.terrain
        || state.objects.contours !== prev.objects.contours
        || state.objects.terrainStairs !== prev.objects.terrainStairs
        || state.objects.walls !== prev.objects.walls
        || state.terrainTool.mode !== prev.terrainTool.mode
        || state.viewedLevel !== prev.viewedLevel
        || state.grid !== prev.grid
      ) {
        this.redraw();
      }
    });
  }

  /** Updates the active collection's terrain type palette and redraws if visible. */
  setTerrainTypes(types: readonly TerrainTypeDefinition[]): void {
    this.terrainTypes = types.length > 0 ? types : BUILT_IN_TERRAIN_TYPES;
    if (this.container.visible) this.redraw();
  }

  /** Renders live in-progress preview shapes (contour polygon, open contour shaded side, stair rails, or brush cursor). */
  setPreview(preview: {
    readonly polylines?: readonly (readonly Point[])[];
    readonly activePoints?: readonly Point[];
    readonly brushCells?: readonly { col: number; row: number }[];
    readonly circle?: { readonly center: Point; readonly radius: number };
    readonly samplePoints?: readonly Point[];
    readonly openContour?: { readonly points: readonly Point[]; readonly sideSign: 1 | -1 };
  } | null): void {
    this.previewGraphics.clear();
    if (!preview || !this.container.visible) return;
    const grid = this.store.getState().grid;
    if (!grid || !(grid.size > 0)) return;

    if (preview.brushCells && preview.brushCells.length > 0) {
      for (const c of preview.brushCells) {
        this.drawCellOutline(this.previewGraphics, grid, c.col, c.row, PREVIEW_STROKE_COLOR, 2);
      }
    }
    if (preview.circle) {
      this.previewGraphics
        .circle(preview.circle.center.x, preview.circle.center.y, preview.circle.radius)
        .fill({ color: PREVIEW_STROKE_COLOR, alpha: 0.14 })
        .stroke({ color: PREVIEW_STROKE_COLOR, width: 2, alpha: 0.9 });
    }
    if (preview.samplePoints && preview.samplePoints.length > 0) {
      for (const pt of preview.samplePoints) {
        this.previewGraphics.circle(pt.x, pt.y, 3.5).fill({ color: PREVIEW_STROKE_COLOR, alpha: 0.9 });
      }
    }
    if (preview.openContour && preview.openContour.points.length >= 2) {
      this.drawOpenContourBand(
        this.previewGraphics,
        preview.openContour.points,
        preview.openContour.sideSign,
        grid.size * 0.45,
        PREVIEW_STROKE_COLOR,
        0.26,
      );
    }
    for (const poly of preview.polylines ?? []) {
      this.drawPolyline(this.previewGraphics, poly, STAIR_RAIL_COLOR, 2.5);
    }
    if (preview.activePoints && preview.activePoints.length > 0) {
      this.drawPolyline(this.previewGraphics, preview.activePoints, PREVIEW_STROKE_COLOR, 2.5);
      for (const pt of preview.activePoints) {
        this.previewGraphics.circle(pt.x, pt.y, 4).fill({ color: PREVIEW_STROKE_COLOR, alpha: 0.9 });
      }
    }
  }

  redraw(): void {
    const state = this.store.getState();
    const active = (state.activeTool === 'terrain' || state.activeTool === 'wall') && state.isGMView;
    this.container.visible = active;
    if (!active) return;

    this.cellsGraphics.clear();
    this.contoursGraphics.clear();
    for (const child of this.labels.removeChildren()) child.destroy();

    const grid = state.grid;
    if (!grid || !(grid.size > 0)) return;

    const objects = levelObjects(state);
    const resolved = effectiveTerrainIndex(grid, objects);

    for (const cell of resolved.cells) {
      const typeDef = terrainTypeById(this.terrainTypes, cell.typeId);
      const elev = cell.elevation ?? 0;
      const color = typeDef && typeDef.id !== 'general'
        ? cssColorToHexNumber(typeDef.color)
        : elev !== 0
          ? elevationFillColor(elev)
          : DEFAULT_HIGH_COLOR;

      this.fillCell(this.cellsGraphics, grid, cell.col, cell.row, color, 0.28);
      if (typeDef?.difficult) {
        this.drawDifficultHatch(this.cellsGraphics, grid, cell.col, cell.row, color);
      }
      if (elev !== 0) {
        this.addElevationLabel(grid, cell.col, cell.row, elev);
      }
    }

    const showSampleDots = state.activeTool === 'terrain'
      && (state.terrainTool.mode === 'contour' || state.terrainTool.mode === 'contour-brush');
    const sampleBadges: { pt: Point; elev: number }[] = [];

    for (const contour of sortContoursByPriority(contourList(objects.contours))) {
      if (contour.outer && contour.outer.length >= 3) {
        const closedRing = [...contour.outer, contour.outer[0]!];
        this.drawPolyline(this.contoursGraphics, closedRing, 0x0f172a, 6);
        this.drawPolyline(this.contoursGraphics, closedRing, CONTOUR_STROKE_COLOR, 3.5);
      } else if (contour.cells.length > 0) {
        const segments = contourBoundarySegments(grid, contour.cells);
        if (segments.length > 0) {
          for (const seg of segments) {
            this.contoursGraphics.moveTo(seg.a.x, seg.a.y).lineTo(seg.b.x, seg.b.y);
          }
          this.contoursGraphics.stroke({ color: 0x0f172a, width: 6, alpha: 0.85 });
          for (const seg of segments) {
            this.contoursGraphics.moveTo(seg.a.x, seg.a.y).lineTo(seg.b.x, seg.b.y);
          }
          this.contoursGraphics.stroke({ color: CONTOUR_STROKE_COLOR, width: 3.5, alpha: 1 });
        }
      }

      if (contour.samples && contour.samples.length > 0 && contour.cells.length === 0) {
        const dotColor = elevationFillColor(contour.elevation);
        const edgeSamples = contour.samples.filter((s) => s.sx % 2 === 0 || s.sy % 2 === 0);
        for (const s of edgeSamples) {
          const wp = halfCellToWorldPoint(grid, s);
          this.contoursGraphics.circle(wp.x, wp.y, 4).fill({ color: dotColor, alpha: 0.95 });
        }
        if (showSampleDots && edgeSamples.length > 0) {
          const mid = edgeSamples[Math.floor(edgeSamples.length / 2)]!;
          const wp = halfCellToWorldPoint(grid, mid);
          sampleBadges.push({ pt: mid.side ? this.offsetToward(wp, mid.side, Math.max(8, grid.size * 0.16)) : wp, elev: contour.elevation });
        }
      }
    }

    if (showSampleDots) {
      const subFont = Math.max(9, Math.min(12, Math.round(grid.size * 0.15)));
      for (const { pt, elev } of sampleBadges) {
        const badge = new Text({
          text: elev > 0 ? `+${elev}` : `${elev}`,
          style: { fontSize: subFont, fontWeight: 'bold', fill: CONTOUR_STROKE_COLOR, stroke: { color: 0x0f172a, width: 2.5 } },
        });
        badge.anchor.set(0.5);
        badge.position.set(pt.x, pt.y);
        this.labels.addChild(badge);
      }
    }

    for (const stair of terrainStairList(objects.terrainStairs)) {
      this.drawPolyline(this.contoursGraphics, stair.leftRail, 0x0f172a, 5);
      this.drawPolyline(this.contoursGraphics, stair.leftRail, STAIR_RAIL_COLOR, 2.5);
      this.drawPolyline(this.contoursGraphics, stair.rightRail, 0x0f172a, 5);
      this.drawPolyline(this.contoursGraphics, stair.rightRail, STAIR_RAIL_COLOR, 2.5);
    }
  }

  private fillCell(g: Graphics, grid: GridGeometry, col: number, row: number, color: number, alpha: number): void {
    if (isHexGridType(grid.type)) {
      const pts = this.hexVertices(grid, col, row);
      g.poly(pts).fill({ color, alpha });
      return;
    }
    const x = (grid.offsetX ?? 0) + col * grid.size;
    const y = (grid.offsetY ?? 0) + row * grid.size;
    g.rect(x, y, grid.size, grid.size).fill({ color, alpha });
  }

  private drawCellOutline(g: Graphics, grid: GridGeometry, col: number, row: number, color: number, width: number): void {
    if (isHexGridType(grid.type)) {
      g.poly(this.hexVertices(grid, col, row)).stroke({ color, width, alpha: 0.9 });
      return;
    }
    const x = (grid.offsetX ?? 0) + col * grid.size;
    const y = (grid.offsetY ?? 0) + row * grid.size;
    g.rect(x, y, grid.size, grid.size).stroke({ color, width, alpha: 0.9 });
  }

  private drawDifficultHatch(g: Graphics, grid: GridGeometry, col: number, row: number, color: number): void {
    if (isHexGridType(grid.type)) {
      const layout = createHexLayout(grid.type, grid.size, grid.offsetX ?? 0, grid.offsetY ?? 0);
      const c = axialToPixel(layout, { q: col, r: row });
      const r = grid.size * 0.25;
      g.moveTo(c.x - r, c.y + r).lineTo(c.x + r, c.y - r).stroke({ color, width: 1.5, alpha: 0.65 });
      return;
    }
    const x = (grid.offsetX ?? 0) + col * grid.size;
    const y = (grid.offsetY ?? 0) + row * grid.size;
    const s = grid.size;
    g.moveTo(x + s * 0.15, y + s * 0.85).lineTo(x + s * 0.85, y + s * 0.15);
    g.moveTo(x + s * 0.15, y + s * 0.5).lineTo(x + s * 0.5, y + s * 0.15);
    g.moveTo(x + s * 0.5, y + s * 0.85).lineTo(x + s * 0.85, y + s * 0.5);
    g.stroke({ color, width: 1.5, alpha: 0.65 });
  }

  private addElevationLabel(grid: GridGeometry, col: number, row: number, elev: number): void {
    const labelText = elev > 0 ? `+${elev}` : `${elev}`;
    const fontSize = Math.max(10, Math.min(16, Math.round(grid.size * 0.22)));
    const text = new Text({
      text: labelText,
      style: {
        fontSize,
        fontWeight: 'bold',
        fill: 0xffffff,
        stroke: { color: 0x0f172a, width: 3 },
      },
    });
    if (isHexGridType(grid.type)) {
      const layout = createHexLayout(grid.type, grid.size, grid.offsetX ?? 0, grid.offsetY ?? 0);
      const c = axialToPixel(layout, { q: col, r: row });
      text.anchor.set(0.5);
      text.position.set(c.x, c.y);
    } else {
      const x = (grid.offsetX ?? 0) + (col + 0.5) * grid.size;
      const y = (grid.offsetY ?? 0) + (row + 0.5) * grid.size;
      text.anchor.set(0.5);
      text.position.set(x, y);
    }
    this.labels.addChild(text);
  }

  private hexVertices(grid: GridGeometry, col: number, row: number): Point[] {
    if (!isHexGridType(grid.type)) return [];
    const layout = createHexLayout(grid.type, grid.size, grid.offsetX ?? 0, grid.offsetY ?? 0);
    const center = axialToPixel(layout, { q: col, r: row });
    const radius = hexCircumradius(layout.size);
    const isPointy = layout.orientation === 'pointy';
    const pts: Point[] = [];
    for (let i = 0; i < 6; i++) {
      const angle = (Math.PI / 180) * (60 * i - (isPointy ? 30 : 0));
      pts.push({ x: center.x + radius * Math.cos(angle), y: center.y + radius * Math.sin(angle) });
    }
    return pts;
  }

  private offsetToward(from: Point, toward: Point, dist: number): Point {
    const dx = toward.x - from.x;
    const dy = toward.y - from.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-3) return from;
    return { x: from.x + (dx / len) * dist, y: from.y + (dy / len) * dist };
  }

  private drawOpenContourBand(
    g: Graphics,
    pts: readonly Point[],
    sideSign: 1 | -1,
    bandWidth: number,
    color: number,
    alpha: number,
  ): void {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy);
      if (len < 1e-3) continue;
      const nx = (-dy / len) * sideSign * bandWidth;
      const ny = (dx / len) * sideSign * bandWidth;
      g.poly([a, b, { x: b.x + nx, y: b.y + ny }, { x: a.x + nx, y: a.y + ny }]).fill({ color, alpha });
    }
  }

  private drawPolyline(g: Graphics, pts: readonly Point[], color: number, width: number): void {
    if (pts.length < 2) return;
    g.moveTo(pts[0]!.x, pts[0]!.y);
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i]!.x, pts[i]!.y);
    g.stroke({ color, width, alpha: 0.95 });
  }

  destroy(): void {
    this.unsubscribe();
    destroyTree(this.container);
  }
}
