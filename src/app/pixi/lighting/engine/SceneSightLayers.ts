import { Container, Matrix, Sprite, type Renderer, type RenderTexture } from 'pixi.js';
import type { Sight } from '../../../vision/sight';
import type { MapBounds } from '../../../vision/visibility';
import { destroyTree } from '../../utils/destroyTree';
import type { PierceShape } from './DarknessMap';
import type { LightingMode } from './compositeFilter';
import { createTarget } from './gpu';
import { pierceShapes, sightFromOutside } from './senseDrawing';
import { SightMeshes } from './SightMeshes';
import type { HeightData } from './HeightData';
import type { EngineScene } from './types';

/** What picture a frame draws: the composite's two looks, plus the solo preview's, which draws as the players' one. */
export type SightFrameMode = LightingMode | 'solo';

interface FrameSight {
  meshes: SightMeshes;
  sight: Sight;
  spots: EngineScene['spots'];
  radius: number;
  heightVersion: number;
  outside: readonly PierceShape[];
  pierce: readonly PierceShape[];
  cachedTex: RenderTexture | null;
  cachedSprite: Sprite | null;
  cachedSize: { width: number; height: number; texel: number } | null;
}

/** What a sense without a range is given on a map of `bounds`: its diagonal (`sightSources`). */
function unlimitedOn(bounds: EngineScene['bounds']): number {
  return Math.hypot(bounds.width, bounds.height);
}

/** What a frame draws into the darkness map. */
function darknessShapes(sight: Sight, spots: EngineScene['spots'], outside: readonly PierceShape[]): PierceShape[] {
  return [...pierceShapes(sight, sight.all ? [] : spots), ...outside];
}

/** Keeps both current frame pictures ready, so mirroring switches no geometry. */
export class SceneSightLayers {
  /**
   * Its own render group: the meshes change with every step of a drag, and a child added or
   * removed makes PIXI rebuild the whole group it lies in, which was the viewport's.
   */
  readonly view = new Container({ label: 'frameSight', isRenderGroup: true });
  private gm: FrameSight | null = null;
  private player: FrameSight | null = null;
  private solo: FrameSight | null = null;
  private outside: { sight: Sight; shapes: readonly PierceShape[] } | null = null;

  constructor(private readonly renderer?: Renderer) {}

  update(scene: EngineScene, heightData?: HeightData): void {
    const unlimited = unlimitedOn(scene.bounds);
    const sight = scene.playerSight ?? scene.sight;
    const spots = scene.playerSpots ?? scene.spots;
    // Both frames hold the players' shapes, though only their picture reads them: switching frames then has nothing to draw anew.
    if (this.outside?.sight !== sight) this.outside = { sight, shapes: sightFromOutside(sight) };
    const outside = this.outside.shapes;
    this.gm = this.updateFrame(this.gm, scene.sight, scene.spots, scene.sightRadius, unlimited, scene.bounds, outside, heightData);
    if (sight === scene.sight && spots === scene.spots) {
      this.destroyFrame(this.player);
      this.player = null;
    } else {
      this.player = this.updateFrame(this.player, sight, spots, scene.sightRadius, unlimited, scene.bounds, outside, heightData);
    }
    this.solo = this.updateSolo(scene, unlimited, outside, heightData);
  }

  select(mode: SightFrameMode): Pick<FrameSight, 'sight' | 'spots' | 'pierce'> | null {
    if (!this.gm) return null;
    const selected = mode === 'solo' && this.solo ? this.solo : mode === 'player' && this.player ? this.player : this.gm;
    this.setFrameVisible(this.gm, selected === this.gm);
    if (this.player) this.setFrameVisible(this.player, selected === this.player);
    if (this.solo) this.setFrameVisible(this.solo, selected === this.solo);
    return selected;
  }

  clear(): void {
    this.destroyFrame(this.gm);
    this.destroyFrame(this.player);
    this.destroyFrame(this.solo);
    this.gm = null;
    this.player = null;
    this.solo = null;
    this.outside = null;
  }

  destroy(): void {
    this.clear();
    destroyTree(this.view);
  }

  private setFrameVisible(frame: FrameSight, visible: boolean): void {
    if (frame.cachedSprite) {
      frame.cachedSprite.visible = visible && !frame.sight.all;
      frame.meshes.view.visible = false;
    } else {
      frame.meshes.view.visible = visible;
    }
  }

  private destroyFrame(frame: FrameSight | null): void {
    if (!frame) return;
    frame.cachedSprite?.removeFromParent();
    frame.cachedSprite?.destroy();
    frame.cachedTex?.destroy(true);
    frame.meshes.destroy();
  }

  private bakeCache(frame: FrameSight, bounds: MapBounds): void {
    const renderer = this.renderer;
    if (!renderer || frame.sight.all || bounds.width <= 0 || bounds.height <= 0) {
      if (frame.cachedSprite) frame.cachedSprite.visible = false;
      return;
    }
    const texel = Math.max(1, Math.min(2, Math.max(bounds.width, bounds.height) / 1024));
    const w = Math.max(1, Math.ceil(bounds.width / texel));
    const h = Math.max(1, Math.ceil(bounds.height / texel));
    const sameSize = frame.cachedSize && frame.cachedSize.width === w && frame.cachedSize.height === h;
    if (!frame.cachedTex || !sameSize) {
      frame.cachedTex?.destroy(true);
      frame.cachedTex = createTarget(w, h, 'rgba8unorm', 'linear');
      frame.cachedSize = { width: w, height: h, texel };
      if (!frame.cachedSprite) {
        frame.cachedSprite = new Sprite(frame.cachedTex);
        frame.cachedSprite.eventMode = 'none';
        this.view.addChild(frame.cachedSprite);
      } else {
        frame.cachedSprite.texture = frame.cachedTex;
      }
      frame.cachedSprite.width = w * texel;
      frame.cachedSprite.height = h * texel;
    }
    frame.meshes.view.visible = true;
    renderer.render({
      container: frame.meshes.view,
      target: frame.cachedTex,
      clear: true,
      clearColor: [0, 0, 0, 0],
      transform: new Matrix(1 / texel, 0, 0, 1 / texel, 0, 0),
    });
    frame.meshes.view.visible = false;
    frame.cachedSprite!.visible = true;
  }

  private updateFrame(
    frame: FrameSight | null,
    sight: Sight,
    spots: EngineScene['spots'],
    radius: number,
    unlimited: number,
    bounds: MapBounds,
    outside: readonly PierceShape[],
    heightData?: HeightData,
  ): FrameSight {
    const hv = heightData?.version ?? 0;
    if (!frame) {
      const meshes = new SightMeshes();
      if (!this.renderer) this.view.addChild(meshes.view);
      meshes.draw(sight, radius, unlimited, heightData);
      meshes.drawSpots(sight.all ? [] : spots ?? []);
      const created: FrameSight = {
        meshes,
        sight,
        spots,
        radius,
        heightVersion: hv,
        outside,
        pierce: darknessShapes(sight, spots, outside),
        cachedTex: null,
        cachedSprite: null,
        cachedSize: null,
      };
      this.bakeCache(created, bounds);
      return created;
    }
    const sightChanged = sight !== frame.sight;
    const spotsChanged = spots !== frame.spots;
    const boundsChanged = !frame.cachedSize || Math.ceil(bounds.width / frame.cachedSize.texel) !== frame.cachedSize.width || Math.ceil(bounds.height / frame.cachedSize.texel) !== frame.cachedSize.height;
    const dirty = sightChanged || radius !== frame.radius || hv !== frame.heightVersion || spotsChanged || sight.all !== frame.sight.all || boundsChanged;
    if (sightChanged || radius !== frame.radius || hv !== frame.heightVersion) {
      frame.meshes.draw(sight, radius, unlimited, heightData);
    }
    if (spotsChanged || sight.all !== frame.sight.all) frame.meshes.drawSpots(sight.all ? [] : spots ?? []);
    if (sightChanged || spotsChanged || outside !== frame.outside) frame.pierce = darknessShapes(sight, spots, outside);
    frame.sight = sight;
    frame.spots = spots;
    frame.radius = radius;
    frame.heightVersion = hv;
    frame.outside = outside;
    if (dirty) this.bakeCache(frame, bounds);
    return frame;
  }

  /** The preview of one token's perspective: a frame of its own while the scene holds one, none while it shares the GM's. */
  private updateSolo(scene: EngineScene, unlimited: number, outside: readonly PierceShape[], heightData?: HeightData): FrameSight | null {
    const { soloSight } = scene;
    if (!soloSight || soloSight === scene.sight) {
      if (this.solo) {
        this.destroyFrame(this.solo);
        this.solo = null;
      }
      return null;
    }
    return this.updateFrame(this.solo, soloSight, scene.soloSpots ?? scene.spots, scene.sightRadius, unlimited, scene.bounds, outside, heightData);
  }
}
