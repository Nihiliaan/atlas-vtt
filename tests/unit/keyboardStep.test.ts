import { describe, expect, it } from 'vitest';
import { keyboardStepOffset } from '../../src/app/grid/keyboardStep';

const SIZE = 70;

describe('keyboardStepOffset', () => {
  it('steps a square grid cell-wise on the arrows', () => {
    expect(keyboardStepOffset('square', SIZE, 1, 0)).toEqual({ x: SIZE, y: 0 });
    expect(keyboardStepOffset('square', SIZE, 0, -1)).toEqual({ x: 0, y: -SIZE });
    expect(keyboardStepOffset('square', SIZE, 1, -1)).toEqual({ x: SIZE, y: -SIZE });
  });

  it('moves nothing for no direction', () => {
    expect(keyboardStepOffset('square', SIZE, 0, 0)).toBeNull();
  });

  it('steps a pointy hex grid along its neighbours as a rhombus', () => {
    // ← → run along the flat axis: a full hex's flat-to-flat width, no rise
    expect(keyboardStepOffset('hex-vertical', SIZE, 1, 0)).toEqual({ x: SIZE, y: 0 });
    expect(keyboardStepOffset('hex-vertical', SIZE, -1, 0)).toEqual({ x: -SIZE, y: 0 });
    // ↑ ↓ climb a row, half a hex aside
    const row = 1.5 * (SIZE / Math.sqrt(3));
    const near = (point: { x: number; y: number } | null, x: number, y: number) => {
      expect(point).not.toBeNull();
      expect(point!.x).toBeCloseTo(x, 10);
      expect(point!.y).toBeCloseTo(y, 10);
    };
    near(keyboardStepOffset('hex-vertical', SIZE, 0, -1), -SIZE / 2, -row);
    near(keyboardStepOffset('hex-vertical', SIZE, 0, 1), SIZE / 2, row);
    // ↑+→ and ↓+← the two slanting neighbours
    near(keyboardStepOffset('hex-vertical', SIZE, 1, -1), SIZE / 2, -row);
    near(keyboardStepOffset('hex-vertical', SIZE, -1, 1), -SIZE / 2, row);
  });

  it('steps a flat hex grid the same rhombus, along its own rows', () => {
    // ↑ ↓ run straight along the columns
    expect(keyboardStepOffset('hex-horizontal', SIZE, 0, -1)).toEqual({ x: 0, y: -SIZE });
    expect(keyboardStepOffset('hex-horizontal', SIZE, 0, 1)).toEqual({ x: 0, y: SIZE });
    // ← → run along a row, half a hex aside
    const column = 1.5 * (SIZE / Math.sqrt(3));
    const near = (point: { x: number; y: number } | null, x: number, y: number) => {
      expect(point).not.toBeNull();
      expect(point!.x).toBeCloseTo(x, 10);
      expect(point!.y).toBeCloseTo(y, 10);
    };
    near(keyboardStepOffset('hex-horizontal', SIZE, 1, 0), column, SIZE / 2);
    near(keyboardStepOffset('hex-horizontal', SIZE, -1, 0), -column, -SIZE / 2);
    // ↑+→ and ↓+← the two slanting neighbours
    near(keyboardStepOffset('hex-horizontal', SIZE, 1, -1), column, -SIZE / 2);
    near(keyboardStepOffset('hex-horizontal', SIZE, -1, 1), -column, SIZE / 2);
  });

  it('steps no single hex where the arrows name none, and reads a missing grid type as squares', () => {
    expect(keyboardStepOffset('hex-vertical', SIZE, 1, 1)).toBeNull();
    expect(keyboardStepOffset('hex-horizontal', SIZE, -1, -1)).toBeNull();
    expect(keyboardStepOffset(undefined, SIZE, 0, 1)).toEqual({ x: 0, y: SIZE });
  });
});
