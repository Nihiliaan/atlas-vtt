/**
 * The handle an extension holds on one remote map view (`RemoteView`): it owns the view, takes
 * what the extension feeds and tells it what the player did. Every listener runs guarded, and
 * everything is let go once the view closes, whoever closed it.
 *
 * The dice surface of this slice keeps the owner's state in the store (`remoteViewState`: the log,
 * the look, the tray's ceiling, the latest own roll) and hands rolls to the owner (`onRoll`); the
 * tray and the 3D throw are drawn with the UI slots (part 09) and the dice facades.
 */
import type { WorkspaceLeaf } from 'obsidian';
import type { RemoteView } from '../../api/types/remoteViews';
import type { Disposer } from '../../api/types/common';
import { callGuarded, ListenerSet } from './listeners';
import type { RemoteMapView } from './RemoteMapView';
import type { RemoteViewOwner } from './remoteOwners';
import { checkedStatus } from './remoteInput';
import { REMOTE_DICE_LOG_MAX, REMOTE_LOOK_ID_MAX } from './remoteInput';
import { updateRemoteView, type ShownStatus } from './remoteViewState';
import { RemoteViewMotion } from './RemoteViewMotion';
import { RemoteViewScene } from './RemoteViewScene';
import type { TokenMove } from '../../api/types/tokens';
import type { DiceRollResult } from '../../app/types/diceTypes';
import type { ViewCamera } from '../services/presentedCamera';

const noop: Disposer = () => undefined;

export class RemoteViewHandle implements RemoteViewOwner {
  readonly ready: Promise<boolean>;
  private view: RemoteMapView | null = null;
  private done = false;
  private settle: (opened: boolean) => void = () => undefined;
  private readonly closeListeners = new ListenerSet<() => void>('onClose');
  private readonly rolls = new ListenerSet<(dice: Readonly<Record<string, number>>, modifier: number) => string | null>('onRoll');
  private readonly statusActions = new ListenerSet<(id: string) => void>('onStatusAction');
  /** The own rolls already thrown or taken, so each result id is used once. */
  private thrownRollIds = new Set<string>();
  private facade: RemoteView | null = null;
  private scene: RemoteViewScene | null = null;
  private motion: RemoteViewMotion | null = null;

  constructor(readonly owner: string, readonly title: string, readonly icon: string, readonly leaf: WorkspaceLeaf, private readonly maxDice: number) {
    this.ready = new Promise((resolve) => { this.settle = resolve; });
  }

  get isClosed(): boolean {
    return this.done;
  }

  /** The view this handle owns, once it opened; null before and after. */
  get openView(): RemoteMapView | null {
    return this.done ? null : this.view;
  }

  /** What the extension holds: the handle's methods, frozen. */
  get api(): RemoteView {
    const view = this.view;
    if (!view) throw new Error('[Atlas API] RemoteView: the remote view has not opened.');
    this.facade ??= Object.freeze({
      viewId: view.viewId,
      setScene: (scene: unknown): void => { this.scene?.setScene(scene); this.motion?.checkDrag(); },
      setPlayer: (state: unknown): void => { this.scene?.setPlayer(state); this.motion?.checkDrag(); },
      setCamera: (camera: ViewCamera, options?: { animate?: boolean; padded?: boolean }): void => { this.motion?.setCamera(camera, options); },
      cancelDrag: (): void => { this.motion?.cancelDrag(); },
      onTokenDrop: (listener: (move: TokenMove) => void): Disposer => this.motion?.drops.add(listener) ?? noop,
      onTokenDragMove: (listener: (move: TokenMove) => void): Disposer => this.motion?.dragMoves.add(listener) ?? noop,
      onTokenDragCancel: (listener: () => void): Disposer => this.motion?.dragCancels.add(listener) ?? noop,
      onCameraMoved: (listener: (byUser: boolean) => void): Disposer => this.motion?.cameraMoves.add(listener) ?? noop,
      setStatus: (status: unknown): void => { this.setStatus(status); },
      onStatusAction: (listener: (id: string) => void): Disposer => this.statusActions.add(listener),
      setDiceLog: (entries: unknown): void => { this.setDiceLog(entries); },
      throwRoll: (result: unknown): void => { this.throwRoll(result); },
      setDiceLook: (lookId: unknown): void => { this.setDiceLook(lookId); },
      onRoll: (listener: (dice: Readonly<Record<string, number>>, modifier: number) => string | null): Disposer => this.rolls.add(listener),
      onClose: (listener: () => void): Disposer => this.closeListeners.add(listener),
      close: (): void => this.close(),
    });
    return this.facade;
  }

  opened(view: unknown): void {
    if (this.done) return;
    try {
      this.start(view as RemoteMapView);
      this.settle(true);
    } catch (error) {
      // A view that cannot be fed closes: `open()` rejects rather than waiting forever.
      console.error('[Atlas API] A remote view failed to start:', error);
      this.close();
    }
  }

  private start(remote: RemoteMapView): void {
    this.view = remote;
    const scene = new RemoteViewScene({
      app: remote.app, viewId: remote.viewId, atlasStore: remote.atlasStore, containerEl: remote.containerEl, renderer: remote.renderer,
      loadImage: remote.loadImage,
    });
    this.scene = scene;
    this.motion = new RemoteViewMotion({
      atlasStore: remote.atlasStore,
      eventBus: remote.serviceManager.getEventBus(), viewport: remote.serviceManager.getRendererService().getViewport(),
      mapSize: () => scene.mapSize(), refreshScene: () => scene.refresh(),
      windowOf: () => remote.containerEl.ownerDocument.defaultView ?? window,
    });
    updateRemoteView(remote.atlasStore, { maxDice: this.maxDice });
  }

  /** The owner's status, with each choice wired to `onStatusAction` and `action`'s own run guarded. */
  private setStatus(input: unknown): void {
    if (this.done || !this.view) return;
    const status = checkedStatus(input);
    const shown: ShownStatus = { title: status.title, connection: status.connection, tone: status.tone, message: status.message };
    const action = status.action;
    if (action) shown.action = { label: action.label, run: (): void => callGuarded('status action', (): void => action.run()) };
    if (status.actions) {
      shown.actions = status.actions.map((entry) => ({ ...entry, run: (): void => { for (const listener of this.statusActions.list()) callGuarded('status action', listener, entry.id); } }));
    }
    updateRemoteView(this.view.atlasStore, { status: shown });
  }

  /** The shared log the view's dice log shows: the first 100 entries, copied. */
  private setDiceLog(entries: unknown): void {
    if (this.done || !this.view || !Array.isArray(entries)) return;
    const first = entries.slice(0, REMOTE_DICE_LOG_MAX);
    updateRemoteView(this.view.atlasStore, { diceLog: structuredClone(first) as DiceRollResult[] });
  }

  /** The player's latest own roll, thrown once per id; the view's dice surfaces read it from the store. */
  private throwRoll(result: unknown): void {
    if (this.done || !this.view || typeof result !== 'object' || result === null) return;
    const id = (result as { id?: unknown }).id;
    if (typeof id !== 'string' || this.thrownRollIds.has(id)) return;
    this.thrownRollIds.add(id);
    updateRemoteView(this.view.atlasStore, { ownRoll: structuredClone(result) as DiceRollResult });
  }

  private setDiceLook(lookId: unknown): void {
    if (this.done || !this.view) return;
    if (lookId !== null && (typeof lookId !== 'string' || lookId.length > REMOTE_LOOK_ID_MAX)) {
      throw new Error(`[Atlas API] RemoteView.setDiceLook: the look id must be a string of at most ${REMOTE_LOOK_ID_MAX} characters, or null.`);
    }
    updateRemoteView(this.view.atlasStore, { diceLookId: lookId });
  }

  /** A tray roll in this view goes to the owner; null once they take it. The tray that calls this lands with the UI slots. */
  takeRoll(dice: Readonly<Record<string, number>>, modifier: number): string | null {
    const answers = this.rolls.list().map((listener) => callGuarded('roll', listener, dice, modifier));
    const taken = answers.find((answer) => answer === null);
    return taken === null ? null : 'The remote view has nothing to take this roll yet.';
  }

  closed(): void {
    this.finish();
  }

  resized(): void {
    this.motion?.resize();
  }

  close(): void {
    if (this.done) return;
    this.finish();
    this.leaf.detach();
  }

  private finish(): void {
    if (this.done) return;
    this.done = true;
    this.settle(false);
    this.motion?.dispose();
    this.motion = null;
    this.scene?.dispose();
    this.scene = null;
    this.rolls.close();
    this.statusActions.close();
    this.thrownRollIds.clear();
    const listeners = this.closeListeners.list();
    this.closeListeners.close();
    for (const listener of listeners) callGuarded('close', listener);
  }
}
