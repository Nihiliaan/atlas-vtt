import { describe, expect, it } from 'vitest';
import { contourBoundarySegments, findTouchingContourIds } from '../contourMerge';
import type { TerrainCell } from '../../types/terrainTypes';

const SQUARE = { type: 'square' as const, size: 10, offsetX: 0, offsetY: 0 };

describe('contourMerge', () => {
  it('detects touching and overlapping contour ids on square and hex grids', () => {
    const cells: TerrainCell[] = [
      { id: '1', kind: 'terrain', col: 0, row: 0, elevation: 5, contourId: 'c1' },
      { id: '2', kind: 'terrain', col: 1, row: 0, elevation: 5, contourId: 'c1' },
      { id: '3', kind: 'terrain', col: 5, row: 5, elevation: 10, contourId: 'c2' },
    ];
    expect(findTouchingContourIds(cells, [{ col: 2, row: 0 }], false, 5)).toEqual(new Set(['c1']));
    // Different target elevation (10) does not merge with elevation-5 c1 (allows nesting)
    expect(findTouchingContourIds(cells, [{ col: 2, row: 0 }], false, 10)).toEqual(new Set());
    expect(findTouchingContourIds(cells, [{ col: 1, row: 0 }, { col: 5, row: 4 }], false)).toEqual(new Set(['c1', 'c2']));
    expect(findTouchingContourIds(cells, [{ col: 10, row: 10 }], false)).toEqual(new Set());
  });

  it('omits internal shared edges when computing merged contour boundary segments', () => {
    // 1x2 horizontal block: 6 outer edges instead of 8
    const segments = contourBoundarySegments(SQUARE, [{ col: 0, row: 0 }, { col: 1, row: 0 }]);
    expect(segments).toHaveLength(6);
  });
});
