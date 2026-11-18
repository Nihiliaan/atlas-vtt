/**
 * The remote view's map image (`MosaicCanvasView`): the scene's background image, loaded from the
 * `blob:`/`data:`/`https:` URL the owner fed (`remoteInput.ts` refuses everything else), drawn at
 * the scene's world size. The world rect and image size come from the feed itself, so the grid
 * starts before the texture arrives; the pixels answer from the loaded bitmap once it is here.
 * `change` reports 'image' when a scene is shown, cleared, or its texture has arrived.
 */
import { Container, Sprite, Texture } from 'pixi.js';
import type { MosaicCanvasChange, MosaicCanvasView } from '../pixi/mosaicCanvas/mosaicCanvasView';
import type { PixelRect } from '../pixi/mosaicCanvas/pyramid';

/** One loaded image: the element for the pixels, and the texture the sprite draws. */
export interface LoadedImage {
  bitmap: HTMLImageElement | ImageBitmap;
  texture: Texture;
}

/**
 * Loads one URL as an image (element + texture). Supplied by the plugin layer (`main.ts`), which
 * owns the network: the scenes carry `blob:` object URLs of the session's own images, loaded with
 * an `<img>` element — the window's own way, which `requestUrl` cannot take.
 */
export type RemoteImageLoader = (url: string) => Promise<LoadedImage>;

/** The background as the scene feed carries it; the world size is the image's own, unstretched. */
export interface BackdropScene {
  url: string | null;
  width: number;
  height: number;
}

export class RemoteMapBackdrop implements MosaicCanvasView {
  readonly layer = new Container({ label: 'remote-map-image', eventMode: 'none', interactiveChildren: false });
  private sprite: Sprite | null = null;
  private shown: BackdropScene | null = null;
  private bitmap: LoadedImage['bitmap'] | null = null;
  private generation = 0;
  private disposed = false;
  private readonly listeners = new Set<(change: MosaicCanvasChange) => void>();

  constructor(private readonly load: RemoteImageLoader) {}

  get worldRect(): PixelRect | null {
    return this.shown ? { x: 0, y: 0, width: this.shown.width, height: this.shown.height } : null;
  }

  get imageSize(): { width: number; height: number } | null {
    return this.shown ? { width: this.shown.width, height: this.shown.height } : null;
  }

  onChange(listener: (change: MosaicCanvasChange) => void): () => void {
    this.listeners.add(listener);
    return (): void => { this.listeners.delete(listener); };
  }

  /** Shows `background`, or nothing for null. The world rect follows the feed at once; the texture arrives later. */
  async show(background: BackdropScene | null): Promise<void> {
    if (this.disposed) return;
    const same = background !== null
      && this.shown !== null
      && this.shown.url === background.url
      && this.shown.width === background.width
      && this.shown.height === background.height;
    if (same) return;
    const generation = ++this.generation;
    this.shown = background;
    this.bitmap = null;
    if (this.sprite) {
      this.layer.removeChild(this.sprite);
      this.sprite.destroy();
      this.sprite = null;
    }
    this.emit('image');
    if (!background || !background.url) return;
    const sprite = new Sprite();
    sprite.width = background.width;
    sprite.height = background.height;
    sprite.visible = false;
    this.sprite = sprite;
    this.layer.addChild(sprite);
    try {
      const { bitmap, texture } = await this.load(background.url);
      if (generation !== this.generation || !this.sprite) return;
      this.bitmap = bitmap;
      sprite.texture = texture;
      sprite.width = background.width;
      sprite.height = background.height;
      sprite.visible = true;
      this.emit('image');
    } catch (error) {
      // A background that cannot load stays invisible; the world rect (and with it the grid and the tokens) stands.
      console.error('[Atlas API] The remote scene\'s background could not be loaded:', error);
    }
  }

  dispose(): void {
    this.disposed = true;
    this.generation++;
    if (this.sprite) {
      this.layer.removeChild(this.sprite);
      this.sprite.destroy();
      this.sprite = null;
    }
    this.bitmap = null;
    this.shown = null;
    this.listeners.clear();
  }

  /** The whole image, fit within `maxSide`; null without a loaded bitmap. */
  async overview(maxSide: number): Promise<ImageBitmap | null> {
    return this.pixels(this.bitmap?.width ?? 0, this.bitmap?.height ?? 0, 0, 0, this.bitmap?.width ?? 0, this.bitmap?.height ?? 0, maxSide);
  }

  /** A part of the image, in image pixels, fit within `maxSide`; null without a loaded bitmap. */
  async window(rect: PixelRect, maxSide: number): Promise<ImageBitmap | null> {
    return this.pixels(this.bitmap?.width ?? 0, this.bitmap?.height ?? 0, rect.x, rect.y, rect.width, rect.height, maxSide);
  }

  private async pixels(
    imageWidth: number, imageHeight: number,
    x: number, y: number, width: number, height: number,
    maxSide: number,
  ): Promise<ImageBitmap | null> {
    const bitmap = this.bitmap;
    if (!bitmap || width <= 0 || height <= 0) return null;
    const scale = Math.min(1, maxSide / Math.max(1, Math.max(width, height)));
    const outWidth = Math.max(1, Math.round(width * scale));
    const outHeight = Math.max(1, Math.round(height * scale));
    const canvas = createEl('canvas');
    canvas.width = outWidth;
    canvas.height = outHeight;
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.drawImage(bitmap, x, y, width, height, 0, 0, outWidth, outHeight);
    return createImageBitmap(canvas);
  }

  private emit(change: MosaicCanvasChange): void {
    for (const listener of [...this.listeners]) listener(change);
  }
}
