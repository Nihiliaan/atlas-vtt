import React from 'react';
import { icons } from 'lucide-react';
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
        const Icon = (icons as unknown as Record<string, React.ComponentType<{ className?: string }>>)[item.icon] ?? icons.Puzzle;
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
