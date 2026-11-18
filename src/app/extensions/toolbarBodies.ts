import { Puzzle } from 'lucide-react';
import type { ResponsiveToolbarItem } from '../packages/components/toolbar/toolbarTypes';
import { buttonItem } from '../packages/components/toolbar/toolbarItems';
import type { ToolbarItem } from '../../api/types/ui';
import { lucideIcon } from './lucideIcon';
import { safely } from './SlotRegistry';
import { toolbarSlot } from './slots';
import { useSlot } from './useSlot';

/**
 * The extensions' toolbar items as first-class bodies of the main toolbar: they render through
 * Atlas's own `buttonItem` (the same `ToolButton` the catalog uses), appended after Atlas's
 * controls and before the view switch, and participate in the bar's fit like every other item.
 * Each click is told which view it runs in (`ViewContext`, GM map views only here).
 */
export function useExtensionToolbarBodies(viewId: string, isPlayerView: boolean): ResponsiveToolbarItem[] {
  const entries = useSlot(toolbarSlot);
  if (isPlayerView || entries.length === 0) return [];
  return entries.map(({ owner, item }: { owner: string; item: ToolbarItem }) => ({
    id: `${owner}:${item.id}`,
    ...buttonItem({
      icon: lucideIcon(item.icon) ?? Puzzle,
      label: item.label,
      shortcut: item.shortcut ?? '',
      isActive: item.isActive
        ? safely(owner, `toolbar item "${item.id}" isActive`, () => item.isActive?.({ viewId, kind: 'map', isPlayerView }) === true, false)
        : false,
      pinned: false,
      onClick: () => safely(owner, `toolbar item "${item.id}" onClick`, () => item.onClick({ viewId, kind: 'map', isPlayerView: false }), undefined),
    }),
  }));
}
