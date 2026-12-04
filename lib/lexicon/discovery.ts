/**
 * The discovery RULE, separated from the React hook that drives it so it can be
 * exercised against real chapters under bun (`scripts/test-lexicon.ts`).
 *
 * PURE: no React, no `services/`, no react-native.
 */

import { tokenizePassage } from '../passage-text';
import { entryForToken, type LexiconEntry } from './index';

/**
 * Every lexicon entry in a chapter, by word index.
 *
 * Computed from the SAME tokenized text the teleprompter renders, rather than
 * from a precomputed hit list baked into the asset. A stored list would have to
 * be generated with an identical tokenizer and an identical verse join, and
 * would drift silently the moment either changed — and it could not survive a
 * session that starts part-way through a chapter, where every index shifts.
 * One pass over at most 2,423 words costs nothing and cannot drift, because it
 * reads the exact string on screen.
 */
export function chapterHits(text: string): Map<number, LexiconEntry> {
  const map = new Map<number, LexiconEntry>();
  const { words } = tokenizePassage(text);
  for (let i = 0; i < words.length; i += 1) {
    const entry = entryForToken(words[i]);
    if (entry) map.set(i, entry);
  }
  return map;
}

/**
 * Whether the word at `from` was actually SPOKEN, given that the recognition
 * frontier has moved to `to`.
 *
 * The spec's rule is "the verdict is not `omitted`", but verdicts only exist
 * after the session ends and the aligner has run — and the chip has to fire in
 * the moment or it is not a moment. So the live approximation is the frontier's
 * own step size: a single step means the word was heard; a jump means the
 * aligner skipped ahead over words the recognizer never got, which are exactly
 * the ones that come back `omitted`.
 *
 * The asymmetry is deliberate. Under-firing costs a find that the next read
 * will give back; over-firing hands someone a word they never said, which
 * breaks the only promise this mechanic makes.
 */
export function isSpokenStep(from: number, to: number): boolean {
  return from >= 0 && to === from + 1;
}
