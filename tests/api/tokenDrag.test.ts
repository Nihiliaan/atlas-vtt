// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { tokensApi } from '../../src/api/tokens';
import { holdTokens } from '../../src/app/lighting/sightOnDrop';
import { fakeView, loadMap, trackerWith, type FakeView } from './apiFakes';

function setup(view: FakeView): ReturnType<typeof tokensApi> {
  const tracked = trackerWith([view]);
  return tokensApi(tracked.tracker);
}

function scene(view: FakeView): void {
  loadMap(view);
  view.atlasStore.setState((state) => ({
    objects: { ...state.objects, tokens: { hero: { id: 'hero', kind: 'token' as const, x: 140, y: 140, imagePath: '', size: 1 } } },
  }));
}

const pos = (view: FakeView, id = 'hero'): { x: number; y: number } | undefined => {
  const token = view.atlasStore.getState().objects.tokens[id];
  return token ? { x: token.x, y: token.y } : undefined;
};

describe('tokens.drag — following a player drag live', () => {
  it('the start takes the token (sight waits), moves carry it, and the end puts it down', () => {
    const view = fakeView('v1');
    scene(view);
    const api = setup(view);
    expect(api.drag('v1', 'hero', 200, 160, 'start')).toEqual({ ok: true });
    expect(view.atlasStore.getState().heldTokens.hero).toEqual({ x: 140, y: 140 });
    expect(api.drag('v1', 'hero', 260, 180, 'move')).toEqual({ ok: true });
    expect(pos(view)).toEqual({ x: 260, y: 180 });
    expect(api.drag('v1', 'hero', 300, 200, 'end')).toEqual({ ok: true });
    // The drop snaps as the GM's own does: the scene's grid puts it at the cell centre.
    expect(pos(view)).toEqual({ x: 315, y: 175 });
    expect(view.atlasStore.getState().heldTokens.hero).toBeUndefined();
  });

  it('a move with no start follows nothing: the first move takes the token', () => {
    const view = fakeView('v1');
    scene(view);
    const api = setup(view);
    expect(api.drag('v1', 'hero', 220, 170, 'move')).toEqual({ ok: true });
    expect(pos(view)).toEqual({ x: 220, y: 170 });
    expect(view.atlasStore.getState().heldTokens.hero).toBeDefined();
  });

  it('a cancel puts the token back where it was taken from and holds nothing', () => {
    const view = fakeView('v1');
    scene(view);
    const api = setup(view);
    api.drag('v1', 'hero', 300, 200, 'start');
    api.drag('v1', 'hero', 340, 220, 'move');
    api.drag('v1', 'hero', 0, 0, 'cancel');
    expect(pos(view)).toEqual({ x: 140, y: 140 });
    expect(view.atlasStore.getState().heldTokens.hero).toBeUndefined();
  });

  it('a start is refused while the GM holds a token of their own', () => {
    const view = fakeView('v1');
    scene(view);
    view.atlasStore.setState((state) => ({ objects: { ...state.objects, tokens: { ...state.objects.tokens, goblin: { id: 'goblin', kind: 'token' as const, x: 500, y: 500, imagePath: '', size: 1 } } } }));
    const api = setup(view);
    holdTokens(view.atlasStore, ['goblin']);
    expect(api.drag('v1', 'hero', 300, 200, 'start')).toEqual({ ok: false, reason: 'held' });
    expect(pos(view)).toEqual({ x: 140, y: 140 });
  });

  it('a drag of a second token while one is followed takes it too, and the last one out closes the step', () => {
    const view = fakeView('v1');
    loadMap(view);
    view.atlasStore.setState((state) => ({
      objects: {
        ...state.objects,
        tokens: {
          hero: { id: 'hero', kind: 'token' as const, x: 140, y: 140, imagePath: '', size: 1 },
          ally: { id: 'ally', kind: 'token' as const, x: 400, y: 400, imagePath: '', size: 1 },
        },
      },
    }));
    const api = setup(view);
    expect(api.drag('v1', 'hero', 200, 160, 'start')).toEqual({ ok: true });
    expect(api.drag('v1', 'ally', 440, 420, 'start')).toEqual({ ok: true });
    expect(api.drag('v1', 'hero', 300, 200, 'end')).toEqual({ ok: true });
    // The ally's drag is still open: its token stays held until its own end.
    expect(view.atlasStore.getState().heldTokens.ally).toBeDefined();
    expect(api.drag('v1', 'ally', 500, 500, 'end')).toEqual({ ok: true });
    expect(view.atlasStore.getState().heldTokens.ally).toBeUndefined();
    // Both drops snap as the GM's own do (the cell centres of the scene's grid).
    expect(pos(view, 'hero')).toEqual({ x: 315, y: 175 });
    const ally = pos(view, 'ally')!;
    expect(Math.abs(ally.x - 500)).toBeLessThanOrEqual(70);
    expect(Math.abs(ally.y - 500)).toBeLessThanOrEqual(70);
  });

  it('a lit scene stops the drag at the first wall in the way; an unlit one passes freely', () => {
    const view = fakeView('v1');
    loadMap(view);
    view.atlasStore.setState((state) => ({
      lighting: { ...state.lighting, enabled: true },
      objects: {
        ...state.objects,
        tokens: { hero: { id: 'hero', kind: 'token' as const, x: 100, y: 350, imagePath: '', size: 1 } },
        walls: { w1: { id: 'w1', kind: 'wall' as const, type: 'solid' as const, p1: { x: 400, y: 0 }, p2: { x: 400, y: 700 } } },
      },
    }));
    const api = setup(view);
    expect(api.drag('v1', 'hero', 600, 350, 'move')).toEqual({ ok: true });
    // The wall at x=400 stops the drag just before it.
    const stopped = pos(view)!;
    expect(stopped.x).toBeGreaterThan(100);
    expect(stopped.x).toBeLessThan(400);
    // The scene unlit: the same drag passes freely.
    view.atlasStore.setState((state) => ({ lighting: { ...state.lighting, enabled: false }, objects: { ...state.objects, tokens: { ...state.objects.tokens, hero: { ...state.objects.tokens.hero!, x: 100 } } } }));
    expect(api.drag('v1', 'hero', 600, 350, 'move')).toEqual({ ok: true });
    expect(pos(view)).toEqual({ x: 600, y: 350 });
  });

  it('refuses a hidden token, an unknown one, and reads nothing once the view is gone', () => {
    const view = fakeView('v1');
    loadMap(view);
    view.atlasStore.setState((state) => ({
      objects: {
        ...state.objects,
        tokens: {
          hero: { id: 'hero', kind: 'token' as const, x: 140, y: 140, imagePath: '', size: 1, isHidden: true },
          ally: { id: 'ally', kind: 'token' as const, x: 400, y: 400, imagePath: '', size: 1 },
        },
      },
    }));
    const api = setup(view);
    expect(api.drag('v1', 'hero', 300, 200, 'start')).toEqual({ ok: false, reason: 'hidden' });
    expect(api.drag('v1', 'nobody', 300, 200, 'start')).toEqual({ ok: false, reason: 'unknown-token' });
    view.close();
    expect(api.drag('v1', 'ally', 300, 200, 'move')).toEqual({ ok: false, reason: 'not-loaded' });
  });

  it('throws on malformed arguments', () => {
    const view = fakeView('v1');
    scene(view);
    const api = setup(view);
    expect(() => api.drag('v1', 'hero', Number.NaN, 200, 'move')).toThrow(/finite/);
    expect(() => api.drag('v1', 'hero', 300, 200, 'later' as never)).toThrow(/phase/);
    expect(() => api.drag('v1', '', 300, 200, 'move')).toThrow(/tokenId/);
  });
});
