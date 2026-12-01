import io

p = r'src/api/measures.ts'
s = io.open(p, encoding='utf-8').read()

def sub(old, new):
    global s
    assert old in s, 'sub anchor missing: ' + old[:70]
    s = s.replace(old, new, 1)

# ---- imports: the registry's tiers ----
sub("import { markMirrorMeasure } from '../app/measure/mirrorMeasures';",
    "import { markForeignMeasure, markGrantedMeasure, markMineMeasure, mirrorTier } from '../app/measure/mirrorMeasures';")

# ---- keptWireOf: the grants table rides with the measurement ----
sub("""    ...(measure.follows !== undefined && measure.aura !== undefined && { aura: { token: measure.follows, reach: measure.aura } }),
    ...(measure.by !== undefined && { by: measure.by }),
  };""",
"""    ...(measure.follows !== undefined && measure.aura !== undefined && { aura: { token: measure.follows, reach: measure.aura } }),
    ...(measure.grants !== undefined && { grants: measure.grants }),
    ...(measure.by !== undefined && { by: measure.by }),
  };""")


print('part 1 done (imports/keptWireOf/derive-ignore)')
