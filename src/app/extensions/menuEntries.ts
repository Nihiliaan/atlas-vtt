import React from 'react';
import type { CommandOption } from '../react/components/command-palette/types';
import type { ContextMenuEntry } from '../react/components/context-menu/AtlasContextMenu';
import type { MenuItem, TokenMenuContext, ViewContext } from '../../api/types/ui';
import { icons } from 'lucide-react';
import type { ViewAtlasState } from '../storeFactory';
import { paletteSlot, tokenMenuSlot, viewMenuSlot } from './slots';
import { safely, type SlotEntry } from './SlotRegistry';
import { viewContextOf } from './viewContext';

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return typeof value === 'object' && value !== null && typeof (value as { then?: unknown }).then === 'function';
}

/** The longest label a menu row shows; a longer one is cut with an ellipsis. */
export const MENU_LABEL_MAX = 64;

/** Characters, not UTF-16 units, so a cut never splits an emoji. */
function capped(text: string): string {
  const characters = [...text];
  return characters.length > MENU_LABEL_MAX ? `${characters.slice(0, MENU_LABEL_MAX - 1).join('').trimEnd()}…` : text;
}

/** Runs an extension's click; a throw or a rejected promise is logged, never raised into the menu. */
function clickOf(owner: string, slot: string, run: () => unknown): () => unknown {
  return () => {
    try {
      const result: unknown = run();
      if (isThenable(result)) {
        return Promise.resolve(result).then(() => undefined, (error: unknown) => { console.error(`[Atlas API] ${owner}: ${slot} failed:`, error); });
      }
    } catch (error) {
      console.error(`[Atlas API] ${owner}: ${slot} failed:`, error);
    }
    return undefined;
  };
}

/** An extension's `MenuItem` as one of Atlas's context-menu entries; a submenu maps recursively. */
function asEntry(owner: string, item: MenuItem, source: object): ContextMenuEntry {
  if (item.submenu) {
    return {
      type: 'submenu',
      label: capped(item.label),
      ...(item.icon ? { icon: item.icon } : {}),
      children: () => item.submenu!.map((entry) => asEntry(owner, entry, source)),
      subscribe: menuSlotsSubscribe,
    };
  }
  return {
    type: 'item',
    label: capped(item.label),
    ...(item.icon ? { icon: item.icon } : {}),
    onClick: clickOf(owner, `menu item "${item.label}"`, () => item.onClick?.call(source)),
    ...(item.checked !== undefined ? { checked: item.checked === true } : {}),
    ...(item.disabled !== undefined ? { disabled: item.disabled === true } : {}),
  };
}

function menuSlotsSubscribe(onChange: () => void): () => void {
  const stops = [viewMenuSlot.subscribe(onChange), tokenMenuSlot.subscribe(onChange)];
  return (): void => { for (const stop of stops) stop(); };
}

function providerItems<P extends object>(owner: string, entries: ReadonlyArray<SlotEntry<P>>, read: (item: P) => MenuItem[], what: string): Array<{ owner: string; item: MenuItem; source: P }> {
  const items: Array<{ owner: string; item: MenuItem; source: P }> = [];
  for (const { owner: entryOwner, item: provider } of entries) {
    const given = safely(entryOwner, what, () => read(provider), [] as MenuItem[]);
    for (const raw of Array.isArray(given) ? given : []) {
      if (typeof raw !== 'object' || raw === null) continue;
      if (typeof raw.label !== 'string' || raw.label === '') continue;
      items.push({ owner: entryOwner, item: raw, source: provider });
    }
  }
  return items;
}

type Viewish = { viewId: string; getViewType(): string };
type Stateish = { getState(): Pick<ViewAtlasState, 'isPlayerView'> };

/** The extensions' part of the map view's "More options" menu, after Atlas's own entries. */
export function extensionViewMenuEntries(view: Viewish, state: Stateish): ContextMenuEntry[] {
  const ctx: ViewContext = viewContextOf(view, state);
  return providerItems('an extension', viewMenuSlot.list(), (provider) => provider(ctx), 'view menu items')
    .map(({ owner, item, source }) => asEntry(owner, item, source));
}

/** The extensions' part of a token's context menu, after Atlas's own entries (GM views only). */
export function extensionTokenMenuEntries(
  viewId: string, state: Stateish, isPlayerView: boolean, tokenId: string, tokenKind: TokenMenuContext['tokenKind'],
): ContextMenuEntry[] {
  if (isPlayerView) return [];
  const ctx: TokenMenuContext = { ...viewContextOf({ viewId, getViewType: (): string => 'atlas-vtt' }, state), tokenId, tokenKind };
  return providerItems('an extension', tokenMenuSlot.list(), (provider) => provider(ctx), 'token menu items')
    .map(({ owner, item, source }) => asEntry(owner, item, source));
}

/** One lucide icon by its name; the puzzle piece for a name Atlas does not know. */
function iconNode(name: string | undefined): React.ReactNode | null {
  if (!name) return null;
  const pascal = name.split('-').map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join('');
  const Icon = (icons as unknown as Record<string, React.ComponentType<{ className?: string }>>)[pascal]
    ?? (icons as unknown as Record<string, React.ComponentType<{ className?: string }>>)[name];
  return Icon ? React.createElement(Icon, { className: 'atlas-ext-menu-icon' }) : null;
}

/** The extensions' palette sections as the palette's own `CommandOption`s, one per command, after Atlas's own. */
export function extensionPaletteCommands(view: Viewish, state: Stateish): CommandOption[] {
  const ctx: ViewContext = viewContextOf(view, state);
  const commands: CommandOption[] = [];
  for (const { owner, item: section } of paletteSlot.list()) {
    const given = safely(owner, `palette section "${section.id}"`, () => section.commands(ctx), [] as import('../../api/types/ui').PaletteCommand[]);
    for (const command of Array.isArray(given) ? given : []) {
      if (typeof command?.id !== 'string' || typeof command.label !== 'string' || typeof command.run !== 'function') continue;
      commands.push({
        id: `${owner}:${section.id}:${command.id}`,
        icon: iconNode(command.icon),
        label: command.label,
        ...(command.keywords ? { keywords: command.keywords } : {}),
        section: section.title,
        action: clickOf(owner, `palette command "${command.id}"`, () => command.run()),
      });
    }
  }
  return commands;
}
