/** A map's size in world pixels. */
export interface MapSize { width: number; height: number }

/** The loaded background's size, read from the view's renderer; 0 × 0 while none is loaded. */
export function loadedMapSize(view: {
  readonly renderer: { getMapImage(): { worldRect: { width: number; height: number } | null | undefined } | null } | null;
}): MapSize {
  const image = view.renderer?.getMapImage() ?? null;
  const rect = image?.worldRect;
  if (!rect || !(rect.width > 0) || !(rect.height > 0)) return { width: 0, height: 0 };
  return { width: rect.width, height: rect.height };
}
