import io

# ---- mirrorMeasures: mirrorTier classifier ----
p = r'src/app/measure/mirrorMeasures.ts'
s = io.open(p, encoding='utf-8').read()
old = """/** Whether this client's player may edit the kept measurement `id` (a mirror of theirs, kept here or granted at the write tier). */
export function isMirrorMeasure(id: string): boolean {
  return mine.has(id) || granted.has(id);
}"""
assert old in s, 'isMirrorMeasure not found'
new = old + """

/** What this client's player is to the kept measurement `id`: its maker (`mine`), a `write`-tier
 * editor, a read-only looker (`foreign`), or nothing yet (null — a keep this client's own tool just
 * wrote, whose classification the next beat makes). */
export function mirrorTier(id: string): 'mine' | 'granted' | 'foreign' | null {
  if (mine.has(id)) return 'mine';
  if (granted.has(id)) return 'granted';
  if (foreign.has(id)) return 'foreign';
  return null;
}"""
s = s.replace(old, new)
io.open(p, 'w', encoding='utf-8', newline='').write(s)
print('mirrorTier added')

# ---- ext types: WireMeasure.grants ----
p = r'src/api/types/measures.ts'
s = io.open(p, encoding='utf-8').read()
old = """  readonly effect?: 'fire' | 'frost' | 'lightning' | 'mist' | 'radiance' | 'shadow';
  readonly aura?: { readonly token: string; readonly reach: number };
  /** Who made the kept measurement: the sender's session id, or the GM's own name for itself. */
  readonly by?: string;
}"""
assert old in s, 'WireMeasure tail not found'
new = """  /** The token a circle follows (an aura); its reader draws it around that token where it is drawn. */
  readonly aura?: { readonly token: string; readonly reach: number };
  /** v4: who besides its maker and the GM may do what (`hidden`/`visible`/`write`, by session id); unnamed sessions read. */
  readonly grants?: Readonly<Record<string, 'hidden' | 'visible' | 'write'>>;
  /** Who made the kept measurement: the sender's session id, or the GM's own name for itself. */
  readonly by?: string;
}"""
s = s.replace(old, new)
io.open(p, 'w', encoding='utf-8', newline='').write(s)
print('ext WireMeasure.grants in')

# ---- vendor d.ts: WireMeasure.grants ----
p = r'/d/Projects/Atlas-VTT/atlas-vtt-connect/vendor/atlas/api-types/atlas-vtt-api.d.ts'.replace('/d/', 'D:/')
s = io.open(p, encoding='utf-8').read()
old = """    aura?: { token: string; reach: number };
    /** Who made the kept measurement: the sender's session id, or the GM's own name for itself. */
    by?: string;
}"""
assert old in s, 'vendor WireMeasure tail not found'
new = """    aura?: { token: string; reach: number };
    /** v4: who besides its maker and the GM may do what (`hidden`/`visible`/`write`, by session id); unnamed sessions read. */
    grants?: Readonly<Record<string, 'hidden' | 'visible' | 'write'>>;
    /** Who made the kept measurement: the sender's session id, or the GM's own name for itself. */
    by?: string;
}"""
s = s.replace(old, new)
io.open(p, 'w', encoding='utf-8', newline='').write(s)
print('vendor WireMeasure.grants in')

# ---- measures.ts: the beat classification + derive filter + the stale markMirrorMeasure call ----
p = r'src/api/measures.ts'
s = io.open(p, encoding='utf-8').read()
old = """        // Measurements: the renderer's own records, as they stand now. On a players' view every
        // kept record is this client's own mirror (measures never ride the scene sync), marked
        // for the popover's edit gate as it appears.
        const measure = measureRendererOf(view.renderer as unknown);
        if (measure !== null) {
          const told = measure.measurements.get() as { live: { readonly hidden?: true; readonly shape: string; readonly points: readonly Point[] } | null; kept: readonly KeptMeasure[] };
          const live = told.live !== null && told.live.hidden !== true ? told.live as { readonly shape: string; readonly points: readonly Point[] } : null;
          if (view.atlasStore.getState().remoteView !== null) for (const mirror of told.kept) markMirrorMeasure(mirror.id);
          guarded('The measures could not be derived', () => marks.measureSeries.derive(live, told.kept, tell));
        }"""
assert old in s, 'beat block not found'
new = """        // Measurements: the renderer's own records, as they stand now. On a players' view every
        // kept record is a mirror (measures never ride the scene sync): one whose classification
        // is yet unset was this client's own tool's keep just now — theirs; only the ones this
        // client edits (its own, or granted at the write tier) are told to the table — the rest
        // are applied, never re-told.
        const measure = measureRendererOf(view.renderer as unknown);
        if (measure !== null) {
          const told = measure.measurements.get() as { live: { readonly hidden?: true; readonly shape: string; readonly points: readonly Point[] } | null; kept: readonly KeptMeasure[] };
          const live = told.live !== null && told.live.hidden !== true ? told.live as { readonly shape: string; readonly points: readonly Point[] } : null;
          const remote = view.atlasStore.getState().remoteView !== null;
          const own = remote
            ? told.kept.filter((mirror) => {
                if (mirrorTier(mirror.id) === null) markMineMeasure(mirror.id);
                const tier = mirrorTier(mirror.id);
                return tier === 'mine' || tier === 'granted';
              })
            : told.kept;
          guarded('The measures could not be derived', () => marks.measureSeries.derive(live, remote ? own : told.kept, tell));
        }"""
s = s.replace(old, new)
io.open(p, 'w', encoding='utf-8', newline='').write(s)
print('beat classification in')
