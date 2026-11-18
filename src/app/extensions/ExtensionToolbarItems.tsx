import React from 'react';
import { icons } from 'lucide-react';
function lucideIcon(name: string): React.ComponentType<{ className?: string }> | undefined {
  const pascal = name.split('-').map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join('');
  return (icons as unknown as Record<string, React.ComponentType<{ className?: string }>>)[pascal] ?? (icons as unknown as Record<string, React.ComponentType<{ className?: string }>>)[name];
}

import type { ToolbarItem } from '../../api/types/ui';
import { ToolButton } from '../packages/components/primitives/ToolButton';
import { TooltipProvider } from '../packages/components/primitives/tooltip';
import { useAtlasUI } from '../react/root/AtlasUIContext';
import { useViewStoreHook } from '../react/ViewStoreContext';
import { safely } from './SlotRegistry';
import { toolbarSlot } from './slots';
import { useSlot } from './useSlot';
import { viewContextOf } from './viewContext';

/**
 * The extensions' toolbar buttons, in the bottom row's end slot after the view actions: each item
 * renders as a `ToolButton` (icon by its Lucide name), read again when items are added, removed or
 * invalidated. Only items whose `views` name this view's kind and whose `isVisible` allows show.
 */
export function ExtensionToolbarItems(): React.ReactElement | null {
  const entries = useSlot(toolbarSlot);
  const { view } = useAtlasUI();
  if (entries.length === 0) return null;
  return (
    <TooltipProvider delayDuration={300}>
      <div className="atlas-extension-toolbar-items">
        {entries.map(({ owner, item }) => (
          <ExtensionToolbarButton key={`${owner}:${item.id}`} owner={owner} item={item} />
        ))}
      </div>
    </TooltipProvider>
  );
}

function ExtensionToolbarButton({ owner, item }: { owner: string; item: ToolbarItem }): React.ReactElement | null {
  const { view } = useAtlasUI();
  const store = useViewStoreHook();
  if (!view || !store) return null;
  const ctx = viewContextOf(view, store);
  if (!(item.views ?? ['map']).includes(ctx.kind)) return null;
  if (item.isVisible && !safely(owner, `toolbar item "${item.id}" isVisible`, () => item.isVisible?.({ ...ctx, ownRemote: false }), false)) return null;
  const Icon = lucideIcon(item.icon) ?? icons.Puzzle;
  const active = item.isActive ? safely(owner, `toolbar item "${item.id}" isActive`, () => item.isActive?.(ctx), false) === true : false;
  const badge = item.badge ? safely(owner, `toolbar item "${item.id}" badge`, () => item.badge?.(ctx), null) : null;
  return (
    <span className="atlas-extension-toolbar-item">
      <ToolButton
        icon={Icon}
        label={item.label}
        {...(item.shortcut ? { shortcut: item.shortcut } : {})}
        isActive={active}
        onClick={() => safely(owner, `toolbar item "${item.id}" onClick`, () => item.onClick(ctx), undefined)}
      />
      {badge != null && (
        <span className="atlas-extension-toolbar-item__badge">{badge === true ? '•' : String(badge)}</span>
      )}
    </span>
  );
}
