import type { Disposer, ViewId } from './common';

/** How well a point is lit. `magical-dark` is inside a source of magical darkness that no light there outranks. */
export type LightLevel = 'bright' | 'dim' | 'dark' | 'magical-dark';

/** How the player window's lighting perceives a token. */
export type Perception = 'seen' | 'sensed' | 'unseen';

/** Options of `lighting.playerVisibility`; the darkness raster's resolution, in cells per side. */
export interface PlayerVisibilityOptions {
  maxCellsPerSide?: number;
}

/**
 * What the GM's player window shows of the view's lit scene, and nothing more. Never includes
 * walls, lights, polygons or sight: only what they decide. A frozen copy.
 */
export type PlayerVisibility =
  /** Lighting hides nothing: dynamic lighting off, or the scene unlit. */
  | { readonly status: 'unlit' }
  /**
   * Sight is not worked out for the scene the store holds (loading, a tab switch), or the per-cell
   * picture is not available yet. Fail closed: show players nothing. `watch` fires when it is ready.
   */
  | { readonly status: 'pending' }
  | {
      readonly status: 'ready';
      /**
       * How the window's lighting perceives each token; a token absent here is 'unseen'. By lighting only: a token the
       * GM hid can read 'seen' here, so apply `hidden` and fog yourself, as you do when the answer is `unlit`.
       */
      readonly tokens: Readonly<Record<string, Perception>>;
      /**
       * Where the player window shows the map, cell by cell (1 = shown), explored memory included. Cells are
       * `cellSize` world pixels square from the map's top-left corner, row by row; `shown` is a fresh copy on every call.
       */
      readonly darkness: {
        readonly cellSize: number;
        readonly cols: number;
        readonly rows: number;
        readonly shown: Uint8Array;
      };
      /** The window shows explored memory where no token sees. */
      readonly showsExplored: boolean;
    };

export interface LightingApi {
  /**
   * What the GM's player window shows of the view's lit scene, and nothing more. Never throws: an unknown view,
   * or anything Atlas cannot tell yet, is `pending`. Never includes walls, lights, polygons or sight.
   */
  playerVisibility(viewId: ViewId, options?: PlayerVisibilityOptions): PlayerVisibility;
  /**
   * Called when what `playerVisibility` returns may have changed (the scene's lighting, the map's
   * load state). Runs guarded; ends when the view closes. An unknown view gives a disposer that does nothing.
   */
  watch(viewId: ViewId, listener: () => void): Disposer;
  /**
   * Beyond the vendor shape (a deliberate superset, recorded as a deviation): true when this Atlas's scene
   * snapshots ship the raw lighting inputs (`SceneSnapshot.objects.walls` and friends), so a session owner
   * lights the scene on the player's own engine instead of asking for the visibility answer. A lighting
   * namespace without it is not this Atlas's, whatever else it answers.
   */
  readonly nativeLighting: true;
}
