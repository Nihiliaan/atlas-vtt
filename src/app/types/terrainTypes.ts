import type { Point } from '../grid/hexGeometry';
import type { OnOneLevel } from './sceneLevelTypes';

/**
 * A terrain type definition in collection settings (e.g. Snow, Ice, Forest, Stairs, or custom).
 * Size thresholds belong to the terrain type itself so changing one updates every cell of that kind.
 */
export interface TerrainTypeDefinition {
  readonly id: string;
  readonly name: string;
  readonly color: string;
  /** Whether this terrain type counts as difficult terrain under rules that price difficult terrain. */
  readonly difficult: boolean;
  /**
   * Maximum token `size` multiplier (1 = Medium, 1.5 = Large, etc.) that treats this terrain as
   * difficult. Tokens larger than this ignore its difficult penalty; undefined applies to all sizes.
   */
  readonly difficultMaxSize?: number | undefined;
}

/**
 * One painted cell on the terrain layer (`ViewState['objects']['terrain']`).
 * Holds terrain type (difficult/snow/ice/etc.) and optional non-contour elevation.
 * Cells belonging to a `TerrainContour` or `TerrainStair` derive their elevation from that entity.
 */
export interface TerrainCell extends OnOneLevel {
  readonly id: string;
  readonly kind: 'terrain';
  /** Square grid column, or hex grid axial `q`. */
  readonly col: number;
  /** Square grid row, or hex grid axial `r`. */
  readonly row: number;
  /** Absolute ground height above the level's floor in game units (1ft precision); unset is 0. */
  readonly elevation?: number | undefined;
  /** Terrain type id referencing `TerrainTypeDefinition.id`. */
  readonly typeId?: string | undefined;
  /** Contour entity id when this cell is governed by a `TerrainContour`. */
  readonly contourId?: string | undefined;
}

/**
 * One elevation sample on the half-grid (`0.5 * grid.size` = 9 points per cell:
 * 1 center + 4 edge midpoints + 4 corners).
 * When a point lies on or is split by a wall, `side` records a 1px-offset world
 * reference point identifying which side of the wall this limit belongs to.
 */
export interface SubCellSample {
  readonly sx: number;
  readonly sy: number;
  readonly side?: Point | undefined;
}

/**
 * A persistent contour entity (`ViewState['objects']['contours']`).
 * Controls elevation only (1ft precision); never alters cell terrain types.
 * Adjusting a contour's elevation moves all its cells/samples uniformly and updates linked stairs.
 */
export interface TerrainContour extends OnOneLevel {
  readonly id: string;
  readonly kind: 'contour';
  /** Absolute elevation in game units (1ft precision). */
  readonly elevation: number;
  /** Whether the contour is a closed region or an open polyline with a shaded side. */
  readonly closed: boolean;
  /** Compressed outer boundary ring (world pixels); nested holes are higher-priority contours. */
  readonly outer?: Point[] | undefined;
  /** Priority rank (higher wins when querying overlapping/nested contours). */
  readonly priority?: number | undefined;
  /** Cells governed by this contour entity. */
  readonly cells: TerrainCellCoord[];
  /** Half-grid 9-point samples governed by this contour (for edge/corner/sub-cell contours). */
  readonly samples?: SubCellSample[] | undefined;
  /** Open polyline vertices (present when `closed` is false, for rendering the shaded side). */
  readonly polyline?: Point[] | undefined;
  /** Which side of `polyline` holds this contour's elevation (1 or -1). */
  readonly sideSign?: (1 | -1) | undefined;
}

/**
 * A persistent stair/slope entity (`ViewState['objects']['stairs']`) connecting two contour entities
 * via two rails (`leftRail`, `rightRail`). Cell elevations are dynamically interpolated (1ft
 * precision) from `startContourId.elevation` to `endContourId.elevation`.
 */
export interface TerrainStair extends OnOneLevel {
  readonly id: string;
  readonly kind: 'terrain-stair';
  /** Contour entity id at the start end of the rails. */
  readonly startContourId: string;
  /** Contour entity id at the end of the rails. */
  readonly endContourId: string;
  /** First side rail (world pixels) from start contour to end contour. */
  readonly leftRail: Point[];
  /** Second side rail (world pixels) from start contour to end contour. */
  readonly rightRail: Point[];
  /** Optional terrain type applied to the stair cells (e.g. 'stairs' or 'general'). */
  readonly typeId?: string | undefined;
}

export interface TerrainCellCoord {
  readonly col: number;
  readonly row: number;
}

export interface TerrainCellInput extends TerrainCellCoord {
  readonly elevation?: number | undefined;
  readonly typeId?: string | undefined;
  readonly contourId?: string | undefined;
  readonly level?: string | undefined;
}
