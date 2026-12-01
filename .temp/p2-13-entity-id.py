import io

def patch(p, subs, name):
    s = io.open(p, encoding='utf-8').read()
    for old, new in subs:
        assert old in s, name + ' anchor missing: ' + old[:70]
        s = s.replace(old, new, 1)
    io.open(p, 'w', encoding='utf-8', newline='').write(s)
    print(name, 'done')

# ---- ext types: WireMeasure.id + the remove event's id ----
patch(r'src/api/types/measures.ts', [
    ("""  /** v4: who besides its maker and the GM may do what (`hidden`/`visible`/`write`, by session id); unnamed sessions read. */
  readonly grants?: Readonly<Record<string, 'hidden' | 'visible' | 'write'>>;""",
     """  /** v4: who besides its maker and the GM may do what (`hidden`/`visible`/`write`, by session id); unnamed sessions read. */
  readonly grants?: Readonly<Record<string, 'hidden' | 'visible' | 'write'>>;
  /** v4: the authoritative entity's id, told by the GM's broadcasts — how every client's mirror knows which entity a call names. */
  readonly id?: string;"""),
    ("  | { tool: 'measure'; action: 'remove'; series: number }",
     "  | { tool: 'measure'; action: 'remove'; series: number; id?: string }"),
], 'ext types')

# ---- vendor: the same two ----
patch(r'D:/Projects/Atlas-VTT/atlas-vtt-connect/vendor/atlas/api-types/atlas-vtt-api.d.ts', [
    ("""    /** v4: who besides its maker and the GM may do what (`hidden`/`visible`/`write`, by session id); unnamed sessions read. */
    grants?: Readonly<Record<string, 'hidden' | 'visible' | 'write'>>;""",
     """    /** v4: who besides its maker and the GM may do what (`hidden`/`visible`/`write`, by session id); unnamed sessions read. */
    grants?: Readonly<Record<string, 'hidden' | 'visible' | 'write'>>;
    /** v4: the authoritative entity's id, told by the GM's broadcasts — how every client's mirror knows which entity a call names. */
    id?: string;"""),
    ("  | { tool: 'measure'; action: 'remove'; series: number }",
     "  | { tool: 'measure'; action: 'remove'; series: number; id?: string }"),
], 'vendor')

# ---- Connect marksMessages: the same two ----
patch(r'src/app/online/tools/marksMessages.ts', [
    ("""  /** v4: who besides its maker and the GM may do what (`hidden`/`visible`/`write`, by session id); unnamed sessions read. The GM's broadcast carries it; a player's own keep names none. */
  grants?: Record<string, 'hidden' | 'visible' | 'write'>;""",
     """  /** v4: who besides its maker and the GM may do what (`hidden`/`visible`/`write`, by session id); unnamed sessions read. The GM's broadcast carries it; a player's own keep names none. */
  grants?: Record<string, 'hidden' | 'visible' | 'write'>;
  /** v4: the authoritative entity's id, told by the GM's broadcasts — how every client's mirror knows which entity a call names. */
  id?: string;"""),
    ("  | { tool: 'measure'; action: 'remove'; series: number }",
     "  | { tool: 'measure'; action: 'remove'; series: number; id?: string }"),
], 'marksMessages')

# ---- ext measures.ts: the wire carries the id; the removal tells it; the apply keys by it ----
patch(r'src/api/measures.ts', [
    ("    ...(measure.grants !== undefined && { grants: measure.grants }),\n    ...(measure.by !== undefined && { by: measure.by }),\n  };",
     "    ...(measure.grants !== undefined && { grants: measure.grants }),\n    ...(measure.id !== undefined && { id: measure.id }),\n    ...(measure.by !== undefined && { by: measure.by }),\n  };"),
    ("""      this.toldWire.delete(id);
      // A mirror its reader hid locally (their popover's ignore) goes without a word: the entity
      // on the table stands, and the next update brings the mirror back.
      if (isIgnoredMeasure(id)) continue;
      tell({ tool: 'measure', action: 'remove', series });""",
     """      this.toldWire.delete(id);
      // A mirror its reader hid locally (their popover's ignore) goes without a word: the entity
      // on the table stands, and the next update brings the mirror back.
      if (isIgnoredMeasure(id)) continue;
      tell({ tool: 'measure', action: 'remove', series, id });"""),
], 'ext measures wire/removal')

# ---- ext measures.ts: the apply keys mirrors by the entity id ----
patch(r'src/api/measures.ts', [
    ("""      if (ev.action === 'keep') {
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
        const maker = told.by ?? sender;
        const id = state.addMeasure({"""),
], 'ext measures apply keys')

print('p2-13 done')
