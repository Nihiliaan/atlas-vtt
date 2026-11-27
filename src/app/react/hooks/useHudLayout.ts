import { useCallback, useEffect, useState } from 'react';
import { SettingsService } from '../../services/SettingsService';
import type { HudEdge, HudPanelId, HudPanelLayout } from '../../ui/hudLayout';
import { useAtlasUI } from '../root/AtlasUIContext';

export interface UseHudLayoutResult {
  readonly layout: HudPanelLayout | undefined;
  readonly setLayout: (next: HudPanelLayout | undefined) => void;
  readonly resetLayout: () => void;
  readonly toggleSidebar: (fallbackEdge?: HudEdge, currentSize?: { width: number; height: number }) => void;
  readonly toggleCollapsed: () => void;
}

/** 订阅并操作指定 HUD 面板的自定义布局（浮动 / 停靠 / 侧边栏 / 尺寸）。 */
export function useHudLayout(panelId: HudPanelId, defaultEdge: HudEdge = 'right'): UseHudLayoutResult {
  const { app } = useAtlasUI();
  const settings = SettingsService.forApp(app);
  const [layout, setLayoutState] = useState<HudPanelLayout | undefined>(() => settings?.getHudLayout(panelId));

  useEffect(() => {
    if (!settings) return undefined;
    setLayoutState(settings.getHudLayout(panelId));
    return settings.onChange(() => {
      setLayoutState(settings.getHudLayout(panelId));
    });
  }, [settings, panelId]);

  const setLayout = useCallback((next: HudPanelLayout | undefined): void => {
    setLayoutState(next?.mode === 'default' ? undefined : next);
    settings?.setHudLayout(panelId, next);
  }, [settings, panelId]);

  const resetLayout = useCallback((): void => {
    setLayout(undefined);
  }, [setLayout]);

  const toggleSidebar = useCallback((
    fallbackEdge: HudEdge = defaultEdge,
    currentSize?: { width: number; height: number },
  ): void => {
    if (layout?.mode === 'sidebar') {
      setLayout(undefined);
      return;
    }
    const edge: HudEdge = layout?.edge ?? fallbackEdge;
    const width = layout?.width ?? currentSize?.width;
    const height = layout?.height ?? currentSize?.height;
    setLayout({
      mode: 'sidebar',
      edge,
      ...(width !== undefined && { width }),
      ...(height !== undefined && { height }),
      collapsed: false,
    });
  }, [layout, defaultEdge, setLayout]);

  const toggleCollapsed = useCallback((): void => {
    if (!layout || layout.mode !== 'sidebar') return;
    setLayout({ ...layout, collapsed: !layout.collapsed });
  }, [layout, setLayout]);

  return { layout, setLayout, resetLayout, toggleSidebar, toggleCollapsed };
}

/** 监听当前窗口是否按住 Ctrl（macOS 同时兼容 Cmd/Meta 仅限非冲突时；此处严格按需求响应 Ctrl）。 */
export function useCtrlPressed(doc?: Document | null): boolean {
  const [pressed, setPressed] = useState(false);

  useEffect(() => {
    const targetDoc = doc ?? (typeof document !== 'undefined' ? document : null);
    const win = targetDoc?.defaultView ?? (typeof window !== 'undefined' ? window : null);
    if (!win) return undefined;

    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Control' || e.ctrlKey) setPressed(true);
    };
    const onKeyUp = (e: KeyboardEvent): void => {
      if (e.key === 'Control' || !e.ctrlKey) setPressed(false);
    };
    const syncPointerCtrl = (e: PointerEvent): void => {
      setPressed((prev) => (prev === e.ctrlKey ? prev : e.ctrlKey));
    };
    const reset = (): void => setPressed(false);

    win.addEventListener('keydown', onKeyDown, true);
    win.addEventListener('keyup', onKeyUp, true);
    win.addEventListener('pointermove', syncPointerCtrl, true);
    win.addEventListener('pointerdown', syncPointerCtrl, true);
    win.addEventListener('blur', reset);
    targetDoc?.addEventListener('visibilitychange', reset);
    return () => {
      win.removeEventListener('keydown', onKeyDown, true);
      win.removeEventListener('keyup', onKeyUp, true);
      win.removeEventListener('pointermove', syncPointerCtrl, true);
      win.removeEventListener('pointerdown', syncPointerCtrl, true);
      win.removeEventListener('blur', reset);
      targetDoc?.removeEventListener('visibilitychange', reset);
    };
  }, [doc]);

  return pressed;
}
