import io

# ---- measures.ts: the restore block uses produce; updateById/idOfContent typed via the api literal ----
p = r'src/api/measures.ts'
s = io.open(p, encoding='utf-8').read()

def sub(old, new):
    global s
    assert old in s, 'sub anchor missing: ' + old[:70]
    s = s.replace(old, new, 1)

sub("""import { markMirrorMeasure } from '../app/measure/mirrorMeasures';
import { createMeasuresActions } from '../app/stores/measuresSlice';
""",
"""import { markMirrorMeasure } from '../app/measure/mirrorMeasures';
import { keepNewMeasure } from '../app/stores/measuresSlice';
import { produce } from 'immer';
""")

sub("""  if (view.atlasStore.getState().remoteView !== null) {
    const pristine = createMeasuresActions(view.atlasStore.setState);
    view.atlasStore.setState({
      addMeasure: pristine.addMeasure,
      updateMeasure: pristine.updateMeasure,
      deleteMeasure: pristine.deleteMeasure,
      clearMeasures: pristine.clearMeasures,
      setTokenAuras: pristine.setTokenAuras,
    });
  }
  viewMarks.set(view.viewId, marks);""",
"""  if (view.atlasStore.getState().remoteView !== null) {
    // The measures actions are rebuilt here (immer recipes over this store) in case a build that
    // intercepted them (v3) left its versions installed: a surviving interception would keep the
    // tool's keeps from landing as mirrors.
    const set = (fn: (draft: never) => void): void => { view.atlasStore.setState(produce(fn) as never); };
    const pristine = createMeasuresActions(set);
    view.atlasStore.setState({
      addMeasure: pristine.addMeasure,
      updateMeasure: pristine.updateMeasure,
      deleteMeasure: pristine.deleteMeasure,
      clearMeasures: pristine.clearMeasures,
      setTokenAuras: pristine.setTokenAuras,
    });
  }
  viewMarks.set(view.viewId, marks);""")

io.open(p, 'w', encoding='utf-8', newline='').write(s)
print('measures.ts restore block fixed')

# ---- types/measures.ts: the two new methods ----
p = r'src/api/types/measures.ts'
s = io.open(p, encoding='utf-8').read()
old = """  /**
   * Creates the kept measurement as this view's own scene fact, `by` its maker: what a player's
   * keep becomes on the GM's view (the player's side never creates the entity). Returns its id,
   * or null where the level holds no more.
   */
  create(viewId: ViewId, by: string, measure: WireMeasure, colorFallback?: string): string | null;"""
assert old in s, 'create method not found'
new = old + """
  /** Updates the view's kept measurement `id` to `measure` whole: what an editor's change is on the authoritative view. */
  updateById(viewId: ViewId, id: string, measure: WireMeasure, colorFallback?: string): void;
  /** The id of the view's kept measurement that `by` made with exactly this shape and points, or
   * null: how a re-told keep after the sender's renumbering (a reload of Atlas) finds its entity
   * instead of making a second one. */
  idOfContent(viewId: ViewId, by: string, shape: WireMeasure['shape'], pts: readonly number[]): string | null;"""
s = s.replace(old, new)
io.open(p, 'w', encoding='utf-8', newline='').write(s)
print('types updated')
