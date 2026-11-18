import { type Setting } from 'obsidian';
import {
  DEFAULT_MOVE_KEYS,
  formatMovementBinding,
  movementKeyFromEvent,
  type MoveDirection,
} from '../keyboard/movementKeys';
import type { SettingsService } from '../services/SettingsService';
import type { AtlasSettingSection } from './settingSections';
import { t } from '../i18n';
import { showNotice } from '../ui/notice';

const DIRECTION_LABELS: Record<MoveDirection, string> = {
  up: t('settings.moveKeys.up'),
  down: t('settings.moveKeys.down'),
  left: t('settings.moveKeys.left'),
  right: t('settings.moveKeys.right'),
  upLeft: t('settings.moveKeys.upLeft'),
  upRight: t('settings.moveKeys.upRight'),
  downLeft: t('settings.moveKeys.downLeft'),
  downRight: t('settings.moveKeys.downRight'),
};

/** The order the directions read in: the cardinals, then the diagonals they sit between. */
const DIRECTION_ROWS: MoveDirection[] = ['upLeft', 'up', 'upRight', 'left', 'right', 'downLeft', 'down', 'downRight'];

/** A key that steps the selected tokens across the grid, plus the "reset all" row. Every row follows the settings. */
export function movementKeySettingsSection(settings: SettingsService): AtlasSettingSection {
  const directionRow = (direction: MoveDirection): AtlasSettingSection['rows'][number] => ({
    name: DIRECTION_LABELS[direction],
    desc: t('settings.moveKeys.desc'),
    aliases: ['movement', 'token', 'keys', 'numpad'],
    render: (setting: Setting) => {
      let input: HTMLInputElement | undefined;
      let restoreEl: HTMLElement | undefined;
      const sync = (): void => {
        const bindings = settings.getMoveKeys()[direction];
        if (input) input.value = bindings.map(formatMovementBinding).join(', ');
        if (JSON.stringify([...bindings].sort()) === JSON.stringify([...DEFAULT_MOVE_KEYS[direction]].sort())) restoreEl?.hide();
        else restoreEl?.show();
      };

      setting.addText(text => {
        input = text.inputEl;
        const recorder = text.inputEl;
        recorder.readOnly = true;
        recorder.classList.add('atlas-hotkey-recorder');
        recorder.setAttribute('aria-label', t('settings.hotkeys.shortcutFor', { action: DIRECTION_LABELS[direction] }));
        recorder.addEventListener('focus', () => { recorder.value = t('settings.hotkeys.pressKey'); });
        recorder.addEventListener('blur', sync);
        recorder.addEventListener('keydown', event => {
          event.preventDefault(); event.stopPropagation();
          if (event.key === 'Escape') { recorder.blur(); return; }
          if (event.repeat) return;
          const binding = movementKeyFromEvent(event);
          if (!binding) {
            // A keypad key while it types digits (NumLock on) is a number, not a direction: say so.
            if (/^Numpad/.test(event.code)) showNotice(t('settings.moveKeys.numLockWarning'));
            return;
          }
          const bindings = [...settings.getMoveKeys()[direction]];
          // Recording a recorded key takes it off again: the recorder toggles.
          const same = bindings.indexOf(binding);
          if (same >= 0) bindings.splice(same, 1);
          else bindings.push(binding);
          settings.setMoveKeys(direction, bindings);
          recorder.blur();
        });
      });
      setting.addExtraButton(button => button.setIcon('x').setTooltip(t('settings.hotkeys.clear')).onClick(() => {
        settings.setMoveKeys(direction, []);
      }));
      setting.addExtraButton(button => {
        restoreEl = button.extraSettingsEl;
        button.setIcon('reset').setTooltip(t('settings.hotkeys.restore')).onClick(() => {
          settings.setMoveKeys(direction, DEFAULT_MOVE_KEYS[direction]);
        });
      });

      sync();
      return settings.onChange(sync);
    },
  });

  return {
    heading: t('settings.moveKeys.heading'),
    rows: [
      {
        name: t('settings.moveKeys.intro'),
        desc: t('settings.moveKeys.introDesc'),
        aliases: ['movement', 'token', 'keys', 'numpad', 'numlock'],
        render: (setting) => {
          setting.addButton(button => button.setButtonText(t('settings.hotkeys.resetAll')).onClick(() => settings.resetMoveKeys()));
        },
      },
      ...DIRECTION_ROWS.map(directionRow),
    ],
  };
}
