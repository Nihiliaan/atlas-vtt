import { describe, expect, it } from 'vitest';
import { senderColor, wireMeasuresOf } from '../../src/api/measures';
import { NO_MEASUREMENTS, type Measurements } from '../../src/app/pixi/measure/measurements';
import type { KeptMeasure } from '../../src/app/measure/measureTypes';

const kept = (over: Partial<KeptMeasure>): KeptMeasure => ({
  id: 'm1', kind: 'measure', shape: 'ruler', points: [{ x: 0, y: 0 }, { x: 100, y: 0 }], ...over,
});

const measures = (over: Partial<Measurements>): Measurements => ({ ...NO_MEASUREMENTS, ...over });

describe('wireMeasuresOf — a view\'s own measurements in the wire\'s words', () => {
  it('nothing on the map tells nothing', () => {
    expect(wireMeasuresOf(NO_MEASUREMENTS)).toEqual({ live: null, kept: [] });
  });

  it('a live ruler is told whole, its corners in flat pairs', () => {
    const told = wireMeasuresOf(measures({
      live: { shape: 'ruler', points: [{ x: 10, y: 20 }, { x: 30, y: 40 }, { x: 50, y: 60 }], pressed: { x: 10, y: 20 } },
    }));
    expect(told.live).toEqual({ shape: 'ruler', pts: [10, 20, 30, 40, 50, 60] });
  });

  it('a live measure the GM keeps to themselves is never told', () => {
    const told = wireMeasuresOf(measures({
      live: { shape: 'ruler', points: [{ x: 0, y: 0 }, { x: 1, y: 0 }], pressed: { x: 0, y: 0 }, hidden: true },
    }));
    expect(told.live).toBeNull();
  });

  it('a kept area that walls do not stop is told free, and its colour with it', () => {
    const told = wireMeasuresOf(measures({
      kept: [kept({ shape: 'circle', points: [{ x: 5, y: 5 }, { x: 15, y: 5 }], walls: false, color: '#ff0000' })],
    }));
    expect(told.kept).toEqual([{ shape: 'circle', pts: [5, 5, 15, 5], free: true, color: '#ff0000' }]);
  });

  it('a kept aura is told by its token and its reach, not by where it was edited', () => {
    const told = wireMeasuresOf(measures({
      kept: [kept({ shape: 'circle', points: [{ x: 0, y: 0 }, { x: 9, y: 9 }], follows: 'a1b2c3d4e5f6a7b8c9d0e1f2', aura: 15 })],
    }));
    expect(told.kept).toEqual([{ shape: 'circle', pts: [0, 0, 9, 9], aura: { token: 'a1b2c3d4e5f6a7b8c9d0e1f2', reach: 15 } }]);
  });

  it('a kept measure the GM sees alone is not told', () => {
    const told = wireMeasuresOf(measures({ kept: [kept({ hidden: true })] }));
    expect(told.kept).toEqual([]);
  });

  it('a line keeps its width; an area keeps its look', () => {
    const told = wireMeasuresOf(measures({
      kept: [
        kept({ shape: 'line', points: [{ x: 0, y: 0 }, { x: 9, y: 0 }], width: 12.5 }),
        kept({ shape: 'square', points: [{ x: 0, y: 0 }, { x: 9, y: 9 }], effect: 'fire' }),
      ],
    }));
    expect(told.kept).toEqual([
      { shape: 'line', pts: [0, 0, 9, 0], width: 12.5 },
      { shape: 'square', pts: [0, 0, 9, 9], effect: 'fire' },
    ]);
  });
});

describe('senderColor — a sender\'s colour, or a steady one of Atlas\'s own', () => {
  it('a well-formed colour passes through', () => {
    expect(senderColor('p1', '#12ABef')).toBe('#12ABef');
  });

  it('a malformed colour falls back, the same sender always to the same colour', () => {
    expect(senderColor('player-9', 'red')).toBe(senderColor('player-9', undefined));
    expect(senderColor('player-9')).toMatch(/^#[0-9a-f]{6}$/);
    expect(senderColor('player-9')).not.toBe(senderColor('player-10'));
  });
});
