/**
 * The Lexicon — the collectible vocabulary of the KJV.
 *
 * PURE module: no React, no `services/`, no react-native. `scripts/test-lexicon.ts`
 * runs it under bun.
 *
 * ## The one rule that matters
 *
 * **Rarity is measured, not assigned.** Every tier boundary below is a count
 * over `KJV_verses`, produced by `scripts/build-lexicon.ts`. That is what makes
 * the pitch honest: *there are {@link LEXICON_TOTALS.singular} words in the
 * Bible that appear exactly once, and the only way to find one is to say it out
 * loud.* A curated "these feel rare" list could not support that sentence.
 *
 * Rarity is DERIVED here rather than baked into the generated table, for the
 * same reason `types/history.ts` forbids persisted scores: moving a tier
 * boundary should be a one-line change, not a migration.
 */

import { normalizeToken } from '../passage-text';
import { LEXICON, LEXICON_TOTALS, SUITS, type LexiconRow, type SuitId } from './entries.generated';

export { LEXICON_TOTALS, SUITS, type SuitId };

export type Rarity = 'common' | 'uncommon' | 'rare' | 'singular';

/** Widest tier first, so `rarityOf` can return on the first match. */
export const RARITY_ORDER: readonly Rarity[] = ['singular', 'rare', 'uncommon', 'common'];

export type LexiconEntry = {
  /** The lookup key: the display word run through the teleprompter's own
   * normalizer. Discovery matches on this and nothing else. */
  norm: string;
  /** As it appears in the text — "Melchizedek", "walketh". */
  word: string;
  suit: SuitId;
  /** Times it appears in the whole KJV. A corpus fact, not a score. */
  occurrences: number;
  /** Where it first appears, in canonical order. */
  first: { book: number; chapter: number; verse: number };
};

/**
 * Tier boundaries. Chosen so the top tier is a genuine find rather than a
 * participation award: at ≥100 occurrences a word is unavoidable, and at
 * exactly 1 it can only be found by reading the verse it lives in.
 */
export function rarityOf(occurrences: number): Rarity {
  if (occurrences <= 1) return 'singular';
  if (occurrences < 20) return 'rare';
  if (occurrences < 100) return 'uncommon';
  return 'common';
}

function toEntry(row: LexiconRow): LexiconEntry {
  return {
    norm: normalizeToken(row[0]),
    word: row[0],
    suit: SUITS[row[1]] ?? 'name',
    occurrences: row[2],
    first: { book: row[3], chapter: row[4], verse: row[5] },
  };
}

let index: Map<string, LexiconEntry> | null = null;

/**
 * Lazily built so the cost lands on the first Lexicon or reading screen rather
 * than on app launch. One pass over ~4,200 rows; the map is then permanent.
 */
export function lexiconIndex(): ReadonlyMap<string, LexiconEntry> {
  if (index) return index;
  const map = new Map<string, LexiconEntry>();
  for (const row of LEXICON) {
    const entry = toEntry(row);
    if (entry.norm) map.set(entry.norm, entry);
  }
  index = map;
  return index;
}

/** The entry for a token as it appears on screen, or undefined. Takes the RAW
 * token and normalizes it here, so no call site can normalize differently. */
export function entryForToken(token: string): LexiconEntry | undefined {
  const norm = normalizeToken(token);
  return norm ? lexiconIndex().get(norm) : undefined;
}

export function entryFor(norm: string): LexiconEntry | undefined {
  return lexiconIndex().get(norm);
}

let bySuit: Map<SuitId, LexiconEntry[]> | null = null;

/** Every entry in a suit, alphabetical. */
export function entriesInSuit(suit: SuitId): readonly LexiconEntry[] {
  if (!bySuit) {
    const map = new Map<SuitId, LexiconEntry[]>();
    for (const id of SUITS) map.set(id, []);
    for (const entry of lexiconIndex().values()) map.get(entry.suit)!.push(entry);
    for (const list of map.values()) list.sort((a, b) => a.word.localeCompare(b.word));
    bySuit = map;
  }
  return bySuit.get(suit) ?? [];
}

/**
 * An undiscovered entry, redacted to its SHAPE: first letter, last letter, and
 * a middle dot per letter between — `Melchizedek` → `M·········k`.
 *
 * This is the design decision worth defending hardest. A padlock says *you
 * don't have this*. A silhouette says *there is something specific here and you
 * can almost see it* — and it teaches word length, which is exactly the tell
 * that makes you notice the word when you finally read it aloud
 * (`docs/plan/06-design-philosophy.md` §4: the one sanctioned exception to
 * "nothing is a mystery", and it works precisely because it reveals rather than
 * withholds).
 */
export function redact(word: string): string {
  if (word.length <= 1) return word;
  if (word.length === 2) return `${word[0]}·`;
  return `${word[0]}${'·'.repeat(word.length - 2)}${word[word.length - 1]}`;
}

export const SUIT_LABELS: Record<SuitId, string> = {
  name: 'Names',
  place: 'Places',
  word: 'Words',
  relic: 'Relics',
};

/** What each suit collects, for the empty state and the collection header. */
export const SUIT_CAPTIONS: Record<SuitId, string> = {
  name: 'People of the Bible',
  place: 'Cities, rivers, regions',
  word: 'Archaic KJV vocabulary',
  relic: 'Objects and creatures',
};

export function suitTotal(suit: SuitId): number {
  return LEXICON_TOTALS.bySuit[SUITS.indexOf(suit)] ?? 0;
}
