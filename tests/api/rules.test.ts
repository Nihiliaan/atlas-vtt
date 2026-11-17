import type { App } from 'obsidian';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiEvents } from '../../src/api/events';
import { rulesApi, watchRules } from '../../src/api/rules';
import { DEFAULT_CONE_ANGLE } from '../../src/app/grid/measurementFormat';
import { collectionConeAngle } from '../../src/app/gameSystems/coneAngle';
import { DEFAULT_DICE_RULES } from '../../src/app/gameSystems/diceRules';
import { AssetService } from '../../src/app/services/AssetService';
import { createInMemoryApp } from '../mocks/inMemoryVault';

const MAP = 'atlas-vtt/collections/c1/maps/a.atlasmap';

interface Bus { app: App; trigger(name: string, ...data: unknown[]): void; listeners(): number }

/** The in-memory app's workspace has no event bus, so this gives it a tiny one. */
function appWithBus(): Bus {
  const { app } = createInMemoryApp();
  const handlers = new Set<(...data: unknown[]) => void>();
  app.workspace = {
    on: (_name: string, handler: (...data: unknown[]) => void) => { handlers.add(handler); return handler; },
    offref: (ref: (...data: unknown[]) => void) => { handlers.delete(ref); },
    trigger: (_name: string, ...data: unknown[]) => { for (const handler of [...handlers]) handler(...data); },
  } as never;
  return { app, trigger: (name, ...data) => app.workspace.trigger(name, ...data), listeners: () => handlers.size };
}

/** Seeds the asset index with a collection whose rules a map inside it reads. */
function seedCollection(): void {
  const assets = {
    getCollectionForMap: (path: string) => (path === MAP ? 'c1' : null),
    getCollectionSettings: () => ({
      gridDefaults: { unitType: 'feet', unitDistance: 5, measurementMode: 'metric', coneAngle: 60 },
      dice: { defaultRoll: '1d6', crit: 'none', explode: { dice: 'default', repeats: true, highFaces: 1, lowFaces: 0 } },
      conditions: [{ id: 'k', name: 'Stunned', color: '#ff0000' }],
    }),
    initialize: () => Promise.resolve(),
  } as unknown as AssetService;
  vi.spyOn(AssetService, 'getInstance').mockReturnValue(assets);
}

afterEach(() => vi.restoreAllMocks());

describe('rules', () => {
  it('outside a collection forMap gives Atlas defaults; inside, the collection rules with the GM cone angle', () => {
    const { app } = appWithBus();
    seedCollection();
    const rules = rulesApi(app);
    const outside = rules.forMap(null);
    expect(outside.collectionId).toBeNull();
    expect(outside.gridDefaults).toBeNull();
    expect(outside.measurement.coneAngle).toBe(DEFAULT_CONE_ANGLE);
    expect(rules.forMap('maps/loose.atlasmap').collectionId).toBeNull();
    const inside = rules.forMap(MAP);
    expect(inside.collectionId).toBe('c1');
    expect(inside.measurement.coneAngle).toBe(60);
    expect(inside.measurement.coneAngle).toBe(collectionConeAngle({ unitType: 'feet', unitDistance: 5, measurementMode: 'metric', coneAngle: 60 }, undefined));
    expect(inside.dice).toEqual({ defaultRoll: '1d6', crit: 'none', explode: { dice: 'default', repeats: true, highFaces: 1, lowFaces: 0 } });
    expect(inside.conditions).toEqual([{ id: 'k', name: 'Stunned', color: '#ff0000' }]);
    expect(inside.gridDefaults).toMatchObject({ unitType: 'feet', unitDistance: 5 });
  });

  it('the handed-out rules are deeply frozen: no rule is Atlas state an extension could change', () => {
    const { app } = appWithBus();
    seedCollection();
    const inside = rulesApi(app).forMap(MAP);
    expect(Object.isFrozen(inside)).toBe(true);
    expect(Object.isFrozen(inside.conditions)).toBe(true);
    expect(Object.isFrozen(inside.dice)).toBe(true);
  });

  it('a rules change fires with the collection id, and unwatching stops it', () => {
    const { app, trigger, listeners } = appWithBus();
    seedCollection();
    const events = new ApiEvents();
    const changed = vi.fn();
    events.on('rules-changed', changed);
    const stop = watchRules(app, events, true);
    expect(listeners()).toBe(1);
    trigger('atlas-vtt:collection-settings-changed', 'c1');
    expect(changed).toHaveBeenCalledWith('c1');
    stop();
    trigger('atlas-vtt:collection-settings-changed', 'c1');
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('an unsettled index reports once it has loaded, and a failed load is logged without firing', async () => {
    const { app } = appWithBus();
    const events = new ApiEvents();
    const changed = vi.fn();
    events.on('rules-changed', changed);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(AssetService, 'getInstance').mockReturnValue({ initialize: () => Promise.reject(new Error('no index')) } as unknown as AssetService);
    const stop = watchRules(app, events);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(changed).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalled();
    stop();
  });
});
