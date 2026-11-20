// @vitest-environment jsdom
import React from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { toolbarSlot } from '../../src/app/extensions/slots';
import { useExtensionToolbarBodies, type ExtensionToolbarContext } from '../../src/app/extensions/toolbarBodies';
import type { ToolbarItem } from '../../src/app/api/types/ui';

vi.mock('../../src/app/packages/components/primitives/ToolButton', () => ({
  ToolButton: ({ label, onClick }: { label: string; onClick?: () => void }) => (
    <button type="button" onClick={onClick}>{label}</button>
  ),
}));

const disposers: Array<() => void> = [];
afterEach(() => {
  for (const dispose of disposers.splice(0)) dispose();
  cleanup();
});

function addItem(owner: string, item: ToolbarItem): void {
  disposers.push(toolbarSlot.add(owner, item));
}

const MAP_CTX: ExtensionToolbarContext = { viewId: 'map-1', kind: 'map', isPlayerView: false, ownerId: null };
const remoteCtx = (ownerId: string | null): ExtensionToolbarContext => ({ viewId: 'remote-1', kind: 'remote', isPlayerView: true, ownerId });

/** Renders the bodies the hook builds, with each button under its item id. */
const Probe: React.FC<{ ctx: ExtensionToolbarContext }> = ({ ctx }) => {
  const items = useExtensionToolbarBodies(ctx);
  return (
    <div>
      <div data-testid="ids" data-ids={items.map((item) => item.id).join(',')} />
      {items.map((item) => <div key={item.id}>{item.element}</div>)}
    </div>
  );
};

const shown = (ctx: ExtensionToolbarContext): string[] =>
  render(<Probe ctx={ctx} />).container.querySelector('[data-testid="ids"]')?.getAttribute('data-ids')?.split(',').filter(Boolean) ?? [];

/** Registers one remote-view item, renders it, clicks the button, and returns what the click was told. */
const clickedLabelWith = (ctx: ExtensionToolbarContext): unknown => {
  const onClick = vi.fn();
  addItem('connect', { id: 'fit-map', icon: 'maximize', label: 'The item', views: ['remote'], onClick: onClick as ToolbarItem['onClick'] });
  const view = render(<Probe ctx={ctx} />);
  view.container.querySelector<HTMLButtonElement>('button')!.click();
  return onClick.mock.calls[0]?.[0];
};

describe('useExtensionToolbarBodies — the ui.addToolbarItem contract', () => {
  it('an item that names no views is a GM map view item: it shows there, never in a remote view', () => {
    addItem('connect', { id: 'online', icon: 'network', label: 'Online session', onClick: () => undefined });

    expect(shown(MAP_CTX)).toEqual(['connect:online']);
    expect(shown(remoteCtx(null))).toEqual([]);
  });

  it('an item for remote views shows there, and not in the GM\'s map views', () => {
    addItem('connect', {
      id: 'fit-map', icon: 'maximize', label: 'Fit map', views: ['remote'], onClick: () => undefined,
    });

    expect(shown(remoteCtx(null))).toEqual(['connect:fit-map']);
    expect(shown(MAP_CTX)).toEqual([]);
  });

  it('isVisible decides among the views the item is for, and a throw hides the item', () => {
    addItem('connect', {
      id: 'follow', icon: 'locate-fixed', label: 'Follow GM', views: ['remote'],
      isVisible: (ctx) => ctx.ownRemote, onClick: () => undefined,
    });
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    addItem('connect', {
      id: 'broken', icon: 'pin', label: 'Broken', views: ['remote'],
      isVisible: () => { throw new Error('exploded'); },
      onClick: () => undefined,
    });

    // The item's own extension opened this remote view; a foreign one would hide it.
    expect(shown(remoteCtx('connect'))).toEqual(['connect:follow']);
    expect(shown(remoteCtx('another'))).toEqual([]);
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it('a remote item of another extension never mistakes itself for one of its own view', () => {
    addItem('connect', {
      id: 'follow', icon: 'locate-fixed', label: 'Follow GM', views: ['remote'],
      isVisible: (ctx) => ctx.ownRemote, onClick: () => undefined,
    });
    // Another extension's item with the same views list: its ownRemote is false here.
    addItem('rivals', {
      id: 'theirs', icon: 'pin', label: 'Theirs', views: ['remote'],
      isVisible: (ctx) => ctx.ownRemote, onClick: () => undefined,
    });

    expect(shown(remoteCtx('connect'))).toEqual(['connect:follow']);
  });

  it('the callbacks are told the view they run in', () => {
    const seen: unknown = clickedLabelWith({ viewId: 'remote-1', kind: 'remote', isPlayerView: true, ownerId: 'connect' });
    expect(seen).toEqual({ viewId: 'remote-1', kind: 'remote', isPlayerView: true, ownerId: 'connect' });
  });
});
