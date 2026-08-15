# Translations

Tracks which Bible translations exist in the app, where they came from, and
what has and hasn't been verified about rendering and speech recognition for
each. Update this file whenever a translation is added or removed, or when a
font/speech-recognition finding changes.

## Bundled (shipped in the binary)

| Code | Title | License | Source |
|---|---|---|---|
| KJV | King James Version | Public Domain / GPL text, cleaned by this project | `assets/bible/KJV.db` |
| BSB | Berean Standard Bible | CC0 | `assets/bible/BSB.db` |

These never change via download. `services/bible-db.ts`'s `BUNDLED` map is the
only place a translation is bound to a compiled-in file
(`services/bible-db.ts:13-16`).

## Downloadable (PrayerPulse API)

Source: `https://api.prayerpulse.io/bible/` (docs at
`https://api.prayerpulse.io/bible/docs/bible/`).

**What was curled and confirmed live** (2026-08-14):

- `GET /bible/get-languages/` — 200, JSON, no auth required. Returned **140
  translations across 30 languages** at the time of this check; the docs'
  prose claims "150+ / 27 languages," which doesn't match the live payload —
  treat the live endpoint as ground truth, not the marketing copy.
- `GET /static/translations/{code}.json` — **404** for every code tried
  (KJV, YLT, ASV, NIV2011, lowercase `kjv`). The docs present this as the
  primary bulk-download format; it does not currently work.
- `GET /static/translations/{code}.zip` — **200**, confirmed by downloading
  `YLT.zip` (1,558,037 bytes) and inspecting it: contains exactly one file,
  `YLT.json` (6,875,076 bytes uncompressed), a flat JSON array of
  `{pk, translation, book, chapter, verse, text}`. `book` is numeric 1–66 and
  lines up directly with this app's own canon (`lib/bible/canon.ts` `BOOKS`)
  — no book-name remapping was needed. This is the format the app actually
  uses (see `services/translation-download.ts`).
- `GET /bible/get-verse/{translation}/{book}/{chapter}/{verse}/` and
  `GET /bible/get-text/{translation}/{book}/{chapter}/` — confirmed live,
  return real JSON, no pagination (a whole chapter comes back in one array).
- No `license`/`copyright`/`terms` field exists anywhere in the API's schema
  or docs (confirmed by grepping the docs page — zero hits). This is why the
  translation picker never shows a license line for a downloaded translation,
  and why the same line was dropped from the bundled KJV/BSB rows in
  Settings too.
- No rate limits, no API key, no stated uptime/stability commitment. The app
  therefore downloads once and caches permanently on-device
  (`services/translation-download.ts`'s `jsonFileFor`) rather than calling
  the API on every read — if this API disappears, already-downloaded
  translations keep working.

**Explicitly not added:** `BSB` and `KJV` are filtered out of the catalog by
abbreviation match (`services/translation-catalog.ts`'s `ALREADY_BUNDLED`
set) — they're already bundled, so re-offering them as downloads would be
confusing and wasteful.

**Language coverage confirmed live** (translation counts per language,
2026-08-14): English 39, Ukrainian 12, Portuguese 16, Russian 7, Spanish 7,
German 6, Chinese 5, French 5, Hebrew 5, Greek 4, Dutch 4, Tamil 3, Japanese
3, Farsi 2, Hungarian 2, Nepali 2, Korean 2, Latin/Italian 2, Polish 2,
Romanian 2, Arabic 1, Afrikaans 1, Czech 1, Hindi 1, Malayalam 1, Indonesian
1, Norwegian 1, Swahili 1, Swedish 1, Vietnamese 1.

## Font rendering

The app's only font, SF Pro Rounded (`assets/fonts/`), covers Latin, Greek,
and Cyrillic per Apple's own font page
(https://developer.apple.com/fonts/) — confirmed good for English, Spanish,
Portuguese, French, German, Dutch, Polish, Romanian, Czech, Norwegian,
Swedish, Italian, Afrikaans (Latin), Russian/Ukrainian (Cyrillic), and Greek.

**Do not bundle Apple's SF Arabic/SF Hebrew/SF Armenian/SF Georgian font
extensions as a fix for this.** Checked directly against Apple's font license
at https://developer.apple.com/fonts/ (2026-08-14): *"you may not embed the
Apple Font in any software programs or other products"*, and separately
bans using it *"for the purpose of creating mock-ups of user interfaces to
be used in software products running on any non-Apple operating system."*
Both clauses rule it out for this app — it ships a binary (clause one) and
targets Android too (clause two). Not downloaded, not bundled.

**Verified on a real device** (iOS Simulator, `agent-device`, 2026-08-14) by
downloading and reading actual chapters, not just inspecting labels:
- **Hindi (HIOV) — Devanagari script** renders correctly in both the
  language-chip label and the actual verse body text (Genesis 1:1, "आदि में
  परमेश्वर ने आकाश और पृथ्वी की सृष्टि की।") through the app's SF Pro
  Rounded `fontFamily` — iOS's font-fallback substitutes a system font
  per-script automatically, exactly as expected, no special-casing needed.
- **Malayalam (MOV)** — chip label renders correctly ("സത്യവേദപുസ്തകം O.V.").
- **Farsi/Persian (POV) — Perso-Arabic script, RTL** renders correctly in
  the verse body (Genesis 1:1, "در ابتدا، خدا آسمان‌ها و زمین را آفرید."),
  correctly right-aligned, connected letterforms, no tofu boxes.

So: **no Noto (or any other) fallback font bundling is needed on iOS** for
the languages currently in the PrayerPulse catalog. `UNVERIFIED:` the same
on Android — this machine has no `adb`/emulator available, so Android's
behavior with a custom bundled font (documented as inconsistent in
facebook/react-native issues #20398, #39321, #17641, #14611) is still
unconfirmed. Verify on a real Android device or emulator before treating
Arabic/Hindi/Farsi as fully supported cross-platform.

**Bug found and fixed during this verification:** PrayerPulse's `text` field
embeds inline footnote markers as HTML (`<sup>ⓐ</sup>`) for some
translations — caught live in HIOV Genesis 1:3, which rendered literally as
`...तो उजियाला हो गया। <sup>ⓐ</sup>` before the fix.
`services/translation-download.ts`'s `sanitizeVerseText()` now strips
`<sup>...</sup>` blocks (marker and all) plus any other stray tag before a
row is written into the derived SQLite index. Re-verified clean after the
fix by deleting and re-downloading HIOV.

## Speech recognition

`expo-speech-recognition` (installed version confirmed in
`node_modules/expo-speech-recognition/package.json`) wraps iOS
`SFSpeechRecognizer` and Android `SpeechRecognizer`. Neither has a fixed,
documented language list — both are device- and OS-version-dependent. The
app queries `getSupportedLocales()` at runtime
(`lib/speech/language-support.ts`) rather than hardcoding a count; a prior
guess of "~8 languages" did not match anything found in research and should
not be used for planning.

`UNVERIFIED:` the exact current on-device locale list for this app's
supported OS versions. Run `getSupportedLocales({})` on a real device (not a
simulator — speech recognition cannot be meaningfully exercised on iOS
Simulator) for each language above and record installed vs. merely
supported-but-not-installed here. Where a language isn't recognized on a
given device, the practice/drills screens degrade to a plain "mark chapter
read" flow rather than the coached-practice UI — reading and tracking always
work, regardless of language.

## On-device pipeline verification (2026-08-14, iOS Simulator via agent-device)

Ran the full download flow live rather than trusting code review alone:
Settings → Add a Translation → download YLT → confirmed the zip downloaded,
unzipped, wrote JSON, built the SQLite index, and set YLT active. Two real
bugs surfaced and were fixed in the same pass:

1. **`lib/bible/ref.ts`'s `parseRef` still validated against the
   bundled-only `TRANSLATIONS` map** (missed when `TranslationCode` was
   opened up), so opening a downloaded chapter showed "Chapter not found."
   Fixed to use `isKnownTranslationCode` (bundled ∪ installed), and widened
   its regex from letters-only to `[A-Z0-9]{2,10}` — several PrayerPulse
   codes are alphanumeric (TS2009, CSB17, NIV2011) and would have failed
   the old pattern too.
2. **The translation picker had no back button** — `app/_layout.tsx`
   registered it with only a `title`, and no back chevron rendered. Fixed
   with an explicit `headerLeft` on the screen's `Stack.Screen options`.

After both fixes: downloaded YLT read correctly (Genesis 1:1 verified
verbatim against the source JSON), the delete flow was confirmed to remove
the JSON, the derived `.db`, and the installed-catalog entry (translation
disappeared from Settings, active translation fell back to KJV), and
re-downloading a previously-deleted translation was confirmed to work.

## Verse-text sanitization (2026-08-15)

Reported symptom: MSG and several other English translations showed words
jammed together with no space — quotes and punctuation reading as garbled.
Root cause: PrayerPulse's `text` field embeds inline HTML that the original
sanitizer (`services/translation-download.ts`'s `sanitizeVerseText`)
stripped with no replacement, fusing the text on either side. Confirmed live
by downloading and inspecting raw JSON for MSG, AMP, NIV, NLT, WEB, ESV,
NKJV, NASB, RSV, HIOV (10 translations, ~340,000 verse rows total):

- **`<br>`/`<br/>`** — poetic line breaks with no surrounding whitespace in
  the source (`"Light!"<br/>And light appeared.` → `"Light!"And`).
  MSG: 17,265 rows; NIV: 19,806; AMP: 6,650 (`<br/>`) + 15,026 (`<br>`); NLT:
  24,561. Now mapped to a real newline (`\n`), which `<Text>` renders as an
  actual line break and `lib/passage-text.ts`'s tokenizer treats as ordinary
  whitespace (verified: pronunciation-scoring word alignment is unaffected).
- **`<pb/>`** (HIOV, found only inside the base64-corrupted rows below) —
  same idea one level up, a section break. Mapped to `\n\n`.
- **`<sup>ⓐ</sup>` / `<f>ⓐ</f>`** footnote markers (HIOV: 5,413 + 42 rows) —
  always sit directly against the preceding word/punctuation. Stripped as a
  whole unit (tag + marker glyph).
- **Directly-adjacent tags with no text between them** — a real AMP case:
  `<e>...heard in</e><e>Ramah</e>` splits "in Ramah" mid-phrase; deleting
  both tags produced "inRamah". General fix rather than an AMP special case:
  a maximal run of adjacent tags is treated as one unit, and a single space
  is inserted only if real word characters (any script — checked with
  `/[\p{L}\p{N}]/u`, not a Latin-only heuristic) sit on both sides of the
  run. Verified this also correctly leaves footnote-adjacent tags alone
  (punctuation on one side → no spurious space).
- **`<i>`/`<b>`/`<e>`/`<t>`** (ESV, NKJV, NLT, WEB, AMP, HIOV) — emphasis,
  supplied-word, and poetic-line wrapper tags — handled by the same general
  rule above.

**Separate bug found in the same investigation, same file:** 101 of HIOV's
31,102 rows (~0.3%) had their entire `text` field double-base64-encoded by
PrayerPulse's own backend, with a stray control byte (`0x9D`) injected
mid-word in the decoded content (confirmed: every row with the stray byte
was also one of the 101 base64 rows — one root cause). `sanitizeVerseText`
now detects a whole-row base64 match (real scripture text always contains
spaces, so this pattern cannot occur legitimately) and decodes it before
anything else runs, then strips any remaining C0/C1 control characters.
Not observed in any of the 9 other sampled translations — appears specific
to HIOV's ingestion on PrayerPulse's side.

Verified against the full real dataset of all 10 sampled translations after
the fix: zero remaining tags, zero remaining control characters, zero
jammed-word matches (checked with a cross-script `\p{Ll}\p{Lu}` heuristic).
Re-verified live on-device: downloaded MSG fresh, read Genesis 1:3 — renders
as `God spoke: "Light!" And light appeared.`, correctly spaced.

## Catalog cache self-healing (2026-08-15)

Reported symptom: on a real device, the picker showed every row with a
blank title — only the gray `CODE · YEAR` caption, looking "greyed out."
Root cause: `services/translation-catalog.ts`'s on-disk cache
(`bible-catalog.json`) predated the `title`/`year` schema change (it was
still the old bare-array-of-`{fullName, ...}`shape from before that work),
and `listAvailableTranslations()` trusted whatever was cached with zero
validation — so every row rendered `entry.title` as `undefined`.

This had already bitten once during the schema change itself (self-resolved
there by a manual pull-to-refresh) but was never fixed at the root, so it
recurred on any device that never got that manual refresh.

Fixed properly this time:
- The cache file is now `{ version: CATALOG_CACHE_VERSION, entries }`
  instead of a bare array. `CATALOG_CACHE_VERSION` bumps whenever
  `CatalogEntry`'s shape changes meaning, per the versioning rule in
  `AGENTS.md`.
- `listAvailableTranslations()` validates the version AND every entry's
  field types (same pattern as `lib/settings.ts`'s
  `readInstalledTranslations`) before trusting the cache — any mismatch
  reads as empty rather than rendering broken rows.
- New `hasValidCachedCatalog()` replaces the old `hasCachedCatalog()`
  (existence-only check). The picker's startup effect gates on this, so a
  stale cache **silently refetches on next open** — no manual pull-to-refresh
  required, no user-visible broken state.

Verified live: wrote a simulated old-shape cache (bare array, `fullName`
field, no version) directly to the simulator's `Documents/bible-catalog.json`,
relaunched, opened the picker — it detected the stale shape, auto-refetched,
and rendered correct titles/years with no manual action. Confirmed the
on-disk file was rewritten to the new `{version, entries}` shape afterward.

The floating gear-icon overlay in the reported screenshot was not
reproducible from this codebase — no gear/Settings icon exists anywhere in
`app/translation-picker.tsx` or the components it renders. Likely an
OS-level overlay on that device (unrelated to the translation feature); the
pills ("All languages" / "English" / etc.) in the same screenshot were
already styled correctly and needed no change.

## Known limitation: progress stats for downloaded translations

`lib/bible/chapter-stats.generated.ts`'s `CHAPTER_STATS` table (verse/word
counts per chapter, used for progress percentages and reading-time estimates)
is generated at build time only for bundled translations
(`scripts/prepare-bible-db.ts`). A downloaded translation has no entry there,
so `verseCountOf` (`lib/bible/rollup.ts:45`) and the practice-time estimate
both fall back to `0` for it rather than crashing — progress rings for a
downloaded translation will read 0% until a follow-up computes and caches
per-chapter verse counts from that translation's own downloaded JSON.
