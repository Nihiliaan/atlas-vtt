// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { ApiEvents } from '../../src/api/events';
import { PLAYER_VIEW_RULE_KEYS } from '../../src/shared/playerViewRules';
import { settingsApi, settingsView, watchSettings } from '../../src/api/settings';
import { storageApi } from '../../src/api/storage';
import { SettingsService } from '../../src/app/services/SettingsService';
import { createInMemoryApp } from '../mocks/inMemoryVault';

async function loadedService(): Promise<SettingsService> {
  const service = new SettingsService(createInMemoryApp().app, Promise.resolve());
  await service.initialize();
  return service;
}

describe('settings', () => {
  it('playerView has exactly the four rules; settings-changed fires only for a key whose value changed', async () => {
    const service = await loadedService();
    const view = settingsView(service);
    expect(Object.keys(view.playerView).sort()).toEqual(['showGrid', 'showInitiative', 'showTokenNameplates', 'showWidgets']);
    expect(Object.keys(view.playerView).sort()).toEqual([...PLAYER_VIEW_RULE_KEYS].sort());
    expect(settingsApi(service).get('diceDisplay')).toBe(service.getDiceDisplay());
    const changed = vi.fn();
    const events = new ApiEvents();
    events.on('settings-changed', changed);
    const stop = watchSettings(service, events);
    service.setLaserPointerSettings({ color: '#ff0000' });
    expect(changed.mock.calls).toEqual([['laserPointer']]);
    service.setLaserPointerSettings({ color: '#ff0000' });
    expect(changed).toHaveBeenCalledTimes(1);
    stop();
    service.setLaserPointerSettings({ color: '#00ff00' });
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('get returns a frozen copy, and refuses a key that is not a setting', async () => {
    const service = await loadedService();
    const api = settingsApi(service);
    const laser = api.get('laserPointer');
    expect(() => { laser.size = 99; }).toThrow(TypeError);
    expect(service.getLaserPointerSettings().size).not.toBe(99);
    expect(() => api.get('constructor' as never)).toThrow('Unknown setting');
  });

  it('a player view switch or the dice look reports its own key; a rule outside the four reports nothing', async () => {
    const service = await loadedService();
    const changed = vi.fn();
    const events = new ApiEvents();
    events.on('settings-changed', changed);
    watchSettings(service, events);
    service.setLocalPlayerViewSettings({ showWidgets: !service.getLocalPlayerViewSettings().showWidgets });
    expect(changed).toHaveBeenCalledWith('playerView');
    service.setDiceLook({ colour: 'accent' });
    expect(changed).toHaveBeenCalledWith('diceLook');
    // A switch outside the four rules (the player toolbar) reports nothing.
    service.setLocalPlayerViewSettings({ showToolbar: !service.getLocalPlayerViewSettings().showToolbar });
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it('showGrid has no switch of its own: it reads the stored value older versions wrote, and is false without one', async () => {
    const service = await loadedService();
    expect(settingsView(service).playerView.showGrid).toBe(false);
  });
});

describe('storage', () => {
  it('folder() creates the extension folder under atlas data, and re-answers without rebuilding', async () => {
    const { app } = createInMemoryApp();
    const created: string[] = [];
    const existing = new Set<string>();
    (app.vault.adapter as unknown as { exists(path: string): Promise<boolean> }).exists = async (path: string) => existing.has(path);
    (app.vault.adapter as unknown as { mkdir(path: string): Promise<void> }).mkdir = async (path: string) => { created.push(path); existing.add(path); };
    const api = storageApi(app, 'atlas-vtt-connect');
    const folder = await api.folder();
    expect(folder).toBe('atlas-vtt/.atlas-data/extensions/atlas-vtt-connect');
    expect(created.at(-1)).toBe('atlas-vtt/.atlas-data/extensions/atlas-vtt-connect');
    expect(await api.folder()).toBe(folder);
    // A settled answer answers from the cache; no folder is built again.
    expect(created.filter((path) => path === folder)).toHaveLength(1);
  });

  it('a folder deleted since the first call is created again; an odd id is refused', async () => {
    const { app } = createInMemoryApp();
    const existing = new Set<string>();
    const created: string[] = [];
    (app.vault.adapter as unknown as { exists(path: string): Promise<boolean> }).exists = async (path: string) => existing.has(path);
    (app.vault.adapter as unknown as { mkdir(path: string): Promise<void> }).mkdir = async (path: string) => { created.push(path); existing.add(path); };
    const api = storageApi(app, 'atlas-vtt-connect');
    await api.folder();
    existing.delete('atlas-vtt/.atlas-data/extensions/atlas-vtt-connect');
    await api.folder();
    expect(created.filter((path) => path === 'atlas-vtt/.atlas-data/extensions/atlas-vtt-connect')).toHaveLength(2);
    await expect(storageApi(app, 'Not An Id').folder()).rejects.toThrow(/kebab-case/);
  });
});
