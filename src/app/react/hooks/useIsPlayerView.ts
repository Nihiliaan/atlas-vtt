import { useAtlasStore } from '../ViewStoreContext';

/** Any view object that can name its type; an `AtlasView` or the UI context's view. */
interface Viewish {
  getViewType?(): string;
}

/**
 * Whether this view is one players look at: the store's verdict is authoritative (the remote
 * view's store says player from birth), and the legacy `atlas-vtt-player` type stays for a
 * view type nothing registers anymore. The one criterion every player-facing gate reads, so
 * the surfaces cannot drift apart again (the main toolbar once read only the type and showed
 * the GM's whole bar in a remote view).
 */
export function useIsPlayerView(view?: Viewish | null): boolean {
  const storeIsPlayerView = useAtlasStore(state => state.isPlayerView);
  return storeIsPlayerView || view?.getViewType?.() === 'atlas-vtt-player';
}
