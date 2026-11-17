// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { RemoteSceneApplier } from '../../src/app/remote-view/RemoteSceneApplier';
import { fakeView, loadMap } from '../api/apiFakes';

function applierFor(view: ReturnType<typeof fakeView>): RemoteSceneApplier {
  return new RemoteSceneApplier(view.atlasStore, `remote:${view.viewId}`);
}

const SCENE = () => ({
  background: { url: 'https://example.com/map.webp', width: 1400, height: 700 },
  grid: { enabled: true, visible: true, snapToGrid: true, type: 'square', size: 70, offsetX: 0, offsetY: 0, opacity: 0.6 },
  objects: {
    tokens: { goblin: { id: 'goblin', kind: 'token', x: 100, y: 200, imagePath: '', notePath: 'notes/goblin.md', size: 1 } },
    texts: {}, drawings: {},
    fog: { f1: { id: 'f1', kind: 'fog', type: 'lasso', timestamp: 1, isErasing: false, points: [{ x: 0, y: 0 }, { x: 10, y: 10 }] } },
  },
  tokenImages: { goblin: 'https://example.com/goblin.png' },
  widgets: { settings: { widgets: {} }, values: {} },
  initiative: { entries: [{ id: 'e1', tokenId: 'goblin', imagePath: 'notes/avatar.png' }], isActive: true, turnIndex: 0 },
});

describe('RemoteSceneApplier', () => {
  it('writes the scene into the store under its remote map path, with the images and vault links taken out', () => {
    const view = fakeView('v1');
    const applier = applierFor(view);
    applier.apply(SCENE());
    const state = view.atlasStore.getState();
    expect(state.mapPath).toBe(`remote:${view.viewId}`);
    expect(state.mapLoaded).toBe(true);
    expect(state.background).toBe('https://example.com/map.webp');
    const goblin = state.objects.tokens.goblin!;
    expect(goblin.imagePath).toBe('https://example.com/goblin.png');
    expect((goblin as { notePath?: string }).notePath).toBeUndefined();
    expect(state.objects.fog.f1).toBeDefined();
    const entry = state.initiative.entries[0]!;
    expect(entry.imagePath).toBe('');
    expect(state.initiativeTrackerOpen).toBe(true);
  });

  it('hands out frozen records that are not the caller\'s objects', () => {
    const view = fakeView('v1');
    const applier = applierFor(view);
    const scene = SCENE();
    applier.apply(scene);
    const state = view.atlasStore.getState();
    expect(state.objects.tokens.goblin).not.toBe(scene.objects.tokens.goblin);
    expect(Object.isFrozen(state.objects.tokens)).toBe(true);
    expect(Object.isFrozen(state.objects.tokens.goblin)).toBe(true);
  });

  it('a scene handed again as the same object keeps the store records, so nothing redraws', () => {
    const view = fakeView('v1');
    const applier = applierFor(view);
    const scene = SCENE();
    applier.apply(scene);
    const before = view.atlasStore.getState().objects.tokens;
    applier.apply(scene);
    expect(view.atlasStore.getState().objects.tokens).toBe(before);
    // A record equal by value but built anew keeps the copy shown, too.
    applier.apply(SCENE());
    expect(view.atlasStore.getState().objects.tokens).toBe(before);
  });

  it('a drag in progress holds the token where the pointer has it, and null clears the scene', () => {
    const view = fakeView('v1');
    loadMap(view);
    let dragged: string | null = null;
    const applier = new RemoteSceneApplier(view.atlasStore, 'remote:x', (tokenId) => (dragged === tokenId ? { x: 500, y: 250 } : null));
    const scene = SCENE();
    applier.apply(scene);
    dragged = 'goblin';
    applier.refresh();
    expect(view.atlasStore.getState().objects.tokens.goblin!.x).toBe(500);
    dragged = null;
    applier.refresh();
    expect(view.atlasStore.getState().objects.tokens.goblin!.x).toBe(100);
    applier.apply(null);
    const state = view.atlasStore.getState();
    expect(state.mapLoaded).toBe(false);
    expect(state.objects.tokens.goblin).toBeUndefined();
    expect(state.background).toBeNull();
  });

  it('fog beyond the limits fails closed: one refused operation covers the map', () => {
    const view = fakeView('v1');
    const applier = applierFor(view);
    const scene = SCENE();
    (scene.objects.fog as Record<string, unknown>).huge = { id: 'huge', kind: 'fog', type: 'brush', timestamp: 2, isErasing: false, points: new Array(10_001) };
    applier.apply(scene);
    const fog = view.atlasStore.getState().objects.fog;
    expect(Object.keys(fog)).toEqual(['atlas-remote-fog-limit']);
    expect(applier.fogTooLarge).toBe(true);
  });
});
