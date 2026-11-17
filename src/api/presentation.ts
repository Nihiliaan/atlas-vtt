import type { App } from 'obsidian';
import { ATLAS_VIEW_TYPE, isAtlasView } from '../app/atlasViewType';
import type { AtlasView } from '../app/atlas-view';
import { presentTab } from '../app/services/PlayerWindowPresenter';
import { stopPresenting, presentedSceneOf, type PresentedScene } from '../app/services/presentedScene';
import { addPresentationTarget, presentationTargetList, type PresentationTargetEntry } from '../app/services/presentationTargets';
import type { DisposerSet } from './disposers';
import { isLoaded, isRemoteView } from './viewInfo';
import type { TrackedMapView, ViewTracker } from './viewTracker';
import type { Disposer, ViewId } from './types/common';
import type { PresentationApi, PresentationListener, PresentationTarget, PresentedSceneInfo } from './types/presentation';

/** The tracked open view that holds `tabId`; null while none does. */
function trackedViewWithTab(tracker: ViewTracker, tabId: string): TrackedMapView | null {
  return tracker.views().find((view) => view.tabMetaStore.getState().tabs.some((tab) => tab.id === tabId)) ?? null;
}

/** The real Atlas view of `viewId`, as only it can switch tabs; null while it is not an Atlas view. */
function realViewOf(app: App, viewId: ViewId): AtlasView | null {
  for (const leaf of app.workspace.getLeavesOfType(ATLAS_VIEW_TYPE)) {
    const view = leaf.view;
    if (isAtlasView(view) && view.viewId === viewId && !view.isClosed) return view;
  }
  return null;
}

/**
 * The presented scene as the API reports it, derived from Atlas's own presented-scene store and
 * the view that holds its tab: held while its tab is not on screen (the GM browses another tab)
 * or its map is not loaded, and nothing when no open view holds it any more.
 */
function derivedScene(app: App, tracker: ViewTracker): PresentedSceneInfo | null {
  const presented = presentedSceneOf(app);
  const scene: PresentedScene | null = presented.get();
  if (!scene) return null;
  const view = trackedViewWithTab(tracker, scene.tabId);
  if (!view) return null;
  const tab = view.tabMetaStore.getState().tabs.find((entry) => entry.id === scene.tabId);
  const state = view.atlasStore.getState();
  const held = view.tabMetaStore.getState().activeTabId !== scene.tabId || !isLoaded(state) || state.mapPath !== tab?.filePath;
  return Object.freeze({
    presentationId: presented.getPresentationId() ?? '',
    viewId: view.viewId,
    tabId: scene.tabId,
    mapPath: tab?.filePath ?? '',
    held,
  });
}

/** An extension's callback must never throw into Atlas's own presentation flow. */
function callGuarded<E extends keyof PresentationListener>(listener: PresentationListener, event: E, ...args: Parameters<NonNullable<PresentationListener[E]>>): void {
  try {
    (listener[event] as (...values: unknown[]) => void)(...args);
  } catch (error) {
    console.error(`[Atlas API] A presentation listener failed on '${String(event)}':`, error);
  }
}

/**
 * One watcher per connected extension, so its registrations die with its connection: follows the
 * derived presented scene and reports the transitions (`presented`, `held`, `cleared`) to `listener`.
 * The presented store, the workspace layout and every open map view's stores are watched while
 * this watcher lives.
 */
class PresentedSceneWatcher {
  private current: PresentedSceneInfo | null = null;
  private readonly storeSubscriptions: Array<() => void> = [];
  private readonly unsubscribes: Array<() => void> = [];

  constructor(
    private readonly app: App,
    private readonly tracker: ViewTracker,
    private readonly listener: PresentationListener,
  ) {
    this.reevaluate();
    this.watchStores();
    this.unsubscribes.push(presentedSceneOf(app).onChange(() => this.reevaluate()));
    const layoutRef = app.workspace.on('layout-change', () => { this.watchStores(); this.reevaluate(); });
    this.unsubscribes.push((): void => { this.app.workspace.offref(layoutRef); });
  }

  stop(): void {
    for (const unsubscribe of [...this.unsubscribes, ...this.storeSubscriptions]) unsubscribe();
    this.unsubscribes.length = 0;
    this.storeSubscriptions.length = 0;
  }

  /** Follows every open map view's tab and scene stores; a tab switch or load flips `held` (or clears). */
  private watchStores(): void {
    for (const unsubscribe of this.storeSubscriptions) unsubscribe();
    this.storeSubscriptions.length = 0;
    for (const view of this.tracker.views()) {
      this.storeSubscriptions.push(
        view.tabMetaStore.subscribe(() => this.reevaluate()),
        view.atlasStore.subscribe(() => this.reevaluate()),
      );
    }
  }

  private reevaluate(): void {
    const next = derivedScene(this.app, this.tracker);
    const previous = this.current;
    this.current = next;
    if (previous === null && next !== null) {
      // A presentation whose map is not on screen yet starts held; shown ones start presented.
      if (next.held) callGuarded(this.listener, 'held', next);
      else callGuarded(this.listener, 'presented', next, false);
      return;
    }
    if (previous !== null && next === null) {
      callGuarded(this.listener, 'cleared', previous);
      return;
    }
    if (previous === null || next === null) return;
    if (previous.presentationId !== next.presentationId) {
      // A new presentation replaces the old one; listeners compare `presentationId`.
      callGuarded(this.listener, 'presented', next, false);
      return;
    }
    if (!previous.held && next.held) callGuarded(this.listener, 'held', next);
    if (previous.held && !next.held) callGuarded(this.listener, 'presented', next, true);
  }
}

export function presentationApi(app: App, tracker: ViewTracker, disposers: DisposerSet, owner: string): PresentationApi {
  /** Atlas's entry for each target object added, so adding the same object again changes nothing. */
  const kept = new WeakMap<object, PresentationTargetEntry>();
  const watchers = new Set<PresentedSceneWatcher>();
  return Object.freeze({
    current: (): PresentedSceneInfo | null => derivedScene(app, tracker),
    present: async (viewId: ViewId, tabId?: string): Promise<boolean> => {
      const tracked = tracker.view(viewId);
      const target = tabId ?? tracked?.tabMetaStore.getState().activeTabId ?? null;
      // A remote view shows a scene fed from outside, never one of this vault's maps.
      if (!tracked || !target || isRemoteView(tracked)) return false;
      // The real view from the workspace: only it can switch tabs (`presentTab` needs an AtlasView).
      const view = realViewOf(app, viewId);
      if (!view) return false;
      try {
        await presentTab(app, view, target);
      } catch (error) {
        console.error('[Atlas API] Presenting a scene failed:', error);
        return false;
      }
      const scene = derivedScene(app, tracker);
      // A held scene is not on screen: its map did not load, or the GM moved on meanwhile.
      return scene !== null && scene.viewId === viewId && scene.tabId === target && !scene.held;
    },
    stop: (): void => stopPresenting(app),
    subscribe: (listener: PresentationListener): Disposer => {
      if (typeof listener !== 'object' || listener === null) {
        console.error('[Atlas API] presentation.subscribe: the listener must be an object of callbacks; nothing was registered.');
        return () => undefined;
      }
      const watcher = new PresentedSceneWatcher(app, tracker, listener);
      watchers.add(watcher);
      return disposers.add(() => {
        watcher.stop();
        watchers.delete(watcher);
      });
    },
    addTarget: (target: PresentationTarget): Disposer => {
      const known = target && typeof target === 'object' ? kept.get(target) : undefined;
      if (known) return disposers.add(addPresentationTarget(known, owner));
      const { id, label, isActive } = (target ?? {}) as Partial<PresentationTarget>;
      if (typeof id !== 'string' || id === '' || typeof label !== 'string' || typeof isActive !== 'function') {
        throw new Error('[Atlas API] presentation.addTarget: the target must be { id: non-empty string, label: string, isActive(): boolean }.');
      }
      if (presentationTargetList().some((entry) => entry.owner === owner && entry.item.id === id)) {
        throw new Error(`[Atlas API] presentation.addTarget: "${id}" is already added by this extension.`);
      }
      const entry: PresentationTargetEntry = Object.freeze({ id, label, isActive: (): boolean => isActive.call(target) });
      kept.set(target, entry);
      return disposers.add(addPresentationTarget(entry, owner));
    },
  });
}
