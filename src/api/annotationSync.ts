import {
  isIgnoredAnnotation,
  lastNetworkAnnotations,
  markMineAnnotation,
  mayEditAnnotation,
  setAnnotationPlayerId,
  getAnnotationPlayerId,
} from '../app/annotations/mirrorAnnotations';
import { GM_AUDIENCE_ID, type MeasureGrant } from '../app/measure/measureTypes';
import type { DrawingStroke, TextElement } from '../app/types';
import type { LocalToolEvent, WireDrawing } from './types/measures';

const flatPoints = (points: readonly { x: number; y: number }[]): number[] => points.flatMap(({ x, y }) => [x, y]);

function wireDrawingOf(stroke: DrawingStroke): WireDrawing & { readonly id?: string; readonly grants?: Readonly<Record<string, MeasureGrant>> } {
  return {
    id: stroke.id,
    type: stroke.type,
    pts: flatPoints(stroke.points),
    color: stroke.color,
    width: stroke.width,
    opacity: stroke.opacity,
    ...(stroke.anchors !== undefined && { anchors: flatPoints(stroke.anchors) }),
    ...(stroke.holes !== undefined && { holes: stroke.holes.map(flatPoints) }),
    ...(stroke.fill !== undefined && { fill: stroke.fill }),
    ...(stroke.dash !== undefined && { dash: stroke.dash }),
    ...(stroke.ends !== undefined && { ends: stroke.ends }),
    ...(stroke.icon !== undefined && { icon: stroke.icon }),
    ...(stroke.grants !== undefined && { grants: stroke.grants }),
  };
}

function diffRecord(prev: Record<string, unknown>, curr: Record<string, unknown>): Record<string, unknown> | null {
  const changes: Record<string, unknown> = {};
  let any = false;
  const keys = new Set([...Object.keys(prev), ...Object.keys(curr)]);
  for (const key of keys) {
    if (key === 'id' || key === 'kind' || key === 'timestamp' || key === 'by' || key === 'level') continue;
    const a = prev[key];
    const b = curr[key];
    if (a === b) continue;
    if (a !== undefined && b !== undefined && JSON.stringify(a) === JSON.stringify(b)) continue;
    changes[key] = b === undefined ? null : b;
    any = true;
  }
  return any ? changes : null;
}

/** Tracks local player edits to `objects.drawings` and `objects.texts` on a remote view, emitting `draw` events without echoing Scene Sync writes. */
export class AnnotationSync {
  private seq = 0;
  private knownDrawings: Record<string, DrawingStroke> = {};
  private knownTexts: Record<string, TextElement> = {};

  constructor(initialDrawings: Record<string, DrawingStroke>, initialTexts: Record<string, TextElement>) {
    this.knownDrawings = initialDrawings;
    this.knownTexts = initialTexts;
  }

  step(
    storeKey: object,
    drawings: Record<string, DrawingStroke>,
    texts: Record<string, TextElement>,
    tell: (ev: LocalToolEvent) => void,
  ): void {
    const net = lastNetworkAnnotations(storeKey);
    if (drawings === net.drawings && texts === net.texts) {
      this.knownDrawings = drawings;
      this.knownTexts = texts;
      return;
    }
    this.diffKind(this.knownDrawings, drawings, 'drawing', tell);
    this.diffKind(this.knownTexts, texts, 'text', tell);
    this.knownDrawings = drawings;
    this.knownTexts = texts;
  }

  private diffKind(
    prevMap: Record<string, DrawingStroke | TextElement>,
    currMap: Record<string, DrawingStroke | TextElement>,
    kind: 'drawing' | 'text',
    tell: (ev: LocalToolEvent) => void,
  ): void {
    for (const [id, curr] of Object.entries(currMap)) {
      const prev = prevMap[id];
      const isPrivate = curr.hidden === true || curr.grants?.[GM_AUDIENCE_ID] === 'hidden';
      if (prev === undefined) {
        markMineAnnotation(id);
        if (!isPrivate) this.emitKeep(curr, kind, tell);
        continue;
      }
      if (prev === curr) continue;
      if (!mayEditAnnotation({ id, by: curr.by ?? null, grants: curr.grants }, true)) continue;
      const wasPrivate = prev.hidden === true || prev.grants?.[GM_AUDIENCE_ID] === 'hidden';
      if (!wasPrivate && isPrivate) {
        tell({ tool: 'draw', action: 'remove', series: ++this.seq, ids: [id] });
      } else if (wasPrivate && !isPrivate) {
        this.emitKeep(curr, kind, tell);
      } else if (!isPrivate) {
        const changes = diffRecord(prev as unknown as Record<string, unknown>, curr as unknown as Record<string, unknown>);
        if (changes !== null) tell({ tool: 'draw', action: 'update', series: ++this.seq, ids: [id], changes });
      }
    }
    const removed: string[] = [];
    for (const [id, prev] of Object.entries(prevMap)) {
      if (currMap[id] !== undefined || isIgnoredAnnotation(id)) continue;
      if (prev.grants?.[GM_AUDIENCE_ID] === 'hidden') continue;
      if (!mayEditAnnotation({ id, by: prev.by ?? null, grants: prev.grants }, true)) continue;
      removed.push(id);
    }
    if (removed.length > 0) tell({ tool: 'draw', action: 'remove', series: ++this.seq, ids: removed });
  }

  private emitKeep(entry: DrawingStroke | TextElement, kind: 'drawing' | 'text', tell: (ev: LocalToolEvent) => void): void {
    if (kind === 'drawing') {
      tell({ tool: 'draw', action: 'keep', series: ++this.seq, drawing: wireDrawingOf(entry as DrawingStroke) });
    } else {
      tell({ tool: 'draw', action: 'keep-text', series: ++this.seq, text: { ...(entry as unknown as Record<string, unknown>) } });
    }
  }
}

/** Checks on the GM's authoritative store whether `playerId` has write/owner permission on `entry`. */
export function gmAllowsPlayerAnnotationEdit(
  entry: { id: string; by?: string; grants?: Readonly<Record<string, MeasureGrant>> } | undefined,
  playerId: string,
): boolean {
  if (!entry) return false;
  const prev = getAnnotationPlayerId();
  setAnnotationPlayerId(playerId);
  try {
    return mayEditAnnotation({ id: entry.id, by: entry.by ?? null, grants: entry.grants }, true);
  } finally {
    setAnnotationPlayerId(prev);
  }
}

/** Converts `null` wire markers back to `undefined` so store updates delete cleared fields. */
export function restoreClearedFields(changes: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(changes)) out[k] = v === null ? undefined : v;
  return out;
}
