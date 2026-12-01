import type { EventEmitter } from '../../utils/typedEmitter';
import type { Container } from 'pixi.js';
import type { Viewport } from 'pixi-viewport';
import { chosenLightPreset, emissionOf } from '../../lighting/lightPresetChoice';
import type { LightPresetDefinition } from '../../types/lightPresetTypes';
import type { ViewAtlasStore } from '../../storeFactory';
import { placesFreely } from '../../types/toolSwitches';
import { WallTool, type WallToolMode, type WallToolSubMode } from '../../tools/WallTool';
import type { Point } from '../../types/visionTypes';
import type { WallInput, WallType } from '../../types/wallTypes';
import { DoorPlacement } from '../vision/DoorPlacement';
import { WallInteraction } from '../vision/WallInteraction';
import { WallRenderer } from '../vision/WallRenderer';
import type { Box } from '../../vision/polygonBounds';
import { areaTouches } from '../../annotations/selectArea';
import type { MadeShape } from '../../annotations/madeDrawing';
import { ellipsePoints, rectanglePoints } from '../../annotations/shapeOutlines';
import { DrawGesture, type DrawGestureResult, type DrawPointer, type GestureMode } from '../annotations/drawGesture';
import { simplifyStroke } from './wallEdits';
import { wallEndNear } from './wallEnds';
import { snapWallCorner, wallSnapGrid } from './wallGridSnap';
import { levelObjects } from '../../levels/levelObjects';
import { openShapeOf, type OpenShape, type OpenShapeControls } from '../utils/openShape';
import { newId } from '../../utils/ids';

/** Screen pixels a pressed floor must travel before the press is a marquee: less is a click. */
const MARQUEE_THRESHOLD = 4;

/** Maps the wall tool's drawing mode to the shared `DrawGesture` mode. */
function toGestureMode(mode: WallToolMode): GestureMode {
  if (mode === 'freeform') return 'pen';
  if (mode === 'rectangle' || mode === 'shape') return 'rectangle';
  if (mode === 'ellipse') return 'ellipse';
  return 'line';
}

/** A press on the floor of the select/rooms tool: dragged past a click's reach, a marquee. */
interface Marquee {
  pressAt: Point;
  addTo: boolean;
  /** Set once the press has become a drag. */
  box: Box | null;
}

/**
 * The lighting tool's editor: wall lines and their handles, and the tool's input to them.
 * In `draw` mode, wall drawing uses `DrawGesture` so line/polyline, freehand, rectangle,
 * and ellipse behave identically to the Draw toolset. In `select` (or `rooms`) mode,
 * clicking/dragging selects and moves walls, joints, and lights.
 */
export class WallEditor {
  readonly renderer: WallRenderer;
  readonly walls: WallInteraction;
  readonly doors: DoorPlacement;
  private readonly tool: WallTool;
  private readonly gesture = new DrawGesture();
  private readonly cleanups: Array<() => void> = [];
  /** Alt was held at the last pointer event: what is drawn lands where the pointer is, not on a wall end close by. */
  private free = false;
  /** The last pointer state seen, used when `pointerUp` arrives without coordinates. */
  private lastPointer: { point: Point; alt: boolean; shift: boolean } = { point: { x: 0, y: 0 }, alt: false, shift: false };
  /** The press being decided in select/rooms mode: a marquee while it drags. */
  private marquee: Marquee | null = null;
  private readonly open: OpenShape;
  /** What the buttons of a line under way do: end it where it is, and take its last corner back. */
  private readonly openControls: OpenShapeControls = {
    finish: () => this.applyGesture(this.gesture.finish(), this.free),
    back: () => this.applyGesture(this.gesture.back(), this.free),
  };

  /** `onLightSelection` shows the selected lights on their markers; `lightPresets` are the lights of the map's collection. */
  constructor(
    _viewport: Viewport,
    private readonly store: ViewAtlasStore,
    eventBus: EventEmitter,
    onLightSelection: (lightIds: string[]) => void,
    private readonly lightPresets: () => readonly LightPresetDefinition[],
  ) {
    this.renderer = new WallRenderer(_viewport, store);
    this.walls = new WallInteraction(store, this.renderer, onLightSelection);
    this.doors = new DoorPlacement(store, this.renderer, this.walls);
    const initial = store.getState().lightingTool;
    this.tool = new WallTool(eventBus, {
      mode: initial.drawMode,
      subMode: initial.mode,
      lightPreset: initial.lightPreset,
    });
    this.open = openShapeOf(store);
    this.listen(eventBus);
  }

  /** The layer with the editor's lines and handles. */
  get layer(): Container {
    return this.renderer.getContainer();
  }

  get shown(): boolean {
    return this.layer.visible;
  }

  /** The layer was shown or hidden: it draws only while shown, and edits nothing while hidden. */
  afterVisibilityChange(): void {
    if (this.shown) this.renderer.forceRedraw();
    else this.stop();
  }

  /** A wall's corner lands on a wall's end close by while the tool's Snap is on; Alt turns that around for the press. */
  pointerDown(point: Point, shift: boolean, ctrl: boolean, altHeld: boolean = false): boolean {
    if (!this.shown) return false;
    const alt = this.placesFreely(altHeld);
    this.free = alt;
    this.lastPointer = { point, alt, shift };
    if (this.doors.active) {
      this.doors.confirm();
      return true;
    }
    const settings = this.tool.getSettings();
    if (settings.subMode === 'place-light') {
      const emission = emissionOf(chosenLightPreset(this.lightPresets(), settings.lightPreset));
      this.store.getState().addObject('lights', { x: point.x, y: point.y, emission });
      return true;
    }
    if (settings.subMode === 'draw' && !ctrl) {
      const at = this.drawPointer(point, alt, shift);
      if (this.gesture.active) {
        this.applyGesture(this.gesture.press(at), alt);
        return true;
      }
      this.walls.clearSelection();
      this.applyGesture(this.gesture.begin(toGestureMode(settings.mode), at), alt);
      return true;
    }
    if (this.walls.handlePointerDown(point.x, point.y, ctrl)) {
      this.renderer.preview.clear();
      return true;
    }
    this.marquee = { pressAt: point, addTo: ctrl, box: null };
    return true;
  }

  pointerMove(point: Point, altHeld: boolean = false, shiftHeld: boolean = false): void {
    if (!this.shown) return;
    const alt = this.placesFreely(altHeld);
    this.free = alt;
    this.lastPointer = { point, alt, shift: shiftHeld };
    if (this.doors.active) {
      this.doors.move(point);
      return;
    }
    if (this.walls.isDragging()) {
      this.walls.handlePointerMove(point.x, point.y, alt);
      return;
    }
    if (this.marquee) this.moveMarquee(point);
    if (!this.gesture.active) return;
    this.applyGesture(this.gesture.move(this.drawPointer(point, alt, shiftHeld)), alt);
  }

  /** Ends a drag, a marquee, or a drawing gesture. */
  pointerUp(): void {
    const marquee = this.marquee;
    this.marquee = null;
    this.walls.handlePointerUp();
    if (marquee) this.finishMarquee(marquee);
    if (!this.gesture.active) return;
    const { point, alt, shift } = this.lastPointer;
    const at = this.drawPointer(point, alt, shift);
    this.applyGesture(this.gesture.move(at), alt);
    this.applyGesture(this.gesture.release(at), alt);
  }

  /**
   * The press is lost (a second finger, a touch the system took): a stroke or dragged shape goes
   * and a held joint goes back; a polyline placed click by click waits on with its corners.
   */
  pointerCancel(): void {
    this.walls.cancelDrag();
    if (!this.gesture.active) return;
    this.applyGesture(this.gesture.lose(), this.free);
  }

  /** A double click ends the polyline being drawn. */
  doubleClick(): void {
    if (this.shown && this.gesture.active) this.applyGesture(this.gesture.finish(), this.free);
  }

  cursorAt(point: Point): string {
    if (!this.shown) return 'default';
    if (this.doors.active || this.gesture.active) return 'crosshair';
    const subMode = this.tool.getSettings().subMode;
    if (subMode === 'draw' || subMode === 'place-light') return 'crosshair';
    if (this.renderer.hitTestVertices(point.x, point.y)) return 'grab';
    return this.renderer.hitTestWalls(point.x, point.y) ? 'pointer' : 'crosshair';
  }

  /** A wall, a door or a wall's end lies at the point, or a door is being placed: a press there is the editor's in rooms mode. */
  takesPress(point: Point): boolean {
    return this.shown && (this.doors.active || this.renderer.hitTestVertices(point.x, point.y) !== null || this.renderer.hitTestWalls(point.x, point.y) !== null);
  }

  /** A wall's end is held or a door is being placed: the pointer's moves are the editor's. */
  get busy(): boolean {
    return this.shown && (this.walls.isDragging() || this.doors.active);
  }

  /** The editor takes a press at the point before a light's marker beneath it: on a wall's handle, and anywhere while drawing or placing a door. */
  handleAt(point: Point): boolean {
    return this.shown && (this.doors.active || this.gesture.active || this.tool.getSettings().subMode === 'draw' || this.renderer.hitTestVertices(point.x, point.y) !== null);
  }

  /** Escape: stop placing a door, drop a marquee being drawn, drop the shape being drawn, or clear the wall selection. */
  handleEscape(): boolean {
    if (!this.shown) return false;
    if (this.doors.active) this.doors.cancel();
    else if (this.marquee) {
      this.marquee = null;
      this.renderer.setMarquee(null);
    } else if (this.gesture.active) {
      this.applyGesture(this.gesture.cancel(), false);
    } else if (this.walls.hasSelection()) {
      this.walls.clearSelection();
    } else {
      return false;
    }
    return true;
  }

  handleDelete(): boolean {
    if (!this.shown || !this.walls.hasSelection()) return false;
    this.walls.deleteSelected();
    return true;
  }

  /** Backspace while placing a polyline removes its last placed corner. */
  handleBackspace(): boolean {
    if (!this.shown || !this.gesture.placingLine || this.gesture.corners < 2) return false;
    this.applyGesture(this.gesture.back(), this.free);
    return true;
  }

  /** Enter while placing a polyline finishes it. */
  handleEnter(): boolean {
    if (!this.shown || !this.gesture.placingLine) return false;
    this.applyGesture(this.gesture.finish(), this.free);
    return true;
  }

  /** A chain half drawn on a scene must not follow the map switch. */
  cancelDrawing(): void {
    if (this.gesture.active) this.applyGesture(this.gesture.cancel(), false);
    this.tool.cancelDrawing();
  }

  /** A polyline of walls is being placed click by click: a right-click ends it, as a double click does. */
  get drawingChain(): boolean {
    return this.gesture.placingLine;
  }

  /** Ends the polyline being drawn, keeping what it has. */
  finishChain(): void {
    if (this.gesture.active) this.applyGesture(this.gesture.finish(), this.free);
  }

  private drawPointer(point: Point, free: boolean, constrain: boolean): DrawPointer {
    const zoom = this.renderer.zoom;
    return {
      raw: point,
      placed: this.cornerAt(point, free),
      screen: { x: point.x * zoom, y: point.y * zoom },
      zoom,
      constrain,
    };
  }

  private applyGesture(result: DrawGestureResult, alt: boolean): void {
    if (result.kind === 'none') return;
    if (result.kind === 'live') {
      const shape = this.gesture.shape;
      const end = shape?.mode === 'line' ? shape.points[shape.points.length - 1] : undefined;
      const joined = !alt && end !== undefined && this.wallEndNear(end) !== null;
      this.renderer.preview.showShape(shape, joined);
      this.tellOpen();
      return;
    }
    this.renderer.preview.clear();
    this.tellOpen();
    if (result.kind === 'finish' && result.made) {
      this.commitShape(result.made, alt);
    }
  }

  private commitShape(made: MadeShape, alt: boolean): void {
    const type = this.tool.getSettings().wallType;
    const chainId = newId('chain');
    const walls = this.shapeToWalls(made, type, chainId, alt);
    if (walls.length === 0) return;
    this.store.getState().editWalls([], walls);
  }

  private shapeToWalls(made: MadeShape, type: WallType, chainId: string, alt: boolean): WallInput[] {
    if (made.mode === 'pen') {
      const points = simplifyStroke(made.points, 5);
      if (points.length < 2) return [];
      const last = points[points.length - 1]!;
      const end = !alt ? this.wallEndNear(last, points.slice(0, 1)) : null;
      if (end) points[points.length - 1] = end;
      return segmentsFromPoints(points, type, chainId, false);
    }
    if (made.mode === 'line') {
      return segmentsFromPoints(made.points, type, chainId, made.closed);
    }
    if (made.points.length < 2) return [];
    const [from, to] = [made.points[0]!, made.points[1]!];
    const outline = made.mode === 'rectangle' ? rectanglePoints(from, to) : ellipsePoints(from, to);
    return segmentsFromPoints(outline, type, chainId, false);
  }

  /** The pressed floor follows the pointer; past a click's reach, the press draws a marquee's box. */
  private moveMarquee(point: Point): void {
    const marquee = this.marquee!;
    if (!marquee.box && Math.hypot(point.x - marquee.pressAt.x, point.y - marquee.pressAt.y) < MARQUEE_THRESHOLD / this.renderer.zoom) return;
    marquee.box = {
      minX: Math.min(marquee.pressAt.x, point.x),
      maxX: Math.max(marquee.pressAt.x, point.x),
      minY: Math.min(marquee.pressAt.y, point.y),
      maxY: Math.max(marquee.pressAt.y, point.y),
    };
    this.renderer.setMarquee(marquee.box);
  }

  /** A marquee's release: the walls its box touches take the selection; a click on the floor lets go of a selection there is. */
  private finishMarquee(marquee: Marquee): void {
    this.renderer.setMarquee(null);
    if (!marquee.box) {
      if (!marquee.addTo && this.walls.hasSelection()) this.walls.clearSelection();
      return;
    }
    const walls = levelObjects(this.store.getState()).walls;
    const box = marquee.box;
    const ids = Object.values(walls)
      .filter((wall) => areaTouches(box, box, [[wall.p1, wall.p2]]))
      .map((wall) => wall.id);
    this.walls.setSelected(ids, marquee.addTo);
    const lightIds = Object.entries(levelObjects(this.store.getState()).lights)
      .filter(([, light]) => light.x >= box.minX && light.x <= box.maxX && light.y >= box.minY && light.y <= box.maxY)
      .map(([lightId]) => lightId);
    if (lightIds.length > 0) this.walls.selectLights(lightIds, marquee.addTo);
  }

  /** Ends a drag, a door placement, a marquee and the shape being drawn. */
  private stop(): void {
    this.marquee = null;
    this.renderer.setMarquee(null);
    this.walls.handlePointerUp();
    this.doors.cancel();
    if (this.gesture.active) this.applyGesture(this.gesture.cancel(), false);
    this.renderer.preview.clear();
  }

  /** Whether a press lands where it is: the tool's Snap switch is off, or Alt turns it around. */
  private placesFreely(altHeld: boolean): boolean {
    return placesFreely(this.store.getState(), 'lightingSnap', altHeld);
  }

  private wallEndNear(point: Point, also: readonly Point[] = []): Point | null {
    return wallEndNear(point, levelObjects(this.store.getState()).walls, this.renderer.zoom, { also });
  }

  /** The map's grid while wall corners snap to it, else null: a gridless map or one with snapping off. */
  private get snapGrid(): ReturnType<typeof wallSnapGrid> {
    return wallSnapGrid(this.store.getState().grid);
  }

  /** Where a corner lands: freely where `free`, else on the wall end close by, else on the grid. */
  private cornerAt(point: Point, free: boolean): Point {
    return free ? point : this.wallEndNear(point) ?? snapWallCorner(this.snapGrid, point);
  }

  private listen(eventBus: EventEmitter): void {
    const on = <Args extends unknown[]>(event: string, handler: (...args: Args) => void): void => {
      eventBus.on(event, handler);
      this.cleanups.push(() => eventBus.off(event, handler));
    };
    on('wall-submode-changed', (subMode: WallToolSubMode) => {
      if (this.gesture.active) this.applyGesture(this.gesture.cancel(), false);
      this.tool.setSubMode(subMode);
    });
    on('wall-type-changed', (type: WallType) => this.tool.setWallType(type));
    on('wall-mode-changed', (mode: WallToolMode) => {
      if (this.gesture.active) this.applyGesture(this.gesture.cancel(), false);
      this.tool.setMode(mode);
    });
    on('lighting-preset-changed', (preset: string) => this.tool.setLightPreset(preset));
  }

  /** A polyline that waits for its next corner is known to the buttons that end it and take a corner back. */
  private tellOpen(): void {
    if (this.gesture.placingLine) this.open.show(this, this.openControls, { canFinish: true, canGoBack: this.gesture.corners > 1 });
    else this.open.end(this);
  }

  destroy(): void {
    this.open.end(this);
    if (this.gesture.active) this.gesture.cancel();
    for (const cleanup of this.cleanups) cleanup();
    this.renderer.destroy();
    this.walls.destroy();
  }
}

function segmentsFromPoints(points: readonly Point[], type: WallType, chainId: string, closed: boolean): WallInput[] {
  const walls: WallInput[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const p1 = points[i]!;
    const p2 = points[i + 1]!;
    if (p1.x === p2.x && p1.y === p2.y) continue;
    walls.push({ type, p1, p2, chainId, closed: true });
  }
  if (closed && points.length >= 3) {
    const p1 = points[points.length - 1]!;
    const p2 = points[0]!;
    if (p1.x !== p2.x || p1.y !== p2.y) walls.push({ type, p1, p2, chainId, closed: true });
  }
  return walls;
}
