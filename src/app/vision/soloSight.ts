import type { TokenEntity } from '../types';
import { NO_SIGHT, type Sight } from './sight';
import type { SightRules } from './sightRules';
import type { SightPolicy } from './tokenSightPolicy';

/** A `SightRules.defeated` test the solo sight honours, as the players' sight does. */
type DefeatedRules = Pick<SightRules, 'defeated'> | undefined;

/**
 * The policy of the GM's preview of one token's perspective: it alone gives sight and is alone
 * always shown. It reads the id from the closure `soloPolicyFor` keeps, so one policy object
 * serves every token the GM previews in turn.
 */
export function soloPolicyFor(tokenId: string): SightPolicy {
  const givesSight = (token: TokenEntity): boolean => token.id === tokenId;
  return { givesSight, alwaysSeen: givesSight };
}

/**
 * The part of the GM's sight that `tokenId` alone sees through, without tracing again: the regions
 * of that one token. A scene where sight hides nothing (`sight.all`: token vision off, or no token
 * with vision at all) is returned as it is — such a token sees everything — while a token the scene
 * has none of, or one the rules count as defeated, sees nothing (`NO_SIGHT`). Unlike `selectSight`,
 * this takes the regions of `tokenId` alone, wherever the rest of the scene's tokens stand.
 */
export function soloSightOf(gmSight: Sight, tokens: Record<string, TokenEntity>, tokenId: string, rules?: DefeatedRules): Sight {
  if (gmSight.all) return gmSight;
  const token = tokens[tokenId];
  if (token === undefined || rules?.defeated?.(token)) return NO_SIGHT;
  const regions = gmSight.regions.filter((region) => region.tokenId === tokenId);
  return regions.length > 0 ? { all: false, regions } : NO_SIGHT;
}
