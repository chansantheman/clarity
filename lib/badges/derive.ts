/**
 * Whether each badge has been earned — derived, never stored.
 *
 * PURE module; runs under bun in `scripts/test-badges.ts`.
 *
 * ## Nothing here is persisted
 *
 * `types/history.ts:37-40` is explicit that only raw measures are stored and
 * every consumer recomputes. Badges obey it: earned-ness falls out of the
 * `SessionRecord`s and the verse bitmaps that already exist, exactly as chapter
 * percent does. Changing a criterion therefore needs no migration and no
 * backfill — the next render simply answers differently.
 *
 * The one thing that genuinely cannot be derived is *whether the ceremony has
 * already been played*, and that is all `award-store.ts` keeps.
 *
 * ## Earned-ness must never regress
 *
 * Every criterion below is monotone in the history: it asks whether something
 * has *ever* happened, never whether it is happening now. That matters most for
 * the streak — `Faithful` reads the longest run ever, not the current one, so
 * missing a day cannot un-earn a badge. A reward that can be taken away is the
 * loss-framed mechanic `docs/plan/06-design-philosophy.md` §2 rules out.
 */

import { bibleRollup, type BibleRollup } from '../bible/rollup';
import { BOOKS, type TranslationCode } from '../bible/canon';
import type { ChapterProgress } from '../bible/progress-schema';
import { parseChapterPassageId } from '../bible/ref';
import { longestStreakRange } from '../stats';
import {
  BADGES,
  DAWN_HOURS,
  FAITHFUL_DAYS,
  GENEALOGY,
  PSALM_117,
  PSALM_119,
  VIGIL_HOURS,
  type Badge,
} from './catalog';
import type { SessionRecord } from '@/types/history';

export type BadgeState = {
  badge: Badge;
  earned: boolean;
  /**
   * Progress toward the criterion. `current` is capped at `target` so a rim
   * meter cannot overfill and a caption cannot read "1,240 of 1,189".
   */
  current: number;
  target: number;
};

export type BadgeInput = {
  records: readonly SessionRecord[];
  progress: ReadonlyMap<string, ChapterProgress>;
  code: TranslationCode;
};

/**
 * Local wall-clock hour of a record, using the offset snapshotted when it was
 * written.
 *
 * `tzOffsetMinutes` is `Date.getTimezoneOffset()`, positive west of UTC, so
 * subtracting it and reading UTC hours gives the hour the user actually saw.
 * Re-deriving from the device's current zone would let a flight retroactively
 * hand out (or revoke) `Vigil` — the same class of bug `recordDayKey` exists to
 * prevent for streaks.
 */
export function localHourOf(record: SessionRecord): number {
  const offset = record.tzOffsetMinutes ?? 0;
  return new Date(record.completedAt - offset * 60_000).getUTCHours();
}

/** Completed scripture readings in this translation, with their parsed ref. */
function scriptureCompletions(records: readonly SessionRecord[], code: TranslationCode) {
  const out: { record: SessionRecord; book: number; chapter: number }[] = [];
  for (const record of records) {
    if (record.mode !== 'scripture' || record.endedReason !== 'completed' || !record.passageId) continue;
    const ref = parseChapterPassageId(record.passageId);
    if (!ref || ref.code !== code) continue;
    out.push({ record, book: ref.book, chapter: ref.chapter });
  }
  return out;
}

function hasCompletion(
  completions: readonly { book: number; chapter: number }[],
  book: number,
  chapter: number,
): boolean {
  return completions.some((item) => item.book === book && item.chapter === chapter);
}

/**
 * How far into some book the reader has gone **in order, from chapter 1, with no
 * skips** — the longest such run across all 66 books, and the book it is in.
 *
 * "In order" is judged on *first* completion of each chapter, so re-reading
 * chapter 3 after chapter 4 does not retroactively break a run that was in order
 * when it happened. Ties on `completedAt` fall back to `seq`, the monotonic write
 * counter, because two chapters read back to back can share a millisecond and
 * `seq` is the only thing that survives a device clock jumping backwards
 * (`types/history.ts:47-51`).
 */
export function inOrderRun(
  records: readonly SessionRecord[],
  code: TranslationCode,
): { book: number; run: number; chapters: number } {
  const completions = scriptureCompletions(records, code);

  let best = { book: BOOKS[0].id, run: 0, chapters: BOOKS[0].chapters };

  for (const book of BOOKS) {
    // Earliest completion of each chapter of this book.
    const first = new Map<number, { at: number; seq: number }>();
    for (const item of completions) {
      if (item.book !== book.id) continue;
      const current = first.get(item.chapter);
      const candidate = { at: item.record.completedAt, seq: item.record.seq };
      if (
        current == null
        || candidate.at < current.at
        || (candidate.at === current.at && candidate.seq < current.seq)
      ) {
        first.set(item.chapter, candidate);
      }
    }
    if (first.size === 0) continue;

    // Walk forward from chapter 1 while each chapter was first finished no
    // earlier than the one before it.
    let run = 0;
    let previous: { at: number; seq: number } | null = null;
    for (let chapter = 1; chapter <= book.chapters; chapter += 1) {
      const entry = first.get(chapter);
      if (!entry) break;
      if (
        previous != null
        && (entry.at < previous.at || (entry.at === previous.at && entry.seq < previous.seq))
      ) {
        break;
      }
      previous = entry;
      run += 1;
    }

    if (run > best.run) best = { book: book.id, run, chapters: book.chapters };
  }

  return best;
}

/** Most times any single chapter has been finished straight through. */
function mostRepeats(rollup: BibleRollup): number {
  let most = 0;
  for (const chapter of rollup.byChapter.values()) {
    if (chapter.completions > most) most = chapter.completions;
  }
  return most;
}

function feature(badge: Badge, current: number, target = badge.target): BadgeState {
  const capped = Math.max(0, Math.min(current, target));
  return { badge, earned: capped >= target, current: capped, target };
}

/**
 * Every badge's state, in catalog order.
 *
 * One pass over the history feeds all 81 badges: the rollup is computed once,
 * the completion list once, the in-order run once. A per-badge scan would be 81
 * walks of the record store on every render of the grid.
 */
export function evaluateBadges(input: BadgeInput): BadgeState[] {
  const { records, progress, code } = input;
  const rollup = bibleRollup(records, progress, code);
  const completions = scriptureCompletions(records, code);

  const chaptersComplete = rollup.overall.chaptersComplete;
  const repeats = mostRepeats(rollup);
  const run = inOrderRun(records, code);
  const longestStreak = longestStreakRange(records)?.length ?? 0;

  const longhand = hasCompletion(completions, PSALM_119.book, PSALM_119.chapter);
  const featherweight = hasCompletion(completions, PSALM_117.book, PSALM_117.chapter);

  // A begat chapter with `pauseCount === 0`. An ABSENT pauseCount does not
  // count: records written before pause timings existed cannot support the
  // claim, and inferring "no pauses" from missing data would hand out a badge
  // nobody earned.
  const genealogist = completions.some(
    (item) =>
      item.book === GENEALOGY.book
      && item.chapter >= GENEALOGY.firstChapter
      && item.chapter <= GENEALOGY.lastChapter
      && item.record.pauseCount === 0,
  );

  const dawn = completions.some((item) => {
    const hour = localHourOf(item.record);
    return hour >= DAWN_HOURS.from && hour < DAWN_HOURS.to;
  });
  const vigil = completions.some((item) => {
    const hour = localHourOf(item.record);
    return hour >= VIGIL_HOURS.from && hour < VIGIL_HOURS.to;
  });

  const coverToCover = run.run >= run.chapters && run.run > 0;

  return BADGES.map((badge) => {
    switch (badge.family) {
      case 'territory': {
        const book = rollup.byBook.find((entry) => entry.book.id === badge.book);
        return feature(badge, book?.chaptersComplete ?? 0);
      }
      case 'distance':
        return feature(badge, chaptersComplete);
      case 'streak':
        return feature(badge, longestStreak, FAITHFUL_DAYS);
      case 'feat':
        switch (badge.id) {
          case 'feat:longhand':
            return feature(badge, longhand ? 1 : 0);
          case 'feat:featherweight':
            return feature(badge, featherweight ? 1 : 0);
          case 'feat:genealogist':
            return feature(badge, genealogist ? 1 : 0);
          case 'feat:dawn-patrol':
            return feature(badge, dawn ? 1 : 0);
          case 'feat:vigil':
            return feature(badge, vigil ? 1 : 0);
          case 'feat:round-trip':
            return feature(badge, repeats);
          case 'feat:cover-to-cover':
            // The meter shows how far into a book the reader has gone in order,
            // which is a truer "how close am I" than a 0/1 flag.
            return {
              badge,
              earned: coverToCover,
              current: run.run,
              target: run.chapters,
            };
          default:
            return feature(badge, 0);
        }
    }
  });
}

/** Ids of every earned badge — what the award store is diffed against. */
export function earnedIds(states: readonly BadgeState[]): string[] {
  return states.filter((state) => state.earned).map((state) => state.badge.id);
}

/** The next unearned rung of the Distance ladder, so the Bible-tab card can say
 * what is coming without naming a threshold in its own copy. Null once the whole
 * Bible has been spoken — at which point there is nothing further to promise. */
export function nextDistance(states: readonly BadgeState[]): BadgeState | null {
  return states.find((state) => state.badge.family === 'distance' && !state.earned) ?? null;
}
