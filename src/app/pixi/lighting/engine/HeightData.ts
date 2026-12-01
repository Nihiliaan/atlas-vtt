import { BufferImageSource, Texture } from 'pixi.js';
import type { GridGeometry } from '../../../grid/gridDistance';
import { splitBlocking } from '../../../lighting/segments';
import { terrainElevationAtCell, type TerrainIndex } from '../../../terrain/terrainGrid';
import type { WallChannel, WallSegment } from '../../../types/wallTypes';
import { wallElevationInterval } from '../../../vision/wallHeight';
import type { MapBounds } from '../../../vision/visibility';

const INF_CLAMP = 1e6;

function packFiniteWalls(walls: readonly WallSegment[]): { texture: Texture; count: number } | null {
  if (walls.length === 0) return null;
  const count = walls.length;
  const data = new Float32Array(count * 2 * 4);
  for (let i = 0; i < count; i++) {
    const wall = walls[i]!;
    const interval = wallElevationInterval(wall);
    const bot = interval ? Math.max(-INF_CLAMP, interval.bottom) : -INF_CLAMP;
    const top = interval ? Math.min(INF_CLAMP, interval.top) : INF_CLAMP;
    const dir = wall.direction === 'left' ? 1 : wall.direction === 'right' ? -1 : 0;
    const base = i * 8;
    data[base] = wall.p1.x;
    data[base + 1] = wall.p1.y;
    data[base + 2] = wall.p2.x;
    data[base + 3] = wall.p2.y;
    data[base + 4] = bot;
    data[base + 5] = top;
    data[base + 6] = dir;
    data[base + 7] = 1;
  }
  const source = new BufferImageSource({
    resource: data,
    width: count * 2,
    height: 1,
    format: 'rgba32float',
    scaleMode: 'nearest',
    addressMode: 'clamp-to-edge',
    alphaMode: 'no-premultiply-alpha',
    autoGenerateMipmaps: false,
  });
  return { texture: new Texture({ source }), count };
}

function packTerrain(terrain: TerrainIndex | undefined, grid: GridGeometry | undefined, bounds: MapBounds): { texture: Texture; rect: [number, number, number, number] } | null {
  if (!terrain || terrain.cells.length === 0 || !grid || !(grid.size > 0)) return null;
  const ox = grid.offsetX ?? 0;
  const oy = grid.offsetY ?? 0;
  const s = grid.size;
  const minCol = Math.floor((0 - ox) / s);
  const minRow = Math.floor((0 - oy) / s);
  const maxCol = Math.ceil((bounds.width - ox) / s);
  const maxRow = Math.ceil((bounds.height - oy) / s);
  const cols = Math.max(1, maxCol - minCol);
  const rows = Math.max(1, maxRow - minRow);
  const data = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      data[r * cols + c] = terrainElevationAtCell(terrain, minCol + c, minRow + r);
    }
  }
  const source = new BufferImageSource({
    resource: data,
    width: cols,
    height: rows,
    format: 'r32float',
    scaleMode: 'nearest',
    addressMode: 'clamp-to-edge',
    alphaMode: 'no-premultiply-alpha',
    autoGenerateMipmaps: false,
  });
  return { texture: new Texture({ source }), rect: [ox + minCol * s, oy + minRow * s, cols * s, rows * s] };
}

function zeroFloatTexture(): Texture {
  const source = new BufferImageSource({
    resource: new Float32Array(4),
    width: 1,
    height: 1,
    format: 'rgba32float',
    scaleMode: 'nearest',
    addressMode: 'clamp-to-edge',
    alphaMode: 'no-premultiply-alpha',
    autoGenerateMipmaps: false,
  });
  return new Texture({ source });
}

export interface HeightChannelData {
  readonly texture: Texture;
  readonly count: number;
}

/**
 * Owns the GPU textures for terrain ground elevation and finite-height walls (`light` and `sight`).
 */
export class HeightData {
  readonly placeholder: Texture = zeroFloatTexture();
  private terrainTex: Texture | null = null;
  private terrainRect: [number, number, number, number] = [0, 0, 1, 1];
  private lightPack: { texture: Texture; count: number } | null = null;
  private sightPack: { texture: Texture; count: number } | null = null;
  private lastWalls: readonly WallSegment[] | null = null;
  private lastTerrain: TerrainIndex | undefined = undefined;
  private lastGrid: GridGeometry | undefined = undefined;
  /** Incremented whenever terrain or finite walls change so TileCache/SightMeshes know to rebuild. */
  version = 0;

  get hasTerrain(): boolean {
    return this.terrainTex !== null;
  }

  terrainTexture(): Texture {
    return this.terrainTex ?? this.placeholder;
  }

  terrainBounds(): readonly [number, number, number, number] {
    return this.terrainRect;
  }

  channel(channel: WallChannel): HeightChannelData {
    const pack = channel === 'light' ? this.lightPack : (this.sightPack ?? this.lightPack);
    return pack ?? { texture: this.placeholder, count: 0 };
  }

  update(walls: readonly WallSegment[], terrain: TerrainIndex | undefined, grid: GridGeometry | undefined, bounds: MapBounds): boolean {
    let changed = false;
    if (walls !== this.lastWalls) {
      this.lastWalls = walls;
      this.lightPack?.texture.destroy(true);
      this.sightPack?.texture.destroy(true);
      const lightFinite = splitBlocking(walls, 'light').finite;
      const sightFinite = splitBlocking(walls, 'sight').finite;
      this.lightPack = packFiniteWalls(lightFinite);
      const sameLists = lightFinite.length === sightFinite.length && lightFinite.every((w, i) => w === sightFinite[i]);
      this.sightPack = sameLists ? null : packFiniteWalls(sightFinite);
      changed = true;
    }
    if (terrain !== this.lastTerrain || grid !== this.lastGrid) {
      this.lastTerrain = terrain;
      this.lastGrid = grid;
      this.terrainTex?.destroy(true);
      const packed = packTerrain(terrain, grid, bounds);
      this.terrainTex = packed?.texture ?? null;
      this.terrainRect = packed?.rect ?? [0, 0, bounds.width || 1, bounds.height || 1];
      changed = true;
    }
    if (changed) this.version++;
    return changed;
  }

  destroy(): void {
    this.terrainTex?.destroy(true);
    this.lightPack?.texture.destroy(true);
    this.sightPack?.texture.destroy(true);
    this.placeholder.destroy(true);
    this.terrainTex = null;
    this.lightPack = null;
    this.sightPack = null;
  }
}
