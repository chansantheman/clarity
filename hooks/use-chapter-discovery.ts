import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { LexiconEntry } from '@/lib/lexicon';
import { chapterHits, isSpokenStep } from '@/lib/lexicon/discovery';
import { verseIndexAt, type ChapterPassage } from '@/lib/bible/chapter-passage';
import type { BibleRef } from '@/lib/bible/ref';
import { discoveryStore } from '@/services/lexicon';

/** One chip on screen at a time, drained at this rate so a genealogy verse
 * ("and Salah begat Eber, and Eber begat Peleg…") announces rather than
 * strobes. */
const DRAIN_MS = 2_400;

/** How long the flare state stays set. Comfortably longer than the animation
 * itself, so the word is never left mid-ignition. */
const FLARE_MS = 900;

/**
 * The discovery mechanic.
 *
 * ## The rule
 *
 * **A word is discovered when the recognition frontier crosses it, cleanly.**
 * You have to say it out loud — not tap it, not scroll past it, not "complete
 * the chapter". That single rule is why this app's speech engine is the reason
 * the game works, and why no other Bible app can copy it: the reward is
 * downstream of the actual practice, never of merely opening the app
 * (`docs/plan/06-design-philosophy.md` §3 — the strongest anti-engagement-loop
 * property the design has).
 *
 * ## What "cleanly" means, and why it is defined here rather than at scoring
 *
 * The spec says the verdict must not be `omitted`. Verdicts only exist after
 * the session ends and the aligner has run — but the chip has to fire *now*, in
 * the moment, or it isn't a moment. So the live approximation is the frontier's
 * own step size: when the frontier moves from word `a` to word `b`, word `a`
 * was spoken iff `b === a + 1`. A jump of more than one means the aligner
 * skipped ahead over words the recognizer never heard, and those are exactly
 * the ones that would come back `omitted`.
 *
 * The asymmetry is deliberate. Under-firing costs a user one find they will get
 * on the next read; over-firing hands them a word they never said, which breaks
 * the only promise this mechanic makes. When in doubt, do not award it.
 *
 * A `mispronounced` word still counts. Nobody is losing Mahershalalhashbaz on a
 * technicality.
 */
export type ChapterDiscovery = {
  /** Feed the reading session's frontier index here. */
  onFrontier: (wordIndex: number) => void;
  /** Call when the chapter finishes, so its final word can still be found. */
  onChapterEnd: (finalWordIndex: number) => void;
  /** Word index → entry for this chapter, so the teleprompter can colour them. */
  hits: ReadonlyMap<number, LexiconEntry>;
  /** The word index that was just banked, for the teleprompter's flare. Clears
   * itself so the same word cannot re-ignite on an unrelated re-render. */
  flareIndex: number | null;
  /** The chip currently on screen, or null. */
  current: LexiconEntry | null;
  /** Everything found in THIS sitting, oldest first — the completion sheet's
   * haul. Never includes a word that was already in the collection. */
  found: LexiconEntry[];
};

export function useChapterDiscovery(
  ref: BibleRef | null,
  chapter: ChapterPassage | null,
): ChapterDiscovery {
  /** Word index → entry, for this chapter. See `lib/lexicon/discovery.ts`. */
  const hits = useMemo(
    () => (chapter ? chapterHits(chapter.passage.text) : new Map<number, LexiconEntry>()),
    [chapter],
  );

  const previous = useRef(-1);
  const [queue, setQueue] = useState<LexiconEntry[]>([]);
  const [current, setCurrent] = useState<LexiconEntry | null>(null);
  const [found, setFound] = useState<LexiconEntry[]>([]);
  const [flareIndex, setFlareIndex] = useState<number | null>(null);

  // A new chapter is a clean slate; the frontier restarts from the top.
  useEffect(() => {
    previous.current = -1;
    setQueue([]);
    setCurrent(null);
    setFound([]);
    setFlareIndex(null);
  }, [chapter]);

  const bank = useCallback(
    (wordIndex: number) => {
      const entry = hits.get(wordIndex);
      if (!entry || !ref) return;
      const verseIndex = verseIndexAt(chapter!, wordIndex);
      const verse = verseIndex >= 0 ? chapter!.verses[verseIndex].verse : 1;
      // `discover` returns false when it was already in the collection, which is
      // what makes a re-read fire no duplicate chips — the store is the single
      // source of truth for "is this new", not any state in this hook.
      if (discoveryStore.discover(entry.norm, { book: ref.book, chapter: ref.chapter, verse })) {
        setQueue((q) => [...q, entry]);
        setFound((f) => [...f, entry]);
        setFlareIndex(wordIndex);
      }
    },
    [chapter, hits, ref],
  );

  const onFrontier = useCallback(
    (wordIndex: number) => {
      const from = previous.current;
      previous.current = wordIndex;
      if (isSpokenStep(from, wordIndex)) bank(from);
    },
    [bank],
  );

  const onChapterEnd = useCallback(
    (finalWordIndex: number) => {
      // The frontier never advances PAST the last word, so without this the
      // final word of every chapter would be undiscoverable.
      if (finalWordIndex >= 0 && finalWordIndex === previous.current) bank(finalWordIndex);
    },
    [bank],
  );

  // Drain: show one, hold it, then take the next.
  useEffect(() => {
    if (current != null || queue.length === 0) return;
    setCurrent(queue[0]);
    setQueue((q) => q.slice(1));
  }, [current, queue]);

  useEffect(() => {
    if (current == null) return;
    const timer = setTimeout(() => setCurrent(null), DRAIN_MS);
    return () => clearTimeout(timer);
  }, [current]);

  useEffect(() => {
    if (flareIndex == null) return;
    const timer = setTimeout(() => setFlareIndex(null), FLARE_MS);
    return () => clearTimeout(timer);
  }, [flareIndex]);

  return { onFrontier, onChapterEnd, hits, flareIndex, current, found };
}
