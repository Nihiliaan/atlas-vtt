import { describe, expect, it } from 'vitest';
import { isCollinearBetween, pruneCollinearWaypoints } from '../../pixi/token-renderer/dragRulerPath';

describe('dragRulerPath', () => {
  it('detects collinear points strictly between endpoints and preserves turn/backtrack points', () => {
    expect(isCollinearBetween({ x: 0, y: 0 }, { x: 70, y: 70 }, { x: 140, y: 140 })).toBe(true);
    expect(isCollinearBetween({ x: 0, y: 0 }, { x: 70, y: 0 }, { x: 210, y: 0 })).toBe(true);
    // Turn point
    expect(isCollinearBetween({ x: 0, y: 0 }, { x: 70, y: 0 }, { x: 70, y: 70 })).toBe(false);
    // Backtrack point (outside segment)
    expect(isCollinearBetween({ x: 0, y: 0 }, { x: 140, y: 0 }, { x: 70, y: 0 })).toBe(false);
  });

  it('prunes redundant collinear waypoints (both manual and auto) and updates auto indices', () => {
    const waypoints = [{ x: 0, y: 0 }, { x: 70, y: 0 }, { x: 140, y: 0 }, { x: 140, y: 70 }];
    const auto = new Set<number>([2]);
    pruneCollinearWaypoints(waypoints, { x: 140, y: 140 }, auto);
    expect(waypoints).toEqual([{ x: 0, y: 0 }, { x: 140, y: 0 }]);
    expect(auto).toEqual(new Set([1]));
  });
});
