import React from 'react';
import { t } from '../../../i18n';
import { GM_AUDIENCE_ID } from '../../../measure/measureTypes';
import type { PermissionAudienceMember, PermissionTier } from '../../../permissions/entityPermissions';
import { SegmentedControl, type SegmentedOption } from '../../../packages/components/primitives/SegmentedControl';

interface PermissionGrantRowProps {
  readonly member: PermissionAudienceMember;
  readonly value: PermissionTier | '';
  readonly onChange: (next: PermissionTier) => void;
  readonly className?: string;
}

const gmOptions = (): readonly SegmentedOption<PermissionTier>[] => [
  { value: 'hidden', label: t('measure.tier.hidden') },
  { value: 'owner', label: t('measure.tier.owner') },
];

const playerOptions = (): readonly SegmentedOption<PermissionTier>[] => [
  { value: 'hidden', label: t('measure.tier.hidden') },
  { value: 'visible', label: t('measure.tier.visible') },
  { value: 'write', label: t('measure.tier.write') },
  { value: 'owner', label: t('measure.tier.owner') },
];

/** Compact single-line permission row (member name + 2- or 4-tier SegmentedControl), shared by Measures and Annotations. */
export function PermissionGrantRow({ member, value, onChange, className }: PermissionGrantRowProps): React.ReactElement {
  const options = member.id === GM_AUDIENCE_ID ? gmOptions() : playerOptions();
  return (
    <div
      className={`atlas-measure-grants__row${className ? ` ${className}` : ''}`}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <span className="atlas-measure-grants__name">{member.name}</span>
      <SegmentedControl
        value={value as PermissionTier}
        options={options}
        onChange={onChange}
        ariaLabel={member.name}
        roving
        followFocus
        className="atlas-segmented--fit"
      />
    </div>
  );
}
