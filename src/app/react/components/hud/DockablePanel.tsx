import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, PanelRight, RotateCcw } from 'lucide-react';
import {
  clampRectToViewport,
  detectSnapEdge,
  dockedRectForEdge,
  sidebarRectForEdge,
  type HudEdge,
  type HudPanelId,
  type HudRect,
  type HudSize,
} from '../../../ui/hudLayout';
import { observeResize } from '../../../utils/observeResize';
import { useCtrlPressed, useHudLayout } from '../../hooks/useHudLayout';
import { LabelTooltip, TooltipProvider } from '../../../packages/components/primitives/tooltip';
import { HudPlacementContext, type HudPlacement } from '../../../packages/components/primitives/hudPlacement';
import { ToolbarSpaceContext } from '../../../packages/components/toolbar/toolbarSpace';
import {
  attachPointerSession,
  getContainerMetrics,
  hasContentTarget,
  previewStyleForEdge,
  resolveMeasureTarget,
  SNAP_THRESHOLD,
  VIEWPORT_MARGIN,
  type ContainerMetrics,
} from './hudDom';
import './hud-dock.scss';

export type HudResizeAxes = 'both' | 'x' | 'y' | 'none';

export interface DockablePanelProps {
  readonly panelId: HudPanelId;
  readonly defaultEdge?: HudEdge;
  readonly resizable?: boolean;
  readonly resizeAxes?: HudResizeAxes;
  readonly minWidth?: number;
  readonly minHeight?: number;
  readonly className?: string;
  readonly children: React.ReactNode;
}

/**
 * 统一的可拖拽、可缩放、可边缘停靠与侧边栏化 HUD 容器：
 * - 按住 `Ctrl` + 左键拖拽任意位置即可自由移动；
 * - 拖近 `.atlas-ui` 四边时在精确边缘位置显示吸附预览，松手自动停靠；
 * - 自定义定位态使用 `position: fixed`（基于 `.atlas-ui` 视口偏移），窗口变化时停靠边自动贴边保持；
 * - 仅在自定义定位态挂载缩放手柄，避免 `display: contents` 下手柄错位。
 */
export function DockablePanel({
  panelId,
  defaultEdge = 'right',
  resizable = true,
  resizeAxes = 'both',
  minWidth = 80,
  minHeight = 40,
  className = '',
  children,
}: DockablePanelProps): React.ReactElement {
  const { layout, setLayout, resetLayout, toggleSidebar, toggleCollapsed } = useHudLayout(panelId, defaultEdge);
  const rootRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const probeRef = useRef<HTMLSpanElement>(null);
  const ctrlPressed = useCtrlPressed(rootRef.current?.ownerDocument);

  const [dragRect, setDragRect] = useState<HudRect | null>(null);
  const [snapPreview, setSnapPreview] = useState<HudEdge | null>(null);
  const [isResizing, setIsResizing] = useState(false);
  const [container, setContainer] = useState<ContainerMetrics>({ left: 0, top: 0, width: 1280, height: 720 });
  const measuredSizeRef = useRef<HudSize>({ width: minWidth, height: minHeight });
  const [dockedMeasured, setDockedMeasured] = useState<HudSize | null>(null);
  const [hasContent, setHasContent] = useState(true);

  useLayoutEffect(() => {
    const content = contentRef.current;
    if (!content) return undefined;
    const syncContent = (): void => {
      const nonEmpty = hasContentTarget(content);
      setHasContent((prev) => (prev === nonEmpty ? prev : nonEmpty));
      const target = resolveMeasureTarget(content);
      if (nonEmpty && target) {
        const r = target.getBoundingClientRect();
        const w = Math.round(r.width);
        const h = Math.round(r.height);
        if (w > 0 && h > 0) {
          measuredSizeRef.current = { width: w, height: h };
        }
      }
    };
    syncContent();
    const isSlot = content.firstElementChild instanceof HTMLElement && content.firstElementChild.dataset.hudSlot === 'true';
    const observer = new MutationObserver(syncContent);
    observer.observe(content, { childList: true, subtree: isSlot });
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const host = rootRef.current?.closest<HTMLElement>('.atlas-ui') ?? rootRef.current?.parentElement;
    if (!host) return undefined;
    const sync = (): void => {
      const next = getContainerMetrics(rootRef.current, probeRef.current);
      if (next) {
        setContainer((prev) =>
          prev.left === next.left && prev.top === next.top && prev.width === next.width && prev.height === next.height
            ? prev
            : next,
        );
      }
    };
    sync();
    return observeResize([host], sync);
  }, []);

  const isCustom = layout !== undefined && layout.mode !== 'default';
  const isSidebar = layout?.mode === 'sidebar';
  const isCollapsed = Boolean(isSidebar && layout?.collapsed);
  const activeEdge: HudEdge | undefined = layout?.edge;
  const effectiveCustom = isCustom || dragRect !== null;
  const effectiveEdge: HudEdge | undefined = dragRect ? (snapPreview ?? defaultEdge) : activeEdge;
  const orientation: 'vertical' | 'horizontal' =
    effectiveEdge === 'left' || effectiveEdge === 'right' ? 'vertical' : 'horizontal';

  useLayoutEffect(() => {
    if (layout?.mode !== 'docked' && !snapPreview) {
      setDockedMeasured(null);
      return undefined;
    }
    const target = resolveMeasureTarget(contentRef.current);
    if (!target) return undefined;
    const syncDocked = (): void => {
      const r = target.getBoundingClientRect();
      const w = Math.round(r.width);
      const h = Math.round(r.height);
      if (w > 0 && h > 0) {
        measuredSizeRef.current = { width: w, height: h };
        setDockedMeasured((prev) => (prev && prev.width === w && prev.height === h ? prev : { width: w, height: h }));
      }
    };
    syncDocked();
    return observeResize([target], syncDocked);
  }, [layout?.mode, layout?.edge, snapPreview]);

  const startDrag = useCallback((e: React.PointerEvent<HTMLDivElement>): void => {
    if (!e.ctrlKey || e.button !== 0 || !hasContent) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-hud-no-drag="true"]')) return;

    const el = rootRef.current;
    const metrics = getContainerMetrics(el, probeRef.current);
    if (!el || !metrics) return;

    e.preventDefault();
    e.stopPropagation();

    const hostEl = el.closest<HTMLElement>('.atlas-ui') ?? el.parentElement;
    const hostRect = hostEl?.getBoundingClientRect();
    const contentChild = resolveMeasureTarget(contentRef.current);
    const measureEl = (!isCustom && contentChild) ? contentChild : el;
    const box = measureEl.getBoundingClientRect();
    const startRect: HudRect = {
      x: box.left - (hostRect?.left ?? 0),
      y: box.top - (hostRect?.top ?? 0),
      width: Math.max(minWidth, box.width),
      height: Math.max(minHeight, box.height),
    };
    measuredSizeRef.current = { width: startRect.width, height: startRect.height };
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const vp: HudSize = { width: metrics.width, height: metrics.height };

    setContainer(metrics);
    setDragRect(startRect);

    const computeNext = (clientX: number, clientY: number): { rect: HudRect; edge: HudEdge | null } => {
      const raw: HudRect = {
        ...startRect,
        x: startRect.x + (clientX - startClientX),
        y: startRect.y + (clientY - startClientY),
      };
      const clamped = clampRectToViewport(raw, vp, VIEWPORT_MARGIN);
      return { rect: clamped, edge: detectSnapEdge(clamped, vp, SNAP_THRESHOLD) };
    };

    attachPointerSession(
      el,
      e.pointerId,
      (ev) => {
        const { rect, edge } = computeNext(ev.clientX, ev.clientY);
        setDragRect(rect);
        setSnapPreview(edge);
      },
      (ev) => {
        const { rect, edge } = computeNext(ev.clientX, ev.clientY);
        setDragRect(null);
        setSnapPreview(null);

        if (edge) {
          const finalRect: HudRect = {
            ...rect,
            width: layout?.width ?? measuredSizeRef.current.width,
            height: layout?.height ?? measuredSizeRef.current.height,
          };
          const docked = dockedRectForEdge(edge, finalRect, vp, VIEWPORT_MARGIN);
          setLayout({
            mode: 'docked',
            edge,
            x: docked.x,
            y: docked.y,
            ...(layout?.width !== undefined && { width: layout.width }),
            ...(layout?.height !== undefined && { height: layout.height }),
          });
        } else {
          setLayout({
            mode: 'floating',
            x: rect.x,
            y: rect.y,
            ...(layout?.width !== undefined && { width: layout.width }),
            ...(layout?.height !== undefined && { height: layout.height }),
          });
        }
      },
    );
  }, [hasContent, isCustom, layout?.height, layout?.width, minHeight, minWidth, setLayout]);

  const startResize = useCallback((axis: 'x' | 'y' | 'xy', e: React.PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0 || !hasContent) return;
    const el = rootRef.current;
    const metrics = getContainerMetrics(el, probeRef.current);
    if (!el || !metrics) return;

    e.preventDefault();
    e.stopPropagation();

    const handleEl = e.currentTarget;
    const hostEl = el.closest<HTMLElement>('.atlas-ui') ?? el.parentElement;
    const hostRect = hostEl?.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    const originX = box.left - (hostRect?.left ?? 0);
    const originY = box.top - (hostRect?.top ?? 0);
    const startW = box.width;
    const startH = box.height;
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const resizeLeftEdge = activeEdge === 'right';
    const resizeTopEdge = activeEdge === 'bottom';

    const computeResized = (clientX: number, clientY: number): HudRect => {
      const dx = clientX - startClientX;
      const dy = clientY - startClientY;
      let nextW = startW;
      let nextX = originX;
      if (axis === 'x' || axis === 'xy') {
        if (resizeLeftEdge) {
          nextW = Math.max(minWidth, startW - dx);
          nextX = originX + (startW - nextW);
        } else {
          nextW = Math.max(minWidth, startW + dx);
        }
      }
      let nextH = startH;
      let nextY = originY;
      if (axis === 'y' || axis === 'xy') {
        if (resizeTopEdge) {
          nextH = Math.max(minHeight, startH - dy);
          nextY = originY + (startH - nextH);
        } else {
          nextH = Math.max(minHeight, startH + dy);
        }
      }
      return clampRectToViewport(
        { x: nextX, y: nextY, width: nextW, height: nextH },
        { width: metrics.width, height: metrics.height },
        VIEWPORT_MARGIN,
      );
    };

    attachPointerSession(
      handleEl,
      e.pointerId,
      (ev) => {
        setIsResizing(true);
        setDragRect(computeResized(ev.clientX, ev.clientY));
      },
      (ev) => {
        const next = computeResized(ev.clientX, ev.clientY);
        measuredSizeRef.current = { width: next.width, height: next.height };
        setIsResizing(false);
        setDragRect(null);
        setLayout({
          mode: layout?.mode && layout.mode !== 'default' ? layout.mode : 'floating',
          ...(layout?.edge !== undefined && { edge: layout.edge }),
          x: next.x,
          y: next.y,
          ...(axis === 'x' || axis === 'xy' ? { width: next.width } : layout?.width !== undefined ? { width: layout.width } : {}),
          ...(axis === 'y' || axis === 'xy' ? { height: next.height } : layout?.height !== undefined ? { height: layout.height } : {}),
          ...(layout?.collapsed !== undefined && { collapsed: layout.collapsed }),
        });
      },
    );
  }, [activeEdge, hasContent, layout, minHeight, minWidth, setLayout]);

  const handleToggleSidebar = useCallback((): void => {
    const el = rootRef.current;
    const contentChild = resolveMeasureTarget(contentRef.current);
    const measureEl = (!isCustom && contentChild) ? contentChild : el;
    const box = measureEl?.getBoundingClientRect();
    toggleSidebar(defaultEdge, box ? { width: Math.max(minWidth, box.width), height: Math.max(minHeight, box.height) } : undefined);
  }, [defaultEdge, isCustom, minHeight, minWidth, toggleSidebar]);

  const viewport: HudSize = { width: container.width, height: container.height };
  const inlineStyle: React.CSSProperties = {};
  if (!hasContent) {
    inlineStyle.display = 'none';
  } else if (dragRect) {
    inlineStyle.position = 'fixed';
    if (snapPreview) {
      const snappedSize = dockedMeasured ?? measuredSizeRef.current;
      const snapped = dockedRectForEdge(
        snapPreview,
        {
          ...dragRect,
          width: layout?.width ?? snappedSize.width,
          height: layout?.height ?? snappedSize.height,
        },
        viewport,
        VIEWPORT_MARGIN,
      );
      inlineStyle.left = `${container.left + snapped.x}px`;
      inlineStyle.top = `${container.top + snapped.y}px`;
      if (layout?.width !== undefined) inlineStyle.width = `${layout.width}px`;
      if (layout?.height !== undefined) inlineStyle.height = `${layout.height}px`;
    } else {
      inlineStyle.left = `${container.left + dragRect.x}px`;
      inlineStyle.top = `${container.top + dragRect.y}px`;
      if (isResizing || layout?.width !== undefined) inlineStyle.width = `${dragRect.width}px`;
      if (isResizing || layout?.height !== undefined) inlineStyle.height = `${dragRect.height}px`;
    }
  } else if (isCustom && layout) {
    inlineStyle.position = 'fixed';
    if (layout.mode === 'sidebar') {
      const sbEdge = layout.edge ?? defaultEdge;
      const sbRect = sidebarRectForEdge(
        sbEdge,
        { width: layout.width ?? Math.max(260, minWidth), height: layout.height ?? Math.max(240, minHeight) },
        viewport,
        VIEWPORT_MARGIN,
      );
      inlineStyle.left = `${container.left + sbRect.x}px`;
      inlineStyle.top = `${container.top + sbRect.y}px`;
      inlineStyle.width = `${sbRect.width}px`;
      inlineStyle.height = `${sbRect.height}px`;
      if (isCollapsed) {
        if (sbEdge === 'left') inlineStyle.transform = 'translateX(calc(-100% + 18px))';
        else if (sbEdge === 'right') inlineStyle.transform = 'translateX(calc(100% - 18px))';
        else if (sbEdge === 'top') inlineStyle.transform = 'translateY(calc(-100% + 18px))';
        else inlineStyle.transform = 'translateY(calc(100% - 18px))';
      }
    } else {
      const autoSize = layout.mode === 'docked' && dockedMeasured ? dockedMeasured : measuredSizeRef.current;
      const estW = layout.width ?? Math.max(minWidth, autoSize.width);
      const estH = layout.height ?? Math.max(minHeight, autoSize.height);
      const baseRect: HudRect = {
        x: layout.x ?? VIEWPORT_MARGIN,
        y: layout.y ?? VIEWPORT_MARGIN,
        width: estW,
        height: estH,
      };
      // 停靠态在视口尺寸变化时始终重新锚定到对应边缘，防止窗口拉伸后面板漂移或瞬移
      const resolved = layout.mode === 'docked' && layout.edge
        ? dockedRectForEdge(layout.edge, baseRect, viewport, VIEWPORT_MARGIN)
        : clampRectToViewport(baseRect, viewport, VIEWPORT_MARGIN);
      inlineStyle.left = `${container.left + resolved.x}px`;
      inlineStyle.top = `${container.top + resolved.y}px`;
      if (layout.width !== undefined) inlineStyle.width = `${resolved.width}px`;
      if (layout.height !== undefined) inlineStyle.height = `${resolved.height}px`;
    }
  }

  const effectiveAxes: HudResizeAxes = !resizable ? 'none' : (panelId === 'main-toolbar' && orientation === 'vertical' ? 'none' : resizeAxes);
  const canResizeX = effectiveAxes === 'both' || effectiveAxes === 'x';
  const canResizeY = effectiveAxes === 'both' || effectiveAxes === 'y';

  const toolbarSpaceOverride =
    panelId === 'main-toolbar' && effectiveCustom
      ? (orientation === 'vertical' ? null : (dragRect && isResizing ? Math.max(120, dragRect.width - 16) : (layout?.width !== undefined ? Math.max(120, layout.width - 16) : null)))
      : undefined;

  const placementValue: HudPlacement = {
    isCustom: effectiveCustom,
    ...(effectiveEdge !== undefined && { edge: effectiveEdge }),
    orientation: effectiveCustom && effectiveEdge ? orientation : 'horizontal',
  };

  const innerChildren = toolbarSpaceOverride !== undefined ? (
    <ToolbarSpaceContext.Provider value={toolbarSpaceOverride}>{children}</ToolbarSpaceContext.Provider>
  ) : children;

  const renderedChildren = (
    <HudPlacementContext.Provider value={placementValue}>{innerChildren}</HudPlacementContext.Provider>
  );

  return (
    <>
      <span
        ref={probeRef}
        style={{ position: 'fixed', left: 0, top: 0, width: 0, height: 0, pointerEvents: 'none' }}
        aria-hidden="true"
      />
      {snapPreview && (
        <div
          className={`atlas-hud-dock-preview atlas-hud-dock-preview--${snapPreview}`}
          style={previewStyleForEdge(snapPreview, container)}
          aria-hidden="true"
        />
      )}
      <div
        ref={rootRef}
        data-hud-panel={panelId}
        data-hud-mode={layout?.mode ?? 'default'}
        data-hud-edge={effectiveEdge}
        data-hud-orientation={effectiveCustom && effectiveEdge ? orientation : undefined}
        data-hud-ctrl={ctrlPressed && hasContent ? 'true' : undefined}
        data-hud-dragging={dragRect ? 'true' : undefined}
        data-hud-sized={inlineStyle.width !== undefined || inlineStyle.height !== undefined ? 'true' : undefined}
        data-hud-collapsed={isCollapsed ? 'true' : undefined}
        className={`atlas-hud-dockable ${effectiveCustom ? 'atlas-hud-dockable--custom' : ''} ${isSidebar ? 'atlas-hud-dockable--sidebar' : ''} ${className}`.trim()}
        style={inlineStyle}
        onPointerDownCapture={startDrag}
      >
        <div ref={contentRef} className="atlas-hud-dockable__content">
          {renderedChildren}
        </div>

        {ctrlPressed && hasContent && isCustom && (
          <TooltipProvider delayDuration={200}>
            <div className="atlas-hud-ctrl-bar" data-hud-no-drag="true">
              <LabelTooltip label={isSidebar ? '退出侧边栏' : '切换侧边栏样式'}>
                <button
                  type="button"
                  className="atlas-hud-ctrl-btn"
                  aria-label={isSidebar ? '退出侧边栏' : '切换侧边栏样式'}
                  onClick={handleToggleSidebar}
                >
                  <PanelRight size={13} />
                </button>
              </LabelTooltip>
              <LabelTooltip label="恢复默认位置">
                <button
                  type="button"
                  className="atlas-hud-ctrl-btn"
                  aria-label="恢复默认位置"
                  onClick={resetLayout}
                >
                  <RotateCcw size={13} />
                </button>
              </LabelTooltip>
            </div>
          </TooltipProvider>
        )}

        {isSidebar && hasContent && (
          <button
            type="button"
            className={`atlas-hud-sidebar-toggle atlas-hud-sidebar-toggle--${activeEdge ?? defaultEdge}`}
            data-hud-no-drag="true"
            aria-label={isCollapsed ? '展开侧边栏' : '收起侧边栏'}
            onClick={toggleCollapsed}
          >
            {(activeEdge ?? defaultEdge) === 'left'
              ? (isCollapsed ? <ChevronRight size={14} /> : <ChevronLeft size={14} />)
              : (isCollapsed ? <ChevronLeft size={14} /> : <ChevronRight size={14} />)}
          </button>
        )}

        {/* 仅在自定义定位态挂载缩放手柄，避免 default 模式下 display: contents 导致手柄定位错乱 */}
        {isCustom && effectiveAxes !== 'none' && hasContent && !isCollapsed && (
          <>
            {canResizeX && (
              <div
                className={`atlas-hud-resize-handle atlas-hud-resize-handle--${activeEdge === 'right' ? 'left' : 'right'}`}
                data-hud-no-drag="true"
                onPointerDown={(e) => startResize('x', e)}
              />
            )}
            {canResizeY && (
              <div
                className={`atlas-hud-resize-handle atlas-hud-resize-handle--${activeEdge === 'bottom' ? 'top' : 'bottom'}`}
                data-hud-no-drag="true"
                onPointerDown={(e) => startResize('y', e)}
              />
            )}
            {canResizeX && canResizeY && (
              <div
                className={`atlas-hud-resize-handle atlas-hud-resize-handle--${activeEdge === 'right' ? 'corner-left' : 'corner'}`}
                data-hud-no-drag="true"
                onPointerDown={(e) => startResize('xy', e)}
              />
            )}
          </>
        )}
      </div>
    </>
  );
}
