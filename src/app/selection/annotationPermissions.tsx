import React from 'react';
import { isOwnerAnnotation, mayEditAnnotation } from '../annotations/mirrorAnnotations';
import type { Annotation } from '../annotations/annotationTypes';
import { t } from '../i18n';
import {
  computeGrantChange,
  computeNonOwnerVisibilityChange,
  nonOwnerVisibilityChecked,
  sharedGrantTier,
  type PermissionAudienceMember,
  type PermissionPatch,
  type PermissionTier,
} from '../permissions/entityPermissions';
import { PermissionGrantRow } from '../react/components/permissions/PermissionGrantsRows';
import { MENU_SEPARATOR, type ContextMenuEntry } from '../react/components/context-menu/AtlasContextMenu';
import type { AnnotationActionStore } from './annotationActionList';

export type { PermissionAudienceMember };

export interface AnnotationPermissionContext {
  readonly isPlayerView?: boolean | undefined;
  readonly audience?: readonly PermissionAudienceMember[] | undefined;
  readonly subscribe?: ((onChange: () => void) => () => void) | undefined;
  readonly readSelected?: (() => readonly Annotation[]) | undefined;
  updateEach(id: string, changes: PermissionPatch): void;
  ignoreSelected(annotations: readonly Annotation[]): void;
}

export function allAnnotationsOwner(annotations: readonly Annotation[], isPlayerView: boolean | undefined): boolean {
  if (!isPlayerView) return true;
  return annotations.length > 0 && annotations.every((a) => isOwnerAnnotation(a, true));
}

export function allAnnotationsReadOnly(annotations: readonly Annotation[], isPlayerView: boolean | undefined): boolean {
  if (!isPlayerView) return false;
  return annotations.length > 0 && annotations.every((a) => !mayEditAnnotation(a, true));
}

export function buildAnnotationPermissionMenu(
  initialSelected: readonly Annotation[],
  _store: AnnotationActionStore,
  ctx: AnnotationPermissionContext,
): ContextMenuEntry[] {
  const isPlayer = ctx.isPlayerView === true;
  const selected = ctx.readSelected ? ctx.readSelected() : initialSelected;
  const audience = ctx.audience ?? [];
  const entries: ContextMenuEntry[] = [];

  const playersChecked = nonOwnerVisibilityChecked(selected, audience, isPlayer);
  entries.push({
    type: 'item',
    label: t('draw.menu.nonOwnerVisible'),
    icon: playersChecked ? 'eye' : 'eye-off',
    checked: playersChecked,
    keepOpen: true,
    onClick: () => {
      const currentList = ctx.readSelected ? ctx.readSelected() : selected;
      for (const annotation of currentList) {
        ctx.updateEach(annotation.id, computeNonOwnerVisibilityChange(annotation, !playersChecked, audience, isPlayer));
      }
    },
  });
  if (audience.length > 0) entries.push(MENU_SEPARATOR);

  const applyTier = (memberId: string, next: PermissionTier): void => {
    const currentList = ctx.readSelected ? ctx.readSelected() : selected;
    for (const annotation of currentList) {
      ctx.updateEach(annotation.id, computeGrantChange(annotation, memberId, next, audience, isPlayer));
    }
  };

  for (const member of audience) {
    const value = sharedGrantTier(selected, member.id, isPlayer);
    entries.push({
      type: 'custom',
      render: () => (
        <PermissionGrantRow
          member={member}
          value={value}
          onChange={(next) => applyTier(member.id, next)}
          className="atlas-ctx-grants-row"
        />
      ),
    });
  }
  return entries;
}
