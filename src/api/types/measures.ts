import type { Disposer, ViewId } from './common';

/** The shape a measurement is made with: a ruler is a path with corners, the others are areas. */
export type WireShape = 'ruler' | 'circle' | 'cone' | 'square' | 'line';

/** The kinds the Draw tool draws as. */
export type WireDrawType = 'pen' | 'line' | 'rectangle' | 'circle';

/**
 * One measurement's own look, where it is not its sender's (what only the GM's kept ones have):
 * its points flat (x, y pairs, world pixels) — a ruler's start, corners and end; an area's origin
 * and the end it was dragged to.
 */
export interface WireMeasure {
  readonly shape: WireShape;
  readonly pts: readonly number[];
  readonly width?: number;
  /** Set on an area that walls do not stop; any other is cut by the walls its reader knows of. */
  readonly free?: true;
  readonly color?: string;
  readonly effect?: 'fire' | 'frost' | 'lightning' | 'mist' | 'radiance' | 'shadow';
  readonly aura?: { readonly token: string; readonly reach: number };
  /** Who made the kept measurement: the sender's session id, or the GM's own name for itself. */
  readonly by?: string;
}

/** The look a drawing under way is drawn with. */
export interface WireDrawLook {
  readonly color: string;
  /** The line's width, in cells of the sender's grid; a fill without a line is 0. */
  readonly width: number;
  readonly opacity?: number;
  readonly fill?: 'soft' | 'solid';
}

/**
 * A finished drawing, whole: what a player's fixed drawing tells the GM, who makes it a scene
 * fact. `pts` flat (x, y pairs, world pixels); a curve's `anchors` with them; a fill's `holes`;
 * a stamp's `icon`.
 */
export interface WireDrawing {
  readonly type: WireDrawType | 'icon';
  readonly pts: readonly number[];
  readonly anchors?: readonly number[];
  readonly holes?: ReadonlyArray<readonly number[]>;
  readonly color: string;
  readonly width: number;
  readonly opacity?: number;
  readonly fill?: 'soft' | 'solid';
  readonly dash?: 'dashed' | 'dotted';
  readonly ends?: 'end' | 'both';
  readonly icon?: string;
}

/**
 * One tool call, as two fields: `tool` names the tool family the call belongs to, `action` what
 * happens. A series opens with a start, runs through moves and waypoints, and closes with an
 * end; the same `series` number names one sender's one continuous gesture from start to end, and
 * a new start of the same sender and the same tool abandons the series that was still open. A
 * kept measurement outlives its series: told whole (`keep`), removed by its series number
 * (`remove`). Coordinates are the tool's own world-space working values (snapped where the tool
 * snaps) — never raw input: no button, no modifier, no keyboard.
 */
export type ToolEvent =
  | { tool: 'measure'; action: 'start'; series: number; shape: WireShape; x: number; y: number }
  | { tool: 'measure'; action: 'move'; series: number; x: number; y: number }
  | { tool: 'measure'; action: 'waypoint'; series: number; x: number; y: number }
  | { tool: 'measure'; action: 'end'; series: number; x: number; y: number }
  | { tool: 'measure'; action: 'keep'; series: number; measure: WireMeasure }
  | { tool: 'measure'; action: 'remove'; series: number }
  | { tool: 'drag'; action: 'start'; series: number; token: string; cells: number; snaps: boolean; x: number; y: number }
  | { tool: 'drag'; action: 'move'; series: number; x: number; y: number }
  | { tool: 'drag'; action: 'waypoint'; series: number; x: number; y: number }
  | { tool: 'drag'; action: 'end'; series: number; x: number; y: number }
  | { tool: 'draw'; action: 'start'; series: number; drawType: WireDrawType; look: WireDrawLook; x: number; y: number }
  | { tool: 'draw'; action: 'move'; series: number; x: number; y: number }
  | { tool: 'draw'; action: 'end'; series: number; x: number; y: number }
  /** The sender fixed a drawing: the GM makes it a scene fact (the sender's side never creates the entity). */
  | { tool: 'draw'; action: 'keep'; series: number; drawing: WireDrawing }
  /** The sender's everything goes: told when they leave, or the scene they were on is left. */
  | { action: 'clear' };

/** The event a view's own tools make (`measures.onLocal`), already one tool call at a time. */
export type LocalToolEvent = ToolEvent;


/**
 * The measures namespace (this Atlas's superset, beyond the vendor's capabilities): a view's own
 * tool calls handed on one event at a time, and other people's tool calls drawn by the view's own
 * tools. Every method is safe on a viewId that names no open map view: it does nothing, and the
 * disposer it hands back cancels nothing.
 */
export interface MeasuresApi {
  /**
   * The view's own tool calls, told one event at a time as they happen: measurements, drag rulers
   * and drawings under way. What the GM keeps to themselves is never told; a drawing's events are
   * the stroke under way alone — the drawing it becomes travels with the scene, never as events.
   */
  onLocal(viewId: ViewId, listener: (ev: LocalToolEvent) => void): Disposer;
  /**
   * Puts one of other people's tool calls into the view's own tools' rendering: the measurement
   * drawn where Atlas draws its own, the drag ruler as its own, the drawing under way as its own.
   * Events are absorbed as they come; `color` is the sender's colour, used where the event names
   * none. An event whose series never started here is dropped.
   */
  apply(viewId: ViewId, sender: string, color: string | undefined, ev: ToolEvent): void;
  /** The scene the view shows is another: every open series of the old one is let go; what was kept stays. */
  interrupt(viewId: ViewId): void;
  /** Says the view's own tool calls as they stand now, through the `onLocal` listeners — a reader that lost events asks for this. */
  restate(viewId: ViewId): void;
  /**
   * Creates the kept measurement as this view's own scene fact, `by` its maker: what a player's
   * keep becomes on the GM's view (the player's side never creates the entity). Returns its id,
   * or null where the level holds no more.
   */
  create(viewId: ViewId, by: string, measure: WireMeasure, colorFallback?: string): string | null;
  /** Updates the view's kept measurement `id` to `measure` whole: what an editor's change is on the authoritative view. */
  updateById(viewId: ViewId, id: string, measure: WireMeasure, colorFallback?: string): void;
  /** The id of the view's kept measurement that `by` made with exactly this shape and points, or
   * null: how a re-told keep after the sender's renumbering (a reload of Atlas) finds its entity
   * instead of making a second one. */
  idOfContent(viewId: ViewId, by: string, shape: WireMeasure['shape'], pts: readonly number[]): string | null;
  /** Deletes the view's kept measurement `id` (a scene fact the GM keeps, or one a player's keep became). */
  removeById(viewId: ViewId, id: string): void;
  /**
   * Creates the drawing as this view's own scene fact, `by` its maker: what a player's fixed
   * drawing becomes on the GM's view (the player's side never creates the entity). Returns its
   * id, or null where it cannot be made.
   */
  createDrawing(viewId: ViewId, by: string, drawing: WireDrawing): string | null;
}
