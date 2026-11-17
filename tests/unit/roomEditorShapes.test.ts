// @vitest-environment jsdom
import { EventEmitter } from 'events';
import { afterEach, describe, expect, it } from 'vitest';
import type { EventSystem } from 'pixi.js';
import { Viewport } from 'pixi-viewport';
import { RoomEditor } from '../../src/app/pixi/lighting/RoomEditor';
import { createViewAtlasStore, type ViewAtlasStore } from '../../src/app/storeFactory';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { stubJsdomGraphics } from '../mocks/jsdomGraphics';

let cleanup: (() => void) | null = null;
afterEach(() => {
  cleanup?.();
  cleanup = null;
});

function setup(): { editor: RoomEditor; store: ViewAtlasStore; bus: EventEmitter } {
  const restoreGraphics = stubJsdomGraphics();
  const events = { domElement: document.createElement('canvas') } as unknown as EventSystem;
  const viewport = new Viewport({ screenWidth: 800, screenHeight: 600, events });
  const { app } = createInMemoryApp({ files: {} });
  const store = createViewAtlasStore(app, `room-editor-${Math.random()}`);
  store.getState().setPersistenceEnabled(false);
  store.getState().setActiveTool('wall');
  const bus = new EventEmitter();
  const editor = new RoomEditor({ viewport, store, eventBus: bus, bounds: () => null, onActiveChange: () => undefined, canvas: document.createElement('canvas') });
  editor.view.visible = true;
  cleanup = () => {
    editor.destroy();
    viewport.destroy();
    restoreGraphics();
  };
  return { editor, store, bus };
}

const keys = { altKey: false, shiftKey: false };

describe('RoomEditor drawing walls as shapes', () => {
  it('draws a shape\'s outline as plain walls, ignoring what the rooms mode\'s action was left as', () => {
    const { editor, store, bus } = setup();
    // Residue from the rooms mode: a door, and the brush that goes with it.
    store.getState().setRoomTool({ action: 'door', shape: 'brush' });
    bus.emit('wall-mode-changed', 'shape');
    bus.emit('wall-submode-changed', 'draw');
    store.getState().setRoomTool({ shape: 'rectangle' });
    editor.pointerDown({ x: 70, y: 70 }, keys);
    editor.pointerMove({ x: 210, y: 210 }, keys);
    editor.pointerUp();
    const walls = Object.values(store.getState().objects.walls);
    // Four plain walls of one chain, and no door the residue would have dragged.
    expect(walls).toHaveLength(4);
    expect(walls.every((wall) => wall.type === 'solid' && wall.floor === undefined && wall.chainId?.startsWith('room_'))).toBe(true);
  });
});
