import { GM_AUDIENCE_ID, type MeasureGrant } from '../measure/measureTypes';
import type { DrawingStroke, TextElement } from '../types';
import type { Annotation } from './annotationTypes';

const mine = new Set<string>();
const ignored = new Map<string, string>();
let localPlayerId: string | null = null;
const networkDrawings = new WeakMap<object, Record<string, DrawingStroke>>();
const networkTexts = new WeakMap<object, Record<string, TextElement>>();

/** Sets the local player's session id on remote views so `by` and `grants` resolve their tier. */
export function setAnnotationPlayerId(playerId: string | null): void {
  localPlayerId = playerId;
}

export function getAnnotationPlayerId(): string | null {
  return localPlayerId;
}

/** Marks an annotation created locally on a remote view as `mine`. */
export function markMineAnnotation(id: string): void {
  mine.add(id);
}

export function isMineAnnotation(id: string): boolean {
  return mine.has(id);
}

/** Whether `id` was locally ignored by this player until its next update. */
export function isIgnoredAnnotation(id: string): boolean {
  return ignored.has(id);
}

/** Locally hides a read-only annotation until its next update arrives. */
export function ignoreAnnotation(id: string, record: unknown): void {
  ignored.set(id, JSON.stringify(record));
}

/** If `id` was ignored and `record` differs from the ignored snapshot, restores it and clears ignore. */
export function syncIgnoredAnnotation(id: string, record: unknown): void {
  const prev = ignored.get(id);
  if (prev === undefined) return;
  if (JSON.stringify(record) !== prev) ignored.delete(id);
}

/** Clears local ignore when an update arrives for `id`. */
export function annotationCameBack(id: string): void {
  ignored.delete(id);
}

/** Records the latest drawings/texts written by Scene Sync for a store so AnnotationSync does not echo them. */
export function ackNetworkAnnotations(
  storeKey: object,
  drawings: Record<string, DrawingStroke>,
  texts: Record<string, TextElement>,
): void {
  networkDrawings.set(storeKey, drawings);
  networkTexts.set(storeKey, texts);
}

export function lastNetworkAnnotations(storeKey: object): { drawings?: Record<string, DrawingStroke> | undefined; texts?: Record<string, TextElement> | undefined } {
  return { drawings: networkDrawings.get(storeKey), texts: networkTexts.get(storeKey) };
}

export type AnnotationPermissionRef = {
  readonly id: string;
  readonly by: string | null;
  readonly grants?: Readonly<Record<string, MeasureGrant>> | undefined;
};

/** Effective permission tier for an annotation in the current view. */
export function annotationTier(
  annotation: AnnotationPermissionRef,
  isPlayerView: boolean | undefined,
): MeasureGrant {
  if (!isPlayerView) return 'owner';
  const grants = annotation.grants;
  if (localPlayerId !== null && grants?.[localPlayerId] !== undefined) {
    return grants[localPlayerId]!;
  }
  if (mine.has(annotation.id) || (localPlayerId !== null && annotation.by === localPlayerId)) {
    return 'owner';
  }
  return 'visible';
}

export function mayEditAnnotation(
  annotation: AnnotationPermissionRef,
  isPlayerView: boolean | undefined,
): boolean {
  const tier = annotationTier(annotation, isPlayerView);
  return tier === 'owner' || tier === 'write';
}

export function isOwnerAnnotation(
  annotation: AnnotationPermissionRef,
  isPlayerView: boolean | undefined,
): boolean {
  return annotationTier(annotation, isPlayerView) === 'owner';
}

export function isPrivateToLocalAnnotation(
  annotation: AnnotationPermissionRef,
  isPlayerView: boolean | undefined,
): boolean {
  return !!isPlayerView
    && isOwnerAnnotation(annotation, isPlayerView)
    && annotation.grants?.[GM_AUDIENCE_ID] === 'hidden';
}
