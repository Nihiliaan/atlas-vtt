/**
 * The pixel offset of one keyboard step of a cell: squares step cell-wise on the
 * arrows; hexes have six neighbours, and the arrows walk them as a rhombus —
 * ← → along one axis, ↑ ↓ along the other, and ↑+→ / ↓+← the two slanting
 * neighbours between. The combinations left (↑+←, ↓+←… the same-signed diagonals)
 * name no single hex, so they move nothing.
 */

import { axialToPixel, createHexLayout, isHexGridType, type AxialCoord, type Point } from './hexGeometry';
import type { GridType } from './GridSystem';

/** The pixel offset of one step, or null where the grid has no neighbour that way. */
export function keyboardStepOffset(type: GridType | undefined, size: number, dx: number, dy: number): Point | null {
  if (dx === 0 && dy === 0) return null;
  if (!isHexGridType(type)) return { x: dx * size, y: dy * size };
  // Both hex orientations share the axial table: the arrows name the neighbour (dx, dy), save the same-signed diagonals.
  if (dx === dy) return null;
  const hex: AxialCoord = { q: dx, r: dy };
  const layout = createHexLayout(type, size, 0, 0);
  const origin = axialToPixel(layout, { q: 0, r: 0 });
  const centre = axialToPixel(layout, hex);
  return { x: centre.x - origin.x, y: centre.y - origin.y };
}
