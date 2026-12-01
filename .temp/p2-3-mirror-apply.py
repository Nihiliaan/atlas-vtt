import io

p = r'src/api/measures.ts'
s = io.open(p, encoding='utf-8').read()

def sub(old, new):
    global s
    assert old in s, 'sub anchor missing: ' + old[:70]
    s = s.replace(old, new, 1)

# ---- the import: the tiers ----
sub("import { markMirrorMeasure } from '../app/measure/mirrorMeasures';",
    "import { markForeignMeasure, markGrantedMeasure, markMineMeasure, mirrorTier } from '../app/measure/mirrorMeasures';")

# ---- apply: the tier parameter + the mirror path for keeps/removes ----
sub("""  /** One tool call in: by tool family first, then by what happens. */
  apply(sender: string, color: string | undefined, ev: ToolEvent): void {
    console.info('[e2e] foreign.apply', sender, 'tool' in ev ? ev.tool : '(all)', ev.action, 'series', 'series' in ev ? ev.series : null);
    if (this.ensure() === null) return; // No viewport yet: the event is dropped, the next one after the map loads draws.
    // A drawing's keep never arrives here: the GM makes the entity (createDrawing), and the drawing
    // reaches everyone through scene sync. A measurement's keep DOES — the GM's broadcast of its
    // scene facts is what players' foreign layers show.
    if (ev.action === 'clear') {
      this.drop(sender);
      return;
    }
    if (ev.tool === 'measure') {
      if (ev.action === 'keep') {
        const told = ev.measure;
        // v4: a mirror of one's own measures this client's store — the echo the GM's broadcast
        // sends back is already drawn by the local layer, and is skipped here.
        if (this.isLocalMirror(told)) return;
        const senderMarks = this.senders.get(sender) ?? this.begin(sender);
        const kept: KeptMeasure = {
          id: `${sender}:${ev.series}`, kind: 'measure', shape: told.shape, points: flatPoints(told.pts),
          ...(told.width !== undefined && { width: told.width }),
          ...(told.free === true ? { walls: false as const } : {}),
          ...(told.color !== undefined ? { color: told.color } : color !== undefined ? { color } : {}),
          ...(told.effect !== undefined && { effect: told.effect }),
          ...(told.aura !== undefined && { follows: told.aura.token, aura: told.aura.reach }),
          // The maker, not the broadcaster: the players' delete UI asks whose measure this is.
          by: told.by ?? sender,
        };
        senderMarks.kept.set(ev.series, kept);
        this.ensure()?.setKept(this.keptList());
        return;
      }
      if (ev.action === 'remove') {
        const senderMarks = this.senders.get(sender);
        if (senderMarks) {
          senderMarks.kept.delete(ev.series);
          this.ensure()?.setKept(this.keptList());
        }
        return;
      }
      this.applyMeasure(sender, color, ev);
      return;
    }
    if (ev.tool === 'drag') {
      this.applyDrag(sender, color, ev);
      return;
    }
    if (ev.tool === 'draw') {
      this.applyDraw(sender, color, ev);
      return;
    }
  }""",
"""  /** One tool call in: by tool family first, then by what happens. `tier` (v4) is what this
   * client's player may do with the measurement the call keeps (`write`: theirs to edit; `visible`:
   * read-only) — it decides whether the mirrored entity goes into their edit gate. */
  apply(sender: string, color: string | undefined, ev: ToolEvent, tier: 'write' | 'visible' = 'visible'): void {
    console.info('[e2e] foreign.apply', sender, 'tool' in ev ? ev.tool : '(all)', ev.action, 'series', 'series' in ev ? ev.series : null);
    if (this.ensure() === null) return; // No viewport yet: the event is dropped, the next one after the map loads draws.
    // A drawing's keep never arrives here: the GM makes the entity (createDrawing), and the drawing
    // reaches everyone through scene sync. A measurement's keep DOES — it is mirrored here (v4), a
    // local entity the client's own measure layer draws, and its popover edits by permission.
    if (ev.action === 'clear') {
      this.drop(sender);
      return;
    }
    if (ev.tool === 'measure') {
      if (ev.action === 'keep') {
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
        const id = state.addMeasure({
          shape: told.shape,
          points: flatPoints(told.pts),
          ...(told.width !== undefined && { width: told.width }),
          ...(told.free === true ? { walls: false as const } : {}),
          ...(told.color !== undefined ? { color: told.color } : color !== undefined ? { color } : {}),
          ...(told.effect !== undefined && { effect: told.effect }),
          ...(told.aura !== undefined && { follows: told.aura.token, aura: told.aura.reach }),
          ...(told.grants !== undefined && { grants: told.grants }),
          by: maker,
        });
        if (id === null) return;
        this.mirrorIds.set(key, id);
        if (tier === 'write') markGrantedMeasure(id);
        else markForeignMeasure(id);
        return;
      }
      if (ev.action === 'remove') {
        const key = `${sender}:${ev.series}`;
        const mapped = this.mirrorIds.get(key);
        if (mapped !== undefined) {
          this.mirrorIds.delete(key);
          const state = this.view.atlasStore.getState();
          if (state.objects.measures?.[mapped] !== undefined) state.deleteMeasure(mapped);
        }
        return;
      }
      this.applyMeasure(sender, color, ev);
      return;
    }
    if (ev.tool === 'drag') {
      this.applyDrag(sender, color, ev);
      return;
    }
    if (ev.tool === 'draw') {
      this.applyDraw(sender, color, ev);
      return;
    }
  }""")

# ---- the mapping field on ForeignMarks ----
sub("""  /** The layers, built the first time the view has a viewport — a remote view joins before its scene arrives. */
  private layer: MeasureLayer | null = null;
  private drawingsLayer: Container | null = null;
  private readonly senders""",
"""  /** The layers, built the first time the view has a viewport — a remote view joins before its scene arrives. */
  private layer: MeasureLayer | null = null;
  private drawingsLayer: Container | null = null;
  /** The local mirror of every kept measurement a call told, by its sender's key (`sender:series`):
   * the entity id in this view's store, whose update and removal the next call names. */
  private readonly mirrorIds = new Map<string, string>();
  private readonly senders""")

io.open(p, 'w', encoding='utf-8', newline='').write(s)
print('apply mirror path done')
