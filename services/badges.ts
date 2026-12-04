/**
 * The app's one badge acknowledgement store, plus the backfill that keeps an
 * upgrading user from being ambushed.
 *
 * ## The backfill
 *
 * Badge earned-ness is derived from history that already exists, which means the
 * very first evaluation after this feature ships can legitimately report dozens
 * of earned badges — Genesis, First Words, Featherweight, Faithful — all of them
 * true, none of them news. Firing eighty ceremonies at that user would be
 * absurd, and silently swallowing genuinely new ones forever would be worse.
 *
 * So exactly once, guarded by `META_KEY.badgesBackfilled`, everything currently
 * earned is marked acknowledged with no ceremony. After that, an earned badge
 * with no acknowledgement is by definition new, and gets its moment.
 *
 * Deliberately NOT touched by `clearHistory()`: `lib/history-store.ts`'s
 * `clearAll` is an allow-list of `s/`, `q/`, `w/` and three meta keys, so `bg/`
 * survives — same as lexicon discoveries. Erasing practice history should not
 * un-earn a book you read aloud.
 */

import type { TranslationCode } from '@/lib/bible/canon';
import { META_KEY } from '@/lib/history-schema';
import {
  ceremonyRank,
  createAwardStore,
  earnedIds,
  evaluateBadges,
  type BadgeState,
} from '@/lib/badges';
import { bibleProgressStore } from './bible-progress';
import { kv } from './kv';
import { getRecords } from './session-history';

export const awardStore = createAwardStore({
  kv,
  onWarn: (message, detail) => console.warn(message, detail),
});

function isBackfilled(): boolean {
  return kv.getBoolean(META_KEY.badgesBackfilled) === true;
}

function markBackfilled(): void {
  try {
    kv.set(META_KEY.badgesBackfilled, true);
    // Write-then-verify. If the flag does not stick, the next launch backfills
    // again — which is harmless and idempotent — rather than mistaking history
    // for news.
    if (kv.getBoolean(META_KEY.badgesBackfilled) !== true) {
      console.warn('[badges] backfill flag did not verify');
    }
  } catch (error) {
    console.warn('[badges] failed to persist the backfill flag', error);
  }
}

/**
 * Reconciles the derived states against what has been acknowledged, and returns
 * the badges that deserve a ceremony — newest-earned last, so the queue ends on
 * the biggest thing that happened.
 *
 * Call it after any write that could change earned-ness (a finished chapter).
 * It is idempotent: a second call with the same states returns nothing, because
 * the first call acknowledged them.
 */
export function claimNewAwards(states: readonly BadgeState[]): BadgeState[] {
  const earned = earnedIds(states);

  if (!isBackfilled()) {
    awardStore.acknowledgeAll(earned);
    markBackfilled();
    return [];
  }

  const fresh = states
    .filter((state) => state.earned && !awardStore.has(state.badge.id))
    // Ascending significance: a first-ever Psalm 117 earns Featherweight AND
    // First Words, and the queue should end on the larger of the two.
    .sort((a, b) => ceremonyRank(a.badge) - ceremonyRank(b.badge));

  // Acknowledge before returning. The ceremony is a presentation detail; if the
  // app is killed mid-animation the badge stays earned and simply does not
  // replay, which is the failure mode that annoys nobody.
  awardStore.acknowledgeAll(fresh.map((state) => state.badge.id));
  return fresh;
}

/**
 * Evaluates and claims against the stores **as they are right now**, rather than
 * against whatever a React render last saw.
 *
 * This is called from the session route the instant a chapter lands, one tick
 * after the record and the verse bitmap were written. A `useSyncExternalStore`
 * value captured in that callback's closure is a render behind, which would miss
 * the very badge the chapter just earned — the one case that matters most.
 */
export function claimAwardsNow(code: TranslationCode): BadgeState[] {
  return claimNewAwards(
    evaluateBadges({ records: getRecords(), progress: bibleProgressStore.getAll(), code }),
  );
}

/**
 * Marks everything already earned as seen, once, at launch.
 *
 * Without this the first chapter finished after installing this build would fire
 * a ceremony for every badge the user's existing history had quietly satisfied —
 * and, worse, would swallow the one they actually just earned inside that crowd.
 * Idempotent and cheap after the first run: one boolean read.
 */
export function backfillBadges(code: TranslationCode): void {
  if (isBackfilled()) return;
  claimAwardsNow(code);
}
