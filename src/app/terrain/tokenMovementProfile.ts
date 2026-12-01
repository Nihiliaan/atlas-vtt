import type { DifficultTerrainRule } from '../types/collectionSettingsTypes';
import type { TerrainCell, TerrainTypeDefinition } from '../types/terrainTypes';
import { terrainTypeById } from './terrainTypes';

export interface TerrainMovementModifier {
  /** Multiplier applied to the step's base cost when entering this terrain type (e.g. 1 = normal, 1.5 = snowshoes, 2 = double). */
  multiplier?: number | undefined;
  /** If true, ignores the terrain's `difficultMaxSize` restriction and always uses `multiplier`. */
  ignoreSizeThreshold?: boolean | undefined;
}

/**
 * Per-token movement cost profile. When absent on a token, the collection's global default rules apply.
 * Statblock gear/abilities and buffs compose into this profile via `composeMovementProfile`.
 */
export interface TokenMovementProfile {
  /** Built-in or preset template ids composed into this token's movement calculator. */
  templateIds?: string[] | undefined;
  /** Multiplier applied to all ground steps unless overridden by `terrainModifiers` (e.g. 2 = half speed). */
  globalMultiplier?: number | undefined;
  /** If true, ignores all difficult terrain penalties (e.g. Feather Step). */
  ignoreAllDifficult?: boolean | undefined;
  /** Per-terrain-type overrides keyed by `TerrainTypeDefinition.id`. */
  terrainModifiers?: Record<string, TerrainMovementModifier> | undefined;
}

export interface MovementRuleTemplate {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly profile: Omit<TokenMovementProfile, 'templateIds'>;
}

/** Built-in movement rule templates for quick assembly on tokens and statblock links. */
export const BUILT_IN_MOVEMENT_TEMPLATES: readonly MovementRuleTemplate[] = [
  {
    id: 'default',
    name: 'Standard Ground',
    description: 'Uses the collection default difficult terrain rule (2x).',
    profile: {},
  },
  {
    id: 'feather-step',
    name: 'Feather Step',
    description: 'Ignores all difficult terrain (1x).',
    profile: { ignoreAllDifficult: true },
  },
  {
    id: 'woodland-stride',
    name: 'Woodland Stride',
    description: 'Moves through Dense Forest at normal speed (1x).',
    profile: { terrainModifiers: { forest: { multiplier: 1 } } },
  },
  {
    id: 'snowshoes',
    name: 'Snowshoes',
    description: 'Reduces Snow difficult terrain cost from 2x to 1.5x.',
    profile: { terrainModifiers: { snow: { multiplier: 1.5 } } },
  },
  {
    id: 'ice-skates',
    name: 'Ice Skates',
    description: 'Normal speed (1x) on Ice, half speed (2x) on all other terrain.',
    profile: { globalMultiplier: 2, terrainModifiers: { ice: { multiplier: 1 } } },
  },
  {
    id: 'swamp-stride',
    name: 'Swamp Stride',
    description: 'Moves through Swamp / Shallow Water at normal speed (1x).',
    profile: { terrainModifiers: { swamp: { multiplier: 1 } } },
  },
];

/** Composes multiple template ids and optional manual overrides into a single `TokenMovementProfile`. */
export function composeMovementProfile(
  templateIds: readonly string[],
  overrides?: Partial<Omit<TokenMovementProfile, 'templateIds'>>,
): TokenMovementProfile {
  let globalMultiplier: number | undefined;
  let ignoreAllDifficult = false;
  const terrainModifiers: Record<string, TerrainMovementModifier> = {};

  for (const id of templateIds) {
    const tpl = BUILT_IN_MOVEMENT_TEMPLATES.find((entry) => entry.id === id);
    if (!tpl) continue;
    if (tpl.profile.globalMultiplier !== undefined) {
      globalMultiplier = Math.max(globalMultiplier ?? 1, tpl.profile.globalMultiplier);
    }
    if (tpl.profile.ignoreAllDifficult) ignoreAllDifficult = true;
    if (tpl.profile.terrainModifiers) {
      for (const [terrainId, mod] of Object.entries(tpl.profile.terrainModifiers)) {
        const prev = terrainModifiers[terrainId];
        // Favorable terrain gear overrides (lower multiplier) take precedence when combining
        terrainModifiers[terrainId] = prev && prev.multiplier !== undefined && mod.multiplier !== undefined
          ? { ...prev, ...mod, multiplier: Math.min(prev.multiplier, mod.multiplier) }
          : { ...prev, ...mod };
      }
    }
  }

  if (overrides?.globalMultiplier !== undefined) globalMultiplier = overrides.globalMultiplier;
  if (overrides?.ignoreAllDifficult !== undefined) ignoreAllDifficult = overrides.ignoreAllDifficult;
  if (overrides?.terrainModifiers) {
    for (const [terrainId, mod] of Object.entries(overrides.terrainModifiers)) {
      terrainModifiers[terrainId] = { ...terrainModifiers[terrainId], ...mod };
    }
  }

  return {
    ...(templateIds.length > 0 && { templateIds: [...templateIds] }),
    ...(globalMultiplier !== undefined && globalMultiplier !== 1 && { globalMultiplier }),
    ...(ignoreAllDifficult && { ignoreAllDifficult: true }),
    ...(Object.keys(terrainModifiers).length > 0 && { terrainModifiers }),
  };
}

/**
 * Evaluates the step cost multiplier for a token entering `cell` (with optional `legacyDifficult`
 * from `mapFeatures`), combining terrain type, size threshold, and the token's own `profile`.
 */
export function cellStepMultiplier(
  profile: TokenMovementProfile | undefined,
  cell: TerrainCell | undefined,
  terrainTypes: readonly TerrainTypeDefinition[],
  legacyDifficult: boolean,
  tokenSize: number,
  difficultRule: DifficultTerrainRule,
): number {
  const typeDef = terrainTypeById(terrainTypes, cell?.typeId);
  const sizeBlocked = typeDef?.difficult === true
    && (typeDef.difficultMaxSize === undefined || tokenSize <= typeDef.difficultMaxSize);
  const isDifficult = sizeBlocked || legacyDifficult;

  const specific = cell?.typeId ? profile?.terrainModifiers?.[cell.typeId] : undefined;
  if (specific?.multiplier !== undefined) {
    return specific.multiplier;
  }

  const base = profile?.globalMultiplier ?? 1;
  if (difficultRule === 'double' && isDifficult && !profile?.ignoreAllDifficult) {
    return Math.max(base, 2);
  }
  return base;
}
