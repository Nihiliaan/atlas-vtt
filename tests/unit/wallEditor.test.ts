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
import { watchInput } from '../../src/app/packages/components/primitives/lastInput';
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
  it('drags a wall handle while its layer shows, the end landing on the grid', () => {
    const { editor, store, wall } = setup();
    expect(editor.pointerDown({ x: 100, y: 100 }, false, false)).toBe(true);
    editor.pointerMove({ x: 140, y: 160 });
    expect(store.getState().objects.walls[wall]?.p1).toEqual({ x: 140, y: 175 });
  });

  it('puts a dragged wall end back when its press is lost, and leaves no undo step', () => {
    const { editor, store, wall } = setup();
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

  it('drops a wall drawn freehand when its press is lost, and keeps a chain placed corner by corner', () => {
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

  // Whoever hides the layer ends what was under way (`afterVisibilityChange`); the editor itself
  // also takes no pointer while hidden, so a drag cannot go on unseen even before that call.
  it('moves nothing from the moment its layer is hidden', () => {
    const { editor, store, wall } = setup();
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

describe('a chain of walls under a finger', () => {
  /** A pointer event as a device of `kind` sends it: what the map's reach goes by. */
  function use(kind: 'mouse' | 'touch'): void {
    const event = new Event('pointerdown', { bubbles: true });
    Object.defineProperty(event, 'pointerType', { value: kind });
    document.body.dispatchEvent(event);
  }
  /** Two corners placed with Shift, which keeps the chain going; the third lands on the second's wall end (a finger's tap ends the chain there, a mouse's click adds nothing); then one more elsewhere. */
  function chainThenTap(kind: 'mouse' | 'touch'): WallSegment[] {
    const { editor, store, wall } = setup();
    const stopWatching = watchInput(document);
    use(kind);
    try {
      editor.pointerDown({ x: 500, y: 400 }, true, false);
      editor.pointerDown({ x: 600, y: 400 }, true, false);
      editor.pointerDown({ x: 600, y: 390 }, true, false);
      editor.pointerDown({ x: 700, y: 420 }, true, false);
      return others(store, wall);
    } finally {
      use('mouse');
      stopWatching();
    }
  }

  it('ends on a tap on its last corner, the second tap of a double tap: the next tap begins another', () => {
    expect(chainThenTap('touch')).toMatchObject([{ p1: { x: 490, y: 385 }, p2: { x: 595, y: 385 } }]);
  });

  it('goes on from its last corner for a mouse, whose double click ends it', () => {
    expect(chainThenTap('mouse')).toMatchObject([{ p1: { x: 490, y: 385 }, p2: { x: 595, y: 385 } }, { p1: { x: 595, y: 385 }, p2: { x: 700, y: 420 } }]);
  });
});

describe('a chain of walls without Shift', () => {
  function use(kind: 'mouse' | 'touch'): void {
    const event = new Event('pointerdown', { bubbles: true });
    Object.defineProperty(event, 'pointerType', { value: kind });
    document.body.dispatchEvent(event);
  }
  /** Three corners placed with no key held, each press released. */
  const buses = new WeakMap<WallEditor, EventEmitter>();
  const busOf = (editor: WallEditor): EventEmitter => buses.get(editor)!;
  function threeTaps(kind: 'mouse' | 'touch'): { walls: WallSegment[]; store: ViewAtlasStore; editor: WallEditor } {
    const { editor, store, wall, bus } = setup();
    buses.set(editor, bus);
    const stopWatching = watchInput(document);
    use(kind);
    try {
      for (const corner of [{ x: 500, y: 400 }, { x: 600, y: 400 }, { x: 600, y: 500 }]) {
        editor.pointerDown(corner, false, false);
        editor.pointerUp();
      }
      // Corners land on the grid's half-cell points (70px cells): (500,400)→(490,385), (600,400)→(595,385), (600,500)→(595,490).
      return { walls: others(store, wall), store, editor };
    } finally {
      use('mouse');
      stopWatching();
    }
  }

  it('goes on from corner to corner under a finger, which can hold no Shift, as one undo step once it ends', () => {
    const { walls, store, editor } = threeTaps('touch');
    expect(walls).toMatchObject([{ p1: { x: 490, y: 385 }, p2: { x: 595, y: 385 } }, { p1: { x: 595, y: 385 }, p2: { x: 595, y: 490 } }]);
    expect(new Set(walls.map((wall) => wall.chainId)).size).toBe(1);
    expect(editor.drawingChain).toBe(true);
    const steps = (): number => getHistoryStore(store)?.getState().pastStates.length ?? 0;
    const before = steps();
    openShapeOf(store).finish();
    expect(editor.drawingChain).toBe(false);
    expect(steps()).toBe(before + 1);
  });

  it('keeps a finger\'s walls when the tool\'s mode or the tool is left with the chain under way, where a keyboard\'s chain is dropped', () => {
    const touched = threeTaps('touch');
    touched.store.getState().setLightingTool({ mode: 'place-light' });
    // The controller hands the store's choice on as this event.
    touched.editor.layer.visible = true;
    const steps = (store: ViewAtlasStore): number => getHistoryStore(store)?.getState().pastStates.length ?? 0;
    const before = steps(touched.store);
    busOf(touched.editor).emit('wall-submode-changed', 'place-light');
    expect(touched.editor.drawingChain).toBe(false);
    expect(Object.keys(touched.store.getState().objects.walls)).toHaveLength(3);
    expect(steps(touched.store)).toBe(before + 1);

    // With Shift, by a mouse: Escape's kind of chain, which leaving the mode drops as before.
    const { editor, store, wall, bus } = setup();
    editor.pointerDown({ x: 500, y: 400 }, true, false);
    editor.pointerDown({ x: 600, y: 400 }, true, false);
    editor.pointerDown({ x: 600, y: 500 }, true, false);
    expect(others(store, wall)).toHaveLength(2);
    bus.emit('wall-submode-changed', 'place-light');
    expect(others(store, wall)).toEqual([]);
  });

  it('ends with its second corner for a mouse, and the third click begins another', () => {
    const { walls, editor } = threeTaps('mouse');
    expect(walls).toMatchObject([{ p1: { x: 490, y: 385 }, p2: { x: 595, y: 385 } }]);
    expect(editor.drawingChain).toBe(true);
  });
});

describe('a chain of walls and the buttons of the shape under way', () => {
  const steps = (store: ViewAtlasStore): number => getHistoryStore(store)?.getState().pastStates.length ?? 0;

  it('tells of the chain while it waits for a corner, and takes its last corner back with the wall that led to it', () => {
    const { editor, store, wall } = setup();
    const open = openShapeOf(store);
    expect(open.state).toBeNull();
    editor.pointerDown({ x: 500, y: 400 }, true, false);
    editor.pointerUp();
    expect(open.state).toEqual({ canFinish: true, canGoBack: false });
    editor.pointerDown({ x: 600, y: 400 }, true, false);
    editor.pointerDown({ x: 600, y: 500 }, true, false);
    expect(open.state).toEqual({ canFinish: true, canGoBack: true });
    expect(others(store, wall)).toHaveLength(2);
    open.back();
    expect(others(store, wall)).toMatchObject([{ p1: { x: 490, y: 385 }, p2: { x: 595, y: 385 } }]);
    // The chain goes on from the corner before.
    editor.pointerDown({ x: 700, y: 400 }, true, false);
    expect(others(store, wall).map((segment) => segment.p1)).toEqual([{ x: 490, y: 385 }, { x: 595, y: 385 }]);
    open.finish();
    expect(open.state).toBeNull();
  });

  it('leaves no undo step for a chain whose corners were all taken back', () => {
    const { editor, store, wall } = setup();
    const open = openShapeOf(store);
    const before = steps(store);
    editor.pointerDown({ x: 500, y: 400 }, true, false);
    editor.pointerDown({ x: 600, y: 400 }, true, false);
    open.back();
    expect(open.state).toEqual({ canFinish: true, canGoBack: false });
    expect(others(store, wall)).toEqual([]);
    open.finish();
    expect(steps(store)).toBe(before);
    // The next chain is a step of its own.
    editor.pointerDown({ x: 500, y: 400 }, false, false);
    editor.pointerDown({ x: 600, y: 400 }, false, false);
    expect(steps(store)).toBe(before + 1);
  });

  it('drops a chain whose first corner came from a press that is lost, and keeps one whose press was released', () => {
    const { editor, store, wall } = setup();
    const open = openShapeOf(store);
    // The first finger of two that move the map: its press reached the editor, its release never does.
    editor.pointerDown({ x: 500, y: 400 }, false, false);
    expect(editor.drawingChain).toBe(true);
    editor.pointerCancel();
    expect(editor.drawingChain).toBe(false);
    expect(open.state).toBeNull();
    editor.pointerDown({ x: 500, y: 400 }, false, false);
    editor.pointerUp();
    editor.pointerCancel();
    expect(editor.drawingChain).toBe(true);
    editor.pointerDown({ x: 600, y: 400 }, false, false);
    expect(others(store, wall)).toHaveLength(1);
  });
});

describe('WallEditor joining walls', () => {
  it('starts a wall on a wall end clicked in place, joined to it, and leaves that end where it was', () => {
    const { editor, store, wall } = setup();
    click(editor, { x: 302, y: 103 });
    // Away from ends the corner lands on the grid's half-cell points (70px cells); the joined end itself stays put.
    click(editor, { x: 300, y: 250 });
    expect(store.getState().objects.walls[wall]?.p2).toEqual({ x: 300, y: 100 });
    expect(others(store, wall)).toMatchObject([{ p1: { x: 300, y: 100 }, p2: { x: 315, y: 245 } }]);
  });

  it('ends a wall on a wall end close by, on the grid rather than a wall line it crosses, and where the pointer is with Alt', () => {
    const { editor, store, wall } = setup();
    click(editor, { x: 500, y: 400 });
    click(editor, { x: 306, y: 104 });
    expect(others(store, wall)).toMatchObject([{ p1: { x: 490, y: 385 }, p2: { x: 300, y: 100 } }]);
    click(editor, { x: 500, y: 500 });
    click(editor, { x: 200, y: 100 });
    click(editor, { x: 600, y: 500 });
    click(editor, { x: 306, y: 104 }, true);
    expect(others(store, wall).map((other) => other.p2)).toEqual([{ x: 300, y: 100 }, { x: 210, y: 105 }, { x: 306, y: 104 }]);
    expect(store.getState().objects.walls[wall]?.p2).toEqual({ x: 300, y: 100 });
  });

  it('ends a chain on a click on the corner it just placed, as a right-click does', () => {
    const { editor, store, wall } = setup();
    click(editor, { x: 302, y: 103 });
    // Shift holds the chain; a click back on the corner just placed ends it with what it has.
    editor.pointerDown({ x: 300, y: 250 }, true, false);
    editor.pointerUp();
    editor.pointerDown({ x: 300, y: 250 }, true, false);
    editor.pointerUp();
    expect(others(store, wall)).toMatchObject([{ p1: { x: 300, y: 100 }, p2: { x: 315, y: 245 } }]);
    expect(editor.drawingChain).toBe(false);
  });

  it('continues the chain of the wall it starts on', () => {
    const { editor, store, wall } = setup();
    const chained = store.getState().addObject('walls', { type: 'solid', p1: { x: 500, y: 100 }, p2: { x: 600, y: 100 }, chainId: 'room', closed: true });
    click(editor, { x: 600, y: 100 });
    click(editor, { x: 600, y: 200 });
    // Where two walls meet, the new one belongs to neither chain.
    click(editor, { x: 300, y: 100 });
    click(editor, { x: 300, y: 50 });
    const added = others(store, wall).filter((other) => other.id !== chained);
    expect(added.map((other) => other.chainId)).toEqual(['room', expect.not.stringMatching(/^room$/)]);
  });

  it('lands a dragged wall end on another, and the joint then moves as one', () => {
    const { editor, store, wall } = setup();
    const other = store.getState().addObject('walls', { type: 'solid', p1: { x: 500, y: 300 }, p2: { x: 600, y: 300 }, closed: true });
    drag(editor, { x: 300, y: 100 }, { x: 494, y: 305 });
    expect(store.getState().objects.walls[wall]?.p2).toEqual({ x: 500, y: 300 });
    drag(editor, { x: 500, y: 300 }, { x: 520, y: 330 });
    // Away from ends the joint lands on the grid's half-cell points (70px cells), both walls moving as one.
    expect(store.getState().objects.walls[wall]?.p2).toEqual({ x: 525, y: 315 });
    expect(store.getState().objects.walls[other]?.p1).toEqual({ x: 525, y: 315 });
    // Never onto its own wall's far end.
    drag(editor, { x: 600, y: 300 }, { x: 523, y: 333 });
    expect(store.getState().objects.walls[other]?.p2).toEqual({ x: 525, y: 350 });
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
    const { editor, store, wall } = setup();
    const other = store.getState().addWall({ type: 'solid', p1: { x: 500, y: 500 }, p2: { x: 700, y: 500 }, closed: true });
    drag(editor, { x: 50, y: 50 }, { x: 350, y: 150 });
    expect(editor.walls.getSelectedWallIds()).toEqual([wall]);
    editor.pointerDown({ x: 450, y: 450 }, false, true);
    editor.pointerMove({ x: 750, y: 550 });
    editor.pointerUp();
    expect(editor.walls.getSelectedWallIds()).toEqual(expect.arrayContaining([wall, other]));
  });

  it('takes nothing where its box crosses no wall, and Escape drops it while it is drawn', () => {
    const { editor, store } = setup();
    editor.pointerDown({ x: 400, y: 400 }, false, false);
    editor.pointerMove({ x: 450, y: 450 });
    editor.pointerUp();
    expect(editor.walls.getSelectedWallIds()).toEqual([]);
    // A dragged press starts no chain.
    expect(Object.values(store.getState().objects.walls)).toHaveLength(1);
    editor.pointerDown({ x: 50, y: 50 }, false, false);
    editor.pointerMove({ x: 350, y: 150 });
    expect(editor.handleEscape()).toBe(true);
    editor.pointerUp();
    expect(editor.walls.getSelectedWallIds()).toEqual([]);
  });

  it('starts a chain where a press is released in place', () => {
    const { editor, store } = setup();
    editor.pointerDown({ x: 490, y: 420 }, false, false);
    // Two screen pixels: still a click, not a marquee.
    editor.pointerMove({ x: 492, y: 421 });
    editor.pointerUp();
    click(editor, { x: 493, y: 350 });
    const walls = Object.values(store.getState().objects.walls);
    expect(walls).toHaveLength(2);
    expect(walls.find((side) => side.p1.y === 420)).toMatchObject({ p1: { x: 490, y: 420 } });
  });

  it('lets a click on the floor let go of the selection, and starts a wall only where none is held', () => {
    const { editor, store, wall } = setup();
    editor.walls.selectWallChain(wall, false);
    click(editor, { x: 500, y: 500 });
    expect(editor.walls.getSelectedWallIds()).toEqual([]);
    // The click that let go started nothing.
    expect(Object.values(store.getState().objects.walls)).toHaveLength(1);
    // Nothing held now: the same click starts a wall.
    click(editor, { x: 500, y: 500 });
    click(editor, { x: 560, y: 350 });
    const walls = Object.values(store.getState().objects.walls);
    expect(walls).toHaveLength(2);
    expect(walls.find((side) => side.id !== wall)).toMatchObject({ p1: { x: 490, y: 490 }, p2: { x: 560, y: 350 } });
  });
});

describe('dragging walls by their lines', () => {
  it('moves a wall by its line on the half-cell points of its first end\'s class, one undo step', () => {
    const { editor, store, wall } = setup();
    drag(editor, { x: 160, y: 102 }, { x: 240, y: 140 });
    // The anchor (100,100) rides to (175,140); the whole wall follows at (75,40).
    expect(store.getState().objects.walls[wall]).toMatchObject({ p1: { x: 175, y: 140 }, p2: { x: 375, y: 140 } });
    store.temporal.getState().undo();
    expect(store.getState().objects.walls[wall]).toMatchObject({ p1: { x: 100, y: 100 }, p2: { x: 300, y: 100 } });
  });

  it('keeps an aligned wall on the crossings, and frees it with Alt', () => {
    const { editor, store, wall } = setup();
    store.getState().deleteWall(wall);
    const aligned = store.getState().addWall({ type: 'solid', p1: { x: 0, y: 0 }, p2: { x: 280, y: 0 }, closed: true });
    drag(editor, { x: 140, y: 3 }, { x: 210, y: 70 });
    expect(store.getState().objects.walls[aligned]).toMatchObject({ p1: { x: 70, y: 70 }, p2: { x: 350, y: 70 } });
    drag(editor, { x: 210, y: 73 }, { x: 280, y: 90 }, true);
    expect(store.getState().objects.walls[aligned]).toMatchObject({ p1: { x: 140, y: 87 }, p2: { x: 420, y: 87 } });
  });

  it('drags a whole selection as one, undone as one', () => {
    const { editor, store, wall } = setup();
    store.getState().deleteWall(wall);
    const top = store.getState().addWall({ type: 'solid', p1: { x: 0, y: 0 }, p2: { x: 280, y: 0 }, closed: true });
    const bottom = store.getState().addWall({ type: 'solid', p1: { x: 0, y: 280 }, p2: { x: 280, y: 280 }, closed: true });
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
    const { editor, store } = setup();
    const door = store.getState().addWall({ type: 'door', p1: { x: 0, y: 350 }, p2: { x: 280, y: 350 }, closed: true });
    click(editor, { x: 140, y: 352 });
    expect(store.getState().objects.walls[door]?.closed).toBe(false);
    drag(editor, { x: 140, y: 352 }, { x: 210, y: 420 });
    const moved = store.getState().objects.walls[door]!;
    // The drag toggled nothing; the door is where the crossings put it.
    expect(moved.closed).toBe(false);
    expect(moved).toMatchObject({ p1: { x: 70, y: 420 }, p2: { x: 350, y: 420 } });
  });
});
