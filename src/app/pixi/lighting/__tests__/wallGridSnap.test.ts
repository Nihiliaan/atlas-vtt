import { describe, expect, it } from 'vitest';
import { snapWallCorner, wallSnapGrid, type WallGridState } from '../wallGridSnap';

describe('wallSnapGrid', () => {
  const grid: WallGridState = { enabled: true, snapToGrid: true, type: 'square', size: 70, offsetX: 0, offsetY: 0 };

  it('keeps a square grid with a size', () => {
    expect(wallSnapGrid(grid)).toBe(grid);
  });

  it('keeps a grid of no type, as scenes before a grid was aligned have', () => {
    expect(wallSnapGrid({ size: 70 })).toEqual({ size: 70 });
  });

  it('drops a gridless map', () => {
    expect(wallSnapGrid(null)).toBeNull();
    expect(wallSnapGrid(undefined)).toBeNull();
    expect(wallSnapGrid({ ...grid, enabled: false })).toBeNull();
  });

  it('drops a grid with snapping off', () => {
    expect(wallSnapGrid({ ...grid, snapToGrid: false })).toBeNull();
  });

  it('drops a grid without a cell size', () => {
    expect(wallSnapGrid({ ...grid, size: 0 })).toBeNull();
    expect(wallSnapGrid({ ...grid, size: -70 })).toBeNull();
    expect(wallSnapGrid({ ...grid, size: NaN })).toBeNull();
  });

  it('drops a hex grid, whose crossings no corner lies on', () => {
    expect(wallSnapGrid({ ...grid, type: 'hex-horizontal' })).toBeNull();
    expect(wallSnapGrid({ ...grid, type: 'hex-vertical' })).toBeNull();
  });
});

describe('snapWallCorner', () => {
  const grid = { size: 70, offsetX: 5, offsetY: 10 };

  it('puts a corner on the nearest of a centre, a corner and an edge middle — every point half a cell apart', () => {
    expect(snapWallCorner(grid, { x: 60, y: 80 })).toEqual({ x: 75, y: 80 });
    // Closer to the middle of an edge than to any crossing: it takes the middle.
    expect(snapWallCorner(grid, { x: 51, y: 80 })).toEqual({ x: 40, y: 80 });
  });

  it('keeps a corner that lies on such a point already', () => {
    expect(snapWallCorner(grid, { x: 75, y: 80 })).toEqual({ x: 75, y: 80 });
    expect(snapWallCorner(grid, { x: 40, y: 45 })).toEqual({ x: 40, y: 45 });
  });

  it('counts the points from the offset they sit away from the origin by', () => {
    expect(snapWallCorner(grid, { x: 6, y: 11 })).toEqual({ x: 5, y: 10 });
    expect(snapWallCorner(grid, { x: 39, y: 44 })).toEqual({ x: 40, y: 45 });
  });

  it('counts the points from the origin where the grid has no offset', () => {
    expect(snapWallCorner({ size: 50 }, { x: 54, y: -21 })).toEqual({ x: 50, y: -25 });
  });

  it('leaves a corner alone where nothing snaps', () => {
    const point = { x: 60.37, y: 81.9 };
    expect(snapWallCorner(null, point)).toEqual(point);
  });

  it('leaves a corner alone while the free key is held', () => {
    expect(snapWallCorner(grid, { x: 60, y: 80 }, true)).toEqual({ x: 60, y: 80 });
  });
});
