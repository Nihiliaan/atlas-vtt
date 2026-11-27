import React, { useLayoutEffect, useRef } from 'react';
import { useHudPlacement } from '../../../packages/components/primitives/hudPlacement';

export interface DomSlotHostProps {
  /** 待接管的原生 DOM 宿主所在的祖先节点（如 `.atlas-ui` 或 `view.containerEl`）。 */
  readonly sourceRoot: HTMLElement | null;
  /** 用于定位待接管宿主元素的 CSS 选择器。 */
  readonly selector: string;
  /** 槽位容器的类名（同时供外部挂载器直接查找）。 */
  readonly slotClassName: string;
  /** 是否根据当前 HUD 停靠方向同步玩家端先攻条的横/竖向类名。 */
  readonly syncInitiativeRow?: boolean;
}

/**
 * 将由非 React 模块直接挂载到视图中的 DOM 浮层收编进 `DockablePanel` 内部，
 * 使其在联机玩家端与 GM 端均可统一支持 `Ctrl`+拖拽、边缘停靠、缩放与持久化。
 */
export function DomSlotHost({
  sourceRoot,
  selector,
  slotClassName,
  syncInitiativeRow = false,
}: DomSlotHostProps): React.ReactElement {
  const slotRef = useRef<HTMLDivElement>(null);
  const { edge: hudEdge, isCustom } = useHudPlacement();

  useLayoutEffect(() => {
    const slot = slotRef.current;
    const root = sourceRoot ?? slot?.closest<HTMLElement>('.atlas-ui') ?? null;
    if (!slot || !root) return undefined;

    const adopt = (): void => {
      const target = root.querySelector<HTMLElement>(selector);
      if (target && target.parentElement !== slot) {
        slot.appendChild(target);
      }
    };

    adopt();
    const observer = new MutationObserver(adopt);
    observer.observe(root, { childList: true });
    return () => observer.disconnect();
  }, [sourceRoot, selector]);

  useLayoutEffect(() => {
    const slot = slotRef.current;
    if (!slot || !syncInitiativeRow) return undefined;

    const syncRow = (): void => {
      const panel = slot.querySelector<HTMLElement>('.atlas-player-initiative');
      if (!panel) return;
      if (!isCustom) return;
      const isHorizontal = hudEdge === 'top' || hudEdge === 'bottom';
      panel.classList.toggle('atlas-initiative-panel--row', isHorizontal);
      panel.classList.toggle('atlas-player-initiative--top', hudEdge === 'top');
      panel.classList.toggle('atlas-player-initiative--bottom', hudEdge === 'bottom');
      panel.classList.toggle('atlas-player-initiative--left', hudEdge === 'left');
    };

    syncRow();
    const observer = new MutationObserver(syncRow);
    observer.observe(slot, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [syncInitiativeRow, hudEdge, isCustom]);

  return <div ref={slotRef} className={slotClassName} data-hud-slot="true" />;
}
