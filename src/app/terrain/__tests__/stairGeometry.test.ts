import { describe, expect, it } from 'vitest';
import { cellsAlongOpenContour, cellsInPolygon, interpolateStairCells } from '../stairGeometry';

const SQUARE = { type: 'square' as const, size: 10, offsetX: 0, offsetY: 0 };

describe('stairGeometry', () => {
  it('interpolates straight and non-parallel stair/slope regions between two contour edges', () => {
    // 4-cell-long, widening trapezoid from x=0..40, bottom y=0..10..40
    const cells = interpolateStairCells(SQUARE, {
      bottomEdge: [{ x: 0, y: 0 }, { x: 0, y: 20 }],
      topEdge: [{ x: 40, y: 0 }, { x: 40, y: 30 }],
      leftRail: [{ x: 0, y: 0 }, { x: 40, y: 0 }],
      rightRail: [{ x: 0, y: 20 }, { x: 40, y: 30 }],
      startElevation: 0,
      endElevation: 20,
      stepSize: 5,
      typeId: 'stairs',
    });

    expect(cells.length).toBeGreaterThan(4);
    const col0 = cells.filter((c) => c.col === 0);
    const col3 = cells.filter((c) => c.col === 3);
    expect(col0.every((c) => c.elevation === 0 || c.elevation === 5)).toBe(true);
    expect(col3.every((c) => c.elevation === 15 || c.elevation === 20)).toBe(true);
    expect(cells.every((c) => c.typeId === 'stairs')).toBe(true);

    // Same stair drawn with reversed topEdge & leftRail still auto-orients without bowtie self-intersection
    const reversed = interpolateStairCells(SQUARE, {
      bottomEdge: [{ x: 0, y: 0 }, { x: 0, y: 20 }],
      topEdge: [{ x: 40, y: 30 }, { x: 40, y: 0 }],
      leftRail: [{ x: 40, y: 0 }, { x: 0, y: 0 }],
      rightRail: [{ x: 0, y: 20 }, { x: 40, y: 30 }],
      startElevation: 0,
      endElevation: 20,
      stepSize: 5,
      typeId: 'stairs',
    });
    expect(reversed.length).toBe(cells.length);
  });

  it('collects cells inside a closed contour polygon and along an open contour side', () => {
    const inside = cellsInPolygon(SQUARE, [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 10 },
      { x: 0, y: 10 },
    ]);
    expect(inside).toEqual([
      { col: 0, row: 0 },
      { col: 1, row: 0 },
    ]);

    const strip = cellsAlongOpenContour(SQUARE, [{ x: 0, y: 10 }, { x: 20, y: 10 }], -1);
    expect(strip).toEqual([
      { col: 0, row: 0 },
      { col: 1, row: 0 },
    ]);
  });
});
