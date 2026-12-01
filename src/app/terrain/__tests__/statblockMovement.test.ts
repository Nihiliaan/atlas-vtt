import { describe, expect, it } from 'vitest';
import { movementProfileFromStatblock } from '../statblockMovement';

describe('statblockMovement', () => {
  it('composes built-in movement templates from statblock traits and equipment', () => {
    const profile = movementProfileFromStatblock({
      name: 'Arctic Ranger',
      traits: [{ name: 'Woodland Stride' }],
      equipment: 'Snowshoes, Cold-weather gear',
    });
    expect(profile?.templateIds).toEqual(['woodland-stride', 'snowshoes']);
    expect(profile?.terrainModifiers?.forest?.multiplier).toBe(1);
    expect(profile?.terrainModifiers?.snow?.multiplier).toBe(1.5);
  });

  it('returns undefined when no terrain traits or equipment are present', () => {
    expect(movementProfileFromStatblock({ name: 'Goblin', speed: '30 ft.' })).toBeUndefined();
  });
});
