import { describe, expect, it } from 'vitest';
import { Q_SCALE } from '../../types/shapeTypes';
import type { RoomArea } from '../rooms';
import { sideOf } from '../wallSides';
import { wallsFromShape } from '../wallShapes';

/** A ring of world-space corners as a shape's Q-scaled ring. */
const ring = (corners: readonly [number, number][]): number[] => corners.flatMap(([x, y]) => [x * Q_SCALE, y * Q_SCALE]);

describe('wallsFromShape', () => {
  it('turns a rectangle into its four walls, oriented with the shape to their left, and of no floor', () => {
    const walls = wallsFromShape([ring([[0, 0], [280, 0], [280, 140], [0, 140]])] as RoomArea, 'chain_1');
    expect(walls).toHaveLength(4);
    for (const wall of walls) {
      expect(wall).toMatchObject({ type: 'solid', closed: true, chainId: 'chain_1' });
      // The walls say nothing of the floor or the rock, as walls drawn by hand do.
      expect(wall.floor).toBeUndefined();
      // The shape's inside lies to the left of every edge, wherever probed.
      expect(sideOf(wall, { x: 140, y: 70 })).toBe('left');
    }
    // The walls close: every wall's end is the next wall's start.
    const starts = new Set(walls.map((wall) => `${wall.p1.x},${wall.p1.y}`));
    for (const wall of walls) expect(starts.has(`${wall.p2.x},${wall.p2.y}`)).toBe(true);
  });

  it('turns a shape with a hole into its outline and its hole, the shape lying to their left', () => {
    const walls = wallsFromShape([
      ring([[0, 0], [280, 0], [280, 280], [0, 280]]),
      ring([[70, 70], [210, 70], [210, 210], [70, 210]]),
    ] as RoomArea, 'chain_2');
    expect(walls).toHaveLength(8);
    // The hole's edges keep the hole on their right, the shape being outside it.
    const holeWalls = walls.filter((wall) => [wall.p1.x, wall.p2.x].every((x) => x >= 70 && x <= 210) && [wall.p1.y, wall.p2.y].every((y) => y >= 70 && y <= 210));
    expect(holeWalls).toHaveLength(4);
    for (const wall of holeWalls) expect(sideOf(wall, { x: 140, y: 140 })).toBe('right');
    // The annulus between the rings lies to the left of the outer outline.
    const outerWalls = walls.filter((wall) => !holeWalls.includes(wall));
    for (const wall of outerWalls) expect(sideOf(wall, { x: 35, y: 140 })).toBe('left');
  });
});
