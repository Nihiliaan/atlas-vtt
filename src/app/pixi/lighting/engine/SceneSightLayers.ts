import { Container } from 'pixi.js';
import type { Sight } from '../../../vision/sight';
import { destroyTree } from '../../utils/destroyTree';
import type { PierceShape } from './DarknessMap';
import type { LightingMode } from './compositeFilter';
import { pierceShapes, sightFromOutside } from './senseDrawing';
import { SightMeshes } from './SightMeshes';
import type { EngineScene } from './types';

/** What picture a frame draws: the composite's two looks, plus the solo preview's, which draws as the players' one. */
export type SightFrameMode = LightingMode | 'solo';

interface FrameSight {
  meshes: SightMeshes;
  sight: Sight;
  spots: EngineScene['spots'];
  radius: number;
  outside: readonly PierceShape[];
  pierce: readonly PierceShape[];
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

  update(scene: EngineScene): void {
    const unlimited = unlimitedOn(scene.bounds);
    const sight = scene.playerSight ?? scene.sight;
    const spots = scene.playerSpots ?? scene.spots;
    // Both frames hold the players' shapes, though only their picture reads them: switching frames then has nothing to draw anew.
    if (this.outside?.sight !== sight) this.outside = { sight, shapes: sightFromOutside(sight) };
    const outside = this.outside.shapes;
    this.gm = this.updateFrame(this.gm, scene.sight, scene.spots, scene.sightRadius, unlimited, outside);
    if (sight === scene.sight && spots === scene.spots) {
      this.player?.meshes.destroy();
      this.player = null;
    } else {
      this.player = this.updateFrame(this.player, sight, spots, scene.sightRadius, unlimited, outside);
    }
    this.solo = this.updateSolo(scene, unlimited, outside);
  }

  select(mode: SightFrameMode): Pick<FrameSight, 'sight' | 'spots' | 'pierce'> | null {
    if (!this.gm) return null;
    const selected = mode === 'solo' && this.solo ? this.solo : mode === 'player' && this.player ? this.player : this.gm;
    this.gm.meshes.view.visible = selected === this.gm;
    if (this.player) this.player.meshes.view.visible = selected === this.player;
    if (this.solo) this.solo.meshes.view.visible = selected === this.solo;
    return selected;
  }

  clear(): void {
    this.gm?.meshes.destroy();
    this.player?.meshes.destroy();
    this.solo?.meshes.destroy();
    this.gm = null;
    this.player = null;
    this.solo = null;
    this.outside = null;
  }

  destroy(): void {
    this.clear();
    destroyTree(this.view);
  }

  private updateFrame(frame: FrameSight | null, sight: Sight, spots: EngineScene['spots'], radius: number, unlimited: number, outside: readonly PierceShape[]): FrameSight {
    if (!frame) {
      const meshes = new SightMeshes();
      this.view.addChild(meshes.view);
      meshes.draw(sight, radius, unlimited);
      meshes.drawSpots(sight.all ? [] : spots ?? []);
      return { meshes, sight, spots, radius, outside, pierce: darknessShapes(sight, spots, outside) };
    }
    const sightChanged = sight !== frame.sight;
    const spotsChanged = spots !== frame.spots;
    if (sightChanged || radius !== frame.radius) frame.meshes.draw(sight, radius, unlimited);
    if (spotsChanged || sight.all !== frame.sight.all) frame.meshes.drawSpots(sight.all ? [] : spots ?? []);
    if (sightChanged || spotsChanged || outside !== frame.outside) frame.pierce = darknessShapes(sight, spots, outside);
    frame.sight = sight;
    frame.spots = spots;
    frame.radius = radius;
    frame.outside = outside;
    return frame;
  }

  /** The preview of one token's perspective: a frame of its own while the scene holds one, none while it shares the GM's. */
  private updateSolo(scene: EngineScene, unlimited: number, outside: readonly PierceShape[]): FrameSight | null {
    const { soloSight } = scene;
    if (!soloSight || soloSight === scene.sight) {
      if (this.solo) {
        this.solo.meshes.destroy();
        this.solo = null;
      }
      return null;
    }
    return this.updateFrame(this.solo, soloSight, scene.soloSpots ?? scene.spots, scene.sightRadius, unlimited, outside);
  }
}
