import io

p = r'src/app/react/components/measure/MeasurePopover.tsx'
s = io.open(p, encoding='utf-8').read()

def sub(old, new):
    global s
    assert old in s, 'sub anchor missing: ' + old[:70]
    s = s.replace(old, new, 1)

# the editable gate reads the store through a selector (the popover holds the store hook, no raw state)
sub("  const editable = mayEditMeasure(state, measure.id);",
    "  const editable = useAtlasStore((s) => mayEditMeasure(s, measure.id));")

# the grants write: the spread of an optional-record leaves undefined holes — rebuilt without them
sub("""  const cycle = (id: string, tier: 'hidden' | 'visible' | 'write'): void => {
    const next = tier === 'visible' ? 'write' : tier === 'write' ? 'hidden' : undefined;
    store.getState().updateMeasure(measure.id, { grants: { ...grants, [id]: next } });
  };""",
"""  const cycle = (id: string, tier: 'hidden' | 'visible' | 'write'): void => {
    const next = tier === 'visible' ? 'write' : tier === 'write' ? 'hidden' : undefined;
    const table: Record<string, 'hidden' | 'visible' | 'write'> = { ...grants };
    if (next === undefined) delete table[id];
    else table[id] = next;
    store.getState().updateMeasure(measure.id, { grants: table });
  };""")

io.open(p, 'w', encoding='utf-8', newline='').write(s)
print('editable + grants-table fixed')
