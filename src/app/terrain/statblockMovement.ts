import { composeMovementProfile, type TokenMovementProfile } from './tokenMovementProfile';

const STATBLOCK_MOVEMENT_PATTERNS: ReadonlyArray<{ readonly pattern: RegExp; readonly templateId: string }> = [
  { pattern: /\bfeather\s*step\b|轻羽步/i, templateId: 'feather-step' },
  { pattern: /\bwoodland\s*stride\b|穿林步/i, templateId: 'woodland-stride' },
  { pattern: /\bsnowshoes?\b|雪地鞋/i, templateId: 'snowshoes' },
  { pattern: /\bice\s*skates?\b|冰刀鞋/i, templateId: 'ice-skates' },
  { pattern: /\bswamp\s*stride\b|沼泽行者/i, templateId: 'swamp-stride' },
];

function collectStrings(value: unknown, depth = 0): string[] {
  if (depth > 3 || value === null || value === undefined) return [];
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap((item) => collectStrings(item, depth + 1));
  if (typeof value === 'object') {
    return Object.values(value as Record<string, unknown>).flatMap((v) => collectStrings(v, depth + 1));
  }
  return [];
}

/**
 * Derives a `TokenMovementProfile` from a linked statblock's abilities, traits, or equipment.
 * Returns undefined if no terrain movement traits are matched (token falls back to global defaults).
 */
export function movementProfileFromStatblock(record: Record<string, unknown>): TokenMovementProfile | undefined {
  const haystack = collectStrings(record).join('\n');
  if (!haystack) return undefined;
  const matched: string[] = [];
  for (const { pattern, templateId } of STATBLOCK_MOVEMENT_PATTERNS) {
    if (pattern.test(haystack) && !matched.includes(templateId)) matched.push(templateId);
  }
  return matched.length > 0 ? composeMovementProfile(matched) : undefined;
}
