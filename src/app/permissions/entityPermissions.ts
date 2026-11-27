import { GM_AUDIENCE_ID, type MeasureGrant } from '../measure/measureTypes';

export type PermissionTier = MeasureGrant;

export interface PermissionAudienceMember {
  readonly id: string;
  readonly name: string;
}

export interface PermissionSubject {
  readonly id: string;
  readonly by?: string | null | undefined;
  readonly hidden?: boolean | undefined;
  readonly grants?: Readonly<Record<string, PermissionTier>> | undefined;
}

export interface PermissionPatch {
  readonly grants?: Record<string, PermissionTier>;
  readonly hidden?: true | undefined;
}

/** Canonical effective permission tier of `memberId` on `subject` as seen in the current view. */
export function effectiveGrantTier(
  subject: PermissionSubject,
  memberId: string,
  isPlayerView: boolean,
): PermissionTier {
  const grants = subject.grants ?? {};
  if (memberId === GM_AUDIENCE_ID) return grants[memberId] === 'hidden' ? 'hidden' : 'owner';
  if (grants[memberId] === 'owner' || (subject.by === memberId && grants[memberId] === undefined)) return 'owner';
  if (!isPlayerView && subject.hidden) return 'hidden';
  if (isPlayerView && grants[GM_AUDIENCE_ID] === 'hidden') return 'hidden';
  if (grants[memberId] !== undefined) return grants[memberId]!;
  return 'visible';
}

/** Shared tier across `subjects` for `memberId`, or `''` when subjects disagree (batch mixed state). */
export function sharedGrantTier(
  subjects: readonly PermissionSubject[],
  memberId: string,
  isPlayerView: boolean,
): PermissionTier | '' {
  if (subjects.length === 0) return '';
  const first = effectiveGrantTier(subjects[0]!, memberId, isPlayerView);
  for (let i = 1; i < subjects.length; i++) {
    if (effectiveGrantTier(subjects[i]!, memberId, isPlayerView) !== first) return '';
  }
  return first;
}

/** Whether the "Visible to non-owners" toggle is checked across `subjects`. */
export function nonOwnerVisibilityChecked(
  subjects: readonly PermissionSubject[],
  audience: readonly PermissionAudienceMember[],
  isPlayerView: boolean,
): boolean {
  const hasNonOwner = subjects.some((s) => audience.some((m) => effectiveGrantTier(s, m.id, isPlayerView) !== 'owner'));
  const anyNonOwnerVisible = subjects.some((s) => (
    audience.length > 0
      ? audience.some((m) => {
          const tier = effectiveGrantTier(s, m.id, isPlayerView);
          return tier !== 'owner' && tier !== 'hidden';
        })
      : !s.hidden
  ));
  if (isPlayerView) {
    return hasNonOwner ? anyNonOwnerVisible : subjects.some((s) => effectiveGrantTier(s, GM_AUDIENCE_ID, true) !== 'hidden');
  }
  return hasNonOwner || audience.length === 0 ? anyNonOwnerVisible : subjects.some((s) => !s.hidden);
}

/** Computes the store patch for changing one `memberId`'s tier on `subject`. */
export function computeGrantChange(
  subject: PermissionSubject,
  memberId: string,
  next: PermissionTier,
  audience: readonly PermissionAudienceMember[],
  isPlayerView: boolean,
): PermissionPatch {
  const table: Record<string, PermissionTier> = { ...(subject.grants ?? {}) };
  if (memberId === GM_AUDIENCE_ID) {
    if (next === 'hidden') {
      table[GM_AUDIENCE_ID] = 'hidden';
      for (const member of audience) {
        if (member.id !== GM_AUDIENCE_ID) table[member.id] = 'hidden';
      }
    } else {
      delete table[GM_AUDIENCE_ID];
    }
    return { grants: table };
  }
  const defaultTier: PermissionTier = subject.by === memberId ? 'owner' : 'visible';
  if (next === defaultTier) delete table[memberId];
  else table[memberId] = next;
  if (isPlayerView && next !== 'hidden' && table[GM_AUDIENCE_ID] === 'hidden') {
    delete table[GM_AUDIENCE_ID];
  }
  return {
    grants: table,
    ...(!isPlayerView && subject.hidden && next !== 'hidden' ? { hidden: undefined } : {}),
  };
}

/** Computes the store patch for toggling "Visible to non-owners" on `subject`. */
export function computeNonOwnerVisibilityChange(
  subject: PermissionSubject,
  turnVisible: boolean,
  audience: readonly PermissionAudienceMember[],
  isPlayerView: boolean,
): PermissionPatch {
  const table: Record<string, PermissionTier> = { ...(subject.grants ?? {}) };
  if (isPlayerView) {
    if (!turnVisible) {
      table[GM_AUDIENCE_ID] = 'hidden';
      for (const member of audience) {
        if (member.id === GM_AUDIENCE_ID) continue;
        if (effectiveGrantTier(subject, member.id, true) !== 'owner') table[member.id] = 'hidden';
      }
    } else {
      delete table[GM_AUDIENCE_ID];
      for (const member of audience) {
        if (member.id !== GM_AUDIENCE_ID && table[member.id] === 'hidden') delete table[member.id];
      }
    }
    return { grants: table };
  }
  for (const member of audience) {
    if (effectiveGrantTier(subject, member.id, false) === 'owner') continue;
    if (!turnVisible) table[member.id] = 'hidden';
    else if (table[member.id] === 'hidden') delete table[member.id];
  }
  return {
    grants: table,
    hidden: turnVisible ? undefined : true,
  };
}
