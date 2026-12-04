/**
 * "Up next" — the four chapters Home offers, derived from the same rollup the
 * Bible tab reads. PURE: no React, no `services/`, so `scripts/test-bible.ts`
 * exercises the selection rules without a device.
 *
 * The picks are deliberately *specific* rather than a generic "next chapter"
 * list, because the honest denominators are what make this app's progress mean
 * something (`docs/plan/06-design-philosophy.md` §3):
 *
 *   1. `continue`   — the chapter you are part-way through.
 *   2. `next`       — the first unfinished chapter after it, in canon order.
 *   3. `short`      — the shortest unread chapter in the book you're in. 68
 *                     chapters are under a minute; a one-tap win on a bad day
 *                     is worth more than a nag.
 *   4. `unfinished` — the chapter you started longest ago and never finished.
 *
 * Slot 4 is a stand-in for Lane B §2.3's "a hunt" (the unread chapter with the
 * most undiscovered Singular lexicon entries). That needs the corpus rarity
 * table built in Phase 10; until it exists there is no honest way to compute
 * it, so this ships a pick that comes from data the app actually has.
 */

import { BOOKS, bookById, type TranslationCode } from './canon';
import { CHAPTER_STATS } from './chapter-stats.generated';
import { chapterPassageId, type BibleRef } from './ref';
import type { BibleRollup, ChapterRollup } from './rollup';

export type UpNextKind = 'continue' | 'next' | 'short' | 'unfinished';

export type UpNextItem = {
  kind: UpNextKind;
  ref: BibleRef;
  /** "Genesis 1". */
  title: string;
  /** Words in the chapter, for the caller's duration formatting. */
  words: number;
  /** Words still unspoken, prorated by verse coverage. Equals `words` when
   * nothing has been read. */
  wordsLeft: number;
  /** Verse to open at when the chapter is part-read; absent means from verse 1. */
  fromVerse?: number;
};

function statOf(ref: BibleRef): readonly [number, number] | undefined {
  return CHAPTER_STATS[ref.code]?.[ref.book - 1]?.[ref.chapter - 1];
}

function wordsOf(ref: BibleRef): number {
  return statOf(ref)?.[1] ?? 0;
}

function chapterOf(rollup: BibleRollup, ref: BibleRef): ChapterRollup | undefined {
  return rollup.byChapter.get(chapterPassageId(ref));
}

function isComplete(rollup: BibleRollup, ref: BibleRef): boolean {
  return chapterOf(rollup, ref)?.complete === true;
}

/** The canonical successor: next chapter, else chapter 1 of the next book,
 * else null at Revelation 22. */
export function nextRef(ref: BibleRef): BibleRef | null {
  const book = bookById(ref.book);
  if (!book) return null;
  if (ref.chapter < book.chapters) return { ...ref, chapter: ref.chapter + 1 };
  const following = BOOKS.find((candidate) => candidate.id === ref.book + 1);
  return following ? { code: ref.code, book: following.id, chapter: 1 } : null;
}

/** First chapter at or after `start` that isn't complete, scanning forward to
 * Revelation 22 and then wrapping to Genesis 1. Returns null only when every
 * chapter in the translation is complete — which is the whole Bible. */
export function firstUnfinished(
  rollup: BibleRollup,
  code: TranslationCode,
  start: BibleRef,
): BibleRef | null {
  const scan = (from: BibleRef, stopAt: BibleRef | null): BibleRef | null => {
    let cursor: BibleRef | null = from;
    while (cursor) {
      if (stopAt && cursor.book === stopAt.book && cursor.chapter === stopAt.chapter) return null;
      if (!isComplete(rollup, cursor)) return cursor;
      cursor = nextRef(cursor);
    }
    return null;
  };
  return scan(start, null) ?? scan({ code, book: 1, chapter: 1 }, start);
}

function toItem(
  rollup: BibleRollup,
  ref: BibleRef,
  kind: UpNextKind,
): UpNextItem {
  const book = bookById(ref.book);
  const words = wordsOf(ref);
  const chapter = chapterOf(rollup, ref);
  const verseCount = statOf(ref)?.[0] ?? 0;
  const read = chapter?.versesRead ?? 0;
  // Prorated by verses, not words: the coverage bitmap tracks verses, and a
  // verse-weighted estimate is the closest honest answer without re-tokenizing.
  const fraction = verseCount > 0 ? Math.min(1, read / verseCount) : 0;
  const furthest = chapter?.furthestVerse ?? 0;
  return {
    kind,
    ref,
    title: `${book?.name ?? ''} ${ref.chapter}`.trim(),
    words,
    wordsLeft: Math.round(words * (1 - fraction)),
    fromVerse: furthest > 0 && furthest < verseCount ? furthest + 1 : undefined,
  };
}

/** Shortest chapter in `bookId` with no verses read at all. */
function shortestUnread(
  rollup: BibleRollup,
  code: TranslationCode,
  bookId: number,
): BibleRef | null {
  const book = bookById(bookId);
  if (!book) return null;
  let best: BibleRef | null = null;
  let bestWords = Infinity;
  for (let chapter = 1; chapter <= book.chapters; chapter += 1) {
    const ref: BibleRef = { code, book: bookId, chapter };
    if ((chapterOf(rollup, ref)?.versesRead ?? 0) > 0) continue;
    const words = wordsOf(ref);
    if (words > 0 && words < bestWords) {
      bestWords = words;
      best = ref;
    }
  }
  return best;
}

/** Started, not finished, longest ago. */
function stalest(rollup: BibleRollup, code: TranslationCode): BibleRef | null {
  let best: BibleRef | null = null;
  let bestAt = Infinity;
  for (const chapter of rollup.byChapter.values()) {
    if (chapter.ref.code !== code) continue;
    if (chapter.complete || chapter.versesRead === 0) continue;
    const at = chapter.lastReadAt ?? 0;
    if (at < bestAt) {
      bestAt = at;
      best = chapter.ref;
    }
  }
  return best;
}

const PSALMS = 19;

/**
 * Up to four picks, in the order Home renders them, deduplicated by chapter —
 * a fresh install has read nothing, so `continue` and `next` would otherwise
 * both resolve to Genesis 1.
 */
export function upNext(rollup: BibleRollup, code: TranslationCode): UpNextItem[] {
  const anchor = rollup.lastRead?.ref ?? { code, book: 1, chapter: 1 };
  const continueRef = isComplete(rollup, anchor)
    ? firstUnfinished(rollup, code, nextRef(anchor) ?? { code, book: 1, chapter: 1 })
    : anchor;

  const items: UpNextItem[] = [];
  const seen = new Set<string>();
  const push = (ref: BibleRef | null, kind: UpNextKind) => {
    if (!ref) return;
    const id = chapterPassageId(ref);
    if (seen.has(id)) return;
    seen.add(id);
    items.push(toItem(rollup, ref, kind));
  };

  push(continueRef, 'continue');

  const after = continueRef ? nextRef(continueRef) : null;
  push(after ? firstUnfinished(rollup, code, after) : null, 'next');

  const currentBook = continueRef?.book ?? 1;
  push(shortestUnread(rollup, code, currentBook) ?? shortestUnread(rollup, code, PSALMS), 'short');

  push(stalest(rollup, code), 'unfinished');

  return items;
}
