import type { App } from 'obsidian';
import { DEFAULT_DICE_RULES } from '../app/gameSystems/diceRules';
import type { ObservedStore, SceneState, SceneStore } from '../app/online/gm/atlasView.ts';
import { sharedRoll } from '../app/online/gm/RollShare.ts';
import { TableLog } from '../app/online/gm/log/TableLog.ts';
import { TableLogMount } from '../app/online/gm/log/TableLogMount.ts';
import { quietRoll as runQuietRoll } from '../app/online/gm/quietRoll.ts';
import { LogState } from '../app/online/tableLog/LogState.ts';
import { mapRules } from '../app/services/mapRules';
import type { ViewAtlasStore } from '../app/storeFactory';
import type { DiceRollResult } from '../app/types/diceTypes';
import { randomHex } from '../app/utils/randomHex';
import type { Disposer, ViewId } from './types/common';
import type {
  TableLogApi, TableLogHostHandle, TableLogHostPorts, TableLogMountHandle, TableLogViewMountOptions,
} from './types/tableLog';
import type { ExtensionScope } from './extension';
import type { ViewTracker } from './viewTracker';

function asSceneStore(store: ViewAtlasStore): SceneStore & ObservedStore {
  return {
    getState: () => store.getState() as unknown as SceneState,
    setState: (recipe) => {
      store.setState((state) => {
        recipe(state as unknown as SceneState);
        return state;
      });
    },
    subscribe: (listener) => store.subscribe((state) => listener(state as unknown as SceneState)),
  };
}

/**
 * Exposes Atlas's decoupled `TableLog` arbitration core, `LogState` client store, and native
 * `TableLogMount` UI surface for external online transports (such as Connect's P2P sessions).
 */
export function tableLogApi(
  app: App,
  scope: Pick<ExtensionScope, 'disposers'>,
  views: ViewTracker,
): TableLogApi {
  return Object.freeze({
    createHost: (ports: TableLogHostPorts, saved?: unknown): TableLogHostHandle => {
      const log = new TableLog({
        send: (body, to) => ports.send(body, to),
        clock: () => Date.now(),
        now: () => performance.now(),
        randomId: () => randomHex(12),
        nameOf: (player) => ports.nameOf(player),
        setTimer: (run, ms) => window.setTimeout(run, ms),
        clearTimer: (timer) => window.clearTimeout(timer),
        changed: () => ports.changed(),
        ...(ports.speaker !== undefined && { speaker: ports.speaker }),
        ...(ports.rollInline !== undefined && { rollInline: ports.rollInline }),
      }, saved);
      let disposed = false;
      const dispose: Disposer = () => {
        if (disposed) return;
        disposed = true;
        log.dispose();
      };
      scope.disposers.add(dispose);
      const handle: TableLogHostHandle = {
        welcome: (players) => log.welcome(players),
        joined: (player) => log.joined(player),
        left: (id) => log.left(id),
        rolled: (roll) => log.rolled(roll),
        requestOf: (viewer, answer) => log.requestOf(viewer, answer),
        say: (draft) => log.say(draft),
        edit: (id, text) => log.edit(id, text),
        remove: (id) => log.remove(id),
        react: (id, emoji, on) => log.react(id, emoji, on),
        clear: () => log.clear(),
        resend: (to) => log.resend(to),
        receive: (from, body) => log.receive(from, body),
        entries: () => log.entries(),
        people: () => log.people(),
        saved: () => log.saved(),
        listen: (listener) => {
          const stop = log.listen(listener);
          return scope.disposers.add(stop);
        },
        dispose,
      };
      return Object.freeze(handle);
    },

    createClientState: (self: () => string | null): LogState => new LogState(self),

    mountView: (viewId: ViewId, options: TableLogViewMountOptions): TableLogMountHandle | null => {
      const view = views.view(viewId);
      if (view === null || view.containerEl === undefined) return null;
      const mount = new TableLogMount(view.containerEl, asSceneStore(view.atlasStore), {
        state: options.state,
        actions: options.actions,
        ...(options.self !== undefined && { self: options.self }),
        ...(options.moderator !== undefined && { moderator: options.moderator }),
        canSend: () => options.canSend(),
        speakers: () => options.speakers(),
        speakerPortrait: (speaker) => options.speakerPortrait?.(speaker) ?? null,
        rollFace: (entry) => options.rollFace?.(entry) ?? null,
        imageSrc: (entry) => options.imageSrc?.(entry) ?? null,
        openFound: (entry) => options.openFound?.(entry),
        opened: () => options.opened?.(),
      });
      let disposed = false;
      const dispose: Disposer = () => {
        if (disposed) return;
        disposed = true;
        mount.dispose();
      };
      scope.disposers.add(dispose);
      const handle: TableLogMountHandle = {
        update: () => mount.update(),
        close: () => mount.close(),
        dispose,
      };
      return Object.freeze(handle);
    },

    toSharedRoll: (result: DiceRollResult) => sharedRoll(result),

    quietRoll: (viewId: ViewId, formula: string) => {
      const view = views.view(viewId);
      const mapPath = view?.atlasStore.getState().mapPath ?? null;
      const diceRules = mapRules(app, mapPath).settings?.dice ?? DEFAULT_DICE_RULES;
      return runQuietRoll(formula, diceRules, randomHex(12), Date.now());
    },
  });
}
