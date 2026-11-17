// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { presentationApi } from '../../src/api/presentation';
import { DisposerSet } from '../../src/api/disposers';
import { presentedSceneOf } from '../../src/app/services/presentedScene';
import { activePresentationTarget } from '../../src/app/services/presentationTargets';
import { fakeView, loadMap, trackerWith, type FakeView } from './apiFakes';

function setup(views: FakeView[]) {
  const tracked = trackerWith(views);
  const disposers = new DisposerSet();
  // The views and the facade must share one vault: the presented scene is a fact of it.
  const app = views[0] ? views[0].app : tracked.app;
  const api = presentationApi(app, tracked.tracker, disposers, 'atlas-vtt-connect');
  return { ...tracked, app, api, disposers };
}

interface Listener { presented: ReturnType<typeof vi.fn>; held: ReturnType<typeof vi.fn>; cleared: ReturnType<typeof vi.fn> }

function listener(): Listener {
  return { presented: vi.fn(), held: vi.fn(), cleared: vi.fn() };
}

function firstTabId(view: FakeView): string {
  return view.tabMetaStore.getState().tabs[0]!.id;
}

function presentThroughStore(view: FakeView): void {
  // The real presenter sets the store once the scene is loaded and on screen; so does this helper.
  loadMap(view);
  presentedSceneOf(view.app).set({ tabId: firstTabId(view), filePath: 'maps/a.atlasmap' });
}

describe('presentation', () => {
  it('current is null while nothing is presented, and reports the presented tab with its view', () => {
    const view = fakeView('v1');
    const { api, app } = setup([view]);
    expect(api.current()).toBeNull();
    presentThroughStore(view);
    const info = api.current()!;
    expect(info).toMatchObject({ viewId: 'v1', tabId: firstTabId(view), mapPath: 'maps/a.atlasmap', held: false });
    expect(info.presentationId).not.toBe('');
    void app;
  });

  it('a presented tab the GM browsed away from is held; back and loaded, it is resumed', () => {
    const view = fakeView('v1');
    const { api } = setup([view]);
    presentThroughStore(view);
    expect(api.current()!.held).toBe(false);
    const secondId = view.tabMetaStore.getState().addTab('maps/b.atlasmap', 'B');
    view.tabMetaStore.getState().setActiveTab(secondId);
    expect(api.current()!.held).toBe(true);
    view.tabMetaStore.getState().setActiveTab(firstTabId(view));
    expect(api.current()!.held).toBe(false);
  });

  it('closing the presented view clears: current is null and the listener hears cleared', () => {
    const view = fakeView('v1');
    const { api, layoutChanged } = setup([view]);
    presentThroughStore(view);
    const events = listener();
    api.subscribe(events);
    view.close();
    layoutChanged();
    expect(api.current()).toBeNull();
    expect(events.cleared).toHaveBeenCalledTimes(1);
    expect(events.cleared.mock.calls[0]![0].viewId).toBe('v1');
  });

  it('stop presents nothing, and the listener hears cleared with the previous scene', () => {
    const view = fakeView('v1');
    const { api } = setup([view]);
    presentThroughStore(view);
    const events = listener();
    api.subscribe(events);
    api.stop();
    expect(api.current()).toBeNull();
    expect(events.cleared).toHaveBeenCalledTimes(1);
    expect(events.cleared.mock.calls[0]![0].viewId).toBe('v1');
  });

  it('subscribe hears presented and held transitions, and dies with the extension', () => {
    const view = fakeView('v1');
    const { api, disposers } = setup([view]);
    const events = listener();
    const stop = api.subscribe(events);
    presentThroughStore(view);
    expect(events.presented).toHaveBeenCalledTimes(1);
    expect(events.presented.mock.calls[0]![1]).toBe(false);
    const secondId = view.tabMetaStore.getState().addTab('maps/b.atlasmap', 'B');
    view.tabMetaStore.getState().setActiveTab(secondId);
    expect(events.held).toHaveBeenCalledTimes(1);
    view.tabMetaStore.getState().setActiveTab(firstTabId(view));
    expect(events.presented).toHaveBeenCalledTimes(2);
    expect(events.presented.mock.calls[1]![1]).toBe(true);
    stop();
    view.tabMetaStore.getState().setActiveTab(secondId);
    expect(events.held).toHaveBeenCalledTimes(1);
    expect(disposers.size).toBe(0);
  });

  it('present refuses an unknown view, and does not present through the store alone', async () => {
    const view = fakeView('v1');
    const { api } = setup([view]);
    expect(await api.present('nope')).toBe(false);
    // A tracked view whose workspace view is not an AtlasView (the fake cannot switch tabs): refused, nothing presented.
    expect(await api.present('v1')).toBe(false);
    expect(presentedSceneOf(view.app).get()).toBeNull();
  });

  it('addTarget takes a well-formed target once, refuses malformed and duplicate ids, and runs isActive guarded', () => {
    const { api } = setup([]);
    const target = { id: 'screen', label: 'the second screen', isActive: (): boolean => true };
    const stop = api.addTarget(target);
    const again = api.addTarget(target);
    expect(again).not.toBe(stop);
    again();
    expect(() => api.addTarget({ id: 'screen', label: 'x', isActive: (): boolean => false })).toThrow(/already added/);
    expect(() => api.addTarget({ id: '', label: 'x', isActive: (): boolean => false })).toThrow(/target must be/);
    expect(() => api.addTarget({ id: 'ok', label: 'x' } as never)).toThrow(/target must be/);
    expect(() => api.addTarget(null as never)).toThrow(/target must be/);
    // A throwing isActive is guarded into "not active".
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    api.addTarget({ id: 'broken', label: 'b', isActive: (): boolean => { throw new Error('boom'); } });
    expect(activePresentationTarget()?.id).toBe('screen');
    stop();
    expect(activePresentationTarget()).toBeNull();
  });

  it('every info handed out is frozen', () => {
    const view = fakeView('v1');
    const { api } = setup([view]);
    presentThroughStore(view);
    expect(Object.isFrozen(api.current())).toBe(true);
  });
});
