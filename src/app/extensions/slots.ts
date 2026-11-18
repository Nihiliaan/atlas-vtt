import type {
  DashboardTile, MenuItem, PaletteSection, PanelSpec, ToolbarItem, ViewContext,
} from '../../api/types/ui';
import { SlotRegistry } from './SlotRegistry';

/** What extensions add to Atlas's UI, one registry per place; the facade in `src/api/ui` fills them. */
export const toolbarSlot = new SlotRegistry<ToolbarItem>();
export const paletteSlot = new SlotRegistry<PaletteSection>();
export const dashboardSlot = new SlotRegistry<DashboardTile>();
export const viewMenuSlot = new SlotRegistry<(ctx: ViewContext) => MenuItem[]>();
export const tokenMenuSlot = new SlotRegistry<(ctx: TokenMenuContext) => MenuItem[]>();
export const panelSlot = new SlotRegistry<PanelSpec>();

import type { TokenMenuContext } from '../../api/types/ui';

/** Asks every reader to read the callbacks of every slot again. */
export function invalidateSlots(): void {
  for (const slot of [toolbarSlot, paletteSlot, dashboardSlot, viewMenuSlot, tokenMenuSlot, panelSlot]) slot.invalidate();
}
