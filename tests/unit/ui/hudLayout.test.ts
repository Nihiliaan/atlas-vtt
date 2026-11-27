import { describe, expect, it } from 'vitest';
import {
  clampRectToViewport,
  detectSnapEdge,
  dockedRectForEdge,
  readHudLayouts,
  readHudPanelLayout,
  sidebarRectForEdge,
} from '../../../src/app/ui/hudLayout';

describe('hudLayout', () => {
  it('reads valid panel layouts and drops invalid entries', () => {
    const parsed = readHudLayouts({
      'initiative-tracker': { mode: 'docked', edge: 'right', x: 900, y: 120, width: 220, height: 400 },
      'dice-log': { mode: 'sidebar', edge: 'left', collapsed: true, width: 300 },
      'default-one': { mode: 'default', x: 10 },
      'bad-mode': { mode: 'invalid' },
    });
    expect(Object.keys(parsed)).toEqual(['initiative-tracker', 'dice-log']);
    expect(parsed['initiative-tracker']).toEqual({
      mode: 'docked',
      edge: 'right',
      x: 900,
      y: 120,
      width: 220,
      height: 400,
    });
    expect(parsed['dice-log']).toEqual({
      mode: 'sidebar',
      edge: 'left',
      collapsed: true,
      width: 300,
    });
    expect(readHudPanelLayout(null)).toBeUndefined();
  });

  it('clamps rects inside viewport bounds', () => {
    const clamped = clampRectToViewport(
      { x: 1200, y: -50, width: 300, height: 200 },
      { width: 1000, height: 600 },
      8,
    );
    expect(clamped).toEqual({ x: 692, y: 8, width: 300, height: 200 });
  });

  it('detects nearest snap edge within threshold', () => {
    const vp = { width: 1000, height: 600 };
    expect(detectSnapEdge({ x: 10, y: 200, width: 200, height: 200 }, vp, 28)).toBe('left');
    expect(detectSnapEdge({ x: 790, y: 200, width: 200, height: 200 }, vp, 28)).toBe('right');
    expect(detectSnapEdge({ x: 400, y: 12, width: 200, height: 100 }, vp, 28)).toBe('top');
    expect(detectSnapEdge({ x: 400, y: 490, width: 200, height: 100 }, vp, 28)).toBe('bottom');
    expect(detectSnapEdge({ x: 400, y: 200, width: 200, height: 100 }, vp, 28)).toBeNull();
  });

  it('computes docked and sidebar rects for edges', () => {
    const vp = { width: 1000, height: 600 };
    expect(dockedRectForEdge('right', { x: 750, y: 120, width: 200, height: 300 }, vp, 8)).toEqual({
      x: 792,
      y: 120,
      width: 200,
      height: 300,
    });
    expect(sidebarRectForEdge('left', { width: 280, height: 200 }, vp, 8)).toEqual({
      x: 8,
      y: 8,
      width: 280,
      height: 584,
    });
  });
});
