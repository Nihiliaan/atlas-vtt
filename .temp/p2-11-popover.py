import io

p = r'src/app/react/components/measure/MeasurePopover.tsx'
s = io.open(p, encoding='utf-8').read()

def sub(old, new):
    global s
    assert old in s, 'sub anchor missing: ' + old[:70]
    s = s.replace(old, new, 1)

# ---- imports: the edit gate, the tiers, the ignore ----
sub("import { keptMeasure } from '../../../pixi/measure/measurePopoverGuard';",
    "import { keptMeasure, mayEditMeasure } from '../../../pixi/measure/measurePopoverGuard';\nimport { ignoreMeasure, mirrorTier } from '../../../measure/mirrorMeasures';")

# ---- the icon ----
sub("import { MousePointerClick, Trash2 } from 'lucide-react';",
    "import { EyeOff, MousePointerClick, Trash2 } from 'lucide-react';")

# ---- the popover body: permission-aware ----
sub("""  if (!measure) return null;
  const update = (changes: MeasureChanges): void => store.getState().updateMeasure(measure.id, changes);
  const remove = (): void => store.getState().deleteMeasure(measure.id);
  const area = measure.shape !== 'ruler';

  return (""",
"""  if (!measure) return null;
  const update = (changes: MeasureChanges): void => store.getState().updateMeasure(measure.id, changes);
  const remove = (): void => store.getState().deleteMeasure(measure.id);
  const area = measure.shape !== 'ruler';
  // v4: what this client's player may do with it decides what the popover holds — an editor sees
  // every field; a looker sees only the ignoring, which hides their mirror until it changes.
  const editable = mayEditMeasure(state, measure.id);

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

  return (""")

# ---- the grants editor, into the editable popover's sections ----
sub("""      <div className="atlas-light-popover__section">
        <SwitchRow label={t('toolbar.measurePlayers')} value={measure.hidden !== true} onChange={(players) => update({ hidden: players ? undefined : true })} />
        {area && <SwitchRow label={t('measure.stopsAtWalls')} value={measure.walls !== false} onChange={(stops) => update({ walls: stops ? undefined : false })} />}
        <FollowsToken measure={measure} />
        {measure.shape === 'line' && <LineWidth measure={measure} />}
      </div>
      <div className="atlas-light-popover__section atlas-light-popover__actions">
        {area ? <SelectTokens measure={measure} /> : <span />}
        <Button variant="ghost" size="sm" className="atlas-light-popover__delete" onClick={remove}>
          <Trash2 />
          <span>{t('common.delete')}</span>
        </Button>
      </div>
    </motion.section>
  );
}""",
"""      <div className="atlas-light-popover__section">
        <SwitchRow label={t('toolbar.measurePlayers')} value={measure.hidden !== true} onChange={(players) => update({ hidden: players ? undefined : true })} />
        {area && <SwitchRow label={t('measure.stopsAtWalls')} value={measure.walls !== false} onChange={(stops) => update({ walls: stops ? undefined : false })} />}
        <FollowsToken measure={measure} />
        {measure.shape === 'line' && <LineWidth measure={measure} />}
      </div>
      <MeasureGrants measure={measure} />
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
function MeasureGrants({ measure }: { measure: KeptMeasure }): React.ReactElement | null {
  const measureAudience = useAtlasStore((s) => s.measureAudience);
  const isGMView = useAtlasStore((s) => s.isGMView);
  const isPlayerView = useAtlasStore((s) => s.isPlayerView);
  const store = useViewStoreHook();
  // The editor is the maker's (on a players' view) and the GM's map view's to open.
  const creator = !isPlayerView || mirrorTier(measure.id) === 'mine';
  const rows = (measureAudience ?? []).filter((member) => member.id !== measure.by);
  if (!creator || rows.length === 0) return null;
  const grants = measure.grants ?? {};
  const tierOf = (id: string): 'hidden' | 'visible' | 'write' => grants[id] ?? 'visible';
  const label = { hidden: t('measure.tier.hidden'), visible: t('measure.tier.visible'), write: t('measure.tier.write') };
  const cycle = (id: string, tier: 'hidden' | 'visible' | 'write'): void => {
    const next = tier === 'visible' ? 'write' : tier === 'write' ? 'hidden' : undefined;
    store.getState().updateMeasure(measure.id, { grants: { ...grants, [id]: next } });
  };
  return (
    <div className="atlas-light-popover__section">
      {rows.map((member) => {
        const tier = tierOf(member.id);
        return (
          <SwitchRow
            key={member.id}
            label={`${member.name} — ${label[tier]}`}
            value={tier !== 'hidden'}
            onChange={(allowed) => cycle(member.id, allowed ? 'visible' : 'hidden')}
          />
        );
      })}
    </div>
  );
}""")

io.open(p, 'w', encoding='utf-8', newline='').write(s)
print('popover permission-aware done')
