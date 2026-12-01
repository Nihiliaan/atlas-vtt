import io

p = r'src/api/measures.ts'
s = io.open(p, encoding='utf-8').read()

# --- Fix 2: guard the ForeignMarks store subscription (recovery crash: 'no grid' escaping into the store) ---
old_sub = """    const store = view.atlasStore;
    // A token or a wall moved, or another level shown: the auras among the kept measurements follow, and the areas are cut again.
    this.stops.push(store.subscribe((state, previous) => {
      if (state.objects.tokens !== previous.objects.tokens || state.viewedLevel !== previous.viewedLevel || state.levels !== previous.levels) this.layer.aurasMoved();
      if (state.objects.walls !== previous.objects.walls || state.mapPath !== previous.mapPath) this.layer.wallsChanged();
    }));"""
assert old_sub in s, 'store subscription not found'
new_sub = """    const store = view.atlasStore;
    // A token or a wall moved, or another level shown: the auras among the kept measurements follow, and the areas are cut again.
    // Guarded: on a view still being fed (no grid yet) the look is not knowable — the throw must
    // die here, never reach the store's setter, whose caller is the scene feed itself.
    this.stops.push(store.subscribe((state, previous) => {
      try {
        if (state.objects.tokens !== previous.objects.tokens || state.viewedLevel !== previous.viewedLevel || state.levels !== previous.levels) this.layer.aurasMoved();
        if (state.objects.walls !== previous.objects.walls || state.mapPath !== previous.mapPath) this.layer.wallsChanged();
      } catch {
        // The scene is not measurable yet (a feed under way, a view being restored): the next
        // change after the grid arrives redraws everything anyway.
      }
    }));"""
s = s.replace(old_sub, new_sub)
print('Fix 2 applied: subscription guarded')

# --- Fix 1: the measure and draw legs read the renderer fresh on the beat ---
old_onlocal = """    onLocal: (viewId, listener): Disposer => {
      const found = marksOnView(tracker, viewId, disposers);
      if (!found) return disposers.add(() => undefined);
      const { view, marks } = found;
      marks.tells.add(listener);
      const stops: Array<() => void> = [];
      // Measurements: the renderer's own records, as they change.
      const measure = measureRendererOf(view.renderer as unknown);
      if (measure !== null) {
        stops.push(measure.measurements.subscribe((next: unknown) => {
          const told = next as { live: { readonly hidden?: true } | null; kept: readonly KeptMeasure[] };
          const live = told.live !== null && told.live.hidden !== true ? told.live as { readonly shape: string; readonly points: readonly Point[] } : null;
          guarded('A measures listener failed', () => marks.measureSeries.derive(live, told.kept, listener));
        }));
      }
      // Drawings: the Draw tool's own under-way. The renderer hands its parts out through methods: read, then call.
      const getAnnotations = partOf(view.renderer as unknown, 'getAnnotationsRenderer');
      const annotations = isFunction(getAnnotations) ? getAnnotations.call(view.renderer) : null;
      const underWay = typeof annotations === 'object' && annotations !== null ? (annotations as Record<string, unknown>).underWay : undefined;
      if (typeof underWay === 'object' && underWay !== null && isFunction((underWay as Record<string, unknown>).subscribe)) {
        stops.push((underWay as UnderWaySource).subscribe(() => guarded('A drawing listener failed', () => marks.drawSeries.derive(underWayOf(view.renderer as unknown), listener))));
      }
      // A remote view's keeps: the tool's writes were intercepted and announced on the bus — told as events.
      if (view.atlasStore.getState().remoteView !== null) {
        const bus = eventBusOf(view);
        if (bus !== null) {
          const onKept = (data: unknown): void => {
            guarded('A keep signal failed', () => marks.measureSeries.tellKeep(wireOfInput(data), listener));
          };
          const onMade = (data: unknown): void => {
            guarded('A drawing signal failed', () => marks.drawSeries.tellDrawing(wireOfDrawing(data), listener));
          };
          bus.on('remote-measure-kept', onKept);
          bus.on('remote-drawing-made', onMade);
          stops.push(() => { bus.off('remote-measure-kept', onKept); bus.off('remote-drawing-made', onMade); });
        }
      }
      // The drag ruler: read where it is drawn, on a steady beat; a change is an event, and so is its end.
      const poll = (): void => {
        const drag = dragOf(view, view.renderer as unknown);
        const key = JSON.stringify(drag);
        if (key === marks.lastDrag) return;
        marks.lastDrag = key;
        guarded('A drag listener failed', () => marks.dragSeries.derive(drag, listener));
      };
      poll();
      if (marks.dragTimer === null) marks.dragTimer = setInterval(poll, DRAG_POLL_MS);
      return disposers.add(() => {
        marks.tells.delete(listener);
        for (const stop of stops.splice(0)) stop();
        if (marks.tells.size === 0 && marks.dragTimer !== null) {
          clearInterval(marks.dragTimer);
          marks.dragTimer = null;
          marks.lastDrag = '';
        }
      });
    },"""
assert old_onlocal in s, 'onLocal block not found'
new_onlocal = """    onLocal: (viewId, listener): Disposer => {
      const found = marksOnView(tracker, viewId, disposers);
      if (!found) return disposers.add(() => undefined);
      const { view, marks } = found;
      marks.tells.add(listener);
      const stops: Array<() => void> = [];
      // Every leg is read fresh on one beat, never subscribed once: the renderer's parts appear
      // with the fed scene and are rebuilt with every map change, so a subscription made at
      // attach time either finds nothing (a remote view joins before its scene arrives) or hangs
      // on a dead instance — and the sender then never emits again. The series objects dedup:
      // derive tells a change only, so the beat keeps the single-broadcast discipline.
      const tell = (ev: LocalToolEvent): void => {
        for (const listener of marks.tells) guarded('A measures listener failed', () => listener(ev));
      };
      const beat = (): void => {
        // Measurements: the renderer's own records, as they stand now.
        const measure = measureRendererOf(view.renderer as unknown);
        if (measure !== null) {
          const told = measure.measurements.get() as { live: { readonly hidden?: true; readonly shape: string; readonly points: readonly Point[] } | null; kept: readonly KeptMeasure[] };
          const live = told.live !== null && told.live.hidden !== true ? told.live as { readonly shape: string; readonly points: readonly Point[] } : null;
          guarded('The measures could not be derived', () => marks.measureSeries.derive(live, told.kept, tell));
        }
        // Drawings: the Draw tool's own under-way, as it stands now.
        guarded('The drawing could not be derived', () => marks.drawSeries.derive(underWayOf(view.renderer as unknown), tell));
        // The drag ruler: read where it is drawn; a change is an event, and so is its end.
        const drag = dragOf(view, view.renderer as unknown);
        const key = JSON.stringify(drag);
        if (key !== marks.lastDrag) {
          marks.lastDrag = key;
          guarded('A drag listener failed', () => marks.dragSeries.derive(drag, tell));
        }
      };
      beat();
      if (marks.dragTimer === null) marks.dragTimer = setInterval(beat, DRAG_POLL_MS);
      // A remote view's keeps: the tool's writes were intercepted and announced on the bus — told as events.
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
      }
      return disposers.add(() => {
        marks.tells.delete(listener);
        for (const stop of stops.splice(0)) stop();
        if (marks.tells.size === 0 && marks.dragTimer !== null) {
          clearInterval(marks.dragTimer);
          marks.dragTimer = null;
          marks.lastDrag = '';
        }
      });
    },"""
s = s.replace(old_onlocal, new_onlocal)
print('Fix 1 applied: fresh-read beat for measure/draw/drag legs')

io.open(p, 'w', encoding='utf-8', newline='').write(s)
print('written')
