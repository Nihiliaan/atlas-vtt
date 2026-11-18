// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from 'obsidian';
import { DEFAULT_MOVE_KEYS, formatMovementBinding, heldStep, movementDirectionForEvent, movementKeyFromEvent, readMovementKeyOverrides, resolveMoveKeys } from '../../src/app/keyboard/movementKeys';
import { SettingsService } from '../../src/app/services/SettingsService';
import { memoryPluginData } from '../mocks/pluginData';

/** A keyboard event as the browser sends it: the typed key and the physical key. */
const press = (key: string, code: string, init: KeyboardEventInit = {}): KeyboardEvent =>
  new KeyboardEvent('keydown', { key, code, bubbles: true, cancelable: true, ...init });

afterEach(() => { vi.useRealTimers(); });

describe('movement keys', () => {
  it('starts with the arrows and, for the diagonals, the keypad corners', () => {
    expect(DEFAULT_MOVE_KEYS.up).toEqual(['ArrowUp', 'Numpad8']);
    expect(DEFAULT_MOVE_KEYS.down).toEqual(['ArrowDown', 'Numpad2']);
    expect(DEFAULT_MOVE_KEYS.left).toEqual(['ArrowLeft', 'Numpad4']);
    expect(DEFAULT_MOVE_KEYS.right).toEqual(['ArrowRight', 'Numpad6']);
    expect(DEFAULT_MOVE_KEYS.upRight).toEqual(['Numpad9']);
    expect(DEFAULT_MOVE_KEYS.upLeft).toEqual(['Numpad7']);
    expect(DEFAULT_MOVE_KEYS.downLeft).toEqual(['Numpad1']);
    expect(DEFAULT_MOVE_KEYS.downRight).toEqual(['Numpad3']);
  });

  it('reads a bound key by the physical key it is on, not the character it types', () => {
    // The main keyboard's arrows
    expect(movementKeyFromEvent(press('ArrowUp', 'ArrowUp'))).toBe('ArrowUp');
    // The keypad's arrows send the main arrows' key with NumLock off; only the code tells them apart
    expect(movementKeyFromEvent(press('ArrowUp', 'Numpad8'))).toBe('Numpad8');
    // The keypad's corners send Home, PageUp, End and PageDown with NumLock off
    expect(movementKeyFromEvent(press('PageUp', 'Numpad9'))).toBe('Numpad9');
    expect(movementKeyFromEvent(press('Home', 'Numpad7'))).toBe('Numpad7');
    // Modifiers ride along
    expect(movementKeyFromEvent(press('ArrowUp', 'ArrowUp', { shiftKey: true }))).toBe('Shift+ArrowUp');
    expect(movementKeyFromEvent(press('ArrowUp', 'ArrowUp', { ctrlKey: true }))).toBe('Mod+ArrowUp');
  });

  it('lets the keypad type its numbers while NumLock is on', () => {
    // A keypad key typing a digit is a digit, not a direction, whatever getModifierState says
    expect(movementKeyFromEvent(press('8', 'Numpad8'))).toBeNull();
    expect(movementKeyFromEvent(press('1', 'Numpad1'))).toBeNull();
    // …and it stays a digit even when the modifier state reports NumLock off besides
    const lying = press('8', 'Numpad8');
    lying.getModifierState = () => true;
    expect(movementKeyFromEvent(lying)).toBeNull();
  });

  it('reads no key while a composition is under way, and none from a lone modifier', () => {
    expect(movementKeyFromEvent(press('ArrowUp', 'ArrowUp', { isComposing: true }))).toBeNull();
    expect(movementKeyFromEvent(new KeyboardEvent('keydown', { key: 'Shift' }))).toBeNull();
  });

  it('names the direction a bound key is on, and none for an unbound one', () => {
    const keys = resolveMoveKeys(undefined);
    expect(movementDirectionForEvent(press('ArrowRight', 'ArrowRight'), keys)).toBe('right');
    expect(movementDirectionForEvent(press('ArrowUp', 'Numpad8'), keys)).toBe('up');
    expect(movementDirectionForEvent(press('PageUp', 'Numpad9'), keys)).toBe('upRight');
    // The main keyboard's PageUp is the levels', not a diagonal
    expect(movementDirectionForEvent(press('PageUp', 'PageUp'), keys)).toBeNull();
    expect(movementDirectionForEvent(press('KeyK', 'KeyK'), keys)).toBeNull();
  });

  it('takes the user\'s bindings on top, and an emptied direction as unbound', () => {
    const keys = resolveMoveKeys({ up: ['KeyK'], left: [] });
    expect(keys.up).toEqual(['KeyK']);
    expect(keys.left).toEqual([]);
    expect(keys.down).toEqual(DEFAULT_MOVE_KEYS.down);
    // Anything that is not a direction of key lists reads as untouched
    expect(readMovementKeyOverrides('no')).toEqual({});
    expect(readMovementKeyOverrides({ up: 'no', down: ['KeyK'] })).toEqual({ down: ['KeyK'] });
  });

  it('steps the directions held: cardinals, diagonal keys, and neighbours together', () => {
    expect(heldStep(['up'])).toEqual({ dx: 0, dy: -1 });
    expect(heldStep(['left'])).toEqual({ dx: -1, dy: 0 });
    // Two neighbouring directions held together step diagonally
    expect(heldStep(['up', 'right'])).toEqual({ dx: 1, dy: -1 });
    expect(heldStep(['down', 'left'])).toEqual({ dx: -1, dy: 1 });
    // The keypad's corners step diagonally by themselves
    expect(heldStep(['upRight'])).toEqual({ dx: 1, dy: -1 });
    // Opposites cancel, and nothing held steps nowhere
    expect(heldStep(['up', 'down'])).toBeNull();
    expect(heldStep([])).toBeNull();
    // A diagonal key and the opposite cardinal leave the diagonal's other axis standing
    expect(heldStep(['upRight', 'left'])).toEqual({ dx: 0, dy: -1 });
  });

  it('reads bindings as people do', () => {
    expect(formatMovementBinding('ArrowUp')).toBe('↑');
    expect(formatMovementBinding('Numpad8')).toBe('Num 8');
    expect(formatMovementBinding('Shift+ArrowUp')).toBe('Shift + ↑');
    expect(formatMovementBinding('Mod+Numpad8')).toBe('Ctrl/Cmd + Num 8');
    expect(formatMovementBinding('KeyK')).toBe('KeyK');
  });

  it('keeps the user\'s movement keys across reloads, and a binding back to the default as none', async () => {
    const app = new App();
    const data = memoryPluginData();
    const settings = new SettingsService(app, undefined, data);
    await settings.initialize();
    settings.setMoveKeys('up', ['KeyK']);
    settings.setMoveKeys('down', DEFAULT_MOVE_KEYS.down);
    await settings.saveSettingsNow();

    const reloaded = new SettingsService(app, undefined, data);
    await reloaded.initialize();
    expect(reloaded.getMoveKeys().up).toEqual(['KeyK']);
    // A direction bound back to its default keeps no override, so a later default change follows
    expect(reloaded.getMoveKeys().down).toEqual(DEFAULT_MOVE_KEYS.down);
    reloaded.resetMoveKeys();
    expect(reloaded.getMoveKeys().up).toEqual(DEFAULT_MOVE_KEYS.up);
  });
});
