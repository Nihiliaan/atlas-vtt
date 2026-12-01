import type { StoreApi } from 'zustand';
import type { ContextMenuEntry, MenuStepper } from './AtlasContextMenu';
import type { MeasurementSettings } from '../../../grid/measurementFormat';
import { levelObjects } from '../../../levels/levelObjects';
import {
  countsHeight,
  groundHeightAtFootprint,
  isTokenOnGround,
  manualHeightPatch,
  MAX_TOKEN_HEIGHT,
  onGroundPatch,
  signedHeight,
  steppedHeight,
  tokenHeight,
} from '../../../measure/tokenHeight';
import { effectiveTerrainIndex } from '../../../terrain/effectiveTerrain';
import { EYE_HEIGHT_PRESETS, tokenEyeElevation, type EyeHeightPresetId } from '../../../vision/eyeElevation';
import type { ViewAtlasState } from '../../../storeFactory';
import { t } from '../../../i18n';

type HeightStore = Pick<StoreApi<ViewAtlasState>, 'getState' | 'subscribe'>;

/**
 * "Height" for the tokens `tokenIds` (the selection, or the token clicked): − value + in steps of
 * one cell's distance, or from range band to range band where the map measures in those, each
 * token from its own height, and a row that puts them all on the floor. Below the floor is a
 * height too (a pit, a swimmer). Every step is one store write, so one undo step. The submenu
 * stays open and follows the tokens.
 */
export function tokenHeightSubmenu(store: HeightStore, tokenIds: readonly string[], measurement: () => MeasurementSettings): ContextMenuEntry | null {
  if (!countsHeight(measurement())) return null;
  const heightsNow = (): number[] => {
    const tokens = store.getState().objects.tokens;
    return tokenIds.flatMap((id) => (tokens[id] ? [tokenHeight(tokens[id])] : []));
  };
  const setHeights = (next: (height: number) => number): void => {
    const state = store.getState();
    state.updateTokens(tokenIds.flatMap((id) => {
      const token = state.objects.tokens[id];
      return token ? [{ id, changes: manualHeightPatch(next(tokenHeight(token))) }] : [];
    }));
  };
  const putOnGround = (): void => {
    const state = store.getState();
    const grid = state.grid;
    const terrain = effectiveTerrainIndex(grid, levelObjects(state));
    const snaps = grid?.snapToGrid ?? true;
    state.updateTokens(tokenIds.flatMap((id) => {
      const token = state.objects.tokens[id];
      if (!token) return [];
      const groundElev = grid ? groundHeightAtFootprint(grid, token, token.size || 1, terrain, snaps) : 0;
      return [{ id, changes: onGroundPatch(groundElev) }];
    }));
  };
  const setOffGround = (): void => {
    const state = store.getState();
    state.updateTokens(tokenIds.flatMap((id) => (
      state.objects.tokens[id] ? [{ id, changes: { onGround: false } }] : []
    )));
  };
  const children = (): ContextMenuEntry[] => {
    const settings = measurement();
    const heights = heightsNow();
    const tokens = store.getState().objects.tokens;
    const allOnGround = tokenIds.every((id) => {
      const tok = tokens[id];
      return tok ? isTokenOnGround(tok) : true;
    });
    const allOffGround = tokenIds.every((id) => {
      const tok = tokens[id];
      return tok ? !isTokenOnGround(tok) : false;
    });
    const step = (steps: number): void => setHeights((height) => steppedHeight(height, steps, settings));
    const firstTok = tokenIds.map((id) => tokens[id]).find(Boolean);
    const eyeElev = firstTok ? Math.round(tokenEyeElevation(firstTok, { unitDistance: settings.unitDistance }) * 10) / 10 : 0;
    const currentPreset: EyeHeightPresetId = firstTok?.eyeHeightPreset ?? 'standing';
    const setPreset = (preset: EyeHeightPresetId): void => {
      const s = store.getState();
      s.updateTokens(tokenIds.flatMap((id) => (
        s.objects.tokens[id] ? [{ id, changes: { eyeHeightPreset: preset === 'standing' ? undefined : preset } }] : []
      )));
    };
    return [
      { type: 'item', label: t('token.height'), keepOpen: true, onClick: () => undefined, stepper: heightStepper(heights, settings, step) },
      { type: 'item', label: t('token.onTheFloor'), keepOpen: true, disabled: allOnGround, onClick: putOnGround },
      { type: 'item', label: 'Off ground', keepOpen: true, disabled: allOffGround, onClick: setOffGround },
      {
        type: 'submenu',
        label: `Eye (${signedHeight(eyeElev, settings)})`,
        children: () => EYE_HEIGHT_PRESETS.map((p) => ({
          type: 'item' as const,
          label: p.id === 'standing' ? 'Standing' : p.id === 'crouching' ? 'Crouching' : 'Prone',
          checked: currentPreset === p.id,
          keepOpen: true,
          onClick: () => setPreset(p.id),
        })),
      },
    ];
  };
  const subscribe = (onChange: () => void): (() => void) =>
    store.subscribe((state, previous) => {
      if (state.objects.tokens !== previous.objects.tokens) onChange();
    });
  return { type: 'submenu', label: t('token.height'), icon: 'move-vertical', children, subscribe };
}

/** The shared height, or its range where the tokens differ ("10ft–30ft"). */
function heightStepper(heights: readonly number[], settings: MeasurementSettings, step: (steps: number) => void): MenuStepper {
  const low = heights.length > 0 ? Math.min(...heights) : 0;
  const high = heights.length > 0 ? Math.max(...heights) : 0;
  return {
    value: low === high ? signedHeight(low, settings) : `${signedHeight(low, settings)}–${signedHeight(high, settings)}`,
    label: t('token.height'),
    canDecrement: heights.some((height) => height > -MAX_TOKEN_HEIGHT),
    onDecrement: () => step(-1),
    onIncrement: () => step(1),
  };
}
