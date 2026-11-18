import type { ViewCamera } from '../../app/services/presentedCamera';
import type { Disposer, ViewId } from './common';
import type {
  BackgroundState, DrawingStroke, FogOperation, GridState, InitiativeState, LightSource, LightZone,
  SceneLighting, TextElement, TokenEntity, WallSegment, WidgetSettings, WidgetValues,
} from './records';

export type { ViewCamera };

export interface ViewInfo {
  viewId: ViewId;
  kind: 'map' | 'remote';
  activeTabId: string | null;
  tabs: ReadonlyArray<{ tabId: string; mapPath: string; name: string }>;
  mapPath: string | null;
  /** The store holds `mapPath`'s scene completely: `mapLoaded && !isMapLoading`. */
  loaded: boolean;
}

/** The scene in a view's store. Records are the store's frozen data, passed by reference: never mutate them. */
export interface SceneSnapshot {
  readonly viewId: ViewId;
  readonly mapPath: string | null;
  readonly loaded: boolean;
  /**
   * The loaded background's size in world pixels; 0 × 0 without one.
   * Read when the snapshot is taken: the background may finish drawing after `loaded`; take a fresh snapshot when you need the size.
   */
  readonly mapSize: { readonly width: number; readonly height: number };
  readonly background: BackgroundState;
  readonly grid: GridState | null;
  readonly objects: {
    readonly tokens: Readonly<Record<string, TokenEntity>>;
    readonly texts: Readonly<Record<string, TextElement>>;
    readonly drawings: Readonly<Record<string, DrawingStroke>>;
    readonly fog: Readonly<Record<string, FogOperation>>;
    /**
     * The lit scene's raw lighting geometry. Beyond the vendor snapshot's shape (a deliberate
     * deviation, recorded in HANDOFF): a session owner ships these to players that render the
     * scene's lighting themselves (Atlas native lighting on their own engine), as Atlas Online
     * ships its `lighting` and `sight` inputs.
     */
    readonly walls: Readonly<Record<string, WallSegment>>;
    readonly lights: Readonly<Record<string, LightSource>>;
    readonly lightZones: Readonly<Record<string, LightZone>>;
  };
  readonly widgets: { readonly settings: WidgetSettings; readonly values: WidgetValues };
  readonly initiative: InitiativeState;
  readonly initiativeTrackerOpen: boolean;
  /**
   * The GM's lighting settings. Beyond the vendor snapshot's note ("never send them to players"),
   * a session owner now may ship them to players that render lighting natively (a deliberate
   * deviation, recorded in HANDOFF); decide by them where the renderer is not Atlas's own.
   */
  readonly lighting: SceneLighting;
  /**
   * The viewed level's saved explored memory (a PNG data URL, coverage in the alpha channel);
   * null while none is saved. A session owner ships it so a player's own engine starts from the
   * GM's memory; the player records further exploration locally and never saves it anywhere.
   */
  readonly exploredPng: string | null;
}

export interface ViewsApi {
  list(): ViewInfo[];
  /** The active Atlas map view; never a remote view. */
  active(): ViewInfo | null;
  snapshot(viewId: ViewId): SceneSnapshot | null;
  /** Called after each store change that replaced one of the snapshot's fields (by reference). */
  subscribe(viewId: ViewId, listener: (snapshot: SceneSnapshot) => void): Disposer;
  camera(viewId: ViewId): ViewCamera | null;
  /** Called after every viewport frame (pixi-viewport `frame-end`), so gestures, moves and resizes alike. */
  watchCamera(viewId: ViewId, listener: (camera: ViewCamera) => void): Disposer;
}
