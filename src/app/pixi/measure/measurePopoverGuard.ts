import { levelObjects } from '../../levels/levelObjects';
import { isMirrorMeasure } from '../../measure/mirrorMeasures';
import { readMeasure } from '../../measure/keptMeasures';
import type { KeptMeasure } from '../../measure/measureTypes';
import type { UISlice } from '../../stores/uiSlice';
import type { ViewState } from '../../types/viewState';

/** What says whether a kept measurement can be edited. */
export type MeasureEditState = Pick<ViewState, 'objects' | 'levels' | 'viewedLevel' | 'isGMView' | 'isMapLoading' | 'isPlayerView'>;

/** The kept measurement `id` on the level shown, as it is read; null when it is gone or is none. */
export function keptMeasure(state: Pick<MeasureEditState, 'objects' | 'levels' | 'viewedLevel'>, id: string): KeptMeasure | null {
  return readMeasure(id, levelObjects(state).measures?.[id]);
}

/** Whether a kept measurement's popover may stay open: any kept measurement on the level shown
 * (editors see the full form; read-only lookers see the local ignore action). */
export function mayOpenMeasurePopover(state: MeasureEditState, id: string): boolean {
  return !!keptMeasure(state, id) && !state.isMapLoading;
}

/** A kept measurement's handle and popover need the measurement on the level shown, and the editor's
 * permission (v4: measures and drawings are out of the GM view's scope — the session view edits them
 * as the GM's view does): a GM's map view edits anything; a players' view edits the mirrors its
 * player keeps. */
export function mayEditMeasure(state: MeasureEditState, id: string): boolean {
  if (!mayOpenMeasurePopover(state, id)) return false;
  if (!state.isPlayerView) return true;
  return isMirrorMeasure(id);
}

/**
 * Closes the popover of a kept measurement that can no longer be shown: deleted or cleared,
 * taken away by undo, or on a level the view no longer shows. Called on every store change.
 */
export function closeStaleMeasurePopover(state: MeasureEditState & Pick<UISlice, 'measurePopover' | 'closeMeasurePopover'>): void {
  if (state.measurePopover && !mayOpenMeasurePopover(state, state.measurePopover)) state.closeMeasurePopover();
}
