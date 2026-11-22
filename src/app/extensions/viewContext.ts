import type { ViewContext } from '../../api/types/ui';
import { REMOTE_VIEW_TYPE } from '../remote-view/remoteViewType';


/** What a slot callback is told about the view it is drawn or run in. */
export function viewContextOf(
  view: { viewId: string; getViewType(): string },
  store: { getState(): { isPlayerView: boolean } },
): ViewContext {
  return {
    viewId: view.viewId,
    kind: view.getViewType?.() === REMOTE_VIEW_TYPE ? 'remote' : 'map',
    isPlayerView: store.getState().isPlayerView,
  };
}
