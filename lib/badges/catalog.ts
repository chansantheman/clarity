/**
 * The badge catalog — every badge that exists, and the criterion for each.
 *
 * PURE module. Runtime imports are relative (`./`, `../`) and `@/` appears only
 * on type-only imports, which are erased — the same convention
 * `lib/lexicon/discovery-store.ts` follows, and the reason
 * `scripts/test-badges.ts` runs under bun with no Metro.
 *
 * ## Four families, and why there is exactly one streak badge
 *
 * `docs/plan/06-design-philosophy.md` §3 is the constraint: **score the
 * scripture, not the person.** Territory, Distance and Feats all describe text
 * that was spoken aloud, with a real and finite denominator — 66 books, 1,189
 * chapters. The streak describes the *person*, which is why it gets exactly one
 * badge (`Faithful`, 30 days) and no 3/7/14/60/100 ladder. The streak still
 * exists — it is in `HeaderActions` on every screen — it is simply not the game.
 *
 * ## Every criterion is a string on the badge, earned or not
 *
 * `criterion` is rendered as the caption under *every* tile, including unearned
 * ones. There are no mystery badges here: "knowing what's next is motivation;
 * hiding it is a nag" (`docs/plan/03-product-ux.md` §5.6). That is also why
 * every badge carries a `target` — the rim of an unearned seal is a real meter
 * against a real denominator, not a padlock.
 *
 * ## No art in this file
 *
 * A badge names a *division* (`art`) and the component layer resolves it to a
 * gradient from `constants/bible-art.ts`. Keeping the mapping there is what lets
 * this module stay pure, and it means the 66 Territory badges inherit the exact
 * gradients the Bible tab already groups its books by — so a badge looks like
 * where it came from.
 */

import { BOOKS, TOTAL_CHAPTERS } from '../bible/canon';
import type { BibleDivisionId } from '@/constants/bible-art';

export type BadgeFamily = 'territory' | 'distance' | 'feat' | 'streak';

/** Lucide icon names, verified present in
 * `node_modules/lucide-react-native/dist/types/icons`. The component layer maps
 * these to components; a bare string keeps this module free of React. */
export type BadgeIconKey =
  | 'pen-line'
  | 'feather'
  | 'git-branch'
  | 'sunrise'
  | 'moon'
  | 'rotate-cw'
  | 'book-marked'
  | 'flame'
  | 'footprints';

/** What is engraved on the seal's face. Territory badges are typographic — a
 * book abbreviation is more legible at 64pt than any glyph, and it means 66
 * distinct badges need zero new icons. */
export type BadgeMark =
  | { kind: 'text'; text: string }
  | { kind: 'icon'; icon: BadgeIconKey };

export type Badge = {
  /** Stable storage id. Never renamed — it is the MMKV key suffix. */
  id: string;
  family: BadgeFamily;
  /** The seal's name. */
  name: string;
  /** The criterion, shown whether or not it has been met. */
  criterion: string;
  /** The line the ceremony reads out. Present tense, about the scripture. */
  ceremonyLine: string;
  mark: BadgeMark;
  /** Which division's gradient the face wears. */
  art: BibleDivisionId;
  /** Denominator for the rim meter. 1 for a badge that is simply done or not. */
  target: number;
  /** Territory only: the book it belongs to. */
  book?: number;
};

/** 1-66, one per book. `divisionForBook` supplies the gradient, so a Territory
 * badge is the same colour as the division header the book sits under. */
function territoryBadges(): Badge[] {
  return BOOKS.map((book) => ({
    id: `territory:${book.id}`,
    family: 'territory' as const,
    name: book.name,
    criterion: `All ${book.chapters} ${book.chapters === 1 ? 'chapter' : 'chapters'} of ${book.name}`,
    ceremonyLine: `${book.name}, spoken.`,
    mark: { kind: 'text' as const, text: book.abbr.replace(/\s+/g, '').toUpperCase() },
    // Resolved from the book, not stored — see `badgeArt` in the component layer.
    art: 'law' as BibleDivisionId,
    target: book.chapters,
    book: book.id,
  }));
}

/**
 * The Distance ladder. Thresholds are fixed by
 * `docs/plan/00-PHASES.md` §11 and `03-product-ux.md` §5.6:
 * 1 → 10 → 50 → 100 → 250 → 500 → 1,189.
 *
 * The names stay plain on purpose. 500 is 42% of the Bible, not "halfway", and a
 * badge that overstates its own milestone is the small dishonesty that makes a
 * whole progression feel fake. The criterion carries the exact number against
 * the real denominator; the art escalates through the divisions instead.
 */
const DISTANCE: readonly { chapters: number; name: string; art: BibleDivisionId }[] = [
  { chapters: 1, name: 'First Words', art: 'law' },
  { chapters: 10, name: 'Ten Chapters', art: 'history' },
  { chapters: 50, name: 'Fifty Chapters', art: 'poetry' },
  { chapters: 100, name: 'The Hundred', art: 'major' },
  { chapters: 250, name: 'Long Haul', art: 'minor' },
  { chapters: 500, name: 'Five Hundred', art: 'paul' },
  { chapters: TOTAL_CHAPTERS, name: 'The Whole Thing', art: 'revelation' },
];

function distanceBadges(): Badge[] {
  return DISTANCE.map((tier) => ({
    id: `distance:${tier.chapters}`,
    family: 'distance' as const,
    name: tier.name,
    criterion: `${tier.chapters.toLocaleString()} of ${TOTAL_CHAPTERS.toLocaleString()} chapters spoken`,
    ceremonyLine:
      tier.chapters === TOTAL_CHAPTERS
        ? 'Every chapter of the Bible, spoken aloud.'
        : `${tier.chapters.toLocaleString()} chapters, spoken aloud.`,
    mark: { kind: 'text' as const, text: tier.chapters.toLocaleString() },
    art: tier.art,
    target: tier.chapters,
  }));
}

/**
 * Psalm 119 is the longest chapter in the Bible and Psalm 117 the shortest.
 * `Featherweight` is the joke badge everyone gets, and that is the point — it
 * signals the whole system is playful rather than judgmental
 * (`06-design-philosophy.md` §3).
 */
export const PSALM_119 = { book: 19, chapter: 119 } as const;
export const PSALM_117 = { book: 19, chapter: 117 } as const;
/** 1 Chronicles 1–9, the begat chapters. */
export const GENEALOGY = { book: 13, firstChapter: 1, lastChapter: 9 } as const;

/**
 * Dawn Patrol and Vigil are split at 4am rather than overlapping.
 *
 * §5.6 words them as "before 6am / after midnight", which would make one 1am
 * chapter earn both — two badges for one act, which cheapens both. Splitting the
 * night at 4am makes them mutually exclusive, and both criteria say their exact
 * window on the tile.
 */
export const VIGIL_HOURS = { from: 0, to: 4 } as const;
export const DAWN_HOURS = { from: 4, to: 6 } as const;

const FEATS: readonly Badge[] = [
  {
    id: 'feat:longhand',
    family: 'feat',
    name: 'Longhand',
    criterion: 'Finish Psalm 119 in one sitting',
    ceremonyLine: 'The longest chapter in the Bible, in one sitting.',
    mark: { kind: 'icon', icon: 'pen-line' },
    art: 'poetry',
    target: 1,
  },
  {
    id: 'feat:featherweight',
    family: 'feat',
    name: 'Featherweight',
    criterion: 'Finish Psalm 117, all 33 words of it',
    ceremonyLine: 'The shortest chapter in the Bible. Everyone gets this one.',
    mark: { kind: 'icon', icon: 'feather' },
    art: 'poetry',
    target: 1,
  },
  {
    id: 'feat:genealogist',
    family: 'feat',
    name: 'Genealogist',
    criterion: 'A chapter of 1 Chronicles 1–9 with no pauses',
    ceremonyLine: 'A whole genealogy, straight through, without stopping.',
    mark: { kind: 'icon', icon: 'git-branch' },
    art: 'history',
    target: 1,
  },
  {
    id: 'feat:dawn-patrol',
    family: 'feat',
    name: 'Dawn Patrol',
    criterion: 'Speak a chapter between 4am and 6am',
    ceremonyLine: 'A chapter before the day started.',
    mark: { kind: 'icon', icon: 'sunrise' },
    art: 'gospels',
    target: 1,
  },
  {
    id: 'feat:vigil',
    family: 'feat',
    name: 'Vigil',
    criterion: 'Speak a chapter between midnight and 4am',
    ceremonyLine: 'A chapter in the small hours.',
    mark: { kind: 'icon', icon: 'moon' },
    art: 'revelation',
    target: 1,
  },
  {
    id: 'feat:round-trip',
    family: 'feat',
    name: 'Round Trip',
    criterion: 'Finish the same chapter three times',
    ceremonyLine: 'The same chapter, three times over.',
    mark: { kind: 'icon', icon: 'rotate-cw' },
    art: 'general',
    target: 3,
  },
  {
    id: 'feat:cover-to-cover',
    family: 'feat',
    name: 'Cover to Cover',
    criterion: 'Every chapter of one book, in order, no skips',
    ceremonyLine: 'A whole book, in the order it was written.',
    mark: { kind: 'icon', icon: 'book-marked' },
    art: 'major',
    target: 1,
  },
];

/** The 30 days is the whole streak ladder. See the module header. */
export const FAITHFUL_DAYS = 30;

const STREAK: readonly Badge[] = [
  {
    id: 'streak:faithful',
    family: 'streak',
    name: 'Faithful',
    criterion: `${FAITHFUL_DAYS} days in a row`,
    ceremonyLine: `${FAITHFUL_DAYS} days in a row. The only streak badge there is.`,
    mark: { kind: 'icon', icon: 'flame' },
    art: 'gospels',
    target: FAITHFUL_DAYS,
  },
];

/** Every badge, grouped by family in display order. */
export const BADGES: readonly Badge[] = [
  ...territoryBadges(),
  ...distanceBadges(),
  ...FEATS,
  ...STREAK,
];

export const BADGE_FAMILIES: readonly BadgeFamily[] = [
  'territory',
  'distance',
  'feat',
  'streak',
];

export const FAMILY_LABELS: Record<BadgeFamily, string> = {
  territory: 'Territory',
  distance: 'Distance',
  feat: 'Feats',
  streak: 'Streak',
};

/** One line under the segmented control, so a family explains itself. */
export const FAMILY_CAPTIONS: Record<BadgeFamily, string> = {
  territory: 'One per book. 66 in all.',
  distance: `Chapters spoken, out of ${TOTAL_CHAPTERS.toLocaleString()}.`,
  feat: 'The odd corners of the canon.',
  streak: 'Exactly one. The streak is not the game.',
};

/** Denominators, counted from the catalog rather than written down — a literal
 * here becomes a lie the moment a badge is added. */
export const BADGE_TOTALS = {
  all: BADGES.length,
  territory: BADGES.filter((badge) => badge.family === 'territory').length,
  distance: BADGES.filter((badge) => badge.family === 'distance').length,
  feat: BADGES.filter((badge) => badge.family === 'feat').length,
  streak: BADGES.filter((badge) => badge.family === 'streak').length,
} as const;

export function badgesInFamily(family: BadgeFamily): readonly Badge[] {
  return BADGES.filter((badge) => badge.family === family);
}

export function badgeById(id: string): Badge | undefined {
  return BADGES.find((badge) => badge.id === id);
}

/**
 * Ceremony order when several badges land at once — and they do: a first-ever
 * Psalm 117 earns `Featherweight` and `First Words` in the same breath.
 *
 * Ascending significance, so the queue *ends* on the biggest thing that
 * happened. A finale that plays first is not a finale.
 */
export function ceremonyRank(badge: Badge): number {
  switch (badge.family) {
    case 'streak':
      return 0;
    case 'feat':
      return 1;
    case 'distance':
      // Within Distance, further is bigger.
      return 2 + badge.target / TOTAL_CHAPTERS;
    case 'territory':
      return 4;
  }
}
