export type TerrainToolMode = 'paint' | 'erase' | 'contour' | 'contour-brush' | 'stairs';

export interface TerrainToolChoices {
  readonly mode: TerrainToolMode;
  readonly elevation: number;
  readonly applyElevation: boolean;
  readonly typeId: string | undefined;
  readonly applyType: boolean;
  readonly brushSize: number;
  readonly followContour: boolean;
}

export const DEFAULT_TERRAIN_TOOL: TerrainToolChoices = {
  mode: 'paint',
  elevation: 5,
  applyElevation: true,
  typeId: 'general',
  applyType: true,
  brushSize: 1,
  followContour: true,
};

/** Clamps brush size within [1, 5] cells. */
export function settledTerrainTool(choices: TerrainToolChoices): TerrainToolChoices {
  return {
    ...choices,
    brushSize: Math.max(1, Math.min(5, Math.round(choices.brushSize))),
  };
}
