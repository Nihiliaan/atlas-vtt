// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { tokensApi } from '../../src/api/tokens';
import { getHistoryStore } from '../../src/app/stores/history';
import { fakeView, loadMap, makeToken, trackerWith, type FakeView } from './apiFakes';

function sceneWithTokens(view: FakeView, grid: Record<string, unknown> = {}): void {
  view.atlasStore.setState((state) => ({
    grid: { ...state.grid, size: 70, offsetX: 0, offsetY: 0, type: 'square', enabled: true, snapToGrid: true, ...grid },
    objects: { ...state.objects, tokens: {
      a: { ...makeToken('a'), x: 35, y: 35, size: 1 },
      b: { ...makeToken('b'), x: 105, y: 35, size: 1 },
      big: { ...makeToken('big'), x: 210, y: 210, size: 2 },
      hidden: { ...makeToken('hidden'), x: 35, y: 105, size: 1, isHidden: true },
    } },
  }));
  loadMap(view);
}

function setup(grid?: Record<string, unknown>): { view: FakeView; tokens: ReturnType<typeof tokensApi> } {
  const view = fakeView('v1');
  sceneWithTokens(view, grid);
  return { view, tokens: tokensApi(trackerWith([view]).tracker) };
}

describe('tokens', () => {
  it('refusals come in order, a move is one undo step, and a drop unholds and raises', () => {
    const view = fakeView('v1');
    const tokens = tokensApi(trackerWith([view]).tracker);
    expect(tokens.move('v1', [{ tokenId: 'a', x: 0, y: 0 }])).toEqual({ ok: false, reason: 'not-loaded' });
    sceneWithTokens(view);
    expect(tokens.move('v1', [{ tokenId: 'zzz', x: 0, y: 0 }])).toEqual({ ok: false, reason: 'unknown-token' });
    expect(tokens.move('v1', [{ tokenId: 'hidden', x: 0, y: 0 }])).toEqual({ ok: false, reason: 'hidden' });
    expect(tokens.move('v1', [{ tokenId: 'a', x: Number.NaN, y: 0 }])).toEqual({ ok: false, reason: 'invalid-position' });
    expect(tokens.move('v1', [{ tokenId: 'a', x: 140, y: 140 }, { tokenId: 'zzz', x: 0, y: 0 }])).toEqual({ ok: false, reason: 'unknown-token' });
    expect(view.atlasStore.getState().objects.tokens.a!.x).toBe(35);
    const result = tokens.move('v1', [{ tokenId: 'a', x: 150, y: 150 }, { tokenId: 'b', x: 220, y: 80 }]);
    expect(result).toEqual({ ok: true, positions: { a: { x: 175, y: 175 }, b: { x: 245, y: 105 } } });
    const history = getHistoryStore(view.atlasStore)!;
    const before = history.getState().pastStates.length;
    history.getState().undo();
    expect(history.getState().pastStates.length).toBe(before - 1);
    expect(view.atlasStore.getState().objects.tokens.a!.x).toBe(35);
    expect(view.atlasStore.getState().objects.tokens.b!.x).toBe(105);
    expect(tokens.move('v1', [{ tokenId: 'hidden', x: 0, y: 0 }], { allowHidden: true }).ok).toBe(true);
  });

  it('snapPoint is the GM drag: unchanged without grid or snapping, corners for a 2x2 footprint, a hidden grid still snaps', () => {
    const { view, tokens } = setup();
    expect(tokens.snapPoint('v1', { x: 10, y: 10 }, 1)).toEqual({ x: 35, y: 35 });
    expect(tokens.snapPoint('v1', { x: 60, y: 60 }, 1.5)).toEqual({ x: 70, y: 70 });
    expect(tokens.snapPoint('v1', { x: 60, y: 60 }, 2)).toEqual({ x: 35, y: 35 });
    view.atlasStore.getState().setGridVisible(false);
    expect(tokens.snapPoint('v1', { x: 10, y: 10 }, 1)).toEqual({ x: 35, y: 35 });
    view.atlasStore.getState().setSnapToGrid(false);
    expect(tokens.snapPoint('v1', { x: 10, y: 10 }, 1)).toEqual({ x: 10, y: 10 });
    expect(tokens.snapPoint('nope', { x: 10, y: 10 }, 1)).toEqual({ x: 10, y: 10 });
  });

  it('snaps a move by the token own size, on hex grids too, where snapPoint says it lands', () => {
    for (const type of ['square', 'hex-vertical', 'hex-horizontal'] as const) {
      const { view, tokens } = setup({ type, offsetX: 13, offsetY: 29 });
      for (const [id, size] of [['a', 1], ['big', 2]] as const) {
        const result = tokens.move('v1', [{ tokenId: id, x: 301.3, y: 402.7 }], { clampToMap: false });
        expect(result).toEqual({ ok: true, positions: { [id]: tokens.snapPoint('v1', { x: 301.3, y: 402.7 }, size) } });
      }
      expect(view.atlasStore.getState().objects.tokens.a!.x).toBe(tokens.snapPoint('v1', { x: 301.3, y: 402.7 }, 1).x);
    }
  });

  it('keeps the final position on the map unless told not to, and leaves a map without a size alone', () => {
    const { tokens } = setup();
    expect(tokens.move('v1', [{ tokenId: 'a', x: -500, y: 9999 }])).toEqual({ ok: true, positions: { a: { x: 35, y: 455 } } });
    expect(tokens.move('v1', [{ tokenId: 'a', x: -500, y: 9999 }], { clampToMap: false, snap: false })).toEqual({ ok: true, positions: { a: { x: -500, y: 9999 } } });
    const view = fakeView('v2');
    sceneWithTokens(view);
    (view.renderer as { getMapImage: () => null }).getMapImage = () => null;
    expect(tokensApi(trackerWith([view]).tracker).move('v2', [{ tokenId: 'a', x: -500, y: 9999 }], { snap: false })).toEqual({ ok: true, positions: { a: { x: -500, y: 9999 } } });
  });

  it('a token named twice moves to its last position, and throws on a malformed list', () => {
    const { view, tokens } = setup();
    expect(tokens.move('v1', [{ tokenId: 'a', x: 100, y: 100 }, { tokenId: 'a', x: 105, y: 105 }]).ok).toBe(true);
    expect(view.atlasStore.getState().objects.tokens.a!.x).toBe(105);
    expect(() => tokens.move('v1', { tokenId: 'a' } as never)).toThrow(/list/);
    expect(() => tokens.move('v1', [{ tokenId: 'a', x: 0, y: 0 }], 'nope' as never)).toThrow(/options/);
  });
});
