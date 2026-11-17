import type { Point } from '../../types/visionTypes';
import type { WallInput } from '../../types/wallTypes';

/**
 * The walls waiting to be pasted. Module state, like the map objects' clipboard
 * (`clipboard/mapClipboard.ts`): shared by every map view of the vault, so walls copied on
 * one map paste onto another. Nothing here touches the system clipboard — walls are the GM's
 * own geometry, and the wall tool stays out of the objects' copy/paste hotkeys.
 */

export interface WallClipboardEntry {
  /** The copied walls, as inputs for new ones, with the geometry they had where they were copied. */
  readonly walls: readonly WallInput[];
  /** The centre of their bounding box: what a paste puts down at the pointer. */
  readonly center: Point;
}

let entry: WallClipboardEntry | null = null;

/** Puts `walls` in the clipboard, centred for a paste; false where there is nothing to copy. */
export function copyWalls(walls: readonly WallInput[]): boolean {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const wall of walls) {
    for (const point of [wall.p1, wall.p2]) {
      minX = Math.min(minX, point.x);
      maxX = Math.max(maxX, point.x);
      minY = Math.min(minY, point.y);
      maxY = Math.max(maxY, point.y);
    }
  }
  if (walls.length === 0 || minX > maxX || minY > maxY) return false;
  entry = {
    walls: walls.map((wall) => ({ ...wall, p1: { ...wall.p1 }, p2: { ...wall.p2 } })),
    center: { x: (minX + maxX) / 2, y: (minY + maxY) / 2 },
  };
  return true;
}

/** The walls waiting to be pasted, or null. */
export function readWallClipboard(): WallClipboardEntry | null {
  return entry;
}
