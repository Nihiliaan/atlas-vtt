// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { checkedPlayer, checkedScene, checkedStatus, isFogTooLarge, isLightingTooLarge, REMOTE_WALLS_MAX } from '../../src/app/remote-view/remoteInput';

const SCENE = {
  background: { url: 'https://example.com/map.webp', width: 1400, height: 700 },
  grid: null,
  objects: { tokens: {}, texts: {}, drawings: {}, fog: {} },
  tokenImages: {},
  widgets: { settings: { widgets: {} }, values: {} },
  initiative: { entries: [], isActive: false, turnIndex: null },
};

describe('checkedScene', () => {
  it('takes a well-formed scene, and refuses a path, an oversized map or a malformed grid', () => {
    const taken = checkedScene(SCENE)!;
    expect(taken.background.url).toBe('https://example.com/map.webp');
    expect(taken.objects.tokens).toEqual({});
    expect(checkedScene(null)).toBeNull();
    expect(() => checkedScene({ ...SCENE, background: { ...SCENE.background, url: 'file:///C:/map.png' } })).toThrow(/blob:, data: or https:/);
    expect(() => checkedScene({ ...SCENE, background: { ...SCENE.background, width: 200_000 } })).toThrow(/0 to 100000/);
    expect(() => checkedScene({ ...SCENE, grid: { size: 2 } })).toThrow(/at least 4/);
    expect(() => checkedScene('nope')).toThrow(/RemoteSceneInput/);
  });

  it('a record that cannot be read counts as too much fog', () => {
    expect(isFogTooLarge({ objects: { ...SCENE.objects, fog: { a: { points: new Array(10_001) } } }, background: SCENE.background })).toBe(true);
    expect(isFogTooLarge({ objects: SCENE.objects, background: SCENE.background })).toBe(false);
  });

  it('takes the lighting inputs, and refuses a malformed one whole', () => {
    const lighting = {
      settings: { enabled: true, ambient: 0.1 },
      walls: { w1: { id: 'w1', kind: 'wall', type: 'solid', p1: { x: 0, y: 0 }, p2: { x: 70, y: 0 } } },
      lights: {},
      exploredPng: 'data:image/png;base64,AAAA',
    };
    const taken = checkedScene({ ...SCENE, lighting })!;
    expect(taken.lighting!.settings.enabled).toBe(true);
    expect(taken.lighting!.walls.w1).toBeDefined();
    expect(taken.lighting!.exploredPng).toBe('data:image/png;base64,AAAA');
    expect(() => checkedScene({ ...SCENE, lighting: { walls: {}, lights: {} } })).toThrow(/lighting settings/);
    expect(() => checkedScene({ ...SCENE, lighting: { settings: { enabled: true }, walls: 'nope', lights: {} } })).toThrow(/records/);
    expect(() => checkedScene({ ...SCENE, lighting: { settings: { enabled: true }, walls: {}, lights: {}, exploredPng: 'vault/maps/memory.png' } })).toThrow(/blob:, data: or https:/);
  });

  it('lighting inputs over the caps count as too large, and are dropped by the applier, not refused', () => {
    const walls = Object.fromEntries(Array.from({ length: REMOTE_WALLS_MAX + 1 }, (_, i) => [`w${i}`, { id: `w${i}`, kind: 'wall', type: 'solid', p1: { x: 0, y: 0 }, p2: { x: 1, y: 0 } }]));
    const lighting = { settings: { enabled: true, ambient: 0.1 }, walls, lights: {} };
    expect(isLightingTooLarge(lighting)).toBe(true);
    expect(isLightingTooLarge({ settings: lighting.settings, walls: { w1: walls.w1 }, lights: {} })).toBe(false);
    expect(isLightingTooLarge({ settings: lighting.settings, walls: {}, lights: {}, exploredPng: `data:image/png;base64,${'A'.repeat(2_000_001)}` })).toBe(true);
  });
});

describe('checkedPlayer', () => {
  const PLAYER = {
    movableTokenIds: ['a'],
    measurement: { mode: 'metric', unitType: 'feet', unitDistance: 5, diagonalRule: 'equidistant', coneAngle: 90, rangeBands: [] },
    tokenUi: { conditions: [], resources: {} },
    initiative: { rules: null, health: { a: { value: 3, max: 10 } } },
  };

  it('completes ruleDistance from the unit distance, and freezes the answer', () => {
    const taken = checkedPlayer(PLAYER);
    expect(taken.measurement.ruleDistance).toBe(5);
    expect(Object.isFrozen(taken)).toBe(true);
    expect(taken.initiative.health.a).toEqual({ value: 3, max: 10 });
  });

  it('refuses a malformed part and changes nothing', () => {
    expect(() => checkedPlayer({ ...PLAYER, movableTokenIds: ['a', 3] })).toThrow(/list of token ids/);
    expect(() => checkedPlayer({ ...PLAYER, measurement: { ...PLAYER.measurement, coneAngle: 400 } })).toThrow(/MeasurementSettings/);
    expect(() => checkedPlayer({ ...PLAYER, initiative: { rules: 5, health: {} } })).toThrow(/InitiativeRules or null/);
    expect(() => checkedPlayer(undefined)).toThrow(/RemotePlayerState/);
  });
});

describe('checkedStatus', () => {
  it('takes a plain status, and refuses more than 3 buttons, duplicates or malformed entries', () => {
    const status = checkedStatus({ title: 'Session', connection: 'Connected', tone: 'connected', message: null });
    expect(status.title).toBe('Session');
    expect(checkedStatus({ title: '', connection: '', tone: 'ended', message: 'gone', actions: [
      { id: 'a', label: 'A' }, { id: 'b', label: 'B' }, { id: 'c', label: 'C' },
    ] }).actions).toHaveLength(3);
    expect(() => checkedStatus({ title: '', connection: '', tone: 'nope', message: null })).toThrow(/tone/);
    expect(() => checkedStatus({ title: '', connection: '', tone: 'ended', message: null, actions: [
      { id: 'a', label: 'A' }, { id: 'a', label: 'A' },
    ] })).toThrow(/twice/);
    expect(() => checkedStatus({ title: '', connection: '', tone: 'ended', message: null, actions: [
      { id: 'a', label: 'A' }, { id: 'b', label: 'B' }, { id: 'c', label: 'C' }, { id: 'd', label: 'D' },
    ] })).toThrow(/at most 3/);
    expect(() => checkedStatus(null)).toThrow(/RemoteStatus/);
  });
});
