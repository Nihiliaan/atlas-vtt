import type { ViewAtlasStore } from '../../storeFactory';
import { setLayerVisibility, type LayerVisibility } from '../playerSafeFrame';

export interface SessionLightingDeps {
  store: ViewAtlasStore;
  /** What a frame for the players changes about the lighting: `playerLightingLayers` of the view. */
  playerLayers: () => LayerVisibility[];
  /** The same layers as the GM sees them, by the active tool and the scene. */
  gmLayers: () => LayerVisibility[];
  /** Whether the canvas shows the GM's preview of one token's perspective instead of the GM's own view. */
  soloActive: () => boolean;
  /** What that preview shows instead: the GM's overlays out, the one token's sight picture in. */
  soloLayers: () => LayerVisibility[];
  /** The layers were set anew. */
  onChange: () => void;
}

/**
 * The players' lighting on the GM's own canvas: in session view (the toolbar's GM view switch
 * off) and while the peek key is held, and the solo preview of one token's perspective over
 * both. It holds what a player frame applies for one capture, read from the same list, so the
 * canvas and the player window cannot show different lighting. A capture made meanwhile finds
 * those layers as it wants them and leaves them alone.
 */
export class SessionLighting {
  private held = false;
  private readonly unsubscribe: () => void;

  constructor(private readonly deps: SessionLightingDeps) {
    this.unsubscribe = deps.store.subscribe((state, previous) => {
      if (state.isGMView !== previous.isGMView || state.soloViewTokenId !== previous.soloViewTokenId) this.sync();
    });
  }

  /** The canvas shows the players' view. */
  get active(): boolean {
    return this.held || !this.deps.store.getState().isGMView;
  }

  /** Whether the peek key holds the players' lighting on the canvas. */
  get peeking(): boolean {
    return this.held;
  }

  setPeeking(held: boolean): void {
    this.held = held;
    this.sync();
  }

  /** Sets the GM's layers, the players' frame's over them, or the solo preview's over both. The players' view wins over a preview: session view and the peek show the aggregate whatever the store still previews. */
  sync(): void {
    const { gmLayers, playerLayers, soloActive, soloLayers, onChange } = this.deps;
    const layers = this.active ? [...gmLayers(), ...playerLayers()] : soloActive() ? soloLayers() : gmLayers();
    setLayerVisibility(layers);
    onChange();
  }

  destroy(): void {
    this.unsubscribe();
  }
}
