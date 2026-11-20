import { describe, expect, it } from 'vitest';
import { wallDragSnap } from '../wallDragSnap';
import type { Point } from '../../../types/visionTypes';

const grid = { size: 70 };
const at = (x: number, y: number): Point => ({ x, y });

describe('wallDragSnap', () => {
  it('rides the crossings when every endpoint shares one class', () => {
    const snap = wallDragSnap([at(0, 0), at(280, 0), at(280, 280), at(0, 280)], grid);
    const shift = snap.delta(at(140, 3), at(210, 70));
    // The raw drag (70, 67) straightens to a whole cell: the walls stay on the crossings.
    expect(shift).toEqual(at(70, 70));
  });

  it('keeps a class that sits on the half-cell points, and puts it back when the drag pulls it off', () => {
    // A room drawn with its ends on the middles of edges: all its ends are of one class all the same.
    const snap = wallDragSnap([at(35, 0), at(315, 0), at(315, 280), at(35, 280)], grid);
    const shift = snap.delta(at(175, 3), at(185, 13));
    // The anchor (35, 0) and the pointer travel (10, 10) leave the class where it sits: (35,0) → (35,0).
    expect(shift).toEqual(at(0, 0));
  });

  it('snaps by the first of the largest classes where classes tie', () => {
    // Two ends of one wall in two classes of one each: the drag rides the half-cell points of the first.
    const snap = wallDragSnap([at(100, 100), at(300, 100)], grid);
    // The anchor (100,100) and the drag (80,38) land on the point (175,140).
    expect(snap.delta(at(160, 102), at(240, 140))).toEqual(at(75, 40));
  });

  it('wraps a fraction that float error pushes to the boundary into the same class as 0', () => {
    const off = 70 * 1e-12;
    const snap = wallDragSnap([at(0 + off, 0), at(280, 0)], grid);
    const shift = snap.delta(at(140, 0), at(210, 0));
    // The anchor's own epsilon rides along, a whisper beside the grid's cell.
    expect(shift.x).toBeCloseTo(70, 6);
    expect(shift.y).toBe(0);
  });

  it('drags free without a grid', () => {
    expect(wallDragSnap([at(0, 0)], null).delta(at(0, 0), at(33, 44))).toEqual(at(33, 44));
  });
});
