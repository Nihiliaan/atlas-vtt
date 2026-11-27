import type { DisposerSet } from './disposers';
import type { ApiEvents } from './events';
import type { ApiServices } from './services';
import { lightingApi } from './lighting';
import { measuresApi } from './measures';
import { uiApi } from './ui';
import { presentationApi } from './presentation';
import { remoteViewsApi } from './remoteViews';
import { rulesApi } from './rules';
import { settingsApi } from './settings';
import { storageApi } from './storage';
import { tableLogApi } from './tableLog';
import { tokensApi } from './tokens';
import { viewsApi } from './views';
import type { AtlasEvents, AtlasExtension } from './types/api';
import type { AtlasCapability, Disposer } from './types/common';

export interface ExtensionScope {
  readonly id: string;
  readonly disposers: DisposerSet;
  readonly events: ApiEvents;
  /** What `has()` answers true for; an optional namespace is set only when its capability is here. */
  readonly capabilities: ReadonlySet<AtlasCapability>;
}

/** One connected extension's view of the API: one line per namespace, each registration owned by `scope`. */
export function buildExtension(scope: ExtensionScope, services: ApiServices): AtlasExtension {
  function on<E extends keyof AtlasEvents>(event: E, listener: AtlasEvents[E]): Disposer {
    return scope.disposers.add(scope.events.on(event, listener));
  }
  return Object.freeze({ id: scope.id, on, views: viewsApi(services.views, scope.disposers), rules: rulesApi(services.app),
    settings: settingsApi(services.settings), storage: storageApi(services.app, scope.id),
    presentation: presentationApi(services.app, services.views, scope.disposers, scope.id),
    lighting: lightingApi(services.views, scope.disposers), tokens: tokensApi(services.views),
    measures: measuresApi(services.views, scope.disposers),
    tableLog: tableLogApi(services.app, scope, services.views),
    ui: uiApi(scope, services.views),
    ...(scope.capabilities.has('remote-view') ? { remoteViews: remoteViewsApi(services.app, scope, services.views) } : {}) });
}
