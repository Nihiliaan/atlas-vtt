import type React from 'react';
import type { HudEdge } from '../../../ui/hudLayout';

export interface ContainerMetrics {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export const SNAP_THRESHOLD = 28;
export const VIEWPORT_MARGIN = 8;

const SLOT_PANEL_SELECTOR = '.atlas-online-log, .atlas-online-log-tab, .atlas-player-initiative';

export function hasContentTarget(content: HTMLElement): boolean {
  if (content.childElementCount === 0) return false;
  const first = content.firstElementChild;
  if (first instanceof HTMLElement && first.dataset.hudSlot === 'true') {
    return first.querySelector(SLOT_PANEL_SELECTOR) !== null;
  }
  return true;
}

export function resolveMeasureTarget(content: HTMLElement | null): HTMLElement | null {
  const first = content?.firstElementChild;
  if (!(first instanceof HTMLElement)) return null;
  if (first.dataset.hudSlot === 'true') {
    return first.querySelector<HTMLElement>(SLOT_PANEL_SELECTOR) ?? first;
  }
  return first;
}

export function getContainerMetrics(el: HTMLElement | null, probe: HTMLElement | null): ContainerMetrics | null {
  if (!el) return null;
  const host = el.closest<HTMLElement>('.atlas-ui') ?? el.parentElement;
  if (!host) return null;
  const r = host.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return null;
  const pr = probe?.getBoundingClientRect();
  return {
    left: Math.round(r.left - (pr ? pr.left : 0)),
    top: Math.round(r.top - (pr ? pr.top : 0)),
    width: Math.round(r.width),
    height: Math.round(r.height),
  };
}

/** 根据停靠边缘与 `.atlas-ui` 容器尺寸计算边缘吸附预览框坐标（固定在容器四边内侧）。 */
export function previewStyleForEdge(edge: HudEdge, container: ContainerMetrics): React.CSSProperties {
  const innerW = Math.max(80, container.width - VIEWPORT_MARGIN * 2);
  const innerH = Math.max(80, container.height - VIEWPORT_MARGIN * 2);
  if (edge === 'left') {
    return {
      left: `${container.left + VIEWPORT_MARGIN}px`,
      top: `${container.top + VIEWPORT_MARGIN}px`,
      width: '72px',
      height: `${innerH}px`,
    };
  }
  if (edge === 'right') {
    return {
      left: `${container.left + container.width - VIEWPORT_MARGIN - 72}px`,
      top: `${container.top + VIEWPORT_MARGIN}px`,
      width: '72px',
      height: `${innerH}px`,
    };
  }
  if (edge === 'top') {
    return {
      left: `${container.left + VIEWPORT_MARGIN}px`,
      top: `${container.top + VIEWPORT_MARGIN}px`,
      width: `${innerW}px`,
      height: '56px',
    };
  }
  return {
    left: `${container.left + VIEWPORT_MARGIN}px`,
    top: `${container.top + container.height - VIEWPORT_MARGIN - 56}px`,
    width: `${innerW}px`,
    height: '56px',
  };
}

/** 统一绑定拖拽/缩放期间的全局捕获指针监听，并在结束时自动释放指针捕获与解绑监听。 */
export function attachPointerSession(
  captureEl: HTMLElement,
  pointerId: number,
  onMove: (ev: PointerEvent) => void,
  onEnd: (ev: PointerEvent) => void,
): void {
  const win = captureEl.ownerDocument.defaultView ?? window;
  try { captureEl.setPointerCapture?.(pointerId); } catch { /* ignore synthetic pointer */ }

  const finish = (ev: PointerEvent): void => {
    win.removeEventListener('pointermove', onMove, true);
    win.removeEventListener('pointerup', finish, true);
    win.removeEventListener('pointercancel', finish, true);
    try { captureEl.releasePointerCapture?.(pointerId); } catch { /* ignore synthetic pointer */ }
    onEnd(ev);
  };

  win.addEventListener('pointermove', onMove, true);
  win.addEventListener('pointerup', finish, true);
  win.addEventListener('pointercancel', finish, true);
}
