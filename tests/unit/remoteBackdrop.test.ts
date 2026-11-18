// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { RemoteMapBackdrop, type LoadedImage } from '../../src/app/remote-view/RemoteMapBackdrop';

/** A loader that hands back a fake bitmap and never touches the network. */
function fakeLoader(delays: Map<string, Promise<void>> = new Map()): ReturnType<typeof vi.fn> & { bitmaps: Map<string, ImageBitmap> } {
  const bitmaps = new Map<string, ImageBitmap>();
  const load = vi.fn((url: string): Promise<LoadedImage> => {
    const gate = delays.get(url) ?? Promise.resolve();
    return gate.then(() => {
      const bitmap = { width: 10, height: 10, close: (): void => undefined } as unknown as ImageBitmap;
      bitmaps.set(url, bitmap);
      return { bitmap, texture: { orig: { width: 1, height: 1 }, width: 1, height: 1, destroy: (): void => undefined } } as unknown as LoadedImage;
    });
  });
  return Object.assign(load, { bitmaps });
}

const SCENE = { url: 'https://example.com/map.webp', width: 1400, height: 700 };

describe('RemoteMapBackdrop', () => {
  it('the world rect follows the feed at once, before the texture arrives', async () => {
    const backdrop = new RemoteMapBackdrop(fakeLoader());
    void backdrop.show(SCENE);
    expect(backdrop.worldRect).toEqual({ x: 0, y: 0, width: 1400, height: 700 });
    expect(backdrop.imageSize).toEqual({ width: 1400, height: 700 });
  });

  it('emits image on show, on the texture arriving, and on clear; the same scene again says nothing', async () => {
    const loader = fakeLoader();
    const backdrop = new RemoteMapBackdrop(loader);
    const changes: string[] = [];
    backdrop.onChange((change) => changes.push(change));
    await backdrop.show(SCENE);
    // An already-resolved loader arrives within show(): the feed and its texture each report once.
    expect(changes).toEqual(['image', 'image']);
    await backdrop.show(SCENE);
    expect(changes).toEqual(['image', 'image']);
    expect(loader.bitmaps.has(SCENE.url)).toBe(true);
    await backdrop.show(null);
    expect(changes).toEqual(['image', 'image', 'image']);
    expect(backdrop.worldRect).toBeNull();
    expect(backdrop.imageSize).toBeNull();
  });

  it('a stale texture arrival after a clear changes nothing', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const loader = fakeLoader(new Map([[SCENE.url, gate]]));
    const backdrop = new RemoteMapBackdrop(loader);
    const changes: string[] = [];
    backdrop.onChange((change) => changes.push(change));
    const showing = backdrop.show(SCENE);
    backdrop.show(null);
    release();
    await showing;
    // The feed reported once, the clear once; the stale texture said nothing.
    expect(changes).toEqual(['image', 'image']);
    expect(backdrop.worldRect).toBeNull();
  });

  it('a failing background keeps the world rect standing and is logged once', async () => {
    const loader = vi.fn((_url: string): Promise<LoadedImage> => Promise.reject(new Error('offline'))) as unknown as ReturnType<typeof vi.fn>;
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const backdrop = new RemoteMapBackdrop(loader as never);
    const changes: string[] = [];
    backdrop.onChange((change) => changes.push(change));
    await backdrop.show(SCENE);
    await vi.waitFor(() => expect(error).toHaveBeenCalled());
    expect(changes).toEqual(['image']);
    expect(backdrop.worldRect).toEqual({ x: 0, y: 0, width: 1400, height: 700 });
    error.mockRestore();
  });

  it('the pixels answer null while no bitmap is loaded, and dispose stops everything', async () => {
    const backdrop = new RemoteMapBackdrop(fakeLoader());
    expect(await backdrop.overview(500)).toBeNull();
    expect(await backdrop.window({ x: 0, y: 0, width: 10, height: 10 }, 500)).toBeNull();
    const changes: string[] = [];
    backdrop.onChange((change) => changes.push(change));
    backdrop.dispose();
    await backdrop.show(SCENE);
    expect(changes).toEqual([]);
    expect(backdrop.worldRect).toBeNull();
  });
});
