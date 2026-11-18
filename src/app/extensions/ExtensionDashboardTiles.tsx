import React from 'react';
import { icons } from 'lucide-react';
function lucideIcon(name: string): React.ComponentType<{ className?: string }> | undefined {
  const pascal = name.split('-').map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join('');
  return (icons as unknown as Record<string, React.ComponentType<{ className?: string }>>)[pascal] ?? (icons as unknown as Record<string, React.ComponentType<{ className?: string }>>)[name];
}

import { dashboardSlot } from './slots';
import { safely } from './SlotRegistry';
import { useSlot } from './useSlot';

/**
 * The tiles other plugins added to the dashboard's top bar: a button per tile, drawn in the
 * dashboard's own action style (a lucide icon by name and the tile's title; its `description`
 * is said to screen readers).
 */
export function ExtensionDashboardTiles(): React.ReactElement | null {
  const entries = useSlot(dashboardSlot);
  if (entries.length === 0) return null;
  return (
    <>
      {entries.map(({ owner, item }) => {
        const Icon = lucideIcon(item.icon) ?? icons.Puzzle;
        return (
          <button
            key={`${owner}:${item.id}`}
            type="button"
            className="dashboard-topbar__action"
            aria-label={`${item.title}. ${item.description}`}
            onClick={() => safely(owner, `dashboard tile "${item.id}" onClick`, () => { item.onClick(); }, undefined)}
          >
            <Icon className="atlas-ext-tile-icon" />
            <span>{item.title}</span>
          </button>
        );
      })}
    </>
  );
}
