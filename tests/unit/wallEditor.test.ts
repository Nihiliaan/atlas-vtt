// @vitest-environment jsdom
import { getHistoryStore } from '../../src/app/stores/history';
import { EventEmitter } from '../../src/app/utils/typedEmitter';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EventSystem } from 'pixi.js';
import { Viewport } from 'pixi-viewport';
import { BUILT_IN_SYSTEM_PRESETS } from '../../src/app/gameSystems/builtInPresets';
import { GENERIC_LIGHT_PRESETS } from '../../src/app/gameSystems/lightPresets/generic';
import { lightPresetsOnMap } from '../../src/app/lighting/lightPresetChoice';
import { openShapeOf } from '../../src/app/pixi/utils/openShape';
import { WallEditor } from '../../src/app/pixi/lighting/WallEditor';
import { showWallMenu } from '../../src/app/pixi/lighting/lightingMenus';
import type { ContextMenuEntry } from '../../src/app/react/root/ContextMenuContext';
import type { WallInput, WallSegment } from '../../src/app/types/wallTypes';
import type { LightPresetDefinition } from '../../src/app/types/lightPresetTypes';
import { createViewAtlasStore, type ViewAtlasStore } from '../../src/app/storeFactory';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { stubJsdomGraphics } from '../mocks/jsdomGraphics';

const openContextMenuGlobal = vi.hoisted(() => vi.fn());
vi.mock('../../src/app/react/root/ContextMenuContext', () => ({ openContextMenuGlobal }));

let cleanup: (() => void) | null = null;
afterEach(() => {
  cleanup?.();
  cleanup = null;
  openContextMenuGlobal.mockReset();
});

// The lights as a map on a 5-foot grid offers them.
const onMap = (presets: readonly LightPresetDefinition[]): LightPresetDefinition[] => lightPresetsOnMap(presets, { unitType: 'feet', ruleDistance: 5 }, Infinity);
const lights = { current: onMap(GENERIC_LIGHT_PRESETS) as readonly LightPresetDefinition[] };

function setup(): { editor: WallEditor; store: ViewAtlasStore; wall: string; bus: EventEmitter } {
  const restoreGraphics = stubJsdomGraphics();
  const events = { domElement: document.createElement('canvas') } as unknown as EventSystem;
  const viewport = new Viewport({ screenWidth: 800, screenHeight: 600, events });
  const { app } = createInMemoryApp({ files: {} });
  const store = createViewAtlasStore(app, `wall-editor-${Math.random()}`);
  store.getState().setPersistenceEnabled(false);
  store.getState().setActiveTool('wall');
  store.getState().setLightingTool({ mode: 'draw', drawMode: 'point-to-point' });
  const wall = store.getState().addObject('walls', { type: 'solid', p1: { x: 100, y: 100 }, p2: { x: 300, y: 100 }, closed: true });
  const bus = new EventEmitter();
  const editor = new WallEditor(viewport, store, bus, () => undefined, () => lights.current);
  editor.layer.visible = true;
  cleanup = () => {
    editor.destroy();
    viewport.destroy();
    restoreGraphics();
    lights.current = onMap(GENERIC_LIGHT_PRESETS);
  };
  return { editor, store, wall, bus };
}

describe('WallEditor', () => {
  it('drags a wall handle in select mode, the end landing on the grid', () => {
    const { editor, store, wall, bus } = setup();
    bus.emit('wall-submode-changed', 'select');
    expect(editor.pointerDown({ x: 100, y: 100 }, false, false)).toBe(true);
    editor.pointerMove({ x: 140, y: 160 });
    expect(store.getState().objects.walls[wall]?.p1).toEqual({ x: 140, y: 175 });
  });

  it('puts a dragged wall end back when its press is lost, and leaves no undo step', () => {
    const { editor, store, wall, bus } = setup();
    bus.emit('wall-submode-changed', 'select');
    const steps = (): number => getHistoryStore(store)?.getState().pastStates.length ?? 0;
    const before = steps();
    editor.pointerDown({ x: 100, y: 100 }, false, false);
    editor.pointerMove({ x: 140, y: 160 });
    editor.pointerCancel();
    expect(store.getState().objects.walls[wall]?.p1).toEqual({ x: 100, y: 100 });
    expect(steps()).toBe(before);
    // The end is let go of: a move after it drags nothing
    editor.pointerMove({ x: 200, y: 200 });
    expect(store.getState().objects.walls[wall]?.p1).toEqual({ x: 100, y: 100 });
  });

  it('drops a wall drawn freehand when its press is lost, and keeps a stroke released', () => {
    const { editor, store, bus } = setup();
    const walls = (): number => Object.keys(store.getState().objects.walls).length;
    bus.emit('wall-mode-changed', 'freeform');
    editor.pointerDown({ x: 400, y: 400 }, false, false);
    editor.pointerMove({ x: 440, y: 420 });
    editor.pointerMove({ x: 480, y: 460 });
    editor.pointerCancel();
    editor.pointerUp();
    expect(walls()).toBe(1);
    // The same stroke, released: its walls are there
    editor.pointerDown({ x: 400, y: 400 }, false, false);
    editor.pointerMove({ x: 440, y: 420 });
    editor.pointerMove({ x: 480, y: 460 });
    editor.pointerUp();
    expect(walls()).toBeGreaterThan(1);
  });

  it('moves nothing from the moment its layer is hidden', () => {
    const { editor, store, wall, bus } = setup();
    bus.emit('wall-submode-changed', 'select');
    editor.pointerDown({ x: 100, y: 100 }, false, false);
    editor.layer.visible = false;
    editor.pointerMove({ x: 140, y: 160 });
    expect(store.getState().objects.walls[wall]?.p1).toEqual({ x: 100, y: 100 });
    expect(editor.pointerDown({ x: 300, y: 100 }, false, false)).toBe(false);
    expect(editor.cursorAt({ x: 100, y: 100 })).toBe('default');
  });

  it('places the light the lighting menu chose, as the map\'s collection defines it', () => {
    const dnd5e = BUILT_IN_SYSTEM_PRESETS.find((preset) => preset.name === 'D&D 5e')!.rules.lightPresets!;
    const cairn = BUILT_IN_SYSTEM_PRESETS.find((preset) => preset.name === 'Cairn')!.rules.lightPresets!;
    const { editor, store, bus } = setup();
    const placed = (): unknown[] => Object.values(store.getState().objects.lights).map((light) => light.emission);
    lights.current = onMap(dnd5e);
    bus.emit('wall-submode-changed', 'place-light');
    editor.pointerDown({ x: 500, y: 400 }, false, false);
    expect(placed()).toMatchObject([{ bright: 20, dim: 40, kind: 'torch', preset: 'dnd5e-torch' }]);
    bus.emit('lighting-preset-changed', 'dnd5e-daylight');
    editor.pointerDown({ x: 600, y: 400 }, false, false);
    expect(placed()[1]).toMatchObject({ bright: 60, dim: 120, kind: 'magical', preset: 'dnd5e-daylight' });
    // The collection's game system changed: the light chosen before is no longer one of its lights.
    lights.current = onMap(cairn);
    editor.pointerDown({ x: 700, y: 400 }, false, false);
    expect(placed()[2]).toMatchObject({ bright: 40, dim: 40, preset: 'cairn-torch' });
  });
});

/** A click: pressed and released in place. */
function click(editor: WallEditor, point: { x: number; y: number }, alt = false): void {
  editor.pointerDown(point, false, false, alt);
  editor.pointerUp();
}

function drag(editor: WallEditor, from: { x: number; y: number }, to: { x: number; y: number }, alt = false): void {
  editor.pointerDown(from, false, false);
  editor.pointerMove(to, alt);
  editor.pointerUp();
}

function others(store: ViewAtlasStore, id: string): WallSegment[] {
  return Object.values(store.getState().objects.walls).filter((wall) => wall.id !== id);
}

describe('WallEditor drawing like the Draw toolset', () => {
  const steps = (store: ViewAtlasStore): number => getHistoryStore(store)?.getState().pastStates.length ?? 0;

  it('draws a straight wall by dragging in line mode, without grabbing existing walls', () => {
    const { editor, store, wall } = setup();
    // Dragging from an existing wall endpoint draws a new wall instead of moving the existing one.
    drag(editor, { x: 300, y: 100 }, { x: 300, y: 250 });
    expect(store.getState().objects.walls[wall]?.p2).toEqual({ x: 300, y: 100 });
    expect(others(store, wall)).toMatchObject([{ p1: { x: 300, y: 100 }, p2: { x: 315, y: 245 } }]);
  });

  it('places a polyline click by click, supports Backspace and Enter, and commits as one undo step', () => {
    const { editor, store, wall } = setup();
    const open = openShapeOf(store);
    const before = steps(store);
    click(editor, { x: 500, y: 400 });
    expect(editor.drawingChain).toBe(true);
    expect(open.state).toEqual({ canFinish: true, canGoBack: false });
    editor.pointerMove({ x: 600, y: 400 });
    click(editor, { x: 600, y: 400 });
    expect(open.state).toEqual({ canFinish: true, canGoBack: true });
    editor.pointerMove({ x: 600, y: 500 });
    click(editor, { x: 600, y: 500 });
    expect(editor.handleBackspace()).toBe(true);
    editor.pointerMove({ x: 700, y: 400 });
    click(editor, { x: 700, y: 400 });
    expect(editor.handleEnter()).toBe(true);
    expect(editor.drawingChain).toBe(false);
    expect(open.state).toBeNull();
    expect(others(store, wall)).toMatchObject([
      { p1: { x: 490, y: 385 }, p2: { x: 595, y: 385 } },
      { p1: { x: 595, y: 385 }, p2: { x: 700, y: 385 } },
    ]);
    expect(steps(store)).toBe(before + 1);
  });

  it('ends a wall on a wall end close by, and lands where the pointer is with Alt', () => {
    const { editor, store, wall } = setup();
    drag(editor, { x: 500, y: 400 }, { x: 306, y: 104 });
    expect(others(store, wall)).toMatchObject([{ p1: { x: 490, y: 385 }, p2: { x: 300, y: 100 } }]);
    editor.pointerDown({ x: 600, y: 500 }, false, false, true);
    editor.pointerMove({ x: 306, y: 104 }, true);
    editor.pointerUp();
    expect(others(store, wall)[1]).toMatchObject({ p1: { x: 600, y: 500 }, p2: { x: 306, y: 104 } });
  });

  it('draws a rectangle of 4 walls and an ellipse of closed segments in one undo step each', () => {
    const { editor, store, wall, bus } = setup();
    const before = steps(store);
    bus.emit('wall-mode-changed', 'rectangle');
    drag(editor, { x: 100, y: 200 }, { x: 240, y: 340 });
    const rectWalls = others(store, wall);
    expect(rectWalls).toHaveLength(4);
    expect(new Set(rectWalls.map((w) => w.chainId)).size).toBe(1);
    expect(steps(store)).toBe(before + 1);

    bus.emit('wall-mode-changed', 'ellipse');
    drag(editor, { x: 400, y: 200 }, { x: 540, y: 340 });
    const allAdded = others(store, wall);
    expect(allAdded.length).toBeGreaterThan(8);
    expect(steps(store)).toBe(before + 2);
  });

  it('does not start drawing when clicking empty floor in select mode or with Ctrl held', () => {
    const { editor, store, wall, bus } = setup();
    bus.emit('wall-submode-changed', 'select');
    click(editor, { x: 500, y: 500 });
    expect(editor.drawingChain).toBe(false);
    expect(others(store, wall)).toEqual([]);

    bus.emit('wall-submode-changed', 'draw');
    editor.pointerDown({ x: 500, y: 500 }, false, true);
    editor.pointerUp();
    expect(editor.drawingChain).toBe(false);
    expect(others(store, wall)).toEqual([]);
  });

  it('deletes selected walls on handleDelete and returns false when nothing is selected', () => {
    const { editor, store, wall, bus } = setup();
    expect(editor.handleDelete()).toBe(false);
    bus.emit('wall-submode-changed', 'select');
    editor.walls.selectWallChain(wall, false);
    expect(editor.handleDelete()).toBe(true);
    expect(store.getState().objects.walls[wall]).toBeUndefined();
  });
});

describe('the wall menu', () => {
  function chain(store: ViewAtlasStore): string[] {
    const sides: WallInput[] = [
      { type: 'solid', p1: { x: 0, y: 0 }, p2: { x: 280, y: 0 }, chainId: 'c' },
      { type: 'solid', p1: { x: 280, y: 0 }, p2: { x: 280, y: 280 }, chainId: 'c' },
      { type: 'solid', p1: { x: 280, y: 280 }, p2: { x: 0, y: 280 }, chainId: 'c' },
    ];
    return sides.map((side) => store.getState().addObject('walls', side));
  }

  function menu(editor: WallEditor, store: ViewAtlasStore, at: { x: number; y: number }): ContextMenuEntry[] {
    showWallMenu({ store, walls: editor.walls, doors: editor.doors, wallRenderer: editor.renderer, lightAt: () => null }, at.x, at.y, 0, 0);
    return openContextMenuGlobal.mock.calls.at(-1)![0] as ContextMenuEntry[];
  }

  function choose(entries: ContextMenuEntry[], label: string): void {
    const entry = entries.find((candidate) => candidate.type === 'item' && candidate.label === label);
    if (entry?.type !== 'item') throw new Error(`No ${label} in the menu`);
    void entry.onClick?.();
  }

  it('places a door in the wall of a chain that was right-clicked, one cell wide where it was clicked', () => {
    const { editor, store, wall } = setup();
    store.getState().removeObjects([wall]);
    const [top] = chain(store);
    choose(menu(editor, store, { x: 140, y: 3 }), 'Place door');
    editor.pointerDown({ x: 140, y: 3 }, false, false);
    const walls = Object.values(store.getState().objects.walls);
    expect(walls).toHaveLength(5);
    expect(store.getState().objects.walls[top!]).toBeUndefined();
    expect(walls.find((candidate) => candidate.type === 'door')).toMatchObject({ p1: { x: 105, y: 0 }, p2: { x: 175, y: 0 }, closed: true, chainId: 'c' });
  });

  it('removes a door again, and a point between two walls', () => {
    const { editor, store, wall } = setup();
    store.getState().removeObjects([wall]);
    chain(store);
    choose(menu(editor, store, { x: 140, y: 3 }), 'Place door');
    editor.pointerDown({ x: 140, y: 3 }, false, false);
    choose(menu(editor, store, { x: 140, y: 1 }), 'Remove door');
    expect(Object.values(store.getState().objects.walls).map((side) => [side.type, side.p1, side.p2])).toContainEqual(['solid', { x: 0, y: 0 }, { x: 280, y: 0 }]);
    choose(menu(editor, store, { x: 280, y: 0 }), 'Remove point');
    expect(Object.values(store.getState().objects.walls).map((side) => [side.p1, side.p2])).toEqual(expect.arrayContaining([[{ x: 0, y: 0 }, { x: 280, y: 280 }]]));
    expect(Object.values(store.getState().objects.walls)).toHaveLength(2);
  });

  it('adds a point where a wall was right-clicked, which then drags like any wall end, in one undo step each', () => {
    const { editor, store, wall } = setup();
    choose(menu(editor, store, { x: 160, y: 102 }), 'Add point');
    const sides = Object.values(store.getState().objects.walls);
    expect(store.getState().objects.walls[wall]).toBeUndefined();
    expect(sides.map((side) => [side.p1, side.p2])).toEqual(expect.arrayContaining([
      [{ x: 100, y: 100 }, { x: 160, y: 100 }],
      [{ x: 160, y: 100 }, { x: 300, y: 100 }],
    ]));
    expect(sides).toHaveLength(2);
    // The dragged joint lands on the grid's half-cell points (70px cells) where no wall end is close.
    drag(editor, { x: 160, y: 100 }, { x: 170, y: 140 });
    expect(Object.values(store.getState().objects.walls).flatMap((side) => [side.p1, side.p2])).toEqual(expect.arrayContaining([{ x: 175, y: 140 }, { x: 175, y: 140 }]));
    store.temporal.getState().undo();
    store.temporal.getState().undo();
    expect(Object.values(store.getState().objects.walls).map((side) => [side.p1, side.p2])).toEqual([[{ x: 100, y: 100 }, { x: 300, y: 100 }]]);
  });

  it('offers no new point on a wall\'s end or in a door', () => {
    const { editor, store } = setup();
    const labels = (at: { x: number; y: number }): string[] => menu(editor, store, at).flatMap((entry) => (entry.type === 'item' ? [entry.label] : []));
    expect(labels({ x: 300, y: 100 })).not.toContain('Add point');
    store.getState().addObject('walls', { type: 'door', p1: { x: 100, y: 400 }, p2: { x: 170, y: 400 }, closed: true });
    expect(labels({ x: 135, y: 401 })).not.toContain('Add point');
  });

  it('copies the selected walls into the clipboard and pastes them centred on the pointer, selected, as one undo step', () => {
    const { editor, store, wall } = setup();
    // Nothing selected: nothing copied.
    expect(editor.walls.copySelected()).toBe(false);
    editor.walls.selectWallChain(wall, false);
    expect(editor.walls.copySelected()).toBe(true);
    // Copying alone creates nothing.
    expect(Object.values(store.getState().objects.walls)).toHaveLength(1);
    const pasted = editor.walls.pasteWalls({ x: 490, y: 420 });
    const copy = store.getState().objects.walls[pasted[0]!];
    // The wall (100,100)–(300,100) is centred (200,100); its paste centres on the crossing (490,420).
    expect(copy).toMatchObject({ p1: { x: 390, y: 420 }, p2: { x: 590, y: 420 }, type: 'solid', closed: true });
    expect(store.getState().objects.walls[wall]).toMatchObject({ p1: { x: 100, y: 100 }, p2: { x: 300, y: 100 } });
    expect(editor.walls.getSelectedWallIds()).toEqual(pasted);
    store.temporal.getState().undo();
    expect(Object.values(store.getState().objects.walls)).toHaveLength(1);
  });

  it('offers Copy in the selection\'s menu and Paste in the empty floor\'s menu, where the copies land', () => {
    const { editor, store, wall } = setup();
    choose(menu(editor, store, { x: 160, y: 102 }), 'Copy');
    expect(Object.values(store.getState().objects.walls)).toHaveLength(1);
    // The empty floor far from every wall: its menu holds the paste.
    choose(menu(editor, store, { x: 560, y: 560 }), 'Paste');
    const walls = Object.values(store.getState().objects.walls);
    expect(walls).toHaveLength(2);
    const copy = walls.find((side) => side.id !== wall)!;
    expect((copy.p1.x + copy.p2.x) / 2).toBeCloseTo(560);
    expect((copy.p1.y + copy.p2.y) / 2).toBeCloseTo(560);
    expect(editor.walls.getSelectedWallIds()).toEqual([copy.id]);
  });
});

describe('the wall marquee', () => {
  it('takes the walls its box touches, and with Ctrl keeps the selection it had', () => {
    const { editor, store, wall, bus } = setup();
    bus.emit('wall-submode-changed', 'select');
    const other = store.getState().addObject('walls', { type: 'solid', p1: { x: 500, y: 500 }, p2: { x: 700, y: 500 }, closed: true });
    drag(editor, { x: 50, y: 50 }, { x: 350, y: 150 });
    expect(editor.walls.getSelectedWallIds()).toEqual([wall]);
    editor.pointerDown({ x: 450, y: 450 }, false, true);
    editor.pointerMove({ x: 750, y: 550 });
    editor.pointerUp();
    expect(editor.walls.getSelectedWallIds()).toEqual(expect.arrayContaining([wall, other]));
  });

  it('takes nothing where its box crosses no wall, and Escape drops it while it is drawn', () => {
    const { editor, store, bus } = setup();
    bus.emit('wall-submode-changed', 'select');
    editor.pointerDown({ x: 400, y: 400 }, false, false);
    editor.pointerMove({ x: 450, y: 450 });
    editor.pointerUp();
    expect(editor.walls.getSelectedWallIds()).toEqual([]);
    // A dragged press starts no chain.
    expect(Object.keys(store.getState().objects.walls)).toHaveLength(1);
    editor.pointerDown({ x: 50, y: 50 }, false, false);
    editor.pointerMove({ x: 350, y: 150 });
    expect(editor.handleEscape()).toBe(true);
    editor.pointerUp();
    expect(editor.walls.getSelectedWallIds()).toEqual([]);
  });

  it('lets a click on the floor let go of the selection in select mode', () => {
    const { editor, store, wall, bus } = setup();
    bus.emit('wall-submode-changed', 'select');
    editor.walls.selectWallChain(wall, false);
    click(editor, { x: 500, y: 500 });
    expect(editor.walls.getSelectedWallIds()).toEqual([]);
    expect(Object.keys(store.getState().objects.walls)).toHaveLength(1);
  });
});

describe('dragging walls by their lines', () => {
  it('moves a wall by its line on the half-cell points of its first end\'s class, one undo step', () => {
    const { editor, store, wall, bus } = setup();
    bus.emit('wall-submode-changed', 'select');
    drag(editor, { x: 160, y: 102 }, { x: 240, y: 140 });
    // The anchor (100,100) rides to (175,140); the whole wall follows at (75,40).
    expect(store.getState().objects.walls[wall]).toMatchObject({ p1: { x: 175, y: 140 }, p2: { x: 375, y: 140 } });
    store.temporal.getState().undo();
    expect(store.getState().objects.walls[wall]).toMatchObject({ p1: { x: 100, y: 100 }, p2: { x: 300, y: 100 } });
  });

  it('keeps an aligned wall on the crossings, and frees it with Alt', () => {
    const { editor, store, wall, bus } = setup();
    bus.emit('wall-submode-changed', 'select');
    store.getState().removeObjects([wall]);
    const aligned = store.getState().addObject('walls', { type: 'solid', p1: { x: 0, y: 0 }, p2: { x: 280, y: 0 }, closed: true });
    drag(editor, { x: 140, y: 3 }, { x: 210, y: 70 });
    expect(store.getState().objects.walls[aligned]).toMatchObject({ p1: { x: 70, y: 70 }, p2: { x: 350, y: 70 } });
    drag(editor, { x: 210, y: 73 }, { x: 280, y: 90 }, true);
    expect(store.getState().objects.walls[aligned]).toMatchObject({ p1: { x: 140, y: 87 }, p2: { x: 420, y: 87 } });
  });

  it('drags a whole selection as one, undone as one', () => {
    const { editor, store, wall, bus } = setup();
    bus.emit('wall-submode-changed', 'select');
    store.getState().removeObjects([wall]);
    const top = store.getState().addObject('walls', { type: 'solid', p1: { x: 0, y: 0 }, p2: { x: 280, y: 0 }, closed: true });
    const bottom = store.getState().addObject('walls', { type: 'solid', p1: { x: 0, y: 280 }, p2: { x: 280, y: 280 }, closed: true });
    editor.walls.selectWallChain(top, false);
    editor.walls.selectWallChain(bottom, true);
    drag(editor, { x: 140, y: 3 }, { x: 210, y: 70 });
    expect(store.getState().objects.walls[top]).toMatchObject({ p1: { x: 70, y: 70 }, p2: { x: 350, y: 70 } });
    expect(store.getState().objects.walls[bottom]).toMatchObject({ p1: { x: 70, y: 350 }, p2: { x: 350, y: 350 } });
    store.temporal.getState().undo();
    expect(store.getState().objects.walls[top]).toMatchObject({ p1: { x: 0, y: 0 }, p2: { x: 280, y: 0 } });
    expect(store.getState().objects.walls[bottom]).toMatchObject({ p1: { x: 0, y: 280 }, p2: { x: 280, y: 280 } });
  });

  it('opens or closes a door clicked in place on its line, and moves it when the press drags', () => {
    const { editor, store, bus } = setup();
    bus.emit('wall-submode-changed', 'select');
    const door = store.getState().addObject('walls', { type: 'door', p1: { x: 0, y: 350 }, p2: { x: 280, y: 350 }, closed: true });
    click(editor, { x: 140, y: 352 });
    expect(store.getState().objects.walls[door]?.closed).toBe(false);
    drag(editor, { x: 140, y: 352 }, { x: 210, y: 420 });
    const moved = store.getState().objects.walls[door]!;
    // The drag toggled nothing; the door is where the crossings put it.
    expect(moved.closed).toBe(false);
    expect(moved).toMatchObject({ p1: { x: 70, y: 420 }, p2: { x: 350, y: 420 } });
  });
});
