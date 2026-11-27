import { describe, expect, it } from 'vitest';
import { pickEquivalenceAnchor, snappedDragDelta } from '../gridDragSnap';
import { turnBetween } from '../../annotations/annotationTransform';

describe('gridDragSnap', () => {
  const grid = { type: 'square' as const, size: 100, offsetX: 0, offsetY: 0 };

  it('picks the first point of the largest half-cell equivalence class', () => {
    // 1 outlier at (13, 17), 3 points on half-cell class (0.2, 0.2) -> (20,20), (170,70), (220,320)
    const points = [
      { x: 13, y: 17 },
      { x: 20, y: 20 },
      { x: 170, y: 70 },
      { x: 220, y: 320 },
    ];
    expect(pickEquivalenceAnchor(points, grid)).toEqual({ x: 20, y: 20 });
  });

  it('breaks ties by the first encountered class', () => {
    const points = [
      { x: 10, y: 10 },
      { x: 60, y: 60 },
      { x: 30, y: 30 },
      { x: 80, y: 80 },
    ];
    expect(pickEquivalenceAnchor(points, grid)).toEqual({ x: 10, y: 10 });
  });

  it('computes the rigid translation delta from the snapped anchor', () => {
    const anchor = { x: 20, y: 20 };
    const delta = snappedDragDelta(anchor, { x: 27, y: 31 }, (world) => ({
      x: Math.round(world.x / 50) * 50,
      y: Math.round(world.y / 50) * 50,
    }));
    // 20+27=47 -> 50 (dx=30), 20+31=51 -> 50 (dy=30)
    expect(delta).toEqual({ x: 30, y: 30 });
  });
});

describe('turnBetween with baseRotation', () => {
  it('snaps baseRotation + delta to 15-degree steps when stepped is true', () => {
    const centre = { x: 0, y: 0 };
    const from = { x: 100, y: 0 };
    // ~10 degrees clockwise
    const to = { x: 100 * Math.cos((10 * Math.PI) / 180), y: 100 * Math.sin((10 * Math.PI) / 180) };
    // baseRotation = 7 -> 7 + 10 = 17 -> snaps to 15 -> delta = 8
    expect(turnBetween(centre, from, to, true, 7)).toBe(8);
  });
});
