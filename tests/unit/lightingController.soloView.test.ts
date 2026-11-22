// @vitest-environment jsdom
import { EventEmitter } from 'events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Application, EventSystem } from 'pixi.js';
import { Viewport } from 'pixi-viewport';
import { LightingController } from '../../src/app/pixi/lighting/LightingController';
import type { SceneLightingDeps } from '../../src/app/pixi/lighting/createSceneLighting';
import type { SceneLightingView } from '../../src/app/pixi/lighting/sceneLightingView';
import { createViewAtlasStore, type ViewAtlasStore } from '../../src/app/storeFactory';
import { GM_SIGHT_POLICY } from '../../src/app/vision/tokenSightPolicy';
import { soloSightOf } from '../../src/app/vision/soloSight';
import { computeSight, sightSources, SEES_ALL, type Sight } from '../../src/app/vision/sight';
import { GENERIC_SIGHT_RULES } from '../../src/app/vision/sightRules';
import type { TokenEntity } from '../../src/app/types';
import type { App } from 'obsidian';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { stubJsdomGraphics } from '../mocks/jsdomGraphics';

const lighting = vi.hoisted(() => ({
  /** What the fake lighting view answers `currentSoloSight` with: the solo preview's sight, or null. */
  soloSight: null as Sight | null,
}));

vi.mock('../../src/app/pixi/lighting/createSceneLighting', () => ({
  createSceneLighting: (deps: SceneLightingDeps): SceneLightingView => ({
    modeLayer: { visible: false },
    isEnabled: () => deps.store.getState().lighting.enabled,
    currentSight: () => SEES_ALL,
    currentSoloSight: () => lighting.soloSight,
    sightIsCurrent: () => true,
    lightReaches: () => [],
    ambientLight: () => ({ ambient: 1 }),
    refreshBounds: vi.fn(),
    resetExplored: vi.fn(),
    editExplored: vi.fn(() => false),
    beforeMapUnload: vi.fn(),
    renderForFrame: (_frame, render) => render(),
    destroy: vi.fn(),
  }),
}));

vi.mock('../../src/app/utils/activeLeafGuard', () => ({ isActiveAtlasLeaf: () => true }));

const openContextMenuGlobal = vi.hoisted(() => vi.fn());
vi.mock('../../src/app/react/root/ContextMenuContext', () => ({ openContextMenuGlobal, closeContextMenuGlobal: vi.fn() }));

let cleanup: (() => void) | null = null;
afterEach(() => {
  cleanup?.();
  cleanup = null;
  lighting.soloSight = null;
});

/** One game unit is one world pixel. */
const scale = { unitDistance: 5, cellSize: 5 };
const bounds = { width: 1000, height: 1000 };
/** Between the hero's room and the ally's. */
const wall = { id: 'w', kind: 'wall' as const, type: 'solid' as const, p1: { x: 400, y: 100 }, p2: { x: 400, y: 500 } };

function token(id: string, x: number, y: number): TokenEntity {
  return { id, kind: 'token', imagePath: `${id}.png`, x, y, vision: { enabled: true, senses: [] } };
}

function setup(store: ViewAtlasStore): LightingController {
  const restoreGraphics = stubJsdomGraphics();
  const events = { domElement: document.createElement('canvas') } as unknown as EventSystem;
  const viewport = new Viewport({ screenWidth: 800, screenHeight: 600, events });
  const { app: obsApp } = createInMemoryApp({ files: {} });
  const controller = new LightingController({
    viewport,
    app: { canvas: document.createElement('canvas') } as unknown as Application,
    store,
    eventBus: new EventEmitter(),
    obsApp,
    viewId: 'solo-view',
    bounds: () => bounds,
    albedo: () => null,
    rules: () => GENERIC_SIGHT_RULES,
  });
  controller.wire({
    setLightHandlers: () => undefined,
    setWallPointerDownHandler: () => undefined,
    setWallPointerMoveHandler: () => undefined,
    setWallPointerUpHandler: () => undefined,
    setWallDoubleClickHandler: () => undefined,
    setWallContextMenuHandler: () => undefined,
    setWallCursorProvider: () => undefined,
    setDoorMenuHandlers: () => undefined,
    setDoorClickHandler: () => undefined,
    setPlayerSightProvider: () => undefined,
    setGlideWay: () => undefined,
    setArtFloors: () => undefined,
    refreshPlayerSight: () => undefined,
    getSensedOutlineLayer: () => null,
  } as unknown as Parameters<LightingController['wire']>[0]);
  cleanup = () => {
    controller.destroy();
    viewport.destroy();
    restoreGraphics();
  };
  return controller;
}

describe('LightingController in the solo preview', () => {
  it('shows a teammate only where the previewed token perceives it, never through a wall', () => {
    const { app: obsApp } = createInMemoryApp({ files: {} });
    const store = createViewAtlasStore(obsApp, `lighting-solo-${Math.random()}`);
    store.getState().setPersistenceEnabled(false);
    store.getState().setMapPath('maps/solo.atlasmap');
    store.getState().setSceneLighting({ enabled: true });
    const hero = store.getState().addTokens([{ imagePath: 'hero.png', x: 100, y: 300, vision: { enabled: true, senses: [] } }])[0]!;
    const near = store.getState().addTokens([{ imagePath: 'near.png', x: 200, y: 300, vision: { enabled: true, senses: [] } }])[0]!;
    const ally = store.getState().addTokens([{ imagePath: 'ally.png', x: 600, y: 300, vision: { enabled: true, senses: [] } }])[0]!;
    const tokens: Record<string, TokenEntity> = { [hero]: token(hero, 100, 300), [near]: token(near, 200, 300), [ally]: token(ally, 600, 300) };
    const gmSight = computeSight(sightSources(tokens, scale, bounds, undefined, GM_SIGHT_POLICY), [wall], undefined, true);
    lighting.soloSight = soloSightOf(gmSight, tokens, hero);
    store.getState().setSoloViewTokenId(hero);
    const controller = setup(store);

    const solo = controller.soloPerception()!;
    // The previewed token and its room-mate are seen; the one behind the wall is not, though it has its vision on
    expect(solo(hero)).toBe('seen');
    expect(solo(near)).toBe('seen');
    expect(solo(ally)).toBe('unseen');
    // The players' aggregate still sees the ally, as its own policy says
    expect(controller.playerSight()!(ally)).toBe('seen');
  });

  it('answers no perception once the preview is gone', () => {
    const { app: obsApp } = createInMemoryApp({ files: {} });
    const store = createViewAtlasStore(obsApp, `lighting-solo-off-${Math.random()}`);
    store.getState().setPersistenceEnabled(false);
    const controller = setup(store);
    expect(controller.soloActive()).toBe(false);
    expect(controller.soloPerception()).toBeUndefined();
  });
});
