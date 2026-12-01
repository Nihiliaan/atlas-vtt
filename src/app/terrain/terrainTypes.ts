import type { CollectionSettings, TerrainTypeDefinition } from '../types/collectionSettingsTypes';

/** Built-in terrain types available in every collection until customised. */
export const BUILT_IN_TERRAIN_TYPES: readonly TerrainTypeDefinition[] = [
  { id: 'general', name: 'Difficult Terrain', color: '#d97706', difficult: true },
  { id: 'snow', name: 'Snow', color: '#bae6fd', difficult: true },
  { id: 'ice', name: 'Ice', color: '#38bdf8', difficult: true },
  { id: 'forest', name: 'Dense Forest', color: '#16a34a', difficult: true },
  { id: 'swamp', name: 'Swamp / Shallow Water', color: '#0d9488', difficult: true },
  { id: 'stairs', name: 'Stairs / Slope', color: '#a855f7', difficult: true },
];

/** Returns the collection's configured terrain types, or the built-in defaults. */
export function collectionTerrainTypes(settings?: Pick<CollectionSettings, 'terrainTypes'> | null): readonly TerrainTypeDefinition[] {
  const custom = settings?.terrainTypes;
  return custom && custom.length > 0 ? custom : BUILT_IN_TERRAIN_TYPES;
}

/** Finds a terrain type definition by id across the active list. */
export function terrainTypeById(types: readonly TerrainTypeDefinition[], id: string | undefined): TerrainTypeDefinition | undefined {
  if (!id) return undefined;
  return types.find((entry) => entry.id === id);
}
