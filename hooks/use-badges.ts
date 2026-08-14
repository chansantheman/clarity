import { useMemo, useSyncExternalStore } from 'react';

import {
  BADGE_TOTALS,
  evaluateBadges,
  type BadgeFamily,
  type BadgeState,
} from '@/lib/badges';
import type { Award } from '@/lib/badges';
import { bibleProgressStore } from '@/services/bible-progress';
import { awardStore } from '@/services/badges';
import { getRecords, subscribe as subscribeHistory } from '@/services/session-history';

import { useAppSettings, useTranslation } from './use-app-settings';

/** Every badge shown fully earned, art-review only. Never claims anything —
 * the award store and the real history are untouched, so switching the
 * preview off hands back exactly what the reader has actually earned. */
function previewEarned(states: BadgeState[]): BadgeState[] {
  return states.map((state) => ({ ...state, earned: true, current: state.target }));
}

/**
 * Which badges have been acknowledged, and when.
 *
 * Note what this is NOT for: deciding whether a badge is earned. That is derived
 * (`useBadgeStates`). This map only answers "has the ceremony played", plus the
 * date the grid shows on an earned tile.
 */
export function useAwards(): ReadonlyMap<string, Award> {
  return useSyncExternalStore(awardStore.subscribe, awardStore.getAll, awardStore.getAll);
}

/**
 * Every badge's earned state, recomputed from the record store and the verse
 * bitmaps.
 *
 * Deliberately does NOT claim anything. A screen that renders badges must never
 * acknowledge them, or opening the grid would silently eat the ceremony the user
 * was about to be shown. Claiming happens in exactly one place: the session route,
 * through `claimAwardsNow`.
 */
export function useBadgeStates(): BadgeState[] {
  const progress = useSyncExternalStore(
    bibleProgressStore.subscribe,
    bibleProgressStore.getAll,
    bibleProgressStore.getAll,
  );
  const records = useSyncExternalStore(subscribeHistory, getRecords, getRecords);
  const code = useTranslation();
  const previewAll = useAppSettings().previewAllBadges;

  return useMemo(() => {
    const states = evaluateBadges({ records, progress, code });
    return previewAll ? previewEarned(states) : states;
  }, [code, previewAll, progress, records]);
}

export type BadgeSummary = {
  earned: number;
  total: number;
  byFamily: Record<BadgeFamily, { earned: number; total: number }>;
  /** Most recently acknowledged first — what a card shows so it always has
   * something current on it. Badges earned before the acknowledgement store
   * existed all share one backfill timestamp, which is honest: the app genuinely
   * does not know when they happened. */
  recent: BadgeState[];
  /** The nearest unearned badge, measured by how much of its criterion is done.
   * "Knowing what's next is motivation; hiding it is a nag." */
  next: BadgeState | null;
};

export function useBadgeSummary(recentCount = 3): BadgeSummary {
  const states = useBadgeStates();
  const awards = useAwards();

  return useMemo(() => {
    const byFamily = {
      territory: { earned: 0, total: BADGE_TOTALS.territory },
      distance: { earned: 0, total: BADGE_TOTALS.distance },
      feat: { earned: 0, total: BADGE_TOTALS.feat },
      streak: { earned: 0, total: BADGE_TOTALS.streak },
    } satisfies Record<BadgeFamily, { earned: number; total: number }>;

    const earnedStates: BadgeState[] = [];
    let closest: BadgeState | null = null;
    let closestRatio = -1;
    /** The first rung of the Distance ladder that is still unearned. The fallback
     * for a reader who has not started anything: with every badge at zero, "most
     * progressed" has no answer, and a card with nothing on it is worse than one
     * that says what the very first badge is. */
    let firstRung: BadgeState | null = null;

    for (const state of states) {
      if (state.earned) {
        byFamily[state.badge.family].earned += 1;
        earnedStates.push(state);
        continue;
      }
      if (firstRung == null && state.badge.family === 'distance') firstRung = state;
      // Prefer a badge actually under way. A hundred untouched books all sit at
      // zero, and picking one of them would be arbitrary.
      const ratio = state.target === 0 ? 0 : state.current / state.target;
      if (ratio > closestRatio && ratio > 0) {
        closestRatio = ratio;
        closest = state;
      }
    }

    const recent = earnedStates
      .slice()
      .sort((a, b) => (awards.get(b.badge.id)?.t ?? 0) - (awards.get(a.badge.id)?.t ?? 0))
      .slice(0, Math.max(0, recentCount));

    return {
      earned: earnedStates.length,
      total: BADGE_TOTALS.all,
      byFamily,
      recent,
      next: closest ?? firstRung,
    };
  }, [awards, recentCount, states]);
}
