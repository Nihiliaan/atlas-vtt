import type { WallInput } from '../types/wallTypes';
import type { RoomArea } from './rooms';
import { edgesWithShapeOnLeft } from './wallSides';

/**
 * The walls of a shape's outline alone: every edge oriented so the shape's inside lies to its left
 * (`edgesWithShapeOnLeft`), as ordinary solid walls, saying nothing of the floor or the rock about
 * them — rooms drawn this way show like walls drawn by hand, and stand beside whatever is drawn
 * beside them, where the rooms mode's carving would clear the shape's inside (`wallCarving`).
 */
export function wallsFromShape(area: RoomArea, chainId: string): WallInput[] {
  return edgesWithShapeOnLeft(area).map(({ p1, p2 }) => ({ type: 'solid', closed: true, chainId, p1, p2 }));
}
