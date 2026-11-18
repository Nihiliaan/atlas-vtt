/**
 * The keys that step the selected tokens across the grid, and how a keyboard
 * event reads as one of the eight directions.
 *
 * The defaults live in `movementKeys.default.json`, kept apart from the code so
 * they can be tuned without touching the movement itself; what a user changed
 * rides on top (`SettingsService.getMoveKeys`). A direction may hold several
 * keys, and an empty list unbinds it.
 *
 * Bindings name physical keys (`event.code`), not typed characters: the numeric
 * keypad's arrows send the same `event.key` as the main keyboard's (`Numpad8`
 * reads as `ArrowUp` with NumLock off), so only the code tells them apart. A
 * `Numpad` binding counts while the keypad sends directions, not digits: NumLock
 * off. NumLock on, the keypad keeps typing numbers and none of this applies.
 */

import defaultMovementKeys from './movementKeys.default.json';

export const MOVE_DIRECTIONS = ['up', 'down', 'left', 'right', 'upLeft', 'upRight', 'downLeft', 'downRight'] as const;
export type MoveDirection = typeof MOVE_DIRECTIONS[number];
/** The keys of every direction; a direction's empty list means it does not move the tokens. */
export type MovementKeys = Record<MoveDirection, readonly string[]>;
/** The bindings a user changed; everything else stays as the defaults have it. */
export type MovementKeyOverrides = Partial<Record<MoveDirection, readonly string[]>>;

const isMoveDirection = (value: string): value is MoveDirection => (MOVE_DIRECTIONS as readonly string[]).includes(value);

const isBinding = (value: unknown): value is string => typeof value === 'string' && value !== '';

/** Reads the defaults, dropping anything that is not a direction of non-empty key names. */
function readMovementKeys(value: unknown): Partial<MovementKeys> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const read: Partial<MovementKeys> = {};
  for (const [direction, keys] of Object.entries(value)) {
    if (isMoveDirection(direction) && Array.isArray(keys)) {
      const bindings = keys.filter(isBinding);
      if (bindings.length > 0 || keys.length === 0) read[direction] = Object.freeze(bindings);
    }
  }
  return read;
}

export const DEFAULT_MOVE_KEYS: MovementKeys = { ...readMovementKeys(defaultMovementKeys) } as MovementKeys;

/** The user's saved bindings, as far as they name directions of key lists; anything else reads as untouched. */
export function readMovementKeyOverrides(value: unknown): MovementKeyOverrides {
  const read = readMovementKeys(value);
  return Object.keys(read).length > 0 ? read as MovementKeyOverrides : {};
}

/** The defaults with the user's bindings on top; a direction the user emptied stays unbound. */
export function resolveMoveKeys(overrides: MovementKeyOverrides | undefined): MovementKeys {
  const resolved = { ...DEFAULT_MOVE_KEYS };
  if (overrides) {
    for (const direction of MOVE_DIRECTIONS) {
      const keys = overrides[direction];
      if (keys !== undefined) resolved[direction] = Object.freeze([...keys]);
    }
  }
  return resolved;
}

/** A `Numpad` key counts while it sends a direction (`Home`, `ArrowUp`, …), not a digit: NumLock off. */
function numpadSendsDirections(event: KeyboardEvent): boolean {
  if (event.key.length === 1) return false;
  // `getModifierState` says NumLock's state where the browser reports it; without it the typed key decides alone.
  return !(event.getModifierState?.('NumLock') ?? false);
}

/** The event's key as a binding: the physical key with the held modifiers, or null where there is no key (a dead key, a lone modifier). */
export function movementKeyFromEvent(event: KeyboardEvent): string | null {
  if (event.isComposing || !event.code) return null;
  const code = /^Numpad/.test(event.code) && !numpadSendsDirections(event) ? null : event.code;
  if (!code) return null;
  const modifiers = `${event.ctrlKey || event.metaKey ? 'Mod+' : ''}${event.altKey ? 'Alt+' : ''}${event.shiftKey ? 'Shift+' : ''}`;
  return `${modifiers}${code}`;
}

/** The direction the event's key is bound to, or null when it is none of them. */
export function movementDirectionForEvent(event: KeyboardEvent, keys: MovementKeys): MoveDirection | null {
  const binding = movementKeyFromEvent(event);
  if (!binding) return null;
  for (const direction of MOVE_DIRECTIONS) {
    if (keys[direction].includes(binding)) return direction;
  }
  return null;
}

/**
 * The step the direction keys held name: the cardinals on their axes, a diagonal key by itself,
 * and two neighbouring cardinals together (↑ and →, Num 8 and Num 6). Opposites held together
 * cancel to no step, as one pressing neither would.
 */
export function heldStep(held: Iterable<MoveDirection>): { dx: number; dy: number } | null {
  const heldDirections = new Set(held);
  const dx = (heldDirections.has('right') || heldDirections.has('upRight') || heldDirections.has('downRight') ? 1 : 0)
    - (heldDirections.has('left') || heldDirections.has('upLeft') || heldDirections.has('downLeft') ? 1 : 0);
  const dy = (heldDirections.has('down') || heldDirections.has('downLeft') || heldDirections.has('downRight') ? 1 : 0)
    - (heldDirections.has('up') || heldDirections.has('upLeft') || heldDirections.has('upRight') ? 1 : 0);
  return dx === 0 && dy === 0 ? null : { dx, dy };
}

const CODE_LABELS: Record<string, string> = {
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
  ...Object.fromEntries(([1, 2, 3, 4, 5, 6, 7, 8, 9] as const).map(n => [`Numpad${n}`, `Num ${n}`])),
};

/** The binding as it reads to a person: the modifiers with the key's name (`Ctrl/Cmd + ↑`, `Num 8`). */
export function formatMovementBinding(binding: string): string {
  const parts = binding.split('+');
  const code = parts.pop() ?? '';
  const name = CODE_LABELS[code] ?? code;
  const prefix = parts.map(part => (part === 'Mod' ? 'Ctrl/Cmd' : part)).join(' + ');
  return prefix ? `${prefix} + ${name}` : name;
}
