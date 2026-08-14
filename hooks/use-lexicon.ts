import { useMemo, useSyncExternalStore } from 'react';

import {
  entryFor,
  LEXICON_TOTALS,
  suitTotal,
  SUITS,
  type LexiconEntry,
  type SuitId,
} from '@/lib/lexicon';
import type { Discovery } from '@/lib/lexicon/discovery-store';
import { discoveryStore } from '@/services/lexicon';

export function useDiscoveries(): ReadonlyMap<string, Discovery> {
  return useSyncExternalStore(discoveryStore.subscribe, discoveryStore.getAll, discoveryStore.getAll);
}

export type LexiconSummary = {
  found: number;
  total: number;
  bySuit: Record<SuitId, { found: number; total: number }>;
  /** Newest first, capped — what the Home card shows so it always has
   * something new on it. */
  latest: LexiconEntry[];
};

/**
 * The counts every Lexicon surface reads.
 *
 * Denominators come from the generated table, never from a literal on screen:
 * a hardcoded "of 2,900" becomes a lie the moment the extraction rules change,
 * and the whole point of a finite collection is that its denominator is true.
 */
export function useLexiconSummary(latestCount = 3): LexiconSummary {
  const discoveries = useDiscoveries();

  return useMemo(() => {
    const bySuit = {} as Record<SuitId, { found: number; total: number }>;
    for (const suit of SUITS) bySuit[suit] = { found: 0, total: suitTotal(suit) };

    const found: { entry: LexiconEntry; at: number }[] = [];
    for (const [norm, discovery] of discoveries) {
      const entry = entryFor(norm);
      // A discovery whose entry no longer exists (the extraction rules changed
      // under it) still counts as nothing rather than crashing a grid.
      if (!entry) continue;
      bySuit[entry.suit].found += 1;
      found.push({ entry, at: discovery.t });
    }

    return {
      found: found.length,
      total: LEXICON_TOTALS.entries,
      bySuit,
      latest: found
        .sort((a, b) => b.at - a.at)
        .slice(0, latestCount)
        .map((item) => item.entry),
    };
  }, [discoveries, latestCount]);
}
