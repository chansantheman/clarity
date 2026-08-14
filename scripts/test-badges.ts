/**
 * Self-tests for badges.
 *
 * Pure JS — run with:
 *   bun scripts/test-badges.ts
 *
 * Three things are worth proving. First, that the catalog's denominators are the
 * real ones — a Territory family of 65, or a Distance rung claiming a
 * denominator other than 1,189, would make every caption in the feature a lie.
 * Second, that each criterion fires on exactly the history that should fire it
 * and on nothing else, because a badge handed out by accident is worth less than
 * no badge. Third, that earned-ness is MONOTONE: no sequence of further reading
 * may un-earn something, which is the property that keeps this from being a
 * loss-framed mechanic.
 */

import { BOOKS, TOTAL_CHAPTERS } from '../lib/bible/canon';
import {
  BADGES,
  BADGE_FAMILIES,
  BADGE_TOTALS,
  FAITHFUL_DAYS,
  badgeById,
  badgesInFamily,
  ceremonyRank,
  createAwardStore,
  evaluateBadges,
  earnedIds,
  inOrderRun,
  localHourOf,
  parseAward,
  parseAwardKey,
  awardKey,
  AWARD_SCHEMA_VERSION,
  voiceprint,
  VOICEPRINT_BARS,
  type BadgeState,
} from '../lib/badges';
import { chapterKey, withVerseRead, type ChapterProgress } from '../lib/bible/progress-schema';
import { chapterPassageId } from '../lib/bible/ref';
import { CHAPTER_STATS } from '../lib/bible/chapter-stats.generated';
import { createMemoryKv } from '../lib/history-store';
import type { SessionRecord } from '../types/history';

let passed = 0;
let failed = 0;

function assert(condition: boolean, label: string, detail?: unknown) {
  if (condition) {
    passed++;
  } else {
    failed++;
    console.error(`  FAIL: ${label}`, detail !== undefined ? JSON.stringify(detail) : '');
  }
}

function assertEq<T>(actual: T, expected: T, label: string) {
  assert(
    JSON.stringify(actual) === JSON.stringify(expected),
    `${label} (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`,
  );
}

function section(name: string) {
  console.log(`\n== ${name}`);
}

// --- fixtures ---------------------------------------------------------------

const CODE = 'KJV' as const;
let seq = 0;

/** A completed scripture reading of one chapter. */
function reading(
  book: number,
  chapter: number,
  options: {
    at?: number;
    tz?: number;
    pauses?: number;
    endedReason?: SessionRecord['endedReason'];
  } = {},
): SessionRecord {
  seq += 1;
  return {
    v: 2,
    id: `r${seq}`,
    seq,
    completedAt: options.at ?? Date.UTC(2026, 0, 1, 12, 0, 0) + seq * 60_000,
    tzOffsetMinutes: options.tz ?? 0,
    mode: 'scripture',
    endedReason: options.endedReason ?? 'completed',
    passageId: chapterPassageId({ code: CODE, book, chapter }),
    durationMs: 240_000,
    accuracy: 90,
    fluency: 90,
    completeness: 100,
    intonation: 0,
    paceWpm: 130,
    targetWpm: 130,
    fillerCount: 0,
    pauseCount: options.pauses,
    source: 'live',
    wordCounts: { good: 100, mispronounced: 0, omitted: 0, inserted: 0 },
    challengingWords: [],
  };
}

function verseCount(book: number, chapter: number): number {
  return CHAPTER_STATS[CODE]?.[book - 1]?.[chapter - 1]?.[0] ?? 0;
}

/** Coverage for one fully-read chapter. */
function fullChapter(book: number, chapter: number): [string, ChapterProgress] {
  const total = verseCount(book, chapter);
  let value: ChapterProgress = { v: 1, f: total, r: '' };
  for (let verse = 1; verse <= total; verse += 1) value = withVerseRead(value, verse);
  return [chapterKey({ code: CODE, book, chapter }), value];
}

/** Coverage + records for a set of chapters, in the order given. */
function readChapters(chapters: readonly [number, number][], options: { pauses?: number } = {}) {
  const progress = new Map<string, ChapterProgress>();
  const records: SessionRecord[] = [];
  for (const [book, chapter] of chapters) {
    const [key, value] = fullChapter(book, chapter);
    progress.set(key, value);
    records.push(reading(book, chapter, options));
  }
  return { records, progress };
}

function evaluate(records: readonly SessionRecord[], progress: ReadonlyMap<string, ChapterProgress>) {
  return evaluateBadges({ records, progress, code: CODE });
}

function stateOf(states: readonly BadgeState[], id: string): BadgeState {
  const found = states.find((state) => state.badge.id === id);
  if (!found) throw new Error(`no such badge: ${id}`);
  return found;
}

function isEarned(states: readonly BadgeState[], id: string): boolean {
  return stateOf(states, id).earned;
}

// ---------------------------------------------------------------------------
section('the catalog is the real canon');
{
  assertEq(BADGE_TOTALS.territory, 66, 'one Territory badge per book');
  assertEq(BADGE_TOTALS.distance, 7, 'seven Distance rungs');
  assertEq(BADGE_TOTALS.streak, 1, 'EXACTLY one streak badge — the whole ladder');
  assertEq(BADGE_TOTALS.all, BADGES.length, 'the declared total matches the catalog');
  assertEq(
    BADGE_TOTALS.territory + BADGE_TOTALS.distance + BADGE_TOTALS.feat + BADGE_TOTALS.streak,
    BADGES.length,
    'every badge belongs to exactly one family',
  );

  const ids = new Set(BADGES.map((badge) => badge.id));
  assertEq(ids.size, BADGES.length, 'ids are unique — they are storage keys');

  assert(
    BADGES.every((badge) => badge.criterion.trim().length > 0),
    'EVERY badge states its criterion, earned or not — there are no mystery badges',
  );
  assert(
    BADGES.every((badge) => badge.target >= 1),
    'every badge has a real denominator',
  );
  assert(
    BADGES.every((badge) => parseAwardKey(awardKey(badge.id)) === badge.id),
    'every id round-trips through its storage key',
  );

  // Territory targets ARE the book chapter counts, not a copy of them.
  const territoryMismatch = badgesInFamily('territory').filter((badge) => {
    const book = BOOKS.find((entry) => entry.id === badge.book);
    return !book || book.chapters !== badge.target;
  });
  assertEq(territoryMismatch.length, 0, 'each Territory target is its book’s chapter count');

  const distance = badgesInFamily('distance');
  assertEq(distance[0].target, 1, 'the Distance ladder starts at one chapter');
  assertEq(
    distance[distance.length - 1].target,
    TOTAL_CHAPTERS,
    'and ends at the whole Bible, 1,189',
  );
  assert(
    distance.every((badge, index) => index === 0 || badge.target > distance[index - 1].target),
    'the Distance ladder strictly ascends',
  );
  assert(
    distance.every((badge) => badge.criterion.includes('1,189')),
    'every Distance criterion names the real denominator',
  );

  assertEq(BADGE_FAMILIES.length, 4, 'four families');
  assert(
    BADGE_FAMILIES.every((family) => badgesInFamily(family).length > 0),
    'no family is empty',
  );
  assertEq(badgeById('streak:faithful')?.target, FAITHFUL_DAYS, 'Faithful is 30 days');
}

// ---------------------------------------------------------------------------
section('nothing is earned by an empty history');
{
  const states = evaluate([], new Map());
  assertEq(earnedIds(states).length, 0, 'a fresh install has earned nothing');
  assert(
    states.every((state) => state.current === 0),
    'and every meter reads zero',
  );
  assertEq(states.length, BADGES.length, 'every badge still has a state');
}

// ---------------------------------------------------------------------------
section('Territory unlocks on the whole book, never on part of it');
{
  // Obadiah (book 31) is one chapter — the cheapest whole book in the Bible.
  const one = readChapters([[31, 1]]);
  const states = evaluate(one.records, one.progress);
  assert(isEarned(states, 'territory:31'), 'reading all of Obadiah earns Obadiah');
  assert(!isEarned(states, 'territory:1'), 'and does not earn Genesis');

  // Ruth is four chapters; three is not a book.
  const partial = readChapters([[8, 1], [8, 2], [8, 3]]);
  const partialStates = evaluate(partial.records, partial.progress);
  assert(!isEarned(partialStates, 'territory:8'), 'three of Ruth’s four chapters earns nothing');
  assertEq(stateOf(partialStates, 'territory:8').current, 3, 'but the meter says 3');
  assertEq(stateOf(partialStates, 'territory:8').target, 4, 'out of 4');

  const whole = readChapters([[8, 1], [8, 2], [8, 3], [8, 4]]);
  assert(isEarned(evaluate(whole.records, whole.progress), 'territory:8'), 'the fourth earns it');
}

// ---------------------------------------------------------------------------
section('Distance counts real chapters against the real 1,189');
{
  const one = readChapters([[31, 1]]);
  const states = evaluate(one.records, one.progress);
  assert(isEarned(states, 'distance:1'), 'one chapter earns First Words');
  assert(!isEarned(states, 'distance:10'), 'and not the next rung');
  assertEq(stateOf(states, 'distance:10').current, 1, 'whose meter reads 1');
  assertEq(stateOf(states, 'distance:10').target, 10, 'of 10');
  assertEq(
    stateOf(states, `distance:${TOTAL_CHAPTERS}`).target,
    TOTAL_CHAPTERS,
    'the last rung is the whole Bible',
  );

  // Ten distinct chapters of Psalms.
  const ten = readChapters(Array.from({ length: 10 }, (_, i) => [19, i + 1] as [number, number]));
  const tenStates = evaluate(ten.records, ten.progress);
  assert(isEarned(tenStates, 'distance:10'), 'ten chapters earns Ten Chapters');
  assertEq(stateOf(tenStates, 'distance:50').current, 10, 'and the next meter reads 10');

  // A chapter read three times is ONE chapter of the Bible.
  const repeated = readChapters([[31, 1]]);
  const thrice = {
    records: [...repeated.records, reading(31, 1), reading(31, 1)],
    progress: repeated.progress,
  };
  assertEq(
    stateOf(evaluate(thrice.records, thrice.progress), 'distance:10').current,
    1,
    're-reading does NOT inflate Distance — it counts chapters covered, not readings',
  );
}

// ---------------------------------------------------------------------------
section('the feats fire on exactly what they claim');
{
  // Longhand — Psalm 119.
  const psalm119 = readChapters([[19, 119]]);
  assert(
    isEarned(evaluate(psalm119.records, psalm119.progress), 'feat:longhand'),
    'finishing Psalm 119 earns Longhand',
  );
  const psalm118 = readChapters([[19, 118]]);
  assert(
    !isEarned(evaluate(psalm118.records, psalm118.progress), 'feat:longhand'),
    'Psalm 118 does not',
  );

  // Featherweight — Psalm 117, the joke badge everyone gets.
  const psalm117 = readChapters([[19, 117]]);
  const light = evaluate(psalm117.records, psalm117.progress);
  assert(isEarned(light, 'feat:featherweight'), 'Psalm 117 earns Featherweight');
  assert(isEarned(light, 'distance:1'), 'and First Words in the same breath');

  // An ABANDONED reading is not a completion.
  const abandoned = {
    records: [reading(19, 117, { endedReason: 'abandoned' })],
    progress: new Map([fullChapter(19, 117)]),
  };
  assert(
    !isEarned(evaluate(abandoned.records, abandoned.progress), 'feat:featherweight'),
    'a reading that was abandoned earns no feat, whatever the coverage says',
  );

  // Genealogist — 1 Chronicles 1-9 with pauseCount 0.
  const clean = readChapters([[13, 1]], { pauses: 0 });
  assert(
    isEarned(evaluate(clean.records, clean.progress), 'feat:genealogist'),
    '1 Chronicles 1 with no pauses earns Genealogist',
  );
  const paused = readChapters([[13, 1]], { pauses: 2 });
  assert(
    !isEarned(evaluate(paused.records, paused.progress), 'feat:genealogist'),
    'with pauses, it does not',
  );
  const unmeasured = readChapters([[13, 1]]);
  assert(
    !isEarned(evaluate(unmeasured.records, unmeasured.progress), 'feat:genealogist'),
    'and an ABSENT pauseCount does not count as zero — a badge is never inferred from missing data',
  );
  const wrongBook = readChapters([[13, 10]], { pauses: 0 });
  assert(
    !isEarned(evaluate(wrongBook.records, wrongBook.progress), 'feat:genealogist'),
    '1 Chronicles 10 is past the genealogies',
  );

  // Dawn Patrol / Vigil, split at 4am so one chapter never earns both.
  const at5am = { records: [reading(31, 1, { at: Date.UTC(2026, 2, 3, 5, 10), tz: 0 })], progress: new Map([fullChapter(31, 1)]) };
  const dawn = evaluate(at5am.records, at5am.progress);
  assert(isEarned(dawn, 'feat:dawn-patrol'), '5:10am earns Dawn Patrol');
  assert(!isEarned(dawn, 'feat:vigil'), 'and not Vigil');

  const at1am = { records: [reading(31, 1, { at: Date.UTC(2026, 2, 3, 1, 10), tz: 0 })], progress: new Map([fullChapter(31, 1)]) };
  const night = evaluate(at1am.records, at1am.progress);
  assert(isEarned(night, 'feat:vigil'), '1:10am earns Vigil');
  assert(!isEarned(night, 'feat:dawn-patrol'), 'and not Dawn Patrol');

  const noon = { records: [reading(31, 1, { at: Date.UTC(2026, 2, 3, 12, 0), tz: 0 })], progress: new Map([fullChapter(31, 1)]) };
  const day = evaluate(noon.records, noon.progress);
  assert(!isEarned(day, 'feat:vigil') && !isEarned(day, 'feat:dawn-patrol'), 'noon earns neither');

  // The hour is the one the READER saw, taken from the offset snapshotted on the
  // record. 09:00 UTC in New York (offset 300) is 04:00 local — Dawn Patrol.
  const travelled = reading(31, 1, { at: Date.UTC(2026, 2, 3, 9, 0), tz: 300 });
  assertEq(localHourOf(travelled), 4, 'the local hour uses the record’s own offset');
  const abroad = { records: [travelled], progress: new Map([fullChapter(31, 1)]) };
  assert(
    isEarned(evaluate(abroad.records, abroad.progress), 'feat:dawn-patrol'),
    'so a 4am reading in New York earns Dawn Patrol even though it was 9am UTC',
  );

  // Round Trip — the same chapter three times.
  const twice = { records: [reading(31, 1), reading(31, 1)], progress: new Map([fullChapter(31, 1)]) };
  const twiceStates = evaluate(twice.records, twice.progress);
  assert(!isEarned(twiceStates, 'feat:round-trip'), 'twice is not a round trip');
  assertEq(stateOf(twiceStates, 'feat:round-trip').current, 2, 'the meter reads 2 of 3');
  const thriceSame = {
    records: [reading(31, 1), reading(31, 1), reading(31, 1)],
    progress: new Map([fullChapter(31, 1)]),
  };
  assert(
    isEarned(evaluate(thriceSame.records, thriceSame.progress), 'feat:round-trip'),
    'three times does',
  );
  const threeDifferent = readChapters([[19, 1], [19, 2], [19, 3]]);
  assert(
    !isEarned(evaluate(threeDifferent.records, threeDifferent.progress), 'feat:round-trip'),
    'three DIFFERENT chapters do not — it is the same chapter three times',
  );
}

// ---------------------------------------------------------------------------
section('Cover to Cover means in order, no skips');
{
  // Jude (65) is one chapter, so it would pass trivially. Use Ruth's four.
  const inOrder = readChapters([[8, 1], [8, 2], [8, 3], [8, 4]]);
  const ordered = evaluate(inOrder.records, inOrder.progress);
  assert(isEarned(ordered, 'feat:cover-to-cover'), 'Ruth 1-2-3-4 earns Cover to Cover');

  const outOfOrder = readChapters([[8, 2], [8, 1], [8, 3], [8, 4]]);
  assert(
    !isEarned(evaluate(outOfOrder.records, outOfOrder.progress), 'feat:cover-to-cover'),
    'Ruth 2-1-3-4 does not — the run breaks at the chapter read early',
  );
  assertEq(
    inOrderRun(outOfOrder.records, CODE).run,
    1,
    'and the in-order run is just chapter 1',
  );

  // Re-reading chapter 1 last must not retroactively break a run that WAS in
  // order when it happened: the run is judged on first completions.
  const rereadFirst = {
    records: [...inOrder.records, reading(8, 1)],
    progress: inOrder.progress,
  };
  assert(
    isEarned(evaluate(rereadFirst.records, rereadFirst.progress), 'feat:cover-to-cover'),
    'going back for Ruth 1 afterwards does not un-earn it',
  );

  const partial = readChapters([[8, 1], [8, 2]]);
  const partialRun = inOrderRun(partial.records, CODE);
  assertEq(partialRun.run, 2, 'a partial in-order run is measured');
  assertEq(partialRun.chapters, 4, 'against its own book');
}

// ---------------------------------------------------------------------------
section('Faithful reads the longest streak ever, so it cannot be lost');
{
  const progress = new Map([fullChapter(31, 1)]);
  // 30 consecutive local days, then a long gap. Local midnight is used, so the
  // records are built at midday with a zero offset.
  const days: SessionRecord[] = [];
  for (let day = 0; day < FAITHFUL_DAYS; day += 1) {
    days.push(reading(31, 1, { at: new Date(2026, 3, 1 + day, 12, 0).getTime(), tz: new Date(2026, 3, 1 + day, 12, 0).getTimezoneOffset() }));
  }
  const thirty = evaluate(days, progress);
  assertEq(stateOf(thirty, 'streak:faithful').current, FAITHFUL_DAYS, 'thirty days counted');
  assert(isEarned(thirty, 'streak:faithful'), 'thirty days in a row earns Faithful');

  const twentyNine = days.slice(0, FAITHFUL_DAYS - 1);
  const short = evaluate(twentyNine, progress);
  assert(!isEarned(short, 'streak:faithful'), 'twenty-nine does not');
  assertEq(stateOf(short, 'streak:faithful').current, FAITHFUL_DAYS - 1, 'and says so: 29 of 30');

  // A gap AFTER the run must not revoke it.
  const gapped = [
    ...days,
    reading(31, 1, { at: new Date(2026, 5, 20, 12, 0).getTime(), tz: new Date(2026, 5, 20, 12, 0).getTimezoneOffset() }),
  ];
  assert(
    isEarned(evaluate(gapped, progress), 'streak:faithful'),
    'breaking the streak later does NOT un-earn Faithful — nothing here is loss-framed',
  );
}

// ---------------------------------------------------------------------------
section('earned-ness is monotone — more reading never takes a badge away');
{
  // Read Ruth in order, then keep reading other things in a jumbled order and
  // re-reading. Every badge earned at any point must still be earned at the end.
  const steps: [number, number][] = [
    [8, 1], [8, 2], [8, 3], [8, 4],
    [19, 117], [19, 119], [13, 1],
    [19, 3], [19, 1], [19, 2],
    [31, 1], [31, 1], [31, 1],
  ];

  const progress = new Map<string, ChapterProgress>();
  const records: SessionRecord[] = [];
  const everEarned = new Set<string>();

  for (const [book, chapter] of steps) {
    const [key, value] = fullChapter(book, chapter);
    progress.set(key, value);
    records.push(reading(book, chapter, { pauses: 0 }));

    const states = evaluate(records, progress);
    const nowEarned = new Set(earnedIds(states));
    const lost = [...everEarned].filter((id) => !nowEarned.has(id));
    assertEq(lost, [], `nothing was un-earned after ${book}:${chapter}`);
    for (const id of nowEarned) everEarned.add(id);
  }

  assert(everEarned.has('territory:8'), 'Ruth was earned along the way');
  assert(everEarned.has('feat:featherweight'), 'so was Featherweight');
  assert(everEarned.has('feat:round-trip'), 'and Round Trip');

  // Meters never overfill, so no caption can read "1,240 of 1,189".
  const finalStates = evaluate(records, progress);
  assert(
    finalStates.every((state) => state.current <= state.target),
    'no meter exceeds its denominator',
  );
}

// ---------------------------------------------------------------------------
section('records from other modes and translations cannot earn anything');
{
  const drill: SessionRecord = { ...reading(19, 117), mode: 'drill', passageId: 'drill-hard-names' };
  const freestyle: SessionRecord = { ...reading(19, 117), mode: 'freestyle', passageId: undefined, topicId: 't1' };
  const states = evaluate([drill, freestyle], new Map());
  assertEq(earnedIds(states).length, 0, 'a drill and a freestyle session earn no scripture badge');

  // Coverage in another translation must not count toward this one.
  const otherCode = new Map([[chapterKey({ code: 'BSB', book: 31, chapter: 1 }), fullChapter(31, 1)[1]]]);
  const cross = evaluate([], otherCode);
  assert(!isEarned(cross, 'territory:31'), 'BSB coverage does not earn the KJV Obadiah badge');

  // A malformed passage id must be ignored rather than crash or count.
  const junk: SessionRecord = { ...reading(31, 1), passageId: 'bible:KJV:not-a-number' };
  const junkStates = evaluate([junk], new Map());
  assertEq(earnedIds(junkStates).length, 0, 'an unparseable passage id earns nothing');
}

// ---------------------------------------------------------------------------
section('the ceremony queue ends on the biggest thing');
{
  const ranked = [
    'streak:faithful',
    'feat:featherweight',
    'distance:1',
    `distance:${TOTAL_CHAPTERS}`,
    'territory:1',
  ].map((id) => badgeById(id)!);

  const sorted = [...ranked].sort((a, b) => ceremonyRank(a) - ceremonyRank(b));
  assertEq(
    sorted.map((badge) => badge.id),
    ['streak:faithful', 'feat:featherweight', 'distance:1', `distance:${TOTAL_CHAPTERS}`, 'territory:1'],
    'streak < feat < distance (ascending) < territory',
  );
  assert(
    ceremonyRank(badgeById(`distance:${TOTAL_CHAPTERS}`)!) > ceremonyRank(badgeById('distance:1')!),
    'within Distance, further outranks nearer',
  );
}

// ---------------------------------------------------------------------------
section('the award store survives being written, re-read, and re-attempted');
{
  const kv = createMemoryKv();
  let clock = 1_000;
  const store = createAwardStore({ kv, now: () => clock });

  assertEq(store.getAll().size, 0, 'nothing awarded to begin with');
  assert(store.award('territory:1'), 'Genesis is awarded');
  assert(!store.award('territory:1'), 'and awarding it again reports false — no replayed ceremony');
  assertEq(store.getStats().awarded, 1, 'one award on record');
  assertEq(store.get('territory:1')?.t, 1_000, 'stamped with the time it was noticed');

  clock = 2_000;
  assertEq(
    store.acknowledgeAll(['territory:1', 'distance:1', 'feat:vigil']),
    ['distance:1', 'feat:vigil'],
    'acknowledgeAll reports only what it actually wrote',
  );

  // A fresh store over the same bytes must see the same three.
  const reloaded = createAwardStore({ kv });
  assertEq(reloaded.getAll().size, 3, 'awards survive a reload');
  assert(reloaded.has('feat:vigil'), 'including the last one written');

  // Foreign keys in the namespace, and keys outside it, are both ignored.
  kv.set('bg/not a badge id', JSON.stringify({ v: 1, t: 1 }));
  kv.set('s/0000000000001/00000001', 'a session record');
  assertEq(
    createAwardStore({ kv }).getAll().size,
    3,
    'a malformed key in bg/ becomes no phantom award, and s/ is not ours',
  );

  // Version check BEFORE field validation: a payload from a newer build is kept
  // read-only rather than being destroyed by a check it was never subject to.
  const future = parseAward({ v: AWARD_SCHEMA_VERSION + 1, t: 5, mood: 'triumphant' });
  assert(future.ok && future.readOnly, 'a newer schema parses read-only');
  const noVersion = parseAward({ t: 5 });
  assert(!noVersion.ok && noVersion.reason === 'bad-version', 'a versionless payload is rejected');
  const badTime = parseAward({ v: 1, t: 'yesterday' });
  assert(!badTime.ok && badTime.reason === 'bad-time', 'and a non-numeric time');
  assert(!parseAward([]).ok, 'an array is not an award');
  assertEq(parseAwardKey('bg/territory:66'), 'territory:66', 'a real key parses');
  assertEq(parseAwardKey('lx/nimrod'), null, 'a lexicon key does not');

  const failing = createMemoryKv();
  const brokenKv = { ...failing, set: () => { throw new Error('disk full'); } };
  const broken = createAwardStore({ kv: brokenKv });
  assert(!broken.award('territory:2'), 'a write that cannot be verified is not awarded');
  assertEq(broken.getAll().size, 0, 'and memory still equals disk');
}

// ---------------------------------------------------------------------------
section('every badge has its own voiceprint, and it never changes');
{
  const genesis = voiceprint('territory:1');
  assertEq(genesis.length, VOICEPRINT_BARS, 'the default field is 16 bars');
  assert(
    genesis.every((value) => value > 0 && value <= 1),
    'every bar is inside 0..1',
  );
  assert(
    Math.max(...genesis) > 0.999,
    'the loudest bar is full height, so no badge renders flat',
  );
  assert(
    Math.min(...genesis) >= 0.2,
    'and the quietest is still a bar rather than a gap',
    Math.min(...genesis),
  );

  assertEq(voiceprint('territory:1'), genesis, 'the same id gives the same voiceprint');

  // The failure mode that would give the whole system away: consecutive books
  // looking like siblings. FNV-1a avalanches, so they do not.
  const eleven = voiceprint('territory:11');
  const twelve = voiceprint('territory:12');
  const drift =
    eleven.reduce((sum, value, index) => sum + Math.abs(value - twelve[index]), 0) / eleven.length;
  assert(drift > 0.1, 'adjacent book ids produce visibly different fields', drift);

  // All 81 distinct, as rendered. Rounded to the precision a 100pt-wide tile can
  // actually show — two voiceprints that differ in the fourth decimal are the
  // same picture, and this is the assertion that would catch that.
  const signatures = new Set(
    BADGES.map((badge) =>
      voiceprint(badge.id)
        .map((value) => Math.round(value * 20))
        .join(','),
    ),
  );
  assertEq(signatures.size, BADGES.length, 'all 81 voiceprints are visually distinct');

  // Degenerate widths must not produce NaN — a NaN bar height is an invisible
  // crash inside a renderer.
  assert(
    voiceprint('feat:vigil', 1).every(Number.isFinite),
    'a single-bar field is finite',
  );
  assert(
    voiceprint('feat:vigil', 0).length === 1,
    'a zero-width request is clamped to one bar rather than returning nothing',
  );
  assert(voiceprint('', 8).every(Number.isFinite), 'an empty id still yields a usable field');
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
