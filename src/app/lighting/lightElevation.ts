import { defaultStature, type EyeHeightToken } from '../vision/eyeElevation';
import { tokenHeight } from '../measure/tokenHeight';
import type { LightSource } from '../types/lightingTypes';

/** Absolute elevation (game units) of a placed light source. */
export function placedLightElevation(light: Pick<LightSource, 'elevation' | 'onGround'>, groundElevation = 0): number {
  if (typeof light.elevation === 'number' && Number.isFinite(light.elevation)) {
    return light.elevation;
  }
  return light.onGround ? groundElevation : 0;
}

/** Absolute elevation (game units) of a light carried by a token (~75% of standing stature). */
export function carriedLightElevation(token: EyeHeightToken | null | undefined, unitDistance = 5): number {
  return tokenHeight(token) + defaultStature(token, unitDistance) * 0.75;
}
