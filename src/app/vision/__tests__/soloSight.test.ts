import { describe, expect, it } from 'vitest';
import type { TokenEntity } from '../../types';
import type { TokenVision } from '../../types/lightingTypes';
import { computeSight, sightSources, SEES_ALL, NO_SIGHT } from '../sight';
import { selectSight } from '../selectSight';
import { GM_SIGHT_POLICY, PLAYER_SIGHT_POLICY } from '../tokenSightPolicy';
import { soloSightOf } from '../soloSight';

/** One game unit is one world pixel. */
const scale = { unitDistance: 5, cellSize: 5 };
const bounds = { width: 1000, height: 1000 };
/** Right of the viewers, so what B sees past it A does not. */
const wall = { id: 'w', kind: 'wall' as const, type: 'solid' as const, p1: { x: 160, y: 0 }, p2: { x: 160, y: 220 } };

function token(id: string, x: number, y: number): TokenEntity & { vision: TokenVision } {
  return { id, kind: 'token', imagePath: `${id}.png`, x, y, vision: { enabled: true, senses: [] } };
}

/** The GM's sight of two viewers either side of the wall, as `SceneModelBuilder` builds it. */
function gmSightOf(tokens: Record<string, TokenEntity>): ReturnType<typeof computeSight> {
  return computeSight(sightSources(tokens, scale, bounds, undefined, GM_SIGHT_POLICY), [wall], undefined, true);
}

describe('soloSightOf', () => {
  const a = token('a', 100, 100);
  const b = token('b', 200, 100);
  const tokens = { a, b };
  const gmSight = gmSightOf(tokens);

  it('keeps only the one token\'s regions of the GM\'s sight', () => {
    const solo = soloSightOf(gmSight, tokens, 'a');
    expect(solo.all).toBe(false);
    expect(solo.regions.length).toBeGreaterThan(0);
    for (const region of solo.regions) expect(region.tokenId).toBe('a');
    // Regions dropped, not retraced: the answer is a strict filter of the same polygons
    expect(solo.regions).toEqual(selectSight(gmSight, tokens, PLAYER_SIGHT_POLICY).regions.filter((region) => region.tokenId === 'a'));
  });

  it('gives another token its own regions', () => {
    const solo = soloSightOf(gmSight, tokens, 'b');
    for (const region of solo.regions) expect(region.tokenId).toBe('b');
    expect(solo.regions).not.toEqual(soloSightOf(gmSight, tokens, 'a').regions);
  });

  it('lets a hidden token be the preview\'s source, as the GM\'s sight holds its regions', () => {
    const hidden = { ...token('h', 100, 100), isHidden: true };
    const sight = gmSightOf({ a, hidden });
    const solo = soloSightOf(sight, { a, hidden }, 'h');
    expect(solo.all).toBe(false);
    for (const region of solo.regions) expect(region.tokenId).toBe('h');
  });

  it('answers NO_SIGHT for a token the scene has none of', () => {
    expect(soloSightOf(gmSight, tokens, 'missing')).toEqual(NO_SIGHT);
  });

  it('answers NO_SIGHT for a token the rules count as defeated', () => {
    expect(soloSightOf(gmSight, tokens, 'a', { defeated: (token) => token.id === 'a' })).toEqual(NO_SIGHT);
  });

  it('returns a sight that hides nothing as it is', () => {
    expect(soloSightOf(SEES_ALL, tokens, 'a')).toBe(SEES_ALL);
  });
});
