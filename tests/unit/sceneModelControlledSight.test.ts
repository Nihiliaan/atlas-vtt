import { describe, expect, it } from 'vitest';
import { BUILT_IN_SENSES, GENERIC_SENSES } from '../../src/app/gameSystems/senses';
import type { MeasurementSettings } from '../../src/app/grid/measurementFormat';
import { SceneModelBuilder } from '../../src/app/vision/sceneModel';
import { controlledSightPolicyFor } from '../../src/app/vision/tokenSightPolicy';
import type { ViewAtlasState } from '../../src/app/storeFactory';
import type { TokenEntity } from '../../src/app/types';
import type { SightRules } from '../../src/app/vision/sightRules';

const BOUNDS = { width: 2000, height: 1200 };
const measurement = (): MeasurementSettings => ({ mode: 'grid', unitType: 'feet', unitDistance: 5, diagonalRule: 'chebyshev', rangeBands: [] }) as unknown as MeasurementSettings;
type SceneState = Parameters<SceneModelBuilder['update']>[0];
const RULES: SightRules = { definitions: [...GENERIC_SENSES, ...BUILT_IN_SENSES['builtin:dnd5e']!]!, conditions: [] };
/** A hero with plain sight on; `vision` given as null is a token without vision (a familiar). */
const token = (id: string, x: number, vision: TokenEntity['vision'] | null = { enabled: true }): TokenEntity => ({ id, kind: 'token', imagePath: `${id}.png`, x, y: 600, ...(vision && { vision }) });

function state(tokens: Record<string, TokenEntity>): SceneState {
  return { objects: { walls: {}, lights: {}, tokens } as ViewAtlasState['objects'], lighting: { enabled: true, ambient: 1 }, grid: null, heldTokens: {} };
}

const controlled = (ids: readonly string[]): { gm: ReturnType<typeof controlledSightPolicyFor>; player: ReturnType<typeof controlledSightPolicyFor> } => {
  const policy = controlledSightPolicyFor((id) => ids.includes(id));
  return { gm: policy, player: policy };
};

const sightOf = (scene: SceneState, ids: readonly string[]): SceneState extends never ? never : ReturnType<SceneModelBuilder['update']>['model']['sight'] =>
  new SceneModelBuilder({ policies: controlled(ids) }).update(scene, BOUNDS, measurement, () => RULES).model.sight;

describe("a remote view's controlled sight", () => {
  it("is the union of the controlled tokens' sight regions alone", () => {
    const hero = token('hero', 500);
    const other = token('other', 1500);
    const sight = sightOf(state({ hero, other }), ['hero']);
    expect(sight.all).toBe(false);
    expect(sight.regions.map((region) => region.tokenId)).toEqual(['hero']);
  });

  it('sees nothing through a controlled token without vision, while the scene has vision tokens elsewhere', () => {
    // A familiar: no vision of its own. The other token has vision but is not the player's.
    const familiar = token('familiar', 500, null);
    const other = token('other', 1500);
    const sight = sightOf(state({ familiar, other }), ['familiar']);
    expect(sight.all).toBe(false);
    expect(sight.regions).toEqual([]);
  });

  it("hides nothing on a scene where no token has vision at all, as the GM's own picture does", () => {
    const familiar = token('familiar', 500, null);
    expect(sightOf(state({ familiar }), ['familiar']).all).toBe(true);
  });

  it('gives several controlled tokens their sight together', () => {
    const a = token('a', 500);
    const b = token('b', 1500);
    const sight = sightOf(state({ a, b }), ['a', 'b']);
    expect(sight.regions.map((region) => region.tokenId).sort()).toEqual(['a', 'b']);
  });
});
