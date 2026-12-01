import io

p = r'src/api/measures.ts'
s = io.open(p, encoding='utf-8').read()

def sub(old, new):
    global s
    assert old in s, 'sub anchor missing: ' + old[:70]
    s = s.replace(old, new, 1)

# ---- marksOf: the interception becomes the pristine restore; the menu and the owns wiring go ----
sub("""  // A remote view is a players' own: their keep never makes an entity here — the tool's write is
  // intercepted and told as an event, and the GM's view makes the scene fact (`measures.create`).
  if (view.atlasStore.getState().remoteView !== null) {
    const bus = eventBusOf(view);
    if (bus !== null) {
      view.atlasStore.setState({
        addMeasure: (data) => { bus.emit('remote-measure-kept', data); return `told-${view.viewId}-${++toldCounter}`; },
        addDrawing: (data) => { bus.emit('remote-drawing-made', data); return `told-${view.viewId}-${++toldCounter}`; },
        addDrawings: (data) => { for (const drawing of data) bus.emit('remote-drawing-made', drawing); return data.map(() => `told-${view.viewId}-${++toldCounter}`); },
      });
    } else {
      console.error("[Atlas API] The remote view has no event bus; a player's keeps cannot reach the GM.");
    }
    // The players' delete menu on their own kept measurement (the foreign layer knows it by
    // content, `MeasureSeries.mySeriesFor`): a click on the handle badge — as the GM's click
    // opens the popover — or a right-click on the badge or the drawn line offers removing it.
    // The relay routes the removal to the GM's entity, and the GM's broadcast takes it off
    // every table.
    const container = partOf(view, 'containerEl');
    if (typeof container === 'object' && container !== null) {
      const onOwnMeasurePress = (e: Event): void => {
        try {
          const mouse = e as MouseEvent;
          const viewport = viewportOf(view.renderer as unknown);
          const canvas = canvasOf(view.renderer as unknown);
          if (viewport === null || canvas === null || !isFunction((viewport as unknown as Record<string, unknown>).toWorld)) return;
          const rect = canvas.getBoundingClientRect();
          if (mouse.clientX < rect.left || mouse.clientX > rect.right || mouse.clientY < rect.top || mouse.clientY > rect.bottom) return;
          const at = (viewport as unknown as { toWorld(x: number, y: number): { x: number; y: number } }).toWorld(mouse.clientX - rect.left, mouse.clientY - rect.top);
          const zoom = (viewport as unknown as { scale: { x: number } }).scale.x || 1;
          // The handle badge first, then the drawn line: either is the sender's own to remove.
          const badge = marks.foreign.badgeAt({ x: at.x, y: at.y });
          const hit = badge ?? marks.foreign.keptAt({ x: at.x, y: at.y }, 12 / zoom);
          if (hit === null) return;
          const series = marks.measureSeries.mySeriesFor(hit.measure.shape, hit.measure.points);
          if (series === null) return; // Somebody else's: not ours to remove.
          e.preventDefault();
          e.stopImmediatePropagation();
          const menu = new Menu();
          menu.addItem((item) => item.setTitle('Remove measurement').setIcon('trash-2').onClick(() => {
            console.info('[e2e-own] remove told', series);
            marks.measureSeries.tellRemove(series, marks.tell);
          }));
          menu.showAtMouseEvent(mouse);
        } catch (error) {
          console.error('[Atlas API] The remove menu failed:', error);
        }
      };
      // A press on the badge (the primary button, as the GM's popover press) and the right-click
      // both open the menu; the press is taken before the canvas's pipeline, so it never pans.
      (container as HTMLElement).addEventListener('pointerdown', onOwnMeasurePress, true);
      (container as HTMLElement).addEventListener('contextmenu', onOwnMeasurePress, true);
      disposers.add(() => {
        const element = container as HTMLElement;
        element.removeEventListener('pointerdown', onOwnMeasurePress, true);
        element.removeEventListener('contextmenu', onOwnMeasurePress, true);
      });
    }
  }
  // The handle badges answer "whose measurement is this" by content: the keeps this view told.
  marks.foreign.owns = (measure) => marks.measureSeries.mySeriesFor(measure.shape, measure.points) !== null;
  viewMarks.set(view.viewId, marks);""",
"""  // A remote view is a players' own (v4): the measures they keep are mirrors — local entities
  // their own measure layer draws and their own popover edits (`mayEditMeasure` reads the mirror
  // registry the beat marks). The store's actions serve them as they are; a build that
  // intercepted them (v3: keeps told as events without a local write) is restored to the
  // pristine ones, or a surviving interception would keep the tool's keeps from landing.
  if (view.atlasStore.getState().remoteView !== null) {
    const pristine = createMeasuresActions(view.atlasStore.setState);
    view.atlasStore.setState({
      addMeasure: pristine.addMeasure,
      updateMeasure: pristine.updateMeasure,
      deleteMeasure: pristine.deleteMeasure,
      clearMeasures: pristine.clearMeasures,
      setTokenAuras: pristine.setTokenAuras,
    });
  }
  viewMarks.set(view.viewId, marks);""")

# ---- toldCounter: gone ----
sub("""/** One host per tracked view, made with the first tap or event to ask for it. */
const viewMarks = new Map<string, ViewMarks>();
/** Synthetic ids for keeps told but not made here: unique across the page, never a local entity. */
let toldCounter = 0;
""",
"""/** One host per tracked view, made with the first tap or event to ask for it. */
const viewMarks = new Map<string, ViewMarks>();
""")

# ---- onLocal: the measures bus listener is gone (derive tells the keeps); the drawing one stays ----
sub("""      // A remote view's keeps: the tool's writes were intercepted and announced on the bus — told as events.
      if (view.atlasStore.getState().remoteView !== null) {
        const bus = eventBusOf(view);
        if (bus !== null) {
          const onKept = (data: unknown): void => {
            guarded('A keep signal failed', () => marks.measureSeries.tellKeep(wireOfInput(data), tell));
          };
          const onMade = (data: unknown): void => {
            guarded('A drawing signal failed', () => marks.drawSeries.tellDrawing(wireOfDrawing(data), tell));
          };
          bus.on('remote-measure-kept', onKept);
          bus.on('remote-drawing-made', onMade);
          stops.push(() => { bus.off('remote-measure-kept', onKept); bus.off('remote-drawing-made', onMade); });
        }
      }""",
"""      // A remote view's fixed drawings: the tool's writes are intercepted (a drawing rides the
      // scene sync, so the player's side never makes the entity) and announced on the bus — told
      // as events. Measures need no such tap: their mirrors are store entities the beat derives.
      if (view.atlasStore.getState().remoteView !== null) {
        const bus = eventBusOf(view);
        if (bus !== null) {
          const onMade = (data: unknown): void => {
            guarded('A drawing signal failed', () => marks.drawSeries.tellDrawing(wireOfDrawing(data), tell));
          };
          bus.on('remote-drawing-made', onMade);
          stops.push(() => { bus.off('remote-drawing-made', onMade); });
        }
      }""")

# ---- wireOfInput: gone (only the measures tap used it) ----
sub("""/** The tool's keep request, in the wire's words: what a player's fixed measurement tells the GM. */
function wireOfInput(raw: unknown): WireMeasure {
  const data = raw as { shape: string; points: ReadonlyArray<{ x: number; y: number }>; width?: number; walls?: false; color?: string; effect?: string };
  const wire = { shape: data.shape as WireMeasure['shape'], pts: data.points.flatMap(({ x, y }) => [x, y]) } as WireMeasure;
  if (data.width !== undefined) (wire as { width?: number }).width = data.width;
  if (data.walls === false) (wire as { free?: true }).free = true;
  if (data.color !== undefined) (wire as { color?: string }).color = data.color;
  if (data.effect !== undefined) (wire as { effect?: WireMeasure['effect'] }).effect = data.effect as WireMeasure['effect'];
  return wire;
}

""", "")

# ---- the beat: mirrors are marked for the edit gate ----
sub("""        // Measurements: the renderer's own records, as they stand now.
        const measure = measureRendererOf(view.renderer as unknown);
        if (measure !== null) {
          const told = measure.measurements.get() as { live: { readonly hidden?: true; readonly shape: string; readonly points: readonly Point[] } | null; kept: readonly KeptMeasure[] };
          const live = told.live !== null && told.live.hidden !== true ? told.live as { readonly shape: string; readonly points: readonly Point[] } : null;
          guarded('The measures could not be derived', () => marks.measureSeries.derive(live, told.kept, tell));
        }""",
"""        // Measurements: the renderer's own records, as they stand now. On a players' view every
        // kept record is this client's own mirror (measures never ride the scene sync), marked
        // for the popover's edit gate as it appears.
        const measure = measureRendererOf(view.renderer as unknown);
        if (measure !== null) {
          const told = measure.measurements.get() as { live: { readonly hidden?: true; readonly shape: string; readonly points: readonly Point[] } | null; kept: readonly KeptMeasure[] };
          const live = told.live !== null && told.live.hidden !== true ? told.live as { readonly shape: string; readonly points: readonly Point[] } : null;
          if (view.atlasStore.getState().remoteView !== null) for (const mirror of told.kept) markMirrorMeasure(mirror.id);
          guarded('The measures could not be derived', () => marks.measureSeries.derive(live, told.kept, tell));
        }""")

# ---- the API: updateById + idOfContent (after removeById) ----
sub("""    removeById: (viewId, id): void => {
      const view = tracker.view(viewId);
      if (!view) return;
      guarded('The kept measurement could not be removed', () => view.atlasStore.getState().deleteMeasure(id));
    },""",
"""    removeById: (viewId, id): void => {
      const view = tracker.view(viewId);
      if (!view) return;
      guarded('The kept measurement could not be removed', () => view.atlasStore.getState().deleteMeasure(id));
    },
    /** Updates the view's kept measurement `id` to `measure` (v4: an editor's change, told whole). */
    updateById: (viewId, id, measure, colorFallback): void => {
      const view = tracker.view(viewId);
      if (!view) return;
      guarded('The kept measurement could not be updated', () => {
        view.atlasStore.getState().updateMeasure(id, {
          shape: measure.shape,
          points: flatPoints(measure.pts),
          width: measure.width,
          // A field given as undefined is removed: an area that no longer says "free" stops at walls again.
          walls: measure.free === true ? false : undefined,
          color: measure.color ?? colorFallback,
          effect: measure.effect,
          follows: measure.aura?.token,
          aura: measure.aura?.reach,
        });
      });
    },
    /** The id of the view's kept measurement that `by` made with exactly this shape and points, or
     * null: how a re-told keep after the sender's renumbering (a reload of Atlas) finds its entity
     * instead of making a second one. */
    idOfContent: (viewId, by, shape, pts): string | null => {
      const view = tracker.view(viewId);
      if (!view) return null;
      let found: string | null = null;
      guarded('The measurement could not be looked up', () => {
        const measures = view.atlasStore.getState().objects.measures;
        if (measures === undefined) return;
        for (const measure of Object.values(measures)) {
          if (measure === undefined || measure.by !== by || measure.shape !== shape || measure.points.length * 2 !== pts.length) continue;
          const same = measure.points.every((point, index) => pts[2 * index] === point.x && pts[2 * index + 1] === point.y);
          if (same) { found = measure.id; break; }
        }
      });
      return found;
    },""")

io.open(p, 'w', encoding='utf-8', newline='').write(s)
print('surgery part B done')
