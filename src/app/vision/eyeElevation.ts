import { tokenHeight, type HasHeight } from '../measure/tokenHeight';

export type EyeHeightPresetId = 'standing' | 'crouching' | 'prone';

export interface EyeHeightToken extends HasHeight {
  readonly size?: number | undefined;
  readonly stature?: number | undefined;
  readonly eyeHeight?: number | undefined;
  readonly eyeHeightPreset?: EyeHeightPresetId | undefined;
}

export interface EyeHeightContext {
  readonly token: EyeHeightToken;
  readonly elevation: number;
  readonly stature: number;
  readonly groundElevation: number;
  readonly unitDistance: number;
  readonly preset: EyeHeightPresetId;
}

export type EyeHeightFormula = (context: EyeHeightContext) => number;

export interface EyeHeightFormulaEntry {
  readonly id: string;
  readonly label: string;
  readonly compute: EyeHeightFormula;
}

export interface EyeHeightOptions {
  readonly unitDistance?: number | undefined;
  readonly groundElevation?: number | undefined;
  readonly scenePreset?: EyeHeightPresetId | undefined;
  readonly formula?: EyeHeightFormula | undefined;
}

export const EYE_HEIGHT_PRESETS: readonly { readonly id: EyeHeightPresetId; readonly factor: number; readonly maxProne?: number }[] = [
  { id: 'standing', factor: 1 },
  { id: 'crouching', factor: 0.6 },
  { id: 'prone', factor: 0.25, maxProne: 1 },
];

/** Default standing stature in game units derived from token size and map unitDistance. */
export function defaultStature(token: Pick<EyeHeightToken, 'size' | 'stature'> | null | undefined, unitDistance = 5): number {
  if (typeof token?.stature === 'number' && Number.isFinite(token.stature) && token.stature >= 0) {
    return token.stature;
  }
  const baseUnit = Number.isFinite(unitDistance) && unitDistance > 0 ? unitDistance : 5;
  const size = typeof token?.size === 'number' && Number.isFinite(token.size) && token.size > 0 ? token.size : 1;
  return Math.round(baseUnit * size * 100) / 100;
}

/** Evaluates a built-in eye-height preset as `elevation + stature * factor` (prone capped at 1 unit). */
export function applyEyeHeightPreset(elevation: number, stature: number, preset: EyeHeightPresetId): number {
  if (preset === 'prone') {
    return elevation + Math.min(1, stature * 0.25);
  }
  if (preset === 'crouching') {
    return elevation + stature * 0.6;
  }
  return elevation + stature;
}

/**
 * Computes a token's absolute eye elevation in game units.
 * Precedence: explicit `token.eyeHeight` > developer `formula` > `preset` (`standing` default).
 */
export function tokenEyeElevation(token: EyeHeightToken | null | undefined, options: EyeHeightOptions = {}): number {
  if (typeof token?.eyeHeight === 'number' && Number.isFinite(token.eyeHeight)) {
    return token.eyeHeight;
  }
  const unitDistance = options.unitDistance ?? 5;
  const elevation = tokenHeight(token);
  const stature = defaultStature(token, unitDistance);
  const preset: EyeHeightPresetId = token?.eyeHeightPreset ?? options.scenePreset ?? 'standing';
  if (options.formula) {
    const custom = options.formula({
      token: token ?? {},
      elevation,
      stature,
      groundElevation: options.groundElevation ?? elevation,
      unitDistance,
      preset,
    });
    if (typeof custom === 'number' && Number.isFinite(custom)) return custom;
  }
  return applyEyeHeightPreset(elevation, stature, preset);
}
