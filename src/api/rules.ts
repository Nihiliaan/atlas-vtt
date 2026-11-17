import type { App } from 'obsidian';
import { resolveMeasurementSettings } from '../app/grid/measurementFormat';
import { collectionConeAngle } from '../app/gameSystems/coneAngle';
import { DEFAULT_DICE_RULES } from '../app/gameSystems/diceRules';
import { mapResources } from '../app/resources/collectionResources';
import { mapInitiativeRules } from '../app/services/mapInitiativeRules';
import { mapRules, rulesLookup } from '../app/services/mapRules';
import { SystemPresetFiles } from '../app/services/systemPresets/SystemPresetFiles';
import { AssetService } from '../app/services/AssetService';
import type { ApiEvents } from './events';
import { frozenCopy } from './frozen';
import type { MapRules, RulesApi } from './types/rules';

/** A deep-frozen copy: nothing in it is Atlas's own state. */
export function rulesOfMap(app: App, mapPath: string | null): MapRules {
  const rules = mapRules(app, mapPath);
  const settings = rules.settings;
  return frozenCopy<MapRules>({
    collectionId: mapPath ? AssetService.getInstance(app).getCollectionForMap(mapPath) : null,
    gridDefaults: settings?.gridDefaults ?? null,
    measurement: {
      ...resolveMeasurementSettings(settings?.gridDefaults, null),
      coneAngle: collectionConeAngle(settings?.gridDefaults, settings?.systemPresetId),
    },
    resources: mapResources(rulesLookup(app), mapPath),
    conditions: settings?.conditions ?? [],
    initiative: mapInitiativeRules(app, mapPath),
    dice: settings?.dice ?? DEFAULT_DICE_RULES,
  });
}

export function rulesApi(app: App): RulesApi {
  return Object.freeze({ forMap: (mapPath: string | null): MapRules => rulesOfMap(app, mapPath) });
}

/**
 * `rules-changed` for collection settings saves (with the collection id) and for edits of the user's
 * system presets (null: any collection may differ). Returns the stop.
 *
 * With `indexSettled` false it also reports (null) once the asset index has loaded, and logs a failed load;
 * the publisher passes true, having awaited the index itself, so nothing retries a failed load.
 */
export function watchRules(app: App, events: ApiEvents, indexSettled = false): () => void {
  let live = true;
  const ref = app.workspace.on('atlas-vtt:collection-settings-changed', (collectionId: string) => {
    if (live) events.emit('rules-changed', collectionId ?? null);
  });
  const stopPresets = SystemPresetFiles.forApp(app)?.onChange(() => {
    if (live) events.emit('rules-changed', null);
  });
  if (!indexSettled) {
    AssetService.getInstance(app).initialize().then(
      () => { if (live) events.emit('rules-changed', null); },
      (error: unknown) => { console.error('[Atlas API] The asset index failed to load:', error); },
    );
  }
  return (): void => {
    live = false;
    app.workspace.offref(ref);
    stopPresets?.();
  };
}
