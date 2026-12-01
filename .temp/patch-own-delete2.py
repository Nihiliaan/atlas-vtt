import io

p = r'src/api/measures.ts'
s = io.open(p, encoding='utf-8').read()

# --- imports: Obsidian Menu for the players' delete menu ---
old_imp = """import { Container } from 'pixi.js';"""
assert old_imp in s, 'pixi import not found'
new_imp = """import { Menu } from 'obsidian';
import { Container } from 'pixi.js';"""
s = s.replace(old_imp, new_imp, 1)

# --- ViewMarks: the context-menu disposer lives with the view ---
old_marks_iface = """interface ViewMarks {
  readonly foreign: ForeignMarks;
  readonly measureSeries: MeasureSeries;
  readonly dragSeries: DragSeries;
  readonly drawSeries: DrawSeries;
  /** Every `onLocal` listener there is on this view: a restatement tells them its present state. */
  readonly tells: Set<(ev: LocalToolEvent) => void>;
  dragTimer: ReturnType<typeof setInterval> | null;
  lastDrag: string;
}"""
assert old_marks_iface in s, 'ViewMarks not found'
new_marks_iface = """interface ViewMarks {
  readonly foreign: ForeignMarks;
  readonly measureSeries: MeasureSeries;
  readonly dragSeries: DragSeries;
  readonly drawSeries: DrawSeries;
  /** Every `onLocal` listener there is on this view: a restatement tells them its present state. */
  readonly tells: Set<(ev: LocalToolEvent) => void>;
  /** Says one event to every listener (the beat's and the players' delete menu's mouth). */
  readonly tell: (ev: LocalToolEvent) => void;
  dragTimer: ReturnType<typeof setInterval> | null;
  lastDrag: string;
}"""
s = s.replace(old_marks_iface, new_marks_iface)

# --- marksOf: build the tell, wire the players' delete menu ---
old_marks_body = """  const marks: ViewMarks = {
    foreign: new ForeignMarks(view, gm), // The layers build lazily, when the viewport appears.
    measureSeries: new MeasureSeries(),
    dragSeries: new DragSeries(),
    drawSeries: new DrawSeries(),
    tells: new Set(),
    dragTimer: null,
    lastDrag: '',
  };
  // A remote view is a players' own: their keep never makes an entity here — the tool's write is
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
  }"""
assert old_marks_body in s, 'marks body not found'
new_marks_body = """  const marks: ViewMarks = {
    foreign: new ForeignMarks(view, gm), // The layers build lazily, when the viewport appears.
    measureSeries: new MeasureSeries(),
    dragSeries: new DragSeries(),
    drawSeries: new DrawSeries(),
    tells: new Set(),
    tell: (ev) => { for (const listener of marks.tells) guarded('A measures listener failed', () => listener(ev)); },
    dragTimer: null,
    lastDrag: '',
  };
  // A remote view is a players' own: their keep never makes an entity here — the tool's write is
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
    // The players' delete menu: a right-click on their own kept measurement (the foreign layer
    // knows it by content, `MeasureSeries.mySeriesFor`) offers removing it; the relay routes the
    // removal to the GM's entity, and the GM's broadcast takes it off every table.
    const container = partOf(view, 'containerEl');
    if (typeof container === 'object' && container !== null) {
      const onContext = (e: Event): void => {
        try {
          const mouse = e as MouseEvent;
          const viewport = viewportOf(view.renderer as unknown);
          const canvas = canvasOf(view.renderer as unknown);
          if (viewport === null || canvas === null || !isFunction((viewport as Record<string, unknown>).toWorld)) return;
          const rect = canvas.getBoundingClientRect();
          if (mouse.clientX < rect.left || mouse.clientX > rect.right || mouse.clientY < rect.top || mouse.clientY > rect.bottom) return;
          const at = (viewport as { toWorld(x: number, y: number): { x: number; y: number } }).toWorld(mouse.clientX - rect.left, mouse.clientY - rect.top);
          const zoom = (viewport as unknown as { scale: { x: number } }).scale.x || 1;
          const hit = marks.foreign.keptAt({ x: at.x, y: at.y }, 12 / zoom);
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
      (container as HTMLElement).addEventListener('contextmenu', onContext, true);
      disposers.add(() => (container as HTMLElement).removeEventListener('contextmenu', onContext, true));
    }
  }"""
s = s.replace(old_marks_body, new_marks_body)

# --- the beat in onLocal uses marks.tell instead of its own closure (one mouth for all) ---
old_tell = """      const tell = (ev: LocalToolEvent): void => {
        for (const listener of marks.tells) guarded('A measures listener failed', () => listener(ev));
      };
      const beat = (): void => {"""
assert old_tell in s, 'beat tell not found'
new_tell = """      const tell = marks.tell;
      const beat = (): void => {"""
s = s.replace(old_tell, new_tell)

io.open(p, 'w', encoding='utf-8', newline='').write(s)
print('part 2 applied: players delete menu wired')
