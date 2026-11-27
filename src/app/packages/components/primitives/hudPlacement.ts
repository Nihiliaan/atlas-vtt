import { createContext, useContext } from 'react';

export type HudPlacementEdge = 'left' | 'right' | 'top' | 'bottom';
export type HudPlacementOrientation = 'horizontal' | 'vertical';

export interface HudPlacement {
  readonly isCustom: boolean;
  readonly edge?: HudPlacementEdge;
  readonly orientation: HudPlacementOrientation;
}

export const HudPlacementContext = createContext<HudPlacement>({
  isCustom: false,
  orientation: 'horizontal',
});

/** 读取当前组件所处 HUD 容器的停靠边缘与方向（默认水平）。 */
export function useHudPlacement(): HudPlacement {
  return useContext(HudPlacementContext);
}
