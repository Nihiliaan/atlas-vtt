import type { Disposer, ViewId } from './common';

/** The shape a measurement is told as: a ruler is a path with corners, the others are areas. */
export type WireMeasureShape = 'ruler' | 'circle' | 'cone' | 'square' | 'line';

/**
 * One measurement in the wire's words (the online mode's `FullMeasure` is the reference), its
 * points flat (x, y pairs, world pixels): a ruler's start, corners and end, two points at least;
 * an area's origin and the end it was dragged to, two points exactly.
 */
export interface WireMeasure {
  readonly shape: WireMeasureShape;
  readonly pts: readonly number[];
  /** A line's width, in world pixels; a line that tells none is one cell wide. */
  readonly width?: number;
  /** Set on an area that walls do not stop; any other is cut by the walls its reader knows of. */
  readonly free?: true;
  /** Its own colour, `#rrggbb`, where it is not its sender's (what only the GM's kept ones have). */
  readonly color?: string;
  /** The look an area's body is drawn with (what only the GM's kept ones have). */
  readonly effect?: 'fire' | 'frost' | 'lightning' | 'mist' | 'radiance' | 'shadow';
  /** The token a circle follows (an aura); its reader draws it around that token where it is drawn. */
  readonly aura?: { readonly token: string; readonly reach: number };
}

/** A view's own measurements as they stand: the one being drawn and the kept ones. */
export interface WireMeasures {
  /** The one being drawn, null while none is. */
  readonly live: WireMeasure | null;
  /** The ones kept, in the order they were kept. */
  readonly kept: readonly WireMeasure[];
}

/** One sender's measurements, whole each time. */
export interface SenderMeasures extends WireMeasures {
  /** Who they are from: a player's session id, or the GM's own name for itself. */
  readonly who: string;
  /** The sender's colour, `#rrggbb`; left out, one of Atlas's own choosing stands in. */
  readonly color?: string;
  /** The milliseconds the end of `live` moved since the sender's last message, so the end glides. */
  readonly span?: number;
}

/** A drag ruler: where the drag began, each waypoint and the place it would land on, in world pixels. */
export interface WireDrag {
  /** Which drag it is (its token): a drag keeps its drawing while its key stays. */
  readonly key: string;
  readonly path: ReadonlyArray<{ readonly x: number; readonly y: number }>;
  /** The token's size as Atlas stores it (1 is one cell): an even footprint is measured from the cell it starts from. */
  readonly cells: number;
  /** Whether the token snaps to the grid. */
  readonly snaps: boolean;
}

/**
 * The measures namespace (this Atlas's superset, beyond the vendor's capabilities): others'
 * measurements and drag rulers drawn on a view's map, and a view's own ones handed on, in the
 * wire's words above. Every method is safe on a viewId that names no open map view: it does
 * nothing, and the disposers it hands back cancel nothing.
 */
export interface MeasuresApi {
  /**
   * The view's own measurements, as its measure tool makes them, told again whenever they change.
   * A live measure the GM keeps to themselves is never told; the kept ones players may see are.
   */
  onLocal(viewId: ViewId, listener: (measures: WireMeasures) => void): Disposer;
  /** Draws the senders' measurements on the view's map, each in its sender's colour, areas cut by the view's own walls. */
  show(viewId: ViewId, measures: readonly SenderMeasures[]): void;
  /** The view's own drag ruler while a token is dragged, told as it changes; null once no drag is under way. */
  onLocalDrag(viewId: ViewId, listener: (drag: WireDrag | null) => void): Disposer;
  /** Draws the senders' drag rulers on the view's map, as Atlas draws its own. */
  showDrags(viewId: ViewId, drags: readonly WireDrag[]): void;
}
