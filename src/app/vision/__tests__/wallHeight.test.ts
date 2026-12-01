import { describe, expect, it } from 'vitest';
import { applyEyeHeightPreset, defaultStature, tokenEyeElevation } from '../eyeElevation';
import { lightLevelAt } from '../lightLevels';
import { losClear3D, rayBlocksIn3D, wallElevationInterval } from '../wallHeight';
import type { WallSegment } from '../../types/wallTypes';

function makeWall(id: string, x1: number, y1: number, x2: number, y2: number, extra: Partial<WallSegment> = {}): WallSegment {
  return { id, kind: 'wall', type: 'solid', p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 }, ...extra };
}

describe('eyeElevation', () => {
  it('computes default standing eye elevation as token elevation + stature', () => {
    expect(defaultStature({ size: 1 }, 5)).toBe(5);
    expect(tokenEyeElevation({ elevation: 10, size: 1 }, { unitDistance: 5 })).toBe(15);
  });

  it('supports crouching and prone presets', () => {
    expect(applyEyeHeightPreset(0, 5, 'crouching')).toBe(3);
    expect(applyEyeHeightPreset(10, 5, 'prone')).toBe(11);
  });

  it('prioritizes explicit eyeHeight over developer formula and presets', () => {
    const formula = ({ elevation }: { elevation: number }): number => elevation + 8;
    expect(tokenEyeElevation({ elevation: 10, eyeHeight: 12 }, { formula })).toBe(12);
    expect(tokenEyeElevation({ elevation: 10 }, { formula })).toBe(18);
  });
});

describe('wallHeight 3D LOS', () => {
  it('returns null interval for full-height walls and [bottom, top] for finite walls', () => {
    expect(wallElevationInterval(makeWall('full', 0, 0, 0, 100))).toBeNull();
    expect(wallElevationInterval(makeWall('cliff', 0, 0, 0, 100, { bottomElevation: 0, topElevation: 10 }))).toEqual({ bottom: 0, top: 10 });
    expect(wallElevationInterval(makeWall('low', 0, 0, 0, 100, { height: 4 }))).toEqual({ bottom: 0, top: 4 });
  });

  it('handles cliff edge vs cliff interior visibility', () => {
    // Cliff at x = 100: lower ground z=0 on x>100, plateau z=10 on x<100
    const cliff = makeWall('cliff', 100, -100, 100, 100, { bottomElevation: 0, topElevation: 10, blocksMovement: false });
    const targetLowGround = { x: 150, y: 0, z: 0 };

    // Standing at cliff edge (x = 95, eye z = 15): ray at x=100 has u = 5/55, z = 15 - 15*(5/55) = 13.6 > 10 -> clear!
    expect(losClear3D({ x: 95, y: 0, z: 15 }, targetLowGround, [cliff])).toBe(true);

    // Standing back inside plateau (x = 20, eye z = 15): ray at x=100 has u = 80/130, z = 15*(50/130) = 5.77 in [0, 10] -> blocked!
    expect(losClear3D({ x: 20, y: 0, z: 15 }, targetLowGround, [cliff])).toBe(false);
  });

  it('handles dog-hole wall (bottomElevation > 0): light patch and prone sight', () => {
    // Wall from z=1 to z=8 at x=50
    const dogHoleWall = makeWall('dh', 50, -100, 50, 100, { bottomElevation: 1, topElevation: 8 });

    // Light at x=40, z=2 shining to ground z=0:
    // Near wall (x=60): u = 10/20 = 0.5 -> z(50) = 1.0 (at edge); at x=55: u = 10/15 = 0.667 -> z(50) = 0.67 < 1 -> LIT!
    expect(losClear3D({ x: 40, y: 0, z: 2 }, { x: 55, y: 0, z: 0 }, [dogHoleWall], 'light')).toBe(true);
    // Farther behind wall (x=100): u = 10/60 = 0.167 -> z(50) = 1.67 in [1, 8] -> SHADOW!
    expect(losClear3D({ x: 40, y: 0, z: 2 }, { x: 100, y: 0, z: 0 }, [dogHoleWall], 'light')).toBe(false);

    // Standing viewer (z=5) looking through x=50 at x=60 (z=0): u = 10/20 = 0.5 -> z(50) = 2.5 in [1, 8] -> BLOCKED
    expect(losClear3D({ x: 40, y: 0, z: 5 }, { x: 60, y: 0, z: 0 }, [dogHoleWall], 'sight')).toBe(false);
    // Prone viewer (z=0.8) looking through x=50 at x=60 (z=0): z(50) = 0.4 < 1 -> CLEAR!
    expect(losClear3D({ x: 40, y: 0, z: 0.8 }, { x: 60, y: 0, z: 0 }, [dogHoleWall], 'sight')).toBe(true);
  });

  it('handles finite shadow length behind a low wall under an elevated light', () => {
    const lowWall = makeWall('lw', 50, -100, 50, 100, { bottomElevation: 0, topElevation: 6 });
    const highLight = { x: 0, y: 0, z: 10 };
    // Grazing ray hits z=0 at x = 50 * 10 / (10 - 6) = 125
    expect(rayBlocksIn3D(highLight, { x: 100, y: 0, z: 0 }, lowWall, 'light')).toBe(true);
    expect(rayBlocksIn3D(highLight, { x: 150, y: 0, z: 0 }, lowWall, 'light')).toBe(false);
  });

  it('doubles bright and dim light radii when lightMultiplier is 2 (Low-Light Vision)', () => {
    const torch = {
      origin: { x: 0, y: 0 },
      bright: 20,
      dim: 40,
      polygon: [{ x: -100, y: -100 }, { x: 100, y: -100 }, { x: 100, y: 100 }, { x: -100, y: 100 }],
    };
    const ambient = { ambient: 0 };
    // At 30ft: dim for 1x, bright for 2x
    expect(lightLevelAt({ x: 30, y: 0 }, ambient, [torch])).toBe('dim');
    expect(lightLevelAt({ x: 30, y: 0 }, ambient, [torch], { lightMultiplier: 2 })).toBe('bright');
    // At 60ft: dark for 1x, dim for 2x
    expect(lightLevelAt({ x: 60, y: 0 }, ambient, [torch])).toBe('dark');
    expect(lightLevelAt({ x: 60, y: 0 }, ambient, [torch], { lightMultiplier: 2 })).toBe('dim');
  });
});
