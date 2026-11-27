import { isRecord } from '../utils/guards';

export type HudEdge = 'left' | 'right' | 'top' | 'bottom';
export type HudPanelMode = 'default' | 'floating' | 'docked' | 'sidebar';

export const HUD_PANEL_IDS = [
  'initiative-tracker',
  'player-initiative',
  'dice-log',
  'table-log',
  'online-log-tab',
  'main-toolbar',
  'hotkey-help',
  'scene-tabs',
  'player-window-bar',
  'widget-bar',
  'zoom-cluster',
  'level-switcher',
  'view-actions',
  'online-play-slot',
  'undo-redo',
  'glass-chip',
] as const;

export type HudPanelId = (typeof HUD_PANEL_IDS)[number] | (string & {});

export interface HudPanelLayout {
  readonly mode: HudPanelMode;
  readonly edge?: HudEdge;
  readonly x?: number;
  readonly y?: number;
  readonly width?: number;
  readonly height?: number;
  readonly collapsed?: boolean;
}

export type StoredHudLayouts = Record<string, HudPanelLayout>;

export interface HudRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface HudSize {
  readonly width: number;
  readonly height: number;
}

const VALID_MODES = new Set<string>(['default', 'floating', 'docked', 'sidebar']);
const VALID_EDGES = new Set<string>(['left', 'right', 'top', 'bottom']);
const MAX_STORED_PANELS = 32;
const MAX_COORD = 16384;

function readFinite(value: unknown, min: number, max: number): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return Math.max(min, Math.min(max, Math.round(value)));
}

/** 防御性读取单个面板布局，非法字段会被安全忽略。 */
export function readHudPanelLayout(value: unknown): HudPanelLayout | undefined {
  if (!isRecord(value)) return undefined;
  if (typeof value.mode !== 'string' || !VALID_MODES.has(value.mode)) return undefined;
  const mode = value.mode as HudPanelMode;
  if (mode === 'default') return undefined;

  const edge = typeof value.edge === 'string' && VALID_EDGES.has(value.edge)
    ? (value.edge as HudEdge)
    : undefined;
  const x = readFinite(value.x, -MAX_COORD, MAX_COORD);
  const y = readFinite(value.y, -MAX_COORD, MAX_COORD);
  const width = readFinite(value.width, 40, MAX_COORD);
  const height = readFinite(value.height, 28, MAX_COORD);
  const collapsed = typeof value.collapsed === 'boolean' ? value.collapsed : undefined;

  return {
    mode,
    ...(edge !== undefined && { edge }),
    ...(x !== undefined && { x }),
    ...(y !== undefined && { y }),
    ...(width !== undefined && { width }),
    ...(height !== undefined && { height }),
    ...(collapsed !== undefined && { collapsed }),
  };
}

/** 读取持久化的全部 HUD 面板布局，仅保留有效条目。 */
export function readHudLayouts(stored: unknown): StoredHudLayouts {
  if (!isRecord(stored)) return {};
  const result: StoredHudLayouts = {};
  let count = 0;
  for (const [id, raw] of Object.entries(stored)) {
    if (count >= MAX_STORED_PANELS) break;
    if (!id || id.length > 64) continue;
    const parsed = readHudPanelLayout(raw);
    if (parsed) {
      result[id] = parsed;
      count += 1;
    }
  }
  return result;
}

/** 将矩形位置与尺寸限制在视口可用区域内。 */
export function clampRectToViewport(
  rect: HudRect,
  viewport: HudSize,
  margin = 8,
): HudRect {
  const maxW = Math.max(40, viewport.width - margin * 2);
  const maxH = Math.max(28, viewport.height - margin * 2);
  const width = Math.min(rect.width, maxW);
  const height = Math.min(rect.height, maxH);
  const maxX = Math.max(margin, viewport.width - width - margin);
  const maxY = Math.max(margin, viewport.height - height - margin);
  return {
    x: Math.max(margin, Math.min(maxX, rect.x)),
    y: Math.max(margin, Math.min(maxY, rect.y)),
    width,
    height,
  };
}

/** 检测拖拽矩形是否靠近四边吸附阈值，返回最近的边缘或 null。 */
export function detectSnapEdge(
  rect: HudRect,
  viewport: HudSize,
  threshold = 28,
): HudEdge | null {
  const distances: Array<{ edge: HudEdge; dist: number }> = [
    { edge: 'left', dist: rect.x },
    { edge: 'right', dist: viewport.width - (rect.x + rect.width) },
    { edge: 'top', dist: rect.y },
    { edge: 'bottom', dist: viewport.height - (rect.y + rect.height) },
  ];
  let best: { edge: HudEdge; dist: number } | null = null;
  for (const candidate of distances) {
    if (candidate.dist <= threshold && (best === null || candidate.dist < best.dist)) {
      best = candidate;
    }
  }
  return best?.edge ?? null;
}

/** 根据停靠边缘与当前位置计算贴边矩形（保持未贴边轴的拖拽坐标）。 */
export function dockedRectForEdge(
  edge: HudEdge,
  current: HudRect,
  viewport: HudSize,
  margin = 8,
): HudRect {
  const clamped = clampRectToViewport(current, viewport, margin);
  if (edge === 'left') return { ...clamped, x: margin };
  if (edge === 'right') return { ...clamped, x: Math.max(margin, viewport.width - clamped.width - margin) };
  if (edge === 'top') return { ...clamped, y: margin };
  return { ...clamped, y: Math.max(margin, viewport.height - clamped.height - margin) };
}

/** 计算侧边栏样式下的展开矩形（左右侧边栏撑满可用高度，上下停靠撑满可用宽度）。 */
export function sidebarRectForEdge(
  edge: HudEdge,
  size: HudSize,
  viewport: HudSize,
  margin = 8,
): HudRect {
  const maxW = Math.max(40, viewport.width - margin * 2);
  const maxH = Math.max(28, viewport.height - margin * 2);
  const width = Math.min(size.width, maxW);
  const height = Math.min(size.height, maxH);
  if (edge === 'left') return { x: margin, y: margin, width, height: maxH };
  if (edge === 'right') return { x: Math.max(margin, viewport.width - width - margin), y: margin, width, height: maxH };
  if (edge === 'top') return { x: margin, y: margin, width: maxW, height };
  return { x: margin, y: Math.max(margin, viewport.height - height - margin), width: maxW, height };
}
