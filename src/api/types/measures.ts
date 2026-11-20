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
 * One tool call, as the events tell it: a series opens with a start, runs through moves and
 * waypoints, and closes with an end. Coordinates are the tool's own world-space working values
 * (snapped where the tool snaps) — never raw input: no button, no modifier, no keyboard.
 *
 * A series is one sender's one continuous gesture: the same `series` number names it from its
 * start to its end. A new start of the same sender and the same kind abandons the series that
 * was still open. A kept measurement outlives its series: it is told whole (`measure-keep`) and
 * removed by its series number (`measure-remove`).
 */
export type ToolEvent =
  | { readonly k: 'measure-start'; readonly series: number; readonly shape: WireShape; readonly x: number; readonly y: number }
  | { readonly k: 'measure-move'; readonly series: number; readonly x: number; readonly y: number }
  | { readonly k: 'measure-waypoint'; readonly series: number; readonly x: number; readonly y: number }
  | { readonly k: 'measure-end'; readonly series: number; readonly x: number; readonly y: number }
  | { readonly k: 'measure-keep'; readonly series: number; readonly measure: WireMeasure }
  | { readonly k: 'measure-remove'; readonly series: number }
  | { readonly k: 'drag-start'; readonly series: number; readonly token: string; readonly cells: number; readonly snaps: boolean; readonly x: number; readonly y: number }
  | { readonly k: 'drag-move'; readonly series: number; readonly x: number; readonly y: number }
  | { readonly k: 'drag-waypoint'; readonly series: number; readonly x: number; readonly y: number }
  | { readonly k: 'drag-end'; readonly series: number; readonly x: number; readonly y: number }
  | { readonly k: 'draw-start'; readonly series: number; readonly type: WireDrawType; readonly look: WireDrawLook; readonly x: number; readonly y: number }
  | { readonly k: 'draw-move'; readonly series: number; readonly x: number; readonly y: number }
  | { readonly k: 'draw-end'; readonly series: number; readonly x: number; readonly y: number }
  /** The sender's everything goes: told when they leave, or the scene they were on is left. */
  | { readonly k: 'clear' };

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
}
