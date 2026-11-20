import { Puzzle } from 'lucide-react';
import type { ResponsiveToolbarItem } from '../packages/components/toolbar/toolbarTypes';
import { buttonItem } from '../packages/components/toolbar/toolbarItems';
import type { ToolbarItem, ToolbarItemContext, ViewContext } from '../../api/types/ui';
import { lucideIcon } from './lucideIcon';
import { safely } from './SlotRegistry';
import { toolbarSlot } from './slots';
import { useSlot } from './useSlot';

/** What the toolbar tells the extensions about the view it draws in, plus who opened a remote view. */
export interface ExtensionToolbarContext extends ViewContext {
  /** The id of the extension that opened this remote view, or null in a map view (and for an orphan tab). */
  ownerId: string | null;
}

/**
 * The extensions' toolbar items as first-class bodies of the main toolbar: they render through
 * Atlas's own `buttonItem` (the same `ToolButton` the catalog uses), appended after Atlas's own
 * controls and before the view switch, and participate in the bar's fit like every other item.
 * An item shows in the views its `views` names (default the GM's map views only, so the GM's
 * tools never leak into a remote view), where its `isVisible` allows. A remote item shows in the
 * remote view its own extension opened (`ownRemote`). Each callback is told which view it runs in.
 */
export function useExtensionToolbarBodies(ctx: ExtensionToolbarContext): ResponsiveToolbarItem[] {
  const entries = useSlot(toolbarSlot);
  const items: ResponsiveToolbarItem[] = [];
  for (const { owner, item } of entries) {
    if (!showsIn(item, ctx, owner)) continue;
    items.push({
      id: `${owner}:${item.id}`,
      ...buttonItem({
        icon: lucideIcon(item.icon) ?? Puzzle,
        label: item.label,
        shortcut: item.shortcut ?? '',
        isActive: item.isActive
          ? safely(owner, `toolbar item "${item.id}" isActive`, () => item.isActive?.(ctx) === true, false)
          : false,
        pinned: false,
        onClick: () => safely(owner, `toolbar item "${item.id}" onClick`, () => item.onClick(ctx), undefined),
      }),
    });
  }
  return items;
}

/** Whether `item` shows here: the view is one of its `views` (default the GM's map views), and its `isVisible` allows. */
function showsIn(item: ToolbarItem, ctx: ExtensionToolbarContext, owner: string): boolean {
  if (!(item.views ?? ['map']).includes(ctx.kind)) return false;
  const itemCtx: ToolbarItemContext = { ...ctx, ownRemote: ctx.ownerId !== null && ctx.ownerId === owner };
  return item.isVisible
    ? safely(owner, `toolbar item "${item.id}" isVisible`, () => item.isVisible?.(itemCtx) === true, false)
    : true;
}
