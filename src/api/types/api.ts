import type { Plugin } from 'obsidian';
import type { AtlasApi as PublicAtlasApi } from '../../app/api/apiTypes';
import type { AtlasCapability, Disposer, ViewId } from './common';
import type { LightingApi } from './lighting';
import type { MeasuresApi } from './measures';
import type { PresentationApi } from './presentation';
import type { UiApi } from './ui';
import type { RemoteViewsApi } from './remoteViews';
import type { RulesApi } from './rules';
import type { TableLogApi } from './tableLog';
import type { TokensApi } from './tokens';
import type { AtlasSettingKey, SettingsApi, StorageApi } from './settings';
import type { ViewInfo, ViewsApi } from './views';

/** What `connect` needs of the calling plugin: its id, and where to register its own teardown. */
export type ConnectingPlugin = Pick<Plugin, 'manifest' | 'register'>;

/** `app.plugins.plugins['atlas-vtt'].api`, set once Atlas's storage and asset index are ready. */
export interface AtlasApi extends PublicAtlasApi {
  /** Semver of this API, e.g. "1.0.0"; independent of Atlas's own version. */
  readonly version: string;
  has(capability: AtlasCapability): boolean;
  /** Scopes everything to `plugin.manifest.id`; registrations are disposed when either plugin unloads. */
  connect(plugin: ConnectingPlugin): AtlasExtension;
}

export interface AtlasEvents {
  /** Atlas is unloading; everything is disposed after this. */
  unload: () => void;
  /** A view's store holds a map, loaded and drawn; fires once per map load. */
  'map-loaded': (view: ViewInfo) => void;
  /** The view closed; its id is never reused. */
  'map-closed': (viewId: ViewId) => void;
  /** A collection's rules changed (its id), or the asset index finished loading (null: any may have). Read `rules.forMap` again. */
  'rules-changed': (collectionId: string | null) => void;
  /** A setting's value changed; read it again with `settings.get`. */
  'settings-changed': (key: AtlasSettingKey) => void;
}

export interface AtlasExtension {
  /** The calling plugin's manifest id. */
  readonly id: string;
  on<E extends keyof AtlasEvents>(event: E, listener: AtlasEvents[E]): Disposer;
  readonly views: ViewsApi;
  readonly rules: RulesApi;
  readonly settings: SettingsApi;
  readonly storage: StorageApi;
  readonly presentation: PresentationApi;
  readonly lighting: LightingApi;
  readonly tokens: TokensApi;
  /** This Atlas's superset, beyond the vendor's capabilities (`api.has('measures')`): others' measurements and drag rulers on a view's map, and a view's own ones handed on. */
  readonly measures: MeasuresApi;
  /** Set only while this Atlas has the `remote-view` capability (`api.has('remote-view')`). */
  readonly remoteViews?: RemoteViewsApi;
  readonly tableLog: TableLogApi;
  readonly ui: UiApi;
}
