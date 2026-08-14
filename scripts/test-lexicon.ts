/**
 * Self-tests for the Lexicon.
 *
 * Pure JS — run with:
 *   bun scripts/test-lexicon.ts
 *
 * Two things are worth proving here. First, that the generated table is
 * internally consistent and matches the corpus rules it claims to follow —
 * a table that has drifted from its build script would silently make the
 * rarity pitch false. Second, that a discovery survives being written,
 * re-read, and re-attempted, because "read it again and it fires no duplicate
 * chip" is the property the whole mechanic rests on.
 */

import { Database } from 'bun:sqlite';
import { join } from 'node:path';

import { buildChapterPassage, verseIndexAt } from '../lib/bible/chapter-passage';
import { createMemoryKv, type KvBackend } from '../lib/history-store';
import { chapterHits, isSpokenStep } from '../lib/lexicon/discovery';
import {
  entriesInSuit,
  entryFor,
  entryForToken,
  LEXICON_TOTALS,
  rarityOf,
  redact,
  suitTotal,
  SUITS,
} from '../lib/lexicon';
import {
  createDiscoveryStore,
  discoveryKey,
  parseDiscovery,
  parseDiscoveryKey,
  DISCOVERY_SCHEMA_VERSION,
} from '../lib/lexicon/discovery-store';
import { LEXICON } from '../lib/lexicon/entries.generated';
import { normalizeToken } from '../lib/passage-text';

const ROOT = new URL('..', import.meta.url).pathname;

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

// ---------------------------------------------------------------------------
section('the generated table is internally consistent');
{
  assert(LEXICON.length > 2_000, 'the table has a few thousand entries', LEXICON.length);
  assertEq(LEXICON_TOTALS.entries, LEXICON.length, 'the declared total matches the row count');

  const perSuit = [0, 0, 0, 0];
  let singular = 0;
  const seen = new Set<string>();
  let badNorm = 0;
  let badRef = 0;

  for (const row of LEXICON) {
    const [word, suit, occurrences, book, chapter, verse] = row;
    perSuit[suit] += 1;
    if (occurrences === 1) singular += 1;
    const norm = normalizeToken(word);
    if (!norm) badNorm += 1;
    if (seen.has(norm)) badNorm += 1;
    seen.add(norm);
    if (book < 1 || book > 66 || chapter < 1 || verse < 1) badRef += 1;
  }

  assertEq(badNorm, 0, 'every word normalizes to a non-empty, unique key');
  assertEq(badRef, 0, 'every first-reference points into the canon');
  assertEq(perSuit, [...LEXICON_TOTALS.bySuit], 'the per-suit counts match the rows');
  assertEq(singular, LEXICON_TOTALS.singular, 'the singular count matches the rows');
  assert(singular > 500, 'the singular tier is substantial — it is the pitch', singular);

  // Sums must agree, or a progress bar somewhere shows 1,204 of the wrong total.
  assertEq(
    SUITS.reduce((sum, suit) => sum + suitTotal(suit), 0),
    LEXICON_TOTALS.entries,
    'the four suits sum to the whole collection',
  );
  for (const suit of SUITS) {
    assertEq(entriesInSuit(suit).length, suitTotal(suit), `entriesInSuit('${suit}') matches its total`);
  }
}

// ---------------------------------------------------------------------------
section('the extraction rules held');
{
  // The classifier and the filters, spot-checked through the SHIPPED table
  // rather than the build script — this is what the app will actually read.
  for (const [word, suit] of [
    ['jerusalem', 'place'], ['egypt', 'place'], ['jordan', 'place'], ['zion', 'place'],
    ['abraham', 'name'], ['melchizedek', 'name'], ['methuselah', 'name'], ['jael', 'name'],
    ['walketh', 'word'], ['knowest', 'word'], ['holpen', 'word'], ['besom', 'word'],
    ['ephod', 'relic'], ['urim', 'relic'], ['manna', 'relic'], ['leviathan', 'relic'],
  ] as const) {
    assertEq(entryFor(word)?.suit, suit, `${word} is a ${suit}`);
  }

  // Divine names are not trading cards; sentence artifacts and ordinary modern
  // words are not finds.
  for (const word of ['lord', 'god', 'jesus', 'christ', 'behold', 'knowest2', 'harvest', 'priest', 'forest', 'greatest', 'thou', 'the']) {
    assertEq(entryFor(word), undefined, `${word} is not collectible`);
  }
}

// ---------------------------------------------------------------------------
section('rarity is derived from occurrences');
{
  assertEq(rarityOf(1), 'singular', 'exactly once is Singular');
  assertEq(rarityOf(2), 'rare', 'twice is Rare');
  assertEq(rarityOf(19), 'rare', '19 is still Rare');
  assertEq(rarityOf(20), 'uncommon', '20 crosses into Uncommon');
  assertEq(rarityOf(99), 'uncommon', '99 is still Uncommon');
  assertEq(rarityOf(100), 'common', '100 is Common');
  assertEq(rarityOf(0), 'singular', 'a nonsense count degrades to the top tier, not a crash');

  const melchizedek = entryFor('melchizedek');
  assert(melchizedek != null, 'Melchizedek is in the table');
  assertEq(rarityOf(melchizedek!.occurrences), 'rare', 'Melchizedek is Rare (he appears a handful of times)');
}

// ---------------------------------------------------------------------------
section('token lookup uses the teleprompter normalizer');
{
  // These are the forms a token actually arrives in from the passage: with
  // trailing punctuation, mid-sentence capitalization, or both.
  assertEq(entryForToken('Melchizedek,')?.norm, 'melchizedek', 'trailing comma is stripped');
  assertEq(entryForToken('MELCHIZEDEK')?.norm, 'melchizedek', 'casing is ignored');
  assertEq(entryForToken('walketh.')?.norm, 'walketh', 'a sentence-final verb still matches');
  assertEq(entryForToken('—')?.norm, undefined, 'pure punctuation matches nothing');
  assertEq(entryForToken('')?.norm, undefined, 'an empty token matches nothing');
}

// ---------------------------------------------------------------------------
section('redaction reveals shape, never content');
{
  assertEq(redact('Melchizedek'), 'M·········k', 'first and last letter with the length between');
  assertEq(redact('Jael'), 'J··l', 'short words keep their shape');
  assertEq(redact('Og'), 'O·', 'a two-letter word gives up only its first');
  assertEq(redact('I'), 'I', 'a one-letter word cannot be redacted');
  assertEq(redact('Melchizedek').length, 'Melchizedek'.length, 'the redaction is the same length as the word');
  assert(
    !redact('Melchizedek').slice(1, -1).match(/[a-z]/i),
    'nothing between the first and last letter survives',
  );
}

// ---------------------------------------------------------------------------
section('discovery keys round-trip');
{
  assertEq(parseDiscoveryKey(discoveryKey('melchizedek')), 'melchizedek', 'a key round-trips');
  assertEq(parseDiscoveryKey('s/0000/0000'), null, 'a session record key is not a discovery');
  assertEq(parseDiscoveryKey('bc/KJV/001/001'), null, 'a chapter coverage key is not a discovery');
  assertEq(parseDiscoveryKey('lx/Melchizedek'), null, 'an unnormalized key is rejected');
  assertEq(parseDiscoveryKey('lx/'), null, 'an empty word is rejected');
}

// ---------------------------------------------------------------------------
section('parsing is total');
{
  const good = { v: 1, t: 1_000, b: 1, c: 14, s: 18 };
  assertEq(parseDiscovery(good).ok, true, 'a well-formed record parses');

  for (const [payload, reason] of [
    [null, 'not-an-object'],
    ['nope', 'not-an-object'],
    [[1, 2], 'not-an-object'],
    [{ t: 1, b: 1, c: 1, s: 1 }, 'bad-version'],
    [{ v: 0, t: 1, b: 1, c: 1, s: 1 }, 'bad-version'],
    [{ v: 1, b: 1, c: 1, s: 1 }, 'bad-time'],
    [{ v: 1, t: 1, b: 99, c: 1, s: 1 }, 'bad-ref'],
    [{ v: 1, t: 1, b: 1, c: 0, s: 1 }, 'bad-ref'],
  ] as const) {
    const result = parseDiscovery(payload);
    assertEq(result.ok ? 'ok' : result.reason, reason, `${JSON.stringify(payload)} → ${reason}`);
  }

  // The version check must run BEFORE the field checks, or a record from a
  // newer build fails a rule it was never subject to and gets destroyed.
  const future = parseDiscovery({ v: DISCOVERY_SCHEMA_VERSION + 1, t: 5, b: 999, c: 0, s: 0, extra: 'x' });
  assertEq(future.ok, true, 'a newer-schema record parses rather than failing');
  assert(future.ok && future.readOnly, 'and is marked read-only');
}

// ---------------------------------------------------------------------------
section('the store: discover, persist, and never duplicate');
{
  const kv = createMemoryKv();
  const store = createDiscoveryStore({ kv, now: () => 1_700_000_000_000 });
  let notifications = 0;
  store.subscribe(() => {
    notifications += 1;
  });

  assertEq(store.has('melchizedek'), false, 'nothing is found to begin with');
  assertEq(store.discover('melchizedek', { book: 1, chapter: 14, verse: 18 }), true, 'the first find is recorded');
  assertEq(store.has('melchizedek'), true, 'and is remembered');
  assertEq(notifications, 1, 'one notification per find');
  assertEq(store.get('melchizedek')?.b, 1, 'the find remembers its book');
  assertEq(store.get('melchizedek')?.c, 14, 'and its chapter');
  assertEq(store.get('melchizedek')?.s, 18, 'and its verse');

  // THE property the mechanic rests on: reading the chapter again fires nothing.
  assertEq(store.discover('melchizedek', { book: 1, chapter: 14, verse: 18 }), false, 'a re-read discovers nothing new');
  assertEq(notifications, 1, 'and notifies no one');
  assertEq(store.getStats().discovered, 1, 'and the count does not move');

  // Survives a restart.
  const reopened = createDiscoveryStore({ kv });
  assertEq(reopened.has('melchizedek'), true, 'the find survives a fresh store over the same backend');
  assertEq(reopened.get('melchizedek')?.c, 14, 'with its reference intact');

  // A foreign key in another namespace must not become a phantom discovery.
  kv.set('s/0000000000000001/00000001', '{"v":2}');
  kv.set('bc/KJV/001/001', '{"v":1,"f":1,"r":"01"}');
  assertEq(createDiscoveryStore({ kv }).getStats().discovered, 1, 'other namespaces are ignored');
}

// ---------------------------------------------------------------------------
section('an unverified write leaves nothing behind');
{
  const inner = createMemoryKv();
  const kv: KvBackend = {
    ...inner,
    set: () => {
      /* silently drops the write, as a full disk does */
    },
  };
  const store = createDiscoveryStore({ kv });
  assertEq(store.discover('jael', { book: 7, chapter: 4, verse: 17 }), false, 'the find is not claimed');
  assertEq(store.has('jael'), false, 'and memory does not disagree with disk');
  assertEq(inner.getAllKeys().length, 0, 'nothing was left on disk');
}

// ---------------------------------------------------------------------------
section('a newer-schema discovery is kept, not destroyed');
{
  const kv = createMemoryKv();
  const raw = JSON.stringify({ v: DISCOVERY_SCHEMA_VERSION + 1, t: 42, b: 1, c: 1, s: 1, note: 'from the future' });
  kv.set(discoveryKey('jael'), raw);

  const store = createDiscoveryStore({ kv });
  assertEq(store.has('jael'), true, 'it still counts as found');
  assertEq(store.getStats().readOnly, 1, 'and is tracked as read-only');
  assertEq(store.discover('jael', { book: 7, chapter: 4, verse: 21 }), false, 'it is not overwritten');
  assertEq(kv.getString(discoveryKey('jael')), raw, 'the original payload is byte-identical afterwards');
}

// ---------------------------------------------------------------------------
// The phase's own acceptance test, run against the REAL chapter text rather
// than a fixture: "read Genesis 10 aloud, confirm chips fire for the right
// words and for nothing else, and that re-reading fires no duplicates."
// Genesis 10 is the Table of Nations — the densest concentration of Singular
// proper nouns in the Bible, which is exactly why the spec chose it.
section('Genesis 10, end to end');
{
  const db = new Database(join(ROOT, 'assets/bible/KJV.db'), { readonly: true });
  const rows = db
    .query('SELECT verse, text FROM KJV_verses WHERE book_id = 1 AND chapter = 10 ORDER BY verse')
    .all() as { verse: number; text: string }[];
  assertEq(rows.length, 32, 'Genesis 10 has 32 verses');

  const ref = { code: 'KJV' as const, book: 1, chapter: 10 };
  const passage = buildChapterPassage(ref, rows);
  const hits = chapterHits(passage.passage.text);

  assert(hits.size > 60, 'the Table of Nations is dense with entries', hits.size);

  const words = new Set([...hits.values()].map((e) => e.word));
  for (const expected of ['Magog', 'Tubal', 'Meshech', 'Tiras', 'Riphath', 'Togarmah', 'Nimrod', 'Erech', 'Accad', 'Resen', 'Shinar']) {
    assert(words.has(expected), `${expected} is a hit in Genesis 10`);
  }
  // Chapter 10 is thick with these, and none of them may be collectible.
  for (const forbidden of ['LORD', 'Lord', 'God', 'the', 'And', 'sons', 'earth']) {
    assert(!words.has(forbidden), `${forbidden} is NOT a hit`);
  }

  // Walk the frontier the way a reading session does, and bank on clean steps.
  function readAloud(store: ReturnType<typeof createDiscoveryStore>, skip = new Set<number>()) {
    const total = passage.verses[passage.verses.length - 1].wordEnd;
    const fired: string[] = [];
    let previous = -1;
    for (let index = 0; index <= total; index += 1) {
      if (skip.has(index)) continue;
      const from = previous;
      previous = index;
      if (!isSpokenStep(from, index)) continue;
      const entry = hits.get(from);
      if (!entry) continue;
      const verseIndex = verseIndexAt(passage, from);
      const verse = verseIndex >= 0 ? passage.verses[verseIndex].verse : 1;
      if (store.discover(entry.norm, { book: 1, chapter: 10, verse })) fired.push(entry.word);
    }
    return fired;
  }

  const kv = createMemoryKv();
  const store = createDiscoveryStore({ kv, now: () => 1_700_000_000_000 });

  const first = readAloud(store);
  assert(first.length > 60, 'a first read discovers most of the chapter', first.length);
  assert(first.includes('Nimrod'), 'including Nimrod');
  assert(first.includes('Magog'), 'and Magog');
  assertEq(new Set(first).size, first.length, 'no word fires twice within one read');

  // THE property: read it again and nothing fires.
  const second = readAloud(store);
  assertEq(second.length, 0, 'a re-read discovers nothing — no duplicate chips');
  assertEq(store.getStats().discovered, first.length, 'and the collection does not grow');

  // A skipped word is an omitted word: the frontier jumps it, so it is not
  // awarded — you cannot collect a name you never said.
  //
  // Nimrod appears in BOTH verse 8 and verse 9, so every occurrence has to be
  // skipped. That is itself the right behaviour: a word is discoverable at any
  // occurrence, and saying it once anywhere is enough.
  const nimrodIndices = [...hits.entries()].filter(([, e]) => e.word === 'Nimrod').map(([i]) => i);
  assertEq(nimrodIndices.length, 2, 'Nimrod appears twice in Genesis 10');

  const skipOne = createDiscoveryStore({ kv: createMemoryKv(), now: () => 1 });
  const partial = readAloud(skipOne, new Set([nimrodIndices[0] + 1]));
  assert(partial.includes('Nimrod'), 'skipping one occurrence still leaves the other to be found');

  const skipAll = createDiscoveryStore({ kv: createMemoryKv(), now: () => 1 });
  const skipped = readAloud(skipAll, new Set(nimrodIndices.map((i) => i + 1)));
  assert(!skipped.includes('Nimrod'), 'a word the frontier jumped over every time is NOT discovered');
  assert(skipped.includes('Magog'), 'while the rest of the chapter still is');
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
