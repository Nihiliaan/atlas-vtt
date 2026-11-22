import type { EventEmitter } from '../../utils/typedEmitter';
import type { Container } from 'pixi.js';
import type { Viewport } from 'pixi-viewport';
import { chosenLightPreset, emissionOf } from '../../lighting/lightPresetChoice';
import type { LightPresetDefinition } from '../../types/lightPresetTypes';
import type { ViewAtlasStore } from '../../storeFactory';
import { runHistoryTransaction } from '../../stores/history';
import { placesFreely } from '../../types/toolSwitches';
import { WallTool, type WallToolMode, type WallToolSubMode } from '../../tools/WallTool';
import type { Point } from '../../types/visionTypes';
import type { WallType } from '../../types/wallTypes';
import { DoorPlacement } from '../vision/DoorPlacement';
import { WallInteraction } from '../vision/WallInteraction';
import { WallRenderer } from '../vision/WallRenderer';
import type { Box } from '../../vision/polygonBounds';
import { areaTouches } from '../../annotations/selectArea';
import { WallDrawingSession } from './WallDrawingSession';
import { splitWall } from './wallEdits';
import { chainEndingAt, wallEndNear, wallEndReach } from './wallEnds';
import { snapWallCorner, wallSnapGrid } from './wallGridSnap';
import { fingerReaches } from '../utils/pointerReach';
import { levelObjects } from '../../levels/levelObjects';
import { openShapeOf, type OpenShape, type OpenShapeControls } from '../utils/openShape';

interface SegmentEvent { p1: Point; p2: Point; type: WallType; chainId: string }

/** Screen pixels a pressed floor must travel before the press is a marquee: less is a click. */
const MARQUEE_THRESHOLD = 4;

/** A press on the floor of a point-to-point tool: dragged past a click's reach, a marquee; released in place, a chain starts there. */
interface Marquee {
  pressAt: Point;
  addTo: boolean;
  shift: boolean;
  free: boolean;
  /** Set once the press has become a drag. */
  box: Box | null;
}

/**
 * The lighting tool's editor: wall lines and their handles, and the tool's input to them. Lights
 * have their own markers, which take the pointer before the editor does (`LightInteraction`);
 * the editor only keeps which of them are selected. It takes input only while its layer shows
 * (`shown`); whoever owns the layer's visibility calls `afterVisibilityChange`, which ends
 * whatever was under way once it is hidden, so nothing is drawn or dragged where no one sees it.
 */
export class WallEditor {
  readonly renderer: WallRenderer;
  readonly walls: WallInteraction;
  readonly doors: DoorPlacement;
  private readonly tool: WallTool;
  private readonly drawing: WallDrawingSession;
  private readonly cleanups: Array<() => void> = [];
  /** Alt was held at the last pointer move: what is drawn lands where the pointer is, not on a wall end close by. */
  private free = false;
  /** The press being decided: a marquee while it drags, a chain start where it is released. */
  private marquee: Marquee | null = null;
  /** Where the last corner's press came from, raw: the very spot clicked again ends the chain. */
  private lastCornerRaw: Point | null = null;
  /** The press that is down began the chain under way: lost, it takes the chain's first corner with it. */
  private pressBeganChain = false;
  /**
   * The chain under way goes on because a finger placed its corners, with no Shift held: a finger has no Escape to
   * drop it by either, so what ends it without a word (another mode, another tool) keeps its walls, as it keeps a
   * mouse's wall of two clicks.
   */
  private fingerChain = false;
  private readonly open: OpenShape;
  /** What the buttons of a chain under way do: end it where it is, and take its last corner back. */
  private readonly openControls: OpenShapeControls = {
    finish: () => this.tool.finishChain(),
    back: () => this.tool.removeLastVertex(),
  };

  /** `onLightSelection` shows the selected lights on their markers; `lightPresets` are the lights of the map's collection. */
  constructor(
    viewport: Viewport,
    private readonly store: ViewAtlasStore,
    eventBus: EventEmitter,
    onLightSelection: (lightIds: string[]) => void,
    private readonly lightPresets: () => readonly LightPresetDefinition[],
  ) {
    this.renderer = new WallRenderer(viewport, store);
    this.walls = new WallInteraction(store, this.renderer, onLightSelection);
    this.doors = new DoorPlacement(store, this.renderer, this.walls);
    this.tool = new WallTool(eventBus);
    this.drawing = new WallDrawingSession(store);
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
    if (this.doors.active) {
      this.doors.confirm();
      return true;
    }
    const settings = this.tool.getSettings();
    // A chain under way takes every press, also on a wall or its end: that is where it joins them.
    if (this.drawingChain && !ctrl) {
      this.placeCorner(point, shift, alt);
      return true;
    }
    if (shift && !ctrl && this.drawsChains) {
      // Shift on a vertex continues from it; Shift on a wall line splits the wall there
      const endpoint = this.vertexAt(point);
      if (endpoint) {
        this.startChainAt(endpoint);
        return true;
      }
      const wallId = this.renderer.hitTestWalls(point.x, point.y);
      if (wallId) {
        this.split(wallId, point);
        return true;
      }
    }
    // Without Shift (or with Ctrl to multi-select), existing walls take the click
    if ((!shift || ctrl) && this.walls.handlePointerDown(point.x, point.y, ctrl)) {
      this.renderer.preview.clear();
      return true;
    }
    if (settings.subMode === 'place-light') {
      const emission = emissionOf(chosenLightPreset(this.lightPresets(), settings.lightPreset));
      this.store.getState().addLight({ x: point.x, y: point.y, emission });
      return true;
    }
    if (settings.mode === 'point-to-point' || settings.subMode === 'select') {
      // A press away from walls places its corner at once (a finger has no release to wait for),
      // and may still become a marquee: dragged past a click's reach it takes the walls it
      // touches, and the corner it placed goes back. In the Select mode it selects alone.
      this.marquee = { pressAt: point, addTo: ctrl, shift, free: alt, box: null };
      if (settings.mode === 'point-to-point') {
        // The chain's first corner lands on the grid like every later one (`placeCorner`).
        const at = this.cornerAt(point, alt);
        this.tool.addVertex(at.x, at.y, shift);
        this.pressBeganChain = true;
        this.lastCornerRaw = point;
      }
      return true;
    }
    const start = this.vertexAt(point) ?? point;
    // A stroke on the floor lets go of the selection it starts beside, as a plain press there always did.
    if (!ctrl && !shift) this.walls.clearSelection();
    this.tool.startFreeform(start.x, start.y);
    this.renderer.preview.startStroke(start.x, start.y);
    return true;
  }

  pointerMove(point: Point, altHeld: boolean = false): void {
    if (!this.shown) return;
    const alt = this.placesFreely(altHeld);
    this.free = alt;
    if (this.doors.active) {
      this.doors.move(point);
      return;
    }
    if (this.walls.isDragging()) {
      this.walls.handlePointerMove(point.x, point.y, alt);
      return;
    }
    if (this.marquee) this.moveMarquee(point);
    if (!this.tool.isCurrentlyDrawing()) return;
    if (this.tool.getSettings().mode === 'point-to-point') {
      const end = alt ? null : this.wallEndNear(point);
      // The preview shows where the corner will land: on the wall end close by, else on the grid.
      const at = end ?? snapWallCorner(this.snapGrid, point, alt);
      this.renderer.preview.moveCursor(at.x, at.y, end !== null);
    } else {
      this.tool.addFreeformPoint(point.x, point.y);
      this.renderer.preview.addStrokePoint(point.x, point.y);
    }
  }

  /** A wall end clicked in place starts a chain there, joined to it; pressed and dragged, it moved. */
  pointerUp(): void {
    const marquee = this.marquee;
    this.marquee = null;
    const clicked = this.walls.handlePointerUp();
    if (marquee) this.finishMarquee(marquee);
    else if (clicked && this.drawsChains && !this.tool.isCurrentlyDrawing()) {
      this.walls.clearSelection();
      this.startChainAt(clicked);
    }
    this.pressBeganChain = false;
    this.finishStroke();
  }

  /**
   * The press is lost (a second finger, a touch the system took): a stroke drawn freehand goes and a held joint goes
   * back. A chain placed corner by corner stays, but for one this very press began: its first corner goes with it.
   */
  pointerCancel(): void {
    this.walls.cancelDrag();
    const began = this.pressBeganChain;
    this.pressBeganChain = false;
    this.lastCornerRaw = null;
    if (!this.tool.isCurrentlyDrawing()) return;
    if (this.tool.getSettings().mode !== 'freeform') {
      if (began && this.tool.getCurrentChain().length === 1) this.tool.cancelDrawing();
      return;
    }
    this.tool.cancelDrawing();
    this.renderer.preview.clearStroke();
  }

  /** A double click ends the chain being drawn. */
  doubleClick(): void {
    if (this.shown) this.tool.finishChain();
  }

  cursorAt(point: Point): string {
    if (!this.shown) return 'default';
    if (this.doors.active || this.drawingChain) return 'crosshair';
    if (this.renderer.hitTestVertices(point.x, point.y)) return 'grab';
    return this.renderer.hitTestWalls(point.x, point.y) ? 'pointer' : 'crosshair';
  }

  /** A wall, a door or a wall's end lies at the point, or a door is being placed: a press there is the editor's in any mode of the tool. */
  takesPress(point: Point): boolean {
    return this.shown && (this.doors.active || this.renderer.hitTestVertices(point.x, point.y) !== null || this.renderer.hitTestWalls(point.x, point.y) !== null);
  }

  /** A wall's end is held or a door is being placed: the pointer's moves are the editor's. */
  get busy(): boolean {
    return this.shown && (this.walls.isDragging() || this.doors.active);
  }

  /** The editor takes a press at the point before a light's marker beneath it: on a wall's handle, and anywhere while a chain is drawn or a door placed. */
  handleAt(point: Point): boolean {
    return this.shown && (this.doors.active || this.drawingChain || this.renderer.hitTestVertices(point.x, point.y) !== null);
  }

  /** Escape: stop placing a door, drop a marquee being drawn, drop the chain being drawn, or clear the wall selection. */
  handleEscape(): boolean {
    if (!this.shown) return false;
    if (this.doors.active) this.doors.cancel();
    else if (this.marquee) {
      this.marquee = null;
      this.renderer.setMarquee(null);
    }
    else if (this.tool.isCurrentlyDrawing()) this.tool.cancelDrawing();
    else if (this.walls.hasSelection()) this.walls.clearSelection();
    else return false;
    return true;
  }

  handleDelete(): boolean {
    if (!this.shown) return false;
    this.walls.deleteSelected();
    return true;
  }

  /** A chain half drawn on a scene must not follow the map switch. */
  cancelDrawing(): void {
    this.tool.cancelDrawing();
  }

  /** The tool draws walls corner by corner. */
  private get drawsChains(): boolean {
    const { mode, subMode } = this.tool.getSettings();
    return mode === 'point-to-point' && subMode === 'draw';
  }

  /** A chain of walls is being drawn corner by corner: a right-click ends it, as a double click does. */
  get drawingChain(): boolean {
    return this.drawsChains && this.tool.isCurrentlyDrawing();
  }

  /** Ends the chain being drawn, keeping what it has. */
  finishChain(): void {
    this.tool.finishChain();
  }

  /**
   * The chain's next corner, on the wall end close by unless `free`. A click on its last corner ends the chain, and one
   * that closes the chain on its first ends it. A finger's tap on the last corner ends the chain too: the second tap of a
   * double tap, which a touch screen need not report as the double click that ends a chain for a mouse. Under a finger
   * the chain goes on from corner to corner as it does with Shift, which a finger cannot hold.
   */

  private placeCorner(point: Point, shift: boolean, free: boolean): void {
    const at = this.cornerAt(point, free);
    const chain = this.tool.getCurrentChain();
    const same = (other: Point | undefined): boolean => !!other && other.x === at.x && other.y === at.y;
    const last = chain[chain.length - 1];
    if (fingerReaches() && last && Math.hypot(point.x - last.x, point.y - last.y) <= wallEndReach(this.renderer.zoom)) {
      this.tool.finishChain();
      return;
    }
    // The very spot clicked again ends the chain with what it has, as a right-click does; a click
    // near the last corner that its wall end pulls in adds nothing, and the chain goes on.
    const raw = this.lastCornerRaw;
    if (last && raw && point.x === raw.x && point.y === raw.y) {
      this.finishChain();
      this.lastCornerRaw = null;
      return;
    }
    if (same(last)) return;
    if (!shift && fingerReaches()) this.fingerChain = true;
    this.lastCornerRaw = point;
    this.tool.addVertex(at.x, at.y, (shift || fingerReaches()) && !same(chain[0]));
  }

  /** Starts a chain at a wall end; it continues the chain of the one wall ending there. */
  private startChainAt(point: Point): void {
    this.tool.continueFromEndpoint(point.x, point.y, chainEndingAt(point, levelObjects(this.store.getState()).walls));
  }

  /** The corner a press that becomes a marquee placed going down goes back: the drag selects, it draws nothing. */
  private takeBackPlacedCorner(): void {
    if (!this.pressBeganChain) return;
    this.pressBeganChain = false;
    if (this.tool.getCurrentChain().length === 1) this.tool.cancelDrawing();
    else this.tool.removeLastVertex();
  }

  /** The pressed floor follows the pointer; past a click's reach, the press draws a marquee's box. */
  private moveMarquee(point: Point): void {
    const marquee = this.marquee!;
    if (!marquee.box && Math.hypot(point.x - marquee.pressAt.x, point.y - marquee.pressAt.y) < MARQUEE_THRESHOLD / this.renderer.zoom) return;
    if (!marquee.box) this.takeBackPlacedCorner();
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
      // Ctrl's press adds to a marquee and clears nothing: a click of it on the floor does neither.
      if (marquee.addTo) return;
      if (this.walls.hasSelection()) {
        // The click lets go of the walls held, and takes back the corner it placed going down.
        this.walls.clearSelection();
        this.takeBackPlacedCorner();
        return;
      }
      // The walls mode's corner was placed when the press went down; a Select mode's floor press
      // selects nothing. A click on a wall end goes on from it instead (`pointerUp`).
      return;
    }
    const walls = levelObjects(this.store.getState()).walls;
    const box = marquee.box;
    const ids = Object.values(walls)
      .filter((wall) => areaTouches(box, box, [[wall.p1, wall.p2]]))
      .map((wall) => wall.id);
    this.walls.setSelected(ids, marquee.addTo);
    // The lights the box holds join the take: their markers show the selection, and a drag of one moves it.
    const lightIds = Object.entries(levelObjects(this.store.getState()).lights)
      .filter(([, light]) => light.x >= box.minX && light.x <= box.maxX && light.y >= box.minY && light.y <= box.maxY)
      .map(([lightId]) => lightId);
    // A plain box replaces both takes (the walls' clearing the lights' own); Ctrl's adds to them.
    if (lightIds.length > 0) this.walls.selectLights(lightIds, marquee.addTo);
  }

  /** Ends the stroke being drawn, on a wall end close to where it stopped (or its own start) unless Alt was held. */
  private finishStroke(): void {
    if (!this.tool.isCurrentlyDrawing() || this.tool.getSettings().mode !== 'freeform') return;
    const stroke = this.tool.getCurrentChain();
    const last = stroke[stroke.length - 1];
    const end = last && !this.free ? this.wallEndNear(last, stroke.slice(0, 1)) : null;
    if (end) this.tool.addFreeformPoint(end.x, end.y);
    // A stroke's segments arrive together; one session makes them one undo step
    this.drawing.start();
    this.tool.finishFreeform();
    this.drawing.finish();
    this.renderer.preview.clearStroke();
  }

  /** Ends a drag, a door placement, a marquee and the chain or stroke being drawn. */
  private stop(): void {
    this.marquee = null;
    this.lastCornerRaw = null;
    this.renderer.setMarquee(null);
    this.walls.handlePointerUp();
    this.doors.cancel();
    if (this.store.getState().activeTool === 'wall') {
      // Only hidden (session view, the peek key): what was drawn so far is kept, as its one undo step.
      this.finishStroke();
      this.tool.finishChain();
    } else {
      this.leaveChain();
      this.tool.cancelDrawing();
    }
    this.renderer.preview.clear();
    this.renderer.preview.clearStroke();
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

  /** Where a chain's corner lands: freely where `free`, else on the wall end close by, else on the grid. */
  private cornerAt(point: Point, free: boolean): Point {
    return free ? point : this.wallEndNear(point) ?? snapWallCorner(this.snapGrid, point);
  }

  private vertexAt(point: Point): Point | null {
    const hit = this.renderer.hitTestVertices(point.x, point.y);
    return hit ? levelObjects(this.store.getState()).walls[hit.wallId]?.[hit.vertex] ?? null : null;
  }

  private split(wallId: string, at: Point): void {
    const state = this.store.getState();
    const wall = levelObjects(state).walls[wallId];
    const halves = wall ? splitWall(wall, at) : null;
    if (!halves) return;
    runHistoryTransaction(this.store, () => {
      state.deleteWall(wallId);
      for (const half of halves) state.addWall(half);
    });
  }

  private listen(eventBus: EventEmitter): void {
    const on = <Args extends unknown[]>(event: string, handler: (...args: Args) => void): void => {
      eventBus.on(event, handler);
      this.cleanups.push(() => eventBus.off(event, handler));
    };
    on('wall-submode-changed', (subMode: WallToolSubMode) => {
      this.leaveChain();
      this.tool.setSubMode(subMode);
    });
    on('wall-type-changed', (type: WallType) => this.tool.setWallType(type));
    on('wall-mode-changed', (mode: WallToolMode) => {
      this.leaveChain();
      this.tool.setMode(mode);
    });
    on('lighting-preset-changed', (preset: string) => this.tool.setLightPreset(preset));
    on('wall-chain-start', (point: Point) => {
      this.fingerChain = false;
      this.drawing.start();
      this.renderer.preview.setAnchor(point);
      this.tellOpen();
    });
    on('wall-segment-created', ({ p1, p2, type, chainId }: SegmentEvent) => {
      this.drawing.add({ type, p1, p2, chainId, closed: true });
      if (this.tool.isCurrentlyDrawing()) this.renderer.preview.setAnchor(p2);
      this.tellOpen();
    });
    on('wall-segment-removed', (anchor: Point) => {
      this.drawing.removeLast();
      this.renderer.preview.setAnchor(anchor);
      this.tellOpen();
    });
    on('wall-chain-finish', () => {
      this.drawing.finish();
      this.renderer.preview.clear();
      this.tellOpen();
    });
    on('wall-drawing-cancelled', () => {
      this.drawing.cancel();
      this.renderer.preview.clear();
      this.renderer.preview.clearStroke();
      this.tellOpen();
    });
  }

  /** The tool or its mode is left with a chain under way: a finger's chain ends there and keeps its walls; a keyboard's is dropped by what follows. */
  private leaveChain(): void {
    if (this.fingerChain && this.drawingChain) this.tool.finishChain();
  }

  /** A chain that waits for its next corner is known to the buttons that end it and take a corner back. */
  private tellOpen(): void {
    if (this.drawingChain) this.open.show(this, this.openControls, { canFinish: true, canGoBack: this.tool.getCurrentChain().length > 1 });
    else this.open.end(this);
  }

  destroy(): void {
    this.open.end(this);
    this.drawing.finish();
    for (const cleanup of this.cleanups) cleanup();
    this.renderer.destroy();
    this.walls.destroy();
  }
}
