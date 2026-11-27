import { describe, expect, it } from 'vitest';
import { DragSeries, DrawSeries, MeasureSeries } from '../../src/api/measures';
import { ignoreMeasure, isIgnoredMeasure, markForeignMeasure, markGrantedMeasure, markOwnerMeasure, mirrorCameBack } from '../../src/app/measure/mirrorMeasures';
import { closeStaleMeasurePopover, mayEditMeasure, mayOpenMeasurePopover } from '../../src/app/pixi/measure/measurePopoverGuard';
import type { KeptMeasure } from '../../src/app/measure/measureTypes';
import type { Point } from '../../src/app/types/visionTypes';

const at = (x: number, y: number): Point => ({ x, y });
const kept = (id: string, over: Partial<KeptMeasure> = {}): KeptMeasure => ({
  id, kind: 'measure', shape: 'ruler', points: [at(0, 0), at(10, 0)], ...over,
});

describe('MeasureSeries — a view\'s own measurements, one tool call at a time', () => {
  it('a first press opens a series: start where it began, then where it moved to', () => {
    const told: unknown[] = [];
    const series = new MeasureSeries();
    series.derive({ shape: 'ruler', points: [at(5, 6), at(15, 6)] }, [], (ev) => told.push(ev));
    expect(told).toEqual([
      { tool: 'measure', action: 'start', series: 1, shape: 'ruler', x: 5, y: 6 },
      { tool: 'measure', action: 'move', series: 1, x: 15, y: 6 },
    ]);
  });

  it('a corner joins before the moving end, and the end goes on moving', () => {
    const told: unknown[] = [];
    const series = new MeasureSeries();
    series.derive({ shape: 'ruler', points: [at(0, 0), at(9, 0)] }, [], () => undefined);
    series.derive({ shape: 'ruler', points: [at(0, 0), at(9, 0), at(9, 7)] }, [], (ev) => told.push(ev));
    expect(told).toEqual([
      { tool: 'measure', action: 'waypoint', series: 1, x: 9, y: 0 },
      { tool: 'measure', action: 'move', series: 1, x: 9, y: 7 },
    ]);
  });

  it('the release ends the series at the last place it was told', () => {
    const told: unknown[] = [];
    const series = new MeasureSeries();
    series.derive({ shape: 'ruler', points: [at(0, 0), at(9, 0)] }, [], () => undefined);
    series.derive(null, [], (ev) => told.push(ev));
    expect(told).toEqual([{ tool: 'measure', action: 'end', series: 1, x: 9, y: 0 }]);
  });

  it('a kept measurement is told whole once, and its removal by its series', () => {
    const told: unknown[] = [];
    const series = new MeasureSeries();
    series.derive({ shape: 'circle', points: [at(0, 0), at(9, 9)] }, [], () => undefined);
    series.derive(null, [kept('m1', { shape: 'circle', points: [at(0, 0), at(9, 9)], walls: false, color: '#00ff00', follows: 'a1b2c3d4e5f6a7b8c9d0e1f2', aura: 12 })], (ev) => told.push(ev));
    series.derive(null, [], (ev) => told.push(ev));
    expect(told).toEqual([
      { tool: 'measure', action: 'end', series: 1, x: 9, y: 9 },
      { tool: 'measure', action: 'keep', series: 1, measure: { shape: 'circle', pts: [0, 0, 9, 9], free: true, color: '#00ff00', id: 'm1', aura: { token: 'a1b2c3d4e5f6a7b8c9d0e1f2', reach: 12 } } },
      { tool: 'measure', action: 'remove', series: 1, id: 'm1' },
    ]);
  });

  it('each series counts up, and an ended one is followed by another', () => {
    const told: unknown[] = [];
    const series = new MeasureSeries();
    series.derive({ shape: 'ruler', points: [at(0, 0), at(1, 0)] }, [], () => undefined);
    series.derive(null, [], () => undefined);
    series.derive({ shape: 'circle', points: [at(2, 2), at(3, 3)] }, [], (ev) => told.push(ev));
    expect(told[0]).toMatchObject({ tool: 'measure', action: 'start', series: 2, shape: 'circle' });
  });
});

describe('DragSeries — a view\'s own drag ruler, one tool call at a time', () => {
  const drag = (path: Point[], key = 'token-1', cells = 2): { key: string; path: Point[]; cells: number; snaps: boolean } => ({ key, path, cells, snaps: true });

  it('taking a token opens the series with its size and snap, and its landing moves as it goes', () => {
    const told: unknown[] = [];
    const series = new DragSeries();
    series.derive(drag([at(0, 0), at(5, 5)]), (ev) => told.push(ev));
    series.derive(drag([at(0, 0), at(7, 5)]), (ev) => told.push(ev));
    expect(told).toEqual([
      { tool: 'drag', action: 'start', series: 1, token: 'token-1', cells: 2, snaps: true, x: 0, y: 0 },
      { tool: 'drag', action: 'move', series: 1, x: 5, y: 5 },
      { tool: 'drag', action: 'move', series: 1, x: 7, y: 5 },
    ]);
  });

  it('a waypoint joins before the moving landing; the drop ends the series', () => {
    const told: unknown[] = [];
    const series = new DragSeries();
    series.derive(drag([at(0, 0), at(5, 5)]), () => undefined);
    series.derive(drag([at(0, 0), at(5, 5), at(9, 9)]), (ev) => told.push(ev));
    series.derive(null, (ev) => told.push(ev));
    expect(told).toEqual([
      { tool: 'drag', action: 'waypoint', series: 1, x: 5, y: 5 },
      { tool: 'drag', action: 'move', series: 1, x: 9, y: 9 },
      { tool: 'drag', action: 'end', series: 1, x: 9, y: 9 },
    ]);
  });

  it('another token taken while one is under way lets the old ruler go first', () => {
    const told: unknown[] = [];
    const series = new DragSeries();
    series.derive(drag([at(0, 0), at(5, 5)]), () => undefined);
    series.derive(drag([at(2, 2), at(6, 6)], 'token-2'), (ev) => told.push(ev));
    expect(told).toEqual([
      { tool: 'drag', action: 'end', series: 1, x: 5, y: 5 },
      { tool: 'drag', action: 'start', series: 2, token: 'token-2', cells: 2, snaps: true, x: 2, y: 2 },
      { tool: 'drag', action: 'move', series: 2, x: 6, y: 6 },
    ]);
  });
});

describe('DrawSeries — a view\'s own drawing under way, one tool call at a time', () => {
  const stroke = (serial: number, points: Point[]): { serial: number; drawings: never[]; made: boolean } => ({
    serial, made: false,
    drawings: [{ type: 'pen', points, color: '#123456', width: 2, opacity: 1 }] as never,
  });

  it('a gesture opens the series with its look, and its growth is one move per new point', () => {
    const told: unknown[] = [];
    const series = new DrawSeries();
    series.derive(stroke(1, [at(0, 0)]), (ev) => told.push(ev));
    series.derive(stroke(1, [at(0, 0), at(1, 1), at(2, 2)]), (ev) => told.push(ev));
    expect(told).toEqual([
      { tool: 'draw', action: 'start', series: 1, drawType: 'pen', look: { color: '#123456', width: 2 }, x: 0, y: 0 },
      { tool: 'draw', action: 'move', series: 1, x: 1, y: 1 },
      { tool: 'draw', action: 'move', series: 1, x: 2, y: 2 },
    ]);
  });

  it('a fixed-point shape emits move when its end point moves', () => {
    const told: unknown[] = [];
    const series = new DrawSeries();
    const rect = (serial: number, x2: number, y2: number): { serial: number; drawings: never[]; made: boolean } => ({
      serial, made: false,
      drawings: [{ type: 'rectangle', points: [at(0, 0), at(x2, y2)], color: '#123456', width: 2, opacity: 1 }] as never,
    });
    series.derive(rect(1, 10, 10), (ev) => told.push(ev));
    series.derive(rect(1, 30, 40), (ev) => told.push(ev));
    expect(told).toEqual([
      { tool: 'draw', action: 'start', series: 1, drawType: 'rectangle', look: { color: '#123456', width: 2 }, x: 0, y: 0 },
      { tool: 'draw', action: 'move', series: 1, x: 10, y: 10 },
      { tool: 'draw', action: 'move', series: 1, x: 30, y: 40 },
    ]);
  });

  it('the gesture is over when the tool says the drawing was made', () => {
    const told: unknown[] = [];
    const series = new DrawSeries();
    series.derive(stroke(1, [at(0, 0), at(1, 1)]), () => undefined);
    series.derive({ serial: 1, drawings: [{ type: 'pen', points: [at(0, 0), at(1, 1)], color: '#123456', width: 2, opacity: 1 }] as never, made: true }, (ev) => told.push(ev));
    expect(told).toEqual([{ tool: 'draw', action: 'end', series: 1, x: 1, y: 1 }]);
  });

  it('a cell fill is a list of areas, not one gesture: nothing is told of it', () => {
    const told: unknown[] = [];
    const series = new DrawSeries();
    series.derive({ serial: 1, drawings: [
      { type: 'pen', points: [at(0, 0)], color: '#123456', width: 2, opacity: 1 },
      { type: 'pen', points: [at(1, 1)], color: '#123456', width: 2, opacity: 1 },
    ] as never, made: false }, (ev) => told.push(ev));
    expect(told).toEqual([]);
  });
});

describe('Measure permissions & readonly ignore', () => {
  it('allows opening popover for a read-only foreign mirror without closing it, while blocking edits', () => {
    markForeignMeasure('m-ro');
    let closed = false;
    const state = {
      objects: { measures: { 'm-ro': kept('m-ro') } } as never,
      levels: [],
      viewedLevel: undefined,
      isGMView: false,
      isMapLoading: false,
      isPlayerView: true,
      measurePopover: 'm-ro',
      closeMeasurePopover: () => { closed = true; },
    };
    expect(mayOpenMeasurePopover(state, 'm-ro')).toBe(true);
    expect(mayEditMeasure(state, 'm-ro')).toBe(false);
    closeStaleMeasurePopover(state);
    expect(closed).toBe(false);

    markGrantedMeasure('m-rw');
    markOwnerMeasure('m-own');
    const state2 = {
      ...state,
      objects: { measures: { 'm-rw': kept('m-rw'), 'm-own': kept('m-own') } } as never,
    };
    expect(mayEditMeasure(state2, 'm-rw')).toBe(true);
    expect(mayEditMeasure(state2, 'm-own')).toBe(true);
  });

  it('clears ignored mark when mirrorCameBack is called', () => {
    ignoreMeasure('m-ign');
    expect(isIgnoredMeasure('m-ign')).toBe(true);
    mirrorCameBack('m-ign');
    expect(isIgnoredMeasure('m-ign')).toBe(false);
  });
});
