// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { lightingApi } from '../../src/api/lighting';
import { DisposerSet } from '../../src/api/disposers';
import { fakeView, loadMap, trackerWith, type FakeView } from './apiFakes';

function setup(views: FakeView[]) {
  const tracked = trackerWith(views);
  const disposers = new DisposerSet();
  const api = lightingApi(tracked.tracker, disposers);
  return { ...tracked, api, disposers };
}

describe('lighting', () => {
  it('an unknown view is pending, and never throws', () => {
    const { api } = setup([]);
    expect(api.playerVisibility('nope')).toEqual({ status: 'pending' });
  });

  it('an unlit scene hides nothing: unlit; a lit scene is pending until the raster exists', () => {
    const view = fakeView('v1');
    const { api } = setup([view]);
    loadMap(view);
    expect(api.playerVisibility('v1')).toEqual({ status: 'unlit' });
    view.atlasStore.setState({ lighting: { ...view.atlasStore.getState().lighting, enabled: true } });
    expect(api.playerVisibility('v1')).toEqual({ status: 'pending' });
  });

  it('a loading or not-loaded map is pending whatever the lighting says', () => {
    const view = fakeView('v1');
    const { api } = setup([view]);
    view.atlasStore.setState({ mapPath: 'maps/a.atlasmap', mapLoaded: true, isMapLoading: true });
    expect(api.playerVisibility('v1')).toEqual({ status: 'pending' });
    view.atlasStore.setState({ mapLoaded: false, isMapLoading: false });
    expect(api.playerVisibility('v1')).toEqual({ status: 'pending' });
  });

  it('watch fires on a lighting change, is guarded, and ends when the view closes', () => {
    const view = fakeView('v1');
    const { api } = setup([view]);
    loadMap(view);
    const listener = vi.fn();
    const throwing = vi.fn((): void => { throw new Error('boom'); });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const stop = api.watch('v1', listener);
    api.watch('v1', throwing);
    view.atlasStore.setState({ lighting: { ...view.atlasStore.getState().lighting, enabled: true } });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(throwing).toHaveBeenCalledTimes(1);
    // An unrelated change (a token move) fires nothing.
    view.atlasStore.setState((state) => ({ objects: { ...state.objects, tokens: { ...state.objects.tokens } } }));
    expect(listener).toHaveBeenCalledTimes(1);
    view.close();
    view.atlasStore.setState({ lighting: { ...view.atlasStore.getState().lighting, enabled: false } });
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
  });

  it('watch on an unknown view is a harmless no-op', () => {
    const { api, disposers } = setup([]);
    const stop = api.watch('nope', () => undefined);
    stop();
    expect(disposers.size).toBe(0);
  });
});
