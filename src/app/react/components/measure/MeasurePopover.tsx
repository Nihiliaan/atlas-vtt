import React, { useId, useMemo, useRef } from 'react';
import { AnimatePresence, motion, useIsPresent } from 'framer-motion';
import { EyeOff, MousePointerClick, Trash2 } from 'lucide-react';
import { formatDistance, rangeBandName } from '../../../grid/measurementFormat';
import { t } from '../../../i18n';
import { handledByAnotherControl } from '../../../keyboard/tooltipEscape';
import { levelObjects } from '../../../levels/levelObjects';
import { rimSpots } from '../../../measure/handleSpots';
import { measureList } from '../../../measure/keptMeasures';
import { lengthInCells } from '../../../measure/measureGrid';
import { MAX_LINE_WIDTH, type KeptMeasure, type MeasureChanges } from '../../../measure/measureTypes';
import {
  computeGrantChange,
  computeNonOwnerVisibilityChange,
  effectiveGrantTier,
  nonOwnerVisibilityChecked,
} from '../../../permissions/entityPermissions';
import { PermissionGrantRow } from '../permissions/PermissionGrantsRows';
import { Stepper } from '../../../packages/components/dungeon-generator/fields';
import { Button } from '../../../packages/components/primitives/button';
import { useAnchoredPopoverVariants } from '../../../packages/components/primitives/dialogMotion';
import { DropdownSwatchGrid } from '../../../packages/components/primitives/DropdownSwatchGrid';
import { LabelTooltip, TooltipProvider } from '../../../packages/components/primitives/tooltip';
import { MEASURE_COLOR_SWATCHES, measureColorOfSwatch, swatchOfMeasureColor } from '../../../packages/components/toolbar/measureToolChoices';
import { useFocusWhileOpen } from '../../../pixi/lighting/LightPopover';
import { useMapPopoverPosition } from '../../../pixi/lighting/useLightPopoverPosition';
import { MEASURE_HANDLE_RADIUS, measureHandlePoint } from '../../../pixi/measure/measureHandle';
import { keptMeasure, mayEditMeasure } from '../../../pixi/measure/measurePopoverGuard';
import { ignoreMeasure, mirrorTier } from '../../../measure/mirrorMeasures';
import { mapMarkerScale } from '../../../pixi/utils/mapMarkerScale';
import { mapMeasurementSettings } from '../../../services/mapMeasurementSettings';
import { rulesLookup } from '../../../services/mapRules';
import { mapTokens } from '../../../tokens/offMap';
import { useAtlasUI } from '../../root/AtlasUIContext';
import { useAtlasStore, useViewStoreHook } from '../../ViewStoreContext';
import { FollowsToken } from './FollowsToken';
import { MeasureLook } from './MeasureLook';
import { SwitchRow } from './SwitchRow';

/**
 * Keys the popover's controls use themselves; they must not reach the map's shortcuts (Tab, Space,
 * arrows). Delete and Backspace are left to the map, which deletes the measurement with them.
 */
const OWN_KEYS = new Set([' ', 'Enter', 'Tab', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End']);

/**
 * The popover of the kept measurement the GM edits (store `measurePopover`), beside its handle on
 * the map. One popover: opening another measurement moves it there.
 */
export function MeasurePopoverHost(): React.ReactElement {
  const measureId = useAtlasStore((state) => state.measurePopover);
  return (
    <TooltipProvider delayDuration={300}>
      <AnimatePresence>{measureId && <MeasurePopover key="measure-popover" measureId={measureId} />}</AnimatePresence>
    </TooltipProvider>
  );
}

/**
 * What it holds, top to bottom: its colour (the map's label already says what it is and measures), an area's look
 * and the light it gives (`MeasureLook`), its switches
 * (an area's also whether walls stop it, a circle's whether it follows the token it lies on, and a
 * line's width) and, last, what is done with it: an area's tokens selected, and the measurement
 * deleted. It stands beside the measurement's badge: on the rim of the token it lies on, else on its origin. Every control writes to the store at once,
 * one undo step each.
 */
function MeasurePopover({ measureId }: { measureId: string }): React.ReactElement | null {
  const store = useViewStoreHook();
  const current = useAtlasStore((state) => keptMeasure(state, measureId));
  // While it leaves, the popover still shows the measurement it had, also when that was deleted.
  const shown = useRef(current);
  if (current) shown.current = current;
  const measure = shown.current;
  const ref = useRef<HTMLElement>(null);
  const present = useIsPresent();
  const variants = useAnchoredPopoverVariants();
  useMapPopoverPosition(ref, measureId, (state, id, zoom) => {
    const target = keptMeasure(state, id);
    if (!target) return null;
    // Beside its badge: on the rim of the token it lies on, else on its origin.
    const objects = levelObjects(state);
    const at = (state.grid && rimSpots(measureList(objects.measures), mapTokens(objects), state.grid).get(id)) ?? measureHandlePoint(target);
    return { ...at, bright: 0, dim: 0, marker: MEASURE_HANDLE_RADIUS * mapMarkerScale(zoom) * zoom };
  }, { growsDown: true });
  useFocusWhileOpen(ref, present);

  const selectedMeasureIds = useAtlasStore((s) => s.selectedMeasureIds);
  const batchIds = selectedMeasureIds.length > 1 && selectedMeasureIds.includes(measure?.id ?? '') ? selectedMeasureIds : measure ? [measure.id] : [];
  if (!measure) return null;
  const editableBatchIds = (): string[] => {
    const s = store.getState();
    const ids = batchIds.filter((id) => mayEditMeasure(s, id));
    return ids.length > 0 ? ids : [measure.id];
  };
  const update = (changes: MeasureChanges): void => {
    const ids = editableBatchIds();
    if (ids.length > 1) store.getState().updateMeasures(ids.map((id) => ({ id, changes })));
    else store.getState().updateMeasure(measure.id, changes);
  };
  const remove = (): void => {
    const ids = editableBatchIds();
    if (ids.length > 1) store.getState().deleteMeasures(ids);
    else store.getState().deleteMeasure(measure.id);
  };
  const area = measure.shape !== 'ruler';
  // v4: what this client's player may do with it decides what the popover holds — an editor sees
  // every field; a looker sees only the ignoring, which hides their mirror until it changes.
  const editable = useAtlasStore((s) => mayEditMeasure(s, measure.id));

  if (!editable) {
    const ignore = (): void => {
      // Hidden locally: the mirror is let go without a word to the table, and the measurement's
      // next update brings it back.
      ignoreMeasure(measure.id);
      store.getState().deleteMeasure(measure.id);
      store.getState().closeMeasurePopover();
    };
    return (
      <motion.section
        ref={ref}
        className="atlas-light-popover atlas-measure-popover"
        variants={variants}
        initial="hidden"
        animate="visible"
        exit="exit"
        role="dialog"
        aria-label={t('measure.popover')}
        tabIndex={-1}
        inert={!present}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.stopPropagation();
            if (handledByAnotherControl(event.nativeEvent)) return;
            event.preventDefault();
            store.getState().closeMeasurePopover();
          } else if (OWN_KEYS.has(event.key)) {
            event.stopPropagation();
          }
        }}
      >
        <div className="atlas-light-popover__section atlas-light-popover__actions">
          <Button variant="ghost" size="sm" onClick={ignore}>
            <EyeOff />
            <span>{t('measure.ignore')}</span>
          </Button>
        </div>
      </motion.section>
    );
  }

  return (
    <motion.section
      ref={ref}
      className="atlas-light-popover atlas-measure-popover"
      variants={variants}
      initial="hidden"
      animate="visible"
      exit="exit"
      role="dialog"
      aria-label={t('measure.popover')}
      tabIndex={-1}
      inert={!present}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          // A tooltip that closed on this key is no control that used it.
          if (handledByAnotherControl(event.nativeEvent)) return;
          event.preventDefault();
          store.getState().closeMeasurePopover();
        } else if (OWN_KEYS.has(event.key)) {
          event.stopPropagation();
        }
      }}
    >
      <DropdownSwatchGrid
        label={t('toolbar.colour')}
        labelHidden
        swatches={MEASURE_COLOR_SWATCHES}
        value={swatchOfMeasureColor(measure.color)}
        onChange={(swatch) => update({ color: measureColorOfSwatch(swatch) ?? undefined })}
      />
      {area && <MeasureLook measure={measure} />}
      <div className="atlas-light-popover__section">
        {area && <SwitchRow label={t('measure.stopsAtWalls')} value={measure.walls !== false} onChange={(stops) => update({ walls: stops ? undefined : false })} />}
        <FollowsToken measure={measure} />
        {measure.shape === 'line' && <LineWidth measure={measure} onWidth={(width) => update({ width })} />}
      </div>
      <MeasureGrants measure={measure} batchIds={batchIds} />
      <div className="atlas-light-popover__section atlas-light-popover__actions">
        {area ? <SelectTokens measure={measure} /> : <span />}
        <Button variant="ghost" size="sm" className="atlas-light-popover__delete" onClick={remove}>
          <Trash2 />
          <span>{t('common.delete')}</span>
        </Button>
      </div>
    </motion.section>
  );
}

/**
 * v4: who at the table may do what with this measurement — its maker's to manage. A row per
 * session at the table, each button naming the tier it stands at and cycling it (looking, editing,
 * hidden); the maker and the GM stand above the table and are not named. The table rides with the
 * measurement, so every client's mirror knows the same grants.
 */
function MeasureGrants({ measure, batchIds }: { measure: KeptMeasure; batchIds: readonly string[] }): React.ReactElement | null {
  const measureAudience = useAtlasStore((s) => s.measureAudience);
  const isPlayerView = useAtlasStore((s) => s.isPlayerView) === true;
  const allMeasures = useAtlasStore((s) => levelObjects(s).measures);
  const store = useViewStoreHook();
  const mirror = mirrorTier(measure.id);
  const isOwner = !isPlayerView || mirror === 'mine' || mirror === 'owner';
  const rows = measureAudience ?? [];
  if (!isOwner) return null;
  const ownedBatch = batchIds
    .map((id) => allMeasures?.[id])
    .filter((m): m is KeptMeasure => m !== undefined && (!isPlayerView || mirrorTier(m.id) === 'mine' || mirrorTier(m.id) === 'owner'));
  const targets = ownedBatch.length > 0 ? ownedBatch : [measure];
  const playersChecked = nonOwnerVisibilityChecked(targets, rows, isPlayerView);
  return (
    <div className="atlas-light-popover__section">
      <SwitchRow
        label={t('draw.menu.nonOwnerVisible')}
        value={playersChecked}
        onChange={(turnVisible) => store.getState().updateMeasures(targets.map((m) => ({ id: m.id, changes: computeNonOwnerVisibilityChange(m, turnVisible, rows, isPlayerView) })))}
      />
      {rows.map((member) => (
        <PermissionGrantRow
          key={member.id}
          member={member}
          value={effectiveGrantTier(measure, member.id, isPlayerView)}
          onChange={(next) => store.getState().updateMeasures(targets.map((m) => ({ id: m.id, changes: computeGrantChange(m, member.id, next, rows, isPlayerView) })))}
        />
      ))}
    </div>
  );
}

/** How wide a line is, in whole cells, written as the map writes a distance. The tool makes its next line as wide. */
function LineWidth({ measure, onWidth }: { measure: KeptMeasure; onWidth: (width: number) => void }): React.ReactElement {
  const id = useId();
  const { app } = useAtlasUI();
  const store = useViewStoreHook();
  const rules = useMemo(() => rulesLookup(app), [app]);
  const size = useAtlasStore((state) => state.grid?.size ?? 0);
  const cells = size > 0 ? Math.min(MAX_LINE_WIDTH, Math.max(1, Math.round(lengthInCells(measure.width ?? size, size)))) : 1;
  const text = useAtlasStore((state) => {
    const settings = mapMeasurementSettings(rules, state);
    // A range band names how far something is; a width has none, and is said in squares, as a distance no band names is.
    return settings.mode === 'abstract' ? rangeBandName(cells, []) : formatDistance(cells, settings);
  });
  const change = (next: number): void => {
    onWidth(next * size);
    store.getState().setMeasureTool({ lineWidth: next });
  };
  return (
    <div className="atlas-light-popover__flicker">
      <span id={id}>{t('measure.width')}</span>
      <Stepper labelledBy={id} value={cells} min={1} max={MAX_LINE_WIDTH} onChange={change} fewer={t('measure.narrower')} more={t('measure.wider')} disabled={size <= 0} text={text} />
    </div>
  );
}

/** Selects the tokens in the area, the ones it rings while its popover is open, and closes the popover. */
function SelectTokens({ measure }: { measure: KeptMeasure }): React.ReactElement {
  const { renderer } = useAtlasUI();
  const store = useViewStoreHook();
  // Asked again with every change of the scene: the tokens, the walls and the area itself decide.
  const count = useAtlasStore(() => renderer?.tokensInMeasure(measure.id).length ?? 0);
  const select = (): void => {
    const ids = renderer?.tokensInMeasure(measure.id) ?? [];
    store.getState().setSelection([...ids]);
    store.getState().closeMeasurePopover();
  };
  const button = (
    <Button variant="ghost" size="sm" disabled={count === 0} onClick={select}>
      <MousePointerClick />
      <span>{t('measure.selectTokens')}</span>
    </Button>
  );
  // A disabled button takes no pointer: the span around it holds the tooltip that says why.
  return count === 0 ? <LabelTooltip label={t('measure.noTokens')} describe><span>{button}</span></LabelTooltip> : button;
}
