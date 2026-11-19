import type { DisposerSet } from './disposers';
import type { TrackedMapView, ViewTracker } from './viewTracker';
import type { Disposer, ViewId } from './types/common';
import type { LightingApi, PlayerVisibility } from './types/lighting';

const UNLIT: PlayerVisibility = Object.freeze({ status: 'unlit' });
const PENDING: PlayerVisibility = Object.freeze({ status: 'pending' });

/**
 * The view's player visibility, fail closed: whatever Atlas cannot tell yet is `pending`, which
 * shows players nothing. An unlit scene (the scene's lighting disabled) hides nothing and reads
 * `unlit`. A lit scene whose per-cell picture is not worked out by a CPU query yet (Atlas's engine
 * draws it on the GPU; the raster over its pure vision rules is a later step) stays `pending` —
 * players who render the scene themselves (remote view) never read this.
 */
function visibilityOf(view: TrackedMapView): PlayerVisibility {
  const state = view.atlasStore.getState();
  if (!state.mapLoaded || state.isMapLoading) return PENDING;
  if (!state.lighting.enabled) return UNLIT;
  // A lit scene: the per-token perception and the darkness raster are not worked out here yet.
  return PENDING;
}

/** An extension's callback must never throw into the GM's lighting or the store's subscribers. */
function guarded(listener: () => void): () => void {
  return () => {
    try {
      listener();
    } catch (error) {
      console.error('[Atlas API] A lighting listener failed:', error);
    }
  };
}

/** The store fields whose change may change the answer. */
const WATCHED = ['lighting', 'exploredMask', 'exploredEdits', 'isMapLoading', 'mapLoaded'] as const;

export function lightingApi(tracker: ViewTracker, disposers: DisposerSet): LightingApi {
  return Object.freeze({
    // The superset marker: this Atlas's snapshots ship the scene's raw lighting inputs.
    nativeLighting: true as const,
    playerVisibility: (viewId: ViewId): PlayerVisibility => {
      const view = tracker.view(viewId);
      if (!view) return PENDING;
      try {
        return visibilityOf(view);
      } catch (error) {
        // Whatever fails while the view is read, players are shown nothing.
        console.error('[Atlas API] Player visibility could not be worked out:', error);
        return PENDING;
      }
    },
    watch: (viewId: ViewId, listener: () => void): Disposer => {
      const view = tracker.view(viewId);
      if (!view) return disposers.add(() => undefined);
      let active = true;
      const call = guarded(() => { if (active) listener(); });
      const unsubscribe = view.atlasStore.subscribe((state, previous) => {
        if (WATCHED.some((key) => state[key] !== previous[key])) call();
      });
      let cancelClose: () => void = () => undefined;
      // The view going away ends the watch too, so a closed view is never retained.
      const dispose = disposers.add(() => {
        active = false;
        cancelClose();
        unsubscribe();
      });
      cancelClose = tracker.onClose(viewId, dispose);
      return dispose;
    },
  });
}
