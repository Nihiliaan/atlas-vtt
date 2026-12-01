import type { StoreApi } from 'zustand';
import type { ViewAtlasState } from '../../storeFactory';
import { abandonHistoryTransaction, beginHistoryTransaction, endHistoryTransaction, runHistoryTransaction } from '../../stores/history';
import type { WallRenderer } from './WallRenderer';
import type { Point } from '../../types/visionTypes';
import type { WallSegment, WallType } from '../../types/wallTypes';
import { connectedChain, endsAt, wallEndNear, type WallEnd } from '../lighting/wallEnds';
import { withoutIdentity, type WallEdit } from '../lighting/wallJoints';
import { snapWallCorner, wallSnapGrid } from '../lighting/wallGridSnap';
import { wallDragSnap, type WallDragSnap } from '../lighting/wallDragSnap';
import { copyWalls, readWallClipboard } from '../lighting/wallClipboard';
import { levelObjects } from '../../levels/levelObjects';
import { dragThreshold } from '../utils/pointerReach';

/** Screen pixels a pressed wall end must travel before it follows the pointer: less is a click. */
const DRAG_THRESHOLD = 3;

/** A joint held by the pointer: every wall end there moves as one. */
interface JointDrag {
  joint: Point;
  pressedAt: Point;
  ends: WallEnd[];
  /** The other ends of the joint's walls, which stay where they are. */
  farEnds: Point[];
  /** The joint has followed the pointer; its history transaction is open. */
  moved: boolean;
  /** Pressed without adding to the selection, so a release in place is a click on the joint. */
  plain: boolean;
}

/** Walls held by the pointer by a press on one of their lines: they translate as one. */
interface LineDrag {
  /** The wall the press took hold of: a door's release in place opens or closes it. */
  wallId: string;
  pressedAt: Point;
  /** The walls that move, and the places they were pressed at. */
  origins: Map<string, { p1: Point; p2: Point }>;
  /** How the walls follow the pointer, decided once the drag sets out; null while it has not. */
  snap: WallDragSnap | null;
  /** The walls have followed the pointer; their history transaction is open. */
  moved: boolean;
  /** Pressed without adding to the selection, so a release in place is a click on the wall's line. */
  plain: boolean;
}

/**
 * Handles wall interaction: multi-selection, dragging a joint or a wall's line or a whole
 * selection, door toggling, bulk type changes and deletion. Lights join the selection through
 * `selectLight` (their markers take the pointer themselves, see `LightInteraction`).
 *
 * Multi-select: Ctrl/Cmd+click toggles a wall chain in/out of the selection.
 * Plain click replaces the selection with the clicked chain.
 */
export class WallInteraction {
  private store: StoreApi<ViewAtlasState>;
  private wallRenderer: WallRenderer;
  private drag: JointDrag | null = null;
  private lineDrag: LineDrag | null = null;
  private selectedWallIds: Set<string> = new Set();
  private selectedLightIds: Set<string> = new Set();

  /** `onLightSelection` shows which lights are selected, on their markers. */
  constructor(store: StoreApi<ViewAtlasState>, wallRenderer: WallRenderer, private readonly onLightSelection: (lightIds: string[]) => void = () => undefined) {
    this.store = store;
    this.wallRenderer = wallRenderer;
  }

  /** Handle pointer down. Returns true if something was hit. */
  handlePointerDown(worldX: number, worldY: number, addToSelection: boolean = false): boolean {
    // 1. Check vertex handles first (for dragging)
    const vertexHit = this.wallRenderer.hitTestVertices(worldX, worldY);
    if (vertexHit) {
      this.selectWallChain(vertexHit.wallId, addToSelection);
      this.holdJoint(vertexHit.wallId, vertexHit.vertex, { x: worldX, y: worldY }, !addToSelection);
      return true;
    }

    // 2. Check walls
    const wallId = this.wallRenderer.hitTestWalls(worldX, worldY);
    if (wallId) {
      // A press on a wall not held yet takes its chain; one on a held wall keeps the whole selection, which then moves as one.
      if (addToSelection) this.selectWallChain(wallId, true);
      else if (!this.selectedWallIds.has(wallId)) this.selectWallChain(wallId, false);
      // The press takes hold of the wall's line — its selection moves as one; a door released in place opens or closes.
      this.holdWalls(wallId, { x: worldX, y: worldY }, !addToSelection);
      return true;
    }

    // Clicked on nothing: the press clears nothing here — whoever releases it in place decides,
    // for a plain click on the floor lets go of a selection there is, or starts a wall where there is none.
    return false;
  }

  /** A held joint follows the pointer once it has left the click's reach, landing on a wall end close by, else on the grid's crossing, unless `free` (Alt). */
  handlePointerMove(worldX: number, worldY: number, free: boolean = false): void {
    const drag = this.drag;
    if (drag) {
      const zoom = this.wallRenderer.zoom;
      if (!drag.moved && Math.hypot(worldX - drag.pressedAt.x, worldY - drag.pressedAt.y) < dragThreshold(DRAG_THRESHOLD) / zoom) return;
      if (!drag.moved) {
        // Live drag writes hit the store on every move; the transaction folds them into one undo step.
        drag.moved = true;
        beginHistoryTransaction(this.store);
      }
      const state = this.store.getState();
      const point = { x: worldX, y: worldY };
      let to = point;
      if (!free) {
        const snapped = wallEndNear(point, levelObjects(state).walls, zoom, { skip: new Set(drag.ends.map((end) => end.wallId)), avoid: drag.farEnds })
          ?? snapWallCorner(wallSnapGrid(state.grid), point);
        // Nor does the grid put the end on the far end of a wall that moves with it, which would shrink that wall to a point.
        to = drag.farEnds.some((far) => far.x === snapped.x && far.y === snapped.y) ? point : snapped;
      }
      for (const end of drag.ends) state.patchObject('walls', end.wallId, { [end.end]: to });
      return;
    }
    const line = this.lineDrag;
    if (!line) return;
    const zoom = this.wallRenderer.zoom;
    if (!line.moved && Math.hypot(worldX - line.pressedAt.x, worldY - line.pressedAt.y) < DRAG_THRESHOLD / zoom) return;
    if (line.origins.size === 0) return;
    if (!line.moved) {
      line.moved = true;
      beginHistoryTransaction(this.store);
      // Decided once, from where the walls are: the majority class of their ends rides the grid's crossings, or the drag runs free.
      line.snap = free ? null : wallDragSnap([...line.origins.values()].flatMap(({ p1, p2 }) => [p1, p2]), wallSnapGrid(this.store.getState().grid));
    }
    const pointer = { x: worldX, y: worldY };
    const shift = line.snap ? line.snap.delta(line.pressedAt, pointer) : { x: pointer.x - line.pressedAt.x, y: pointer.y - line.pressedAt.y };
    const state = this.store.getState();
    for (const [id, origin] of line.origins) {
      state.patchObject('walls', id, { p1: { x: origin.p1.x + shift.x, y: origin.p1.y + shift.y }, p2: { x: origin.p2.x + shift.x, y: origin.p2.y + shift.y } });
    }
  }

  /** Ends a drag. Returns the joint when it was clicked, pressed and released in place without adding to the selection. */
  handlePointerUp(): Point | null {
    const drag = this.drag;
    this.endDrag();
    const line = this.lineDrag;
    this.endLineDrag();
    if (line && !line.moved && line.plain) {
      // A wall's line pressed and released in place is a click on it: a door opens or closes.
      const wall = levelObjects(this.store.getState()).walls[line.wallId];
      if (wall && (wall.type === 'door' || wall.type === 'secret-door')) this.store.getState().toggleDoor(line.wallId);
    }
    return drag && !drag.moved && drag.plain ? drag.joint : null;
  }

  /** The press that holds a joint is lost: the joint goes back where it was taken from, and no undo step is left. */
  cancelDrag(): void {
    const drag = this.drag;
    this.drag = null;
    if (!drag?.moved) return;
    const state = this.store.getState();
    for (const end of drag.ends) state.patchObject('walls', end.wallId, { [end.end]: drag.joint });
    abandonHistoryTransaction(this.store);
  }

  private endDrag(): void {
    const drag = this.drag;
    this.drag = null;
    if (drag?.moved) endHistoryTransaction(this.store);
  }

  private endLineDrag(): void {
    const line = this.lineDrag;
    this.lineDrag = null;
    if (line?.moved) endHistoryTransaction(this.store);
  }

  // ─── Bulk Operations ─────────────────────────────────────────────────

  /** Delete all selected walls and lights. */
  deleteSelected(): void {
    runHistoryTransaction(this.store, () => this.deleteSelection());
  }

  private deleteSelection(): void {
    this.keepShownSelection();
    const walls = levelObjects(this.store.getState()).walls;
    const deletableWalls = Array.from(this.selectedWallIds).filter((id) => !walls[id]?.autoTerrain);
    this.store.getState().removeObjects([...deletableWalls, ...this.selectedLightIds]);
    if (this.selectedWallIds.size > 0) {
      this.selectedWallIds.clear();
      this.wallRenderer.setSelectedWalls([]);
    }
    if (this.selectedLightIds.size > 0) {
      this.selectedLightIds.clear();
      this.onLightSelection([]);
    }
  }

  /** Applies an edit of whole walls as one undo step, and clears the selection. */
  apply(edit: WallEdit): void {
    this.store.getState().editWalls(edit.remove, edit.add);
    this.clearSelection();
  }

  /** Puts the selected walls in the clipboard, unchanged; nothing is created. False where nothing is selected. */
  copySelected(): boolean {
    this.keepShownSelection();
    const walls = levelObjects(this.store.getState()).walls;
    const copies = Array.from(this.selectedWallIds)
      .map((id) => walls[id])
      .filter((wall): wall is WallSegment => wall !== undefined)
      .map((wall) => withoutIdentity(wall));
    return copyWalls(copies);
  }

  /**
   * Creates the clipboard's walls as one undo step, their bounding box centred on `at` — which a
   * square grid snaps to a crossing first — and selects the copies. Returns their ids, empty where
   * the clipboard is empty.
   */
  pasteWalls(at: Point): string[] {
    const clip = readWallClipboard();
    if (!clip) return [];
    const target = snapWallCorner(wallSnapGrid(this.store.getState().grid), at);
    const shift = { x: target.x - clip.center.x, y: target.y - clip.center.y };
    const copies = clip.walls.map((wall) => ({ ...wall, p1: { x: wall.p1.x + shift.x, y: wall.p1.y + shift.y }, p2: { x: wall.p2.x + shift.x, y: wall.p2.y + shift.y } }));
    const ids = runHistoryTransaction(this.store, () => this.store.getState().editWalls([], copies));
    this.selectedWallIds = new Set(ids);
    this.syncRendererSelection();
    return ids;
  }

  /** Change the type of all selected walls. */
  changeSelectedWallType(type: WallType): void {
    this.keepShownSelection();
    const state = this.store.getState();
    runHistoryTransaction(this.store, () => this.selectedWallIds.forEach((id) => {
      const updates: Record<string, unknown> = { type };
      if (type === 'door' || type === 'secret-door') {
        const wall = levelObjects(state).walls[id];
        if (wall && wall.closed === undefined) {
          updates.closed = true;
        }
      }
      state.patchObject('walls', id, updates);
    }));
    this.wallRenderer.forceRedraw();
  }

  /** Changes all selected walls alike, as one undo step: the side they let light through, what they block, whether they are limited. */
  updateSelected(changes: Partial<Pick<WallSegment, 'direction' | 'blocks' | 'limited' | 'blocksMovement' | 'bottomElevation' | 'topElevation'>>): void {
    this.keepShownSelection();
    const state = this.store.getState();
    runHistoryTransaction(this.store, () => this.selectedWallIds.forEach((id) => state.patchObject('walls', id, changes)));
    this.wallRenderer.forceRedraw();
  }

  // ─── Getters ──────────────────────────────────────────────────────

  getSelectedWallIds(): string[] {
    this.keepShownSelection();
    return Array.from(this.selectedWallIds);
  }

  getSelectedLightIds(): string[] {
    this.keepShownSelection();
    return Array.from(this.selectedLightIds);
  }

  hasSelection(): boolean {
    this.keepShownSelection();
    return this.selectedWallIds.size > 0 || this.selectedLightIds.size > 0;
  }

  /** A joint is held by the pointer, moved or not yet; so are the walls a press on a line took hold of. */
  isDragging(): boolean {
    return this.drag !== null || this.lineDrag !== null;
  }

  // ─── Selection Logic ─────────────────────────────────────────────────

  /**
   * Select a wall chain: the walls drawn with this one that still reach it end to end (`connectedChain`).
   * With addToSelection, toggles the chain in/out.
   * Without it, replaces the selection.
   */
  selectWallChain(wallId: string, addToSelection: boolean): void {
    const chainIds = connectedChain(wallId, levelObjects(this.store.getState()).walls);
    if (chainIds.length === 0) return;

    if (addToSelection) {
      // Toggle: if the chain is already fully selected, deselect it; otherwise add it
      const allSelected = chainIds.every(id => this.selectedWallIds.has(id));
      if (allSelected) {
        for (const id of chainIds) this.selectedWallIds.delete(id);
      } else {
        for (const id of chainIds) this.selectedWallIds.add(id);
      }
    } else {
      // Replace selection with this chain
      this.selectedWallIds = new Set(chainIds);
      this.selectedLightIds.clear();
    }

    this.syncRendererSelection();
  }

  /** Selects one wall alone, not its chain: the wall a door is placed in. */
  selectSegment(wallId: string): void {
    this.selectedWallIds = new Set([wallId]);
    this.selectedLightIds.clear();
    this.syncRendererSelection();
  }

  /** The marquee's take: `ids` replace the selection, or, additively, join it; lights keep theirs only additively. */
  setSelected(ids: readonly string[], additive: boolean): void {
    if (additive) {
      for (const id of ids) this.selectedWallIds.add(id);
    } else {
      this.selectedWallIds = new Set(ids);
      this.selectedLightIds.clear();
    }
    this.syncRendererSelection();
  }

  /** Selects a light; with `addToSelection` toggles it in or out. */
  selectLight(lightId: string, addToSelection: boolean): void {
    if (addToSelection) {
      if (this.selectedLightIds.has(lightId)) {
        this.selectedLightIds.delete(lightId);
      } else {
        this.selectedLightIds.add(lightId);
      }
    } else {
      this.selectedLightIds = new Set([lightId]);
      this.selectedWallIds.clear();
    }

    this.syncRendererSelection();
  }

  /** The lights of a marquee's take: `addToSelection` joins them to what is selected, else they replace it. */
  selectLights(lightIds: readonly string[], addToSelection: boolean): void {
    if (addToSelection) {
      for (const lightId of lightIds) this.selectedLightIds.add(lightId);
    } else {
      this.selectedLightIds = new Set(lightIds);
      this.selectedWallIds.clear();
    }

    this.syncRendererSelection();
  }

  /**
   * Lets go of the selected walls and lights the floor shown does not hold: those of a floor the GM
   * left, or deleted. No edit of the selection reaches what the GM cannot see.
   */
  private keepShownSelection(): void {
    const { walls, lights } = levelObjects(this.store.getState());
    let changed = false;
    for (const id of this.selectedWallIds) {
      if (walls[id]) continue;
      this.selectedWallIds.delete(id);
      changed = true;
    }
    for (const id of this.selectedLightIds) {
      if (lights[id]) continue;
      this.selectedLightIds.delete(id);
      changed = true;
    }
    if (changed) this.syncRendererSelection();
  }

  clearSelection(): void {
    this.selectedWallIds.clear();
    this.selectedLightIds.clear();
    this.syncRendererSelection();
  }

  private syncRendererSelection(): void {
    this.wallRenderer.setSelectedWalls(Array.from(this.selectedWallIds));
    this.onLightSelection(Array.from(this.selectedLightIds));
  }

  private holdJoint(wallId: string, vertex: 'p1' | 'p2', pressedAt: Point, plain: boolean): void {
    const walls = levelObjects(this.store.getState()).walls;
    const wall = walls[wallId];
    if (!wall || wall.autoTerrain) return;
    this.endDrag();
    this.endLineDrag();
    const joint = { ...wall[vertex] };
    const ends = endsAt(joint, walls).filter((end) => !walls[end.wallId]?.autoTerrain);
    if (ends.length === 0) return;
    const farEnds = ends.flatMap((end) => walls[end.wallId]?.[end.end === 'p1' ? 'p2' : 'p1'] ?? []);
    this.drag = { joint, pressedAt, ends, farEnds, moved: false, plain };
  }

  /** Takes hold of the walls a press on one of their lines moves: the selection it is in, else the chain it belongs to. */
  private holdWalls(wallId: string, pressedAt: Point, plain: boolean): void {
    const walls = levelObjects(this.store.getState()).walls;
    if (!walls[wallId] || walls[wallId]?.autoTerrain) return;
    this.endDrag();
    this.endLineDrag();
    const origins = new Map<string, { p1: Point; p2: Point }>();
    for (const id of this.selectedWallIds) {
      const moving = walls[id];
      if (moving && !moving.autoTerrain) origins.set(id, { p1: { ...moving.p1 }, p2: { ...moving.p2 } });
    }
    if (origins.size === 0) return;
    this.lineDrag = { wallId, pressedAt, origins, snap: null, moved: false, plain };
  }

  destroy(): void {
    this.endDrag();
    this.endLineDrag();
  }
}
