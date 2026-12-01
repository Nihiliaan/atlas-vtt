import io

p = r'src/api/measures.ts'
s = io.open(p, encoding='utf-8').read()

# keep branch
old = """        senderMarks.kept.set(ev.series, kept);
        this.layer.setKept(this.keptList());
        return;
      }
      if (ev.action === 'remove') {
        const senderMarks = this.senders.get(sender);
        if (senderMarks) {
          senderMarks.kept.delete(ev.series);
          this.layer.setKept(this.keptList());
        }
        return;
      }"""
assert old in s, 'keep/remove branch not found'
new = """        senderMarks.kept.set(ev.series, kept);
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
      }"""
s = s.replace(old, new)

# show(): guard the whole body on the layer being present
old = """  private show(sender: string, senderMarks: SenderMarks, series: number, color: string | undefined): void {
    const state = senderMarks.open.get(series);
    if (state === undefined) { console.info('[e2e] show: no state for', sender, series); return; }
    if (state.kind === 'measure') {
      // A fresh array per draw: the area memo compares its cached ask against the points it is
      // given, and an array mutated in place would vouch for the stale answer forever.
      this.layer.drawRemoteLive(`${sender}:${series}`, { shape: state.shape as 'ruler', points: [...state.points] }, color ?? null);
      return;
    }"""
assert old in s, 'show head not found'
new = """  private show(sender: string, senderMarks: SenderMarks, series: number, color: string | undefined): void {
    const state = senderMarks.open.get(series);
    if (state === undefined) { console.info('[e2e] show: no state for', sender, series); return; }
    const layer = this.ensure();
    if (layer === null) return; // No viewport yet: nothing to draw into.
    if (state.kind === 'measure') {
      // A fresh array per draw: the area memo compares its cached ask against the points it is
      // given, and an array mutated in place would vouch for the stale answer forever.
      layer.drawRemoteLive(`${sender}:${series}`, { shape: state.shape as 'ruler', points: [...state.points] }, color ?? null);
      return;
    }"""
s = s.replace(old, new)

# show(): the drawingsLayer use
old = "      stroke.show(this.drawingsLayer, drawing, this.look().zoom);"
assert old in s, 'stroke.show not found'
new = "      stroke.show(this.drawingsLayer!, drawing, this.look().zoom);"
s = s.replace(old, new)

# close(): the layer use
old = "    if (state?.kind === 'measure') this.layer.drawRemoteLive(`${sender}:${series}`, null, null);"
assert old in s, 'close layer use not found'
new = "    if (state?.kind === 'measure') this.ensure()?.drawRemoteLive(`${sender}:${series}`, null, null);"
s = s.replace(old, new)

# drop(): the layer use
old = """    senderMarks.kept.clear();
    this.layer.setKept(this.keptList());
    this.senders.delete(sender);"""
assert old in s, 'drop layer use not found'
new = """    senderMarks.kept.clear();
    this.ensure()?.setKept(this.keptList());
    this.senders.delete(sender);"""
s = s.replace(old, new)

io.open(p, 'w', encoding='utf-8', newline='').write(s)
print('null closures applied')
