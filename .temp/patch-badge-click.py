import io

p = r'src/api/measures.ts'
s = io.open(p, encoding='utf-8').read()

# --- restructure: one handler body for both pointerdown (primary) and contextmenu ---
old_block = """    // The players' delete menu: a right-click on their own kept measurement (the foreign layer
    // knows it by content, `MeasureSeries.mySeriesFor`) offers removing it; the relay routes the
    // removal to the GM's entity, and the GM's broadcast takes it off every table.
    const container = partOf(view, 'containerEl');
    if (typeof container === 'object' && container !== null) {
      const onContext = (e: Event): void => {
        try {
          const mouse = e as MouseEvent;
          const viewport = viewportOf(view.renderer as unknown);
          const canvas = canvasOf(view.renderer as unknown);
          if (viewport === null || canvas === null || !isFunction((viewport as unknown as Record<string, unknown>).toWorld)) return;
          const rect = canvas.getBoundingClientRect();
          if (mouse.clientX < rect.left || mouse.clientX > rect.right || mouse.clientY < rect.top || mouse.clientY > rect.bottom) return;
          const at = (viewport as unknown as { toWorld(x: number, y: number): { x: number; y: number } }).toWorld(mouse.clientX - rect.left, mouse.clientY - rect.top);
          const zoom = (viewport as unknown as { scale: { x: number } }).scale.x || 1;
          // The badge of one's own kept measurement, then the drawn line: either opens the removal.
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
      (container as HTMLElement).addEventListener('contextmenu', onContext, true);
      disposers.add(() => (container as HTMLElement).removeEventListener('contextmenu', onContext, true));
    }
  }"""
assert old_block in s, 'delete menu block not found'
new_block = """    // The players' delete menu on their own kept measurement (the foreign layer knows it by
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
  }"""
s = s.replace(old_block, new_block)

io.open(p, 'w', encoding='utf-8', newline='').write(s)
print('badge click patch applied')
