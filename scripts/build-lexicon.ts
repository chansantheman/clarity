/**
 * Builds the Lexicon — the collectible vocabulary of the KJV — from the corpus
 * itself.
 *
 * Run:  bun scripts/build-lexicon.ts
 * Emits: lib/lexicon/entries.generated.ts
 *
 * ## Why this is a build step and not runtime work
 *
 * Everything here is a fact about a fixed text that will not change. Computing
 * it on device would cost a full corpus scan at launch to produce the same
 * answer every time.
 *
 * ## Why the rules are mechanical
 *
 * `docs/plan/06-design-philosophy.md` §3: rarity is *measured*, not assigned.
 * A curated "these words feel rare" list is taste wearing a lab coat; a count
 * over `KJV_verses` is a fact, and a fact is what makes the pitch honest. So
 * every rule below is either a query over the corpus or a checkable filter, and
 * the two places curation is unavoidable (Relics, and archaic words that are not
 * verb forms) are seed lists whose members are DROPPED if the corpus does not
 * contain them — so a mistyped or invented word cannot ship.
 *
 * ## The four rules
 *
 * **Names and Places** come from tokens capitalized in NON-sentence-initial
 * position, which is what separates a proper noun from a sentence artifact.
 * Naive capitalized-token extraction returns `Lord, I, God, Israel, David, …
 * The, Behold, What` — pronouns, interjections and divine titles — so a
 * stoplist removes those, and divine names are deliberately not collectible:
 * they are not trading cards.
 *
 * Name vs Place is then decided by CONTEXT COUNTS, not by a gazetteer we do not
 * have. Places are overwhelmingly preceded by a locative ("in", "unto", "land
 * of", "wilderness of"); people are preceded by "son of" / "daughter of" or
 * followed by "begat" / "said" / "reigned". Whichever signal a token accumulates
 * more of wins. Verified against known cases: Canaan, Jerusalem, Egypt, Jordan,
 * Sinai and Nineveh classify as places; Abraham, David, Moses, Melchizedek, Jael
 * and Methuselah as names. A short override list fixes the handful the counts
 * genuinely cannot separate (Zion reads as a name because it is so often the
 * subject of a sentence).
 *
 * **Words** — archaic vocabulary — is the `-eth`/`-est` forms that are NOT in
 * the system dictionary, which is what separates `walketh` and `knowest` from
 * `harvest`, `priest`, `forest` and `honest`. Superlatives are then removed by a
 * second corpus signal: a genuine second-person verb form appears after "thou"
 * somewhere in the Bible, and `greatest` never does. Proper nouns that happen to
 * end in -eth (Japheth, Mephibosheth, Ashtoreth) are excluded because they are
 * already Names.
 *
 * **Relics** is a seed list, because no mechanical rule finds "ephod" and not
 * "table". It is the smallest suit for exactly that reason.
 *
 * ## The tokenizer
 *
 * `normalizeToken` is imported from `lib/passage-text.ts` — the SAME function the
 * teleprompter and the recognition aligner use. It must be, or a discovered word
 * would not match the word on screen.
 */

import { Database } from 'bun:sqlite';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { normalizeToken } from '../lib/passage-text';
import { BOOKS } from '../lib/bible/canon';

const ROOT = new URL('..', import.meta.url).pathname;
const DB_PATH = join(ROOT, 'assets/bible/KJV.db');
const OUT_PATH = join(ROOT, 'lib/lexicon/entries.generated.ts');
/** Webster's Second — public domain, ships with macOS. Used only to recognise
 * ORDINARY modern words so they can be excluded; never as a source of content. */
const DICT_PATH = '/usr/share/dict/words';

// --- suits -------------------------------------------------------------------

const SUIT = { name: 0, place: 1, word: 2, relic: 3 } as const;

/**
 * Not collectible. Divine names and titles get their own treatment — they are
 * not trading cards — and the rest are sentence artifacts, pronouns and
 * interjections that survive the non-sentence-initial filter because the KJV
 * punctuates mid-verse.
 */
const STOPLIST = new Set(
  `i o the and but for nor yet so behold verily thus now then yea woe amen selah hallelujah
   lord god lords gods father son spirit christ jesus holy ghost almighty jehovah messiah
   he she it they we you thou thee thy thine ye him her his hers them their theirs us our ours my mine me
   a an of in on at to unto from by with without within upon over under into through
   what who whom whose which when where why how that this these those there here
   if or as is are was were be been being am do does did done have has had having
   shall should will would may might can could must let
   also again ever never not no nay yes surely truly indeed
   after before against among between beside besides beyond during since until while
   all any both each every few many more most other same some such than too very
   one two three four five six seven eight nine ten hundred thousand
   day days night year years time times man men woman women people nation nations
   king kings queen priest priests prophet prophets servant servants
   israelites egyptians selah`
    .split(/\s+/)
    .filter(Boolean),
);

/**
 * The handful the context counts genuinely cannot separate, checked by hand
 * against the text. Everything not listed here is decided by the corpus.
 */
const CLASSIFY_OVERRIDE: Record<string, keyof typeof SUIT> = {
  zion: 'place',
  samaria: 'place',
  bethel: 'place',
  gilead: 'place',
  carmel: 'place',
  lebanon: 'place',
  ephraim: 'name',
  benjamin: 'name',
  judah: 'name',
  manasseh: 'name',
  dan: 'name',
  asher: 'name',
  gad: 'name',
};

/**
 * Objects and creatures with weight. Seed list — every member is verified
 * against the corpus below and silently dropped if absent, so a wrong guess
 * cannot ship.
 */
const RELIC_SEEDS = `
  ark ephod urim thummim manna mammon leviathan behemoth teraphim censer laver
  mercyseat cherubim cherub seraphim tabernacle altar mitre breastplate girdle
  candlestick lampstand shewbread ossifrage cockatrice unicorn satyr dragon
  brimstone frankincense myrrh spikenard hyssop shittim gopher onyx sardius
  topaz carbuncle emerald sapphire diamond ligure agate amethyst beryl jasper
  chrysolite chrysoprasus jacinth sardonyx chalcedony
  shekel talent omer ephah homer bath hin cubit span handbreadth firkin
  mina denarius farthing mite drachm
  chariot buckler habergeon greaves target javelin sling scourge
  phylacteries fillet taches boards sockets pins cords staves
  cruse firkins vial vials seal seals scroll
  scapegoat firstfruits shittah almug algum thyine
  wormwood gall vinegar leaven unleavened
  pomegranate mandrakes hyssops caul
  nard aloes cassia calamus galbanum onycha stacte
  bdellium chrysolyte
  napkin swaddlingclothes sackcloth ashes
  trumpet cornet sackbut psaltery dulcimer timbrel cymbals shawm
  rod staff yoke goad plowshares pruninghooks
  wineskins bottles firepan snuffers tongs basons
  chapiter chapiters knop knops pommels
  brasen molten graven
  behemoths
`.split(/\s+/).filter(Boolean);

/**
 * Archaic vocabulary that is not a verb inflection, so the `-eth`/`-est` rule
 * cannot reach it. Same contract: verified against the corpus, dropped if
 * absent.
 */
const ARCHAIC_SEEDS = `
  besom holpen wot wist wote firmament selvedge hoary ouches tache taches wimple
  wimples habergeon amerce assuage attent avouched bewray bewrayeth blains
  bolled bruit chode churl churlish clouted cockle collops concupiscence
  confection cotes couching crookbackt cumbered daysman descry dissemble
  dropsy durst emerods ensample eschew espied fanners fenced firkin flagon
  flagons fray froward frowardness fuller gainsay garner glede goodlier
  greaves habitations halt hart hindermost hoised holden hosen husbandman
  husbandmen implead importunity inclose incontinent instructer jangling
  kerchiefs kine knop lade laded lasciviousness leasing lucre marishes
  mattock meted minish mufflers naught neesings nether nitre noised nought
  ossifrage ouch outwent overlive paps pate peradventure perfectness pilled
  pommels potsherd pransings prating prevented privily prognosticators
  publican purtenance quicksands quaternions ravin rearward recompence
  reins rereward rie sackbut scall scrabbled shambles sherd sith sod
  sojourner sottish stablish stanched stomacher straitly strake suretiship
  swaddled tabering tabret taches tatlers tirest trode twain unction
  ungirded unhewn unloose usury vagabond vaunteth verily vestments victual
  victuals vittles wax waxen wen whelps whit wimples winefat wist withal
  wittingly wont wonted wrest wroth
`.split(/\s+/).filter(Boolean);

// --- corpus ------------------------------------------------------------------

type VerseRow = { book_id: number; chapter: number; verse: number; text: string };

function assert(condition: boolean, message: string): void {
  if (!condition) {
    console.error(`  ✗ ${message}`);
    process.exitCode = 1;
  }
}

if (!existsSync(DB_PATH)) {
  console.error(`Missing ${DB_PATH}. Run bun scripts/prepare-bible-db.ts first.`);
  process.exit(1);
}

const db = new Database(DB_PATH, { readonly: true });
const rows = db.query('SELECT book_id, chapter, verse, text FROM KJV_verses ORDER BY book_id, chapter, verse').all() as VerseRow[];
console.log(`Read ${rows.length.toLocaleString()} verses from KJV.db`);

const dictionary = new Set<string>();
if (existsSync(DICT_PATH)) {
  for (const line of readFileSync(DICT_PATH, 'utf8').split('\n')) {
    const word = line.trim().toLowerCase();
    if (word) dictionary.add(word);
  }
  console.log(`Read ${dictionary.size.toLocaleString()} dictionary words from ${DICT_PATH}`);
} else {
  console.error(`Missing ${DICT_PATH}; the Words suit cannot be filtered without it.`);
  process.exit(1);
}

/** Corpus frequency, first occurrence, and the context counts, in one pass. */
const occurrences = new Map<string, number>();
const firstRef = new Map<string, [number, number, number]>();
const display = new Map<string, string>();
const placeScore = new Map<string, number>();
const nameScore = new Map<string, number>();
const afterThou = new Set<string>();
/** Tokens seen capitalized somewhere OTHER than the start of a sentence. */
const properCandidates = new Set<string>();
/** How often each token appears capitalized vs not, anywhere in the corpus.
 * A real proper noun is capitalized essentially always; a sentence artifact
 * ("Knowest", "Behold", "Whosoever") is not. See the ratio filter below. */
const capitalized = new Map<string, number>();

const LOCATIVE = /^(in|into|unto|from|at|toward|towards|through|beyond|land|lands|city|cities|wilderness|mount|mountain|river|brook|valley|way|border|borders|coast|coasts|country|plain|plains|sea|gate|hill|tower|desert|field|pool|well|street|region|side|dwelt|pitched|journeyed)$/;
const KINSHIP = /^(son|sons|daughter|daughters|father|mother|brother|brethren|wife)$/;
const BIOGRAPHICAL = /^(begat|said|spake|answered|lived|died|reigned|took|arose|slept|beheld|blessed|sinned|walked|called)$/;

function bump(map: Map<string, number>, key: string, by = 1): void {
  map.set(key, (map.get(key) ?? 0) + by);
}

for (const row of rows) {
  const raw = row.text.split(/\s+/).filter(Boolean);
  const norms = raw.map(normalizeToken);

  for (let i = 0; i < raw.length; i += 1) {
    const token = norms[i];
    if (!token) continue;

    bump(occurrences, token);
    if (!firstRef.has(token)) firstRef.set(token, [row.book_id, row.chapter, row.verse]);

    const prev = i > 0 ? norms[i - 1] : '';
    const prev2 = i > 1 ? norms[i - 2] : '';
    const next = i + 1 < raw.length ? norms[i + 1] : '';

    if (prev === 'thou') afterThou.add(token);
    if (/^[A-Z]/.test(raw[i].replace(/^[^A-Za-z]+/, ''))) bump(capitalized, token);
    if (LOCATIVE.test(prev) || (prev === 'of' && LOCATIVE.test(prev2))) bump(placeScore, token);
    if (prev === 'of' && KINSHIP.test(prev2)) bump(nameScore, token, 2);
    if (BIOGRAPHICAL.test(next)) bump(nameScore, token, 2);
  }

  // Capitalized in non-sentence-initial position. The KJV punctuates heavily
  // mid-verse, so splitting on sentence enders and skipping each fragment's
  // first token is what removes "The", "Behold" and "What".
  for (const fragment of row.text.split(/[.!?:;]\s+/)) {
    const tokens = fragment.split(/\s+/).filter(Boolean);
    for (let i = 1; i < tokens.length; i += 1) {
      const trimmed = tokens[i].replace(/^[^A-Za-z]+/, '').replace(/[^A-Za-z']+$/, '');
      if (!/^[A-Z][a-z']*$/.test(trimmed)) continue;
      const token = normalizeToken(trimmed);
      if (!token) continue;
      properCandidates.add(token);
      if (!display.has(token)) display.set(token, trimmed);
    }
  }
}

console.log(`\nCorpus: ${occurrences.size.toLocaleString()} distinct tokens`);
console.log(`  proper-noun candidates (capitalized mid-sentence): ${properCandidates.size.toLocaleString()}`);

// --- build the suits ---------------------------------------------------------

type Entry = { word: string; norm: string; suit: number; occurrences: number; ref: [number, number, number] };

const entries = new Map<string, Entry>();

function add(norm: string, suit: number, word?: string): void {
  if (entries.has(norm)) return;
  const count = occurrences.get(norm);
  const ref = firstRef.get(norm);
  // Not in the corpus: a seed-list typo. Dropped, silently and by design.
  if (count == null || ref == null) return;
  entries.set(norm, { word: word ?? display.get(norm) ?? norm, norm, suit, occurrences: count, ref });
}

/**
 * The KJV introduces quoted speech with a COMMA — `and he said unto him,
 * Knowest thou…` — so the sentence-enders split alone leaves every capitalized
 * first-word-of-dialogue looking like a proper noun. Rather than grow the
 * stoplist forever, use the corpus: a real proper noun is capitalized nearly
 * every time it appears, and `Knowest`, `Whosoever` and `Blessed` are not.
 */
const CAPITALIZED_RATIO = 0.9;
function isProperNoun(norm: string): boolean {
  const total = occurrences.get(norm) ?? 0;
  if (total === 0) return false;
  return (capitalized.get(norm) ?? 0) / total >= CAPITALIZED_RATIO;
}

// Curated suits go FIRST so a hand-verified relic wins over a mechanical
// classification. `Ephod` is also a man's name in Numbers 34:23; it is a relic.
// 1. Relics.
for (const seed of RELIC_SEEDS) {
  const norm = normalizeToken(seed);
  if (norm) add(norm, SUIT.relic, norm);
}

// 2. Archaic vocabulary that no rule can reach.
for (const seed of ARCHAIC_SEEDS) {
  const norm = normalizeToken(seed);
  if (norm) add(norm, SUIT.word, norm);
}

// 3. Words — archaic verb forms, mechanically.
for (const [norm] of occurrences) {
  if (norm.length < 5 || !/(eth|est)$/.test(norm)) continue;
  if (dictionary.has(norm)) continue;          // harvest, priest, forest, honest
  if (isProperNoun(norm)) continue;            // Japheth, Mephibosheth, Ashtoreth
  // Superlatives never follow "thou"; genuine second-person forms do.
  const looksSuperlative =
    norm.endsWith('est')
    && !afterThou.has(norm)
    && (dictionary.has(norm.slice(0, -3)) || dictionary.has(norm.slice(0, -2)));
  if (looksSuperlative) continue;
  add(norm, SUIT.word, norm);
}

// 4 + 5. Names and Places.
let overridden = 0;
let rejectedByRatio = 0;
for (const norm of properCandidates) {
  if (STOPLIST.has(norm)) continue;
  if (norm.length < 3) continue;
  if (!isProperNoun(norm)) {
    rejectedByRatio += 1;
    continue;
  }

  const override = CLASSIFY_OVERRIDE[norm];
  if (override) overridden += 1;
  const place = placeScore.get(norm) ?? 0;
  const person = nameScore.get(norm) ?? 0;
  const suit = override
    ? SUIT[override]
    : place > person
      ? SUIT.place
      : SUIT.name;
  add(norm, suit);
}

// --- report and verify -------------------------------------------------------

const all = [...entries.values()].sort((a, b) => a.norm.localeCompare(b.norm));
const perSuit = [0, 0, 0, 0];
let singular = 0;
for (const entry of all) {
  perSuit[entry.suit] += 1;
  if (entry.occurrences === 1) singular += 1;
}

console.log('\nEntries');
console.log(`  Names   ${perSuit[0].toLocaleString()}`);
console.log(`  Places  ${perSuit[1].toLocaleString()}`);
console.log(`  Words   ${perSuit[2].toLocaleString()}`);
console.log(`  Relics  ${perSuit[3].toLocaleString()}`);
console.log(`  TOTAL   ${all.length.toLocaleString()}`);
console.log(`  Singular (exactly 1 occurrence in the whole Bible): ${singular.toLocaleString()}`);
console.log(`  classification overrides applied: ${overridden}`);
console.log(`  candidates rejected as sentence artifacts (capitalized < ${CAPITALIZED_RATIO * 100}% of the time): ${rejectedByRatio.toLocaleString()}`);

console.log('\nSanity checks');
const byNorm = (n: string) => entries.get(n);
const expectPlace = ['canaan', 'jerusalem', 'egypt', 'jordan', 'sinai', 'nineveh', 'zion', 'bethlehem'];
const expectName = ['abraham', 'david', 'moses', 'melchizedek', 'jael', 'methuselah', 'onesimus'];
const expectWord = ['walketh', 'knowest', 'besom', 'holpen', 'wot'];
const expectRelic = ['ephod', 'urim', 'manna', 'leviathan'];
const expectAbsent = ['lord', 'god', 'jesus', 'behold', 'harvest', 'priest', 'forest', 'greatest'];

for (const [label, list, suit] of [
  ['place', expectPlace, SUIT.place],
  ['name', expectName, SUIT.name],
  ['word', expectWord, SUIT.word],
  ['relic', expectRelic, SUIT.relic],
] as const) {
  const wrong = list.filter((n) => byNorm(n)?.suit !== suit);
  assert(wrong.length === 0, `${label}: misclassified or missing — ${wrong.join(', ')}`);
  if (wrong.length === 0) console.log(`  ✓ ${list.length} known ${label}s classified correctly`);
}
const leaked = expectAbsent.filter((n) => entries.has(n));
assert(leaked.length === 0, `these must not be collectible: ${leaked.join(', ')}`);
if (leaked.length === 0) console.log(`  ✓ ${expectAbsent.length} stopwords and false positives excluded`);
assert(all.length > 2_000, `expected a few thousand entries, got ${all.length}`);
assert(singular > 500, `expected a substantial singular tier, got ${singular}`);
assert(
  all.every((e) => normalizeToken(e.word) === e.norm),
  'every display word must normalize back to its key, or discovery cannot match it',
);
console.log('  ✓ every display word normalizes back to its lookup key');

// --- emit --------------------------------------------------------------------

const bookName = (id: number) => BOOKS.find((b) => b.id === id)?.name ?? String(id);
const sample = all.filter((e) => e.occurrences === 1).slice(0, 3).map((e) => `${e.word} (${bookName(e.ref[0])} ${e.ref[1]}:${e.ref[2]})`);
console.log(`\n  e.g. ${sample.join(' · ')}`);

const body = all
  .map((e) => `[${JSON.stringify(e.word)},${e.suit},${e.occurrences},${e.ref[0]},${e.ref[1]},${e.ref[2]}],`)
  .join('\n');

const out = `/** GENERATED by scripts/build-lexicon.ts — do not edit. */

/**
 * One collectible entry, as a tuple to keep the bundled table small:
 * \`[word, suit, occurrences, book, chapter, verse]\`.
 *
 * \`occurrences\` is a fact about the corpus, not a score — rarity is DERIVED
 * from it at runtime (\`lib/lexicon/rarity.ts\`), so changing where the tier
 * boundaries sit needs no rebuild and no migration.
 */
export type LexiconRow = readonly [
  word: string,
  suit: number,
  occurrences: number,
  book: number,
  chapter: number,
  verse: number,
];

/** Suit indices, in the order the collection renders them. */
export const SUITS = ['name', 'place', 'word', 'relic'] as const;
export type SuitId = (typeof SUITS)[number];

export const LEXICON: readonly LexiconRow[] = [
${body}
];

/** Counts, computed at build time so nothing on screen is hardcoded. */
export const LEXICON_TOTALS = {
  entries: ${all.length},
  singular: ${singular},
  bySuit: [${perSuit.join(', ')}] as readonly number[],
} as const;
`;

mkdirSync(dirname(OUT_PATH), { recursive: true });
writeFileSync(OUT_PATH, out);
console.log(`\nWrote ${OUT_PATH} (${(out.length / 1024).toFixed(0)} KB)`);

if (process.exitCode) {
  console.error('\nFAILED — the checks above must pass before this table ships.');
} else {
  console.log('\nOK');
}
