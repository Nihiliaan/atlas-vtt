// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { DisposerSet } from '../../src/api/disposers';
import { viewsApi } from '../../src/api/views';
import { FakeViewport } from './fakeViewport';
import { fakeView, loadMap, trackerWith, type FakeView } from './apiFakes';

function setup(views: FakeView[], active: () => FakeView | null = () => null): ReturnType<typeof trackerWith> & { api: ReturnType<typeof viewsApi>; disposers: DisposerSet } {
  const tracked = trackerWith(views, active);
  const disposers = new DisposerSet();
  return { ...tracked, disposers, api: viewsApi(tracked.tracker, disposers) };
}

describe('views', () => {
  it('snapshot is null for an unknown or closed view', () => {
    const view = fakeView('v1');
    const { api } = setup([view]);
    expect(api.snapshot('nope')).toBeNull();
    view.close();
    expect(api.snapshot('v1')).toBeNull();
  });

  it('loaded is false while the map loads; subscribe fires on a replaced field, not on the camera', () => {
    const view = fakeView('v1');
    const { api } = setup([view]);
    view.atlasStore.setState({ mapPath: 'maps/a.atlasmap', mapLoaded: true, isMapLoading: true });
    expect(api.snapshot('v1')!.loaded).toBe(false);
    loadMap(view);
    const listener = vi.fn();
    api.subscribe('v1', listener);
    view.atlasStore.getState().setCamera({ scale: 2 });
    expect(listener).not.toHaveBeenCalled();
    view.atlasStore.setState((state) => ({ objects: { ...state.objects, tokens: { ...state.objects.tokens } } }));
    expect(listener).toHaveBeenCalledTimes(1);
    const snapshot = listener.mock.calls[0]![0];
    expect(snapshot.objects.tokens).toBe(view.atlasStore.getState().objects.tokens);
    expect(snapshot.mapSize).toEqual({ width: 1000, height: 500 });
  });

  it('a snapshot passes the store records by reference, with the lighting geometry the session owner ships', () => {
    const view = fakeView('v1');
    const { api } = setup([view]);
    loadMap(view);
    const state = view.atlasStore.getState();
    const snapshot = api.snapshot('v1')!;
    expect(snapshot.objects.fog).toBe(state.objects.fog);
    expect(snapshot.objects.texts).toBe(state.objects.texts);
    expect(snapshot.objects.drawings).toBe(state.objects.drawings);
    expect(snapshot.objects.walls).toBe(state.objects.walls);
    expect(snapshot.objects.lights).toBe(state.objects.lights);
    expect(snapshot.objects.lightZones).toEqual({});
    expect(snapshot.widgets.settings).toBe(state.widgetSettings);
    expect(snapshot.lighting).toBe(state.lighting);
    expect(snapshot.grid).toBe(state.grid);
    expect(snapshot.exploredPng).toBeNull();
    expect(Object.keys(snapshot.objects).sort()).toEqual(['drawings', 'fog', 'lightZones', 'lights', 'texts', 'tokens', 'walls']);
    expect(Object.isFrozen(snapshot)).toBe(true);
  });

  it('map-loaded fires once per load, map-closed once on close', () => {
    const view = fakeView('v1');
    const { events } = setup([view]);
    const loaded = vi.fn();
    const closed = vi.fn();
    events.on('map-loaded', loaded);
    events.on('map-closed', closed);
    loadMap(view);
    loadMap(view);
    expect(loaded).toHaveBeenCalledTimes(1);
    expect(loaded.mock.calls[0]![0]).toMatchObject({ viewId: 'v1', kind: 'map', mapPath: 'maps/a.atlasmap', loaded: true });
    view.close();
    view.close();
    expect(closed).toHaveBeenCalledTimes(1);
    expect(closed).toHaveBeenCalledWith('v1');
  });

  it('list shows map views only, picked up on layout change', () => {
    const views = [fakeView('v1')];
    const { api, layoutChanged } = setup(views);
    views.push(fakeView('v2'));
    layoutChanged();
    expect(api.list().map((info) => info.viewId)).toEqual(['v1', 'v2']);
    expect(api.list().every((info) => info.kind === 'map')).toBe(true);
  });

  it("active is the workspace's active map view, or null when there is none or it is not tracked", () => {
    const first = fakeView('v1');
    let current: FakeView | null = null;
    const { api } = setup([first], () => current);
    expect(api.active()).toBeNull();
    current = first;
    expect(api.active()?.viewId).toBe('v1');
    current = fakeView('v3');
    expect(api.active()).toBeNull();
    current = first;
    first.close();
    expect(api.active()).toBeNull();
  });

  it('camera is null without a viewport, and watchCamera is a harmless no-op', () => {
    const view = fakeView('v1');
    const { api } = setup([view]);
    expect(api.camera('v1')).toBeNull();
    const stop = api.watchCamera('v1', () => undefined);
    stop();
    stop();
  });

  it('closing a view disposes its subscribe and watchCamera registrations; nothing fires after', () => {
    const viewport = new FakeViewport();
    const view = fakeView('v1', viewport);
    const { api, disposers } = setup([view]);
    loadMap(view);
    const snapshots = vi.fn();
    const cameras = vi.fn();
    api.subscribe('v1', snapshots);
    api.watchCamera('v1', cameras);
    expect(disposers.size).toBe(2);
    expect(viewport.listenerCount).toBe(1);
    view.close();
    expect(disposers.size).toBe(0);
    expect(viewport.listenerCount).toBe(0);
    view.atlasStore.setState((state) => ({ objects: { ...state.objects, tokens: { ...state.objects.tokens } } }));
    viewport.frame();
    expect(snapshots).not.toHaveBeenCalled();
    expect(cameras).not.toHaveBeenCalled();
  });

  it('a store write after isClosed flips, before the close callbacks run, reaches no listener', () => {
    const view = fakeView('v1');
    const { api } = setup([view]);
    loadMap(view);
    const listener = vi.fn();
    api.subscribe('v1', listener);
    Object.defineProperty(view, 'isClosed', { get: () => true });
    view.atlasStore.setState((state) => ({ objects: { ...state.objects, tokens: { ...state.objects.tokens } } }));
    expect(listener).not.toHaveBeenCalled();
  });

  it('a disposed subscription is not disposed again by the close', () => {
    const view = fakeView('v1');
    const { api, disposers } = setup([view]);
    api.subscribe('v1', vi.fn())();
    expect(disposers.size).toBe(0);
    expect(() => view.close()).not.toThrow();
  });

  it('a throwing listener is logged and stops neither the store nor later subscribers', () => {
    const viewport = new FakeViewport();
    const view = fakeView('v1', viewport);
    const { api } = setup([view]);
    loadMap(view);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const later = vi.fn();
    const frames = vi.fn();
    api.subscribe('v1', () => { throw new Error('boom'); });
    view.atlasStore.subscribe(later);
    api.watchCamera('v1', () => { throw new Error('boom'); });
    viewport.on('frame-end', frames);
    const change = (): void => view.atlasStore.setState((state) => ({ objects: { ...state.objects, tokens: { ...state.objects.tokens } } }));
    expect(change).not.toThrow();
    expect(later).toHaveBeenCalledTimes(1);
    expect(() => viewport.frame()).not.toThrow();
    expect(frames).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledTimes(2);
    error.mockRestore();
  });
});
