import io

p = r'src/api/measures.ts'
s = io.open(p, encoding='utf-8').read()

def sub(old, new):
    global s
    if old not in s:
        print('skip (already applied):', old[:50])
        return
    s = s.replace(old, new, 1)

sub("""    ...(measure.grants !== undefined && { grants: measure.grants }),
    ...(measure.by !== undefined && { by: measure.by }),
  };""",
"""    ...(measure.grants !== undefined && { grants: measure.grants }),
    ...(measure.id !== undefined && { id: measure.id }),
    ...(measure.by !== undefined && { by: measure.by }),
  };""")

sub("""      this.toldWire.delete(id);
      // A mirror its reader hid locally (their popover's ignore) goes without a word: the entity
      // on the table stands, and the next update brings the mirror back.
      if (isIgnoredMeasure(id)) continue;
      tell({ tool: 'measure', action: 'remove', series });""",
"""      this.toldWire.delete(id);
      // A mirror its reader hid locally (their popover's ignore) goes without a word: the entity
      // on the table stands, and the next update brings the mirror back.
      if (isIgnoredMeasure(id)) continue;
      tell({ tool: 'measure', action: 'remove', series, id });""")

sub("""      if (ev.action === 'keep') {
        const told = ev.measure;
        const key = `${sender}:${ev.series}`;
        const state = this.view.atlasStore.getState();
        const mapped = this.mirrorIds.get(key);
        // The mirror is already here: the call is the edit its maker or an editor made — written whole.
        if (mapped !== undefined && state.objects.measures?.[mapped] !== undefined) {
          state.updateMeasure(mapped, mirrorChanges(told, color));
          return;
        }
        // The echo of this client's own keep (the GM's broadcast of the mirror it made): the local
        // layer draws it, and the mirror registry already knows it.
        if (this.isLocalMirror(told)) return;
        // A mirror this client's player hid locally stands hidden until its next update: this is
        // the update, and the mirror comes back.
        const maker = told.by ?? sender;
        const id = state.addMeasure({""",
"""      if (ev.action === 'keep') {
        const told = ev.measure;
        // v4: the mirror of an entity is keyed by the entity's id the GM's broadcasts tell — the
        // mapped call is the edit its maker or an editor made, written whole in place; the echo of
        // this client's own keep carries its content back and is skipped (the local layer draws
        // it); one this client's player hid locally comes back with this update.
        const key = told.id ?? `${sender}:${ev.series}`;
        const state = this.view.atlasStore.getState();
        const mapped = this.mirrorIds.get(key);
        if (mapped !== undefined && state.objects.measures?.[mapped] !== undefined) {
          state.updateMeasure(mapped, mirrorChanges(told, color));
          return;
        }
        if (this.isLocalMirror(told)) {
          // The echo's content can lag a live edit (a drag moved the mirror on): what it names is
          // still this client's mirror — adopted, so the next call updates it in place.
          if (told.id !== undefined) {
            const measures = state.objects.measures;
            if (measures !== undefined) {
              for (const measure of Object.values(measures)) {
                if (measure === undefined || measure.shape !== told.shape || measure.points.length * 2 !== told.pts.length) continue;
                const same = measure.points.every((point, index) => told.pts[2 * index] === point.x && told.pts[2 * index + 1] === point.y);
                if (same) { this.mirrorIds.set(told.id, measure.id); break; }
              }
            }
          }
          return;
        }
        // A mirror this client's player hid locally stands hidden until its next update: this is
        // the update, and the mirror comes back.
        const maker = told.by ?? sender;
        const id = state.addMeasure({""")

io.open(p, 'w', encoding='utf-8', newline='').write(s)
print('measures.ts entity-id keys done')
