import { requireOptionalNativeModule } from 'expo';
import { Directory, File, Paths } from 'expo-file-system';
import { unzipSync } from 'fflate';

import { assertValidTranslationCode } from '@/lib/bible/canon';
import {
  listInstalledTranslations,
  setInstalledTranslations,
  type InstalledTranslationMeta,
} from '@/lib/bible/catalog';
import { readInstalledTranslations, writeInstalledTranslations } from '@/lib/settings';
import type { KvBackend } from '@/lib/history-store';
import type { CatalogEntry } from '@/services/translation-catalog';

/** One row of the flat verse array PrayerPulse ships inside `{CODE}.zip` —
 * `{CODE}.json`. `book` is numeric 1-66 and lines up directly with this app's
 * own canon (lib/bible/canon.ts BOOKS), no book-name remapping needed. */
type RemoteVerseRow = {
  translation: string;
  book: number;
  chapter: number;
  verse: number;
  text: string;
};

const JSON_DIR_NAME = 'bible-json';

function jsonDirectory(): Directory {
  const dir = new Directory(Paths.document, JSON_DIR_NAME);
  if (!dir.exists) dir.create({ intermediates: true });
  return dir;
}

/** The durable, re-derivable-from-nothing-else artifact: the raw JSON text
 * PrayerPulse shipped, kept forever until the user deletes the translation.
 * Everything else (the SQLite index) is rebuilt from this on demand. */
export function jsonFileFor(code: string): File {
  return new File(jsonDirectory(), `${code}.json`);
}

export type DownloadProgress = { bytesWritten: number; totalBytes: number };

/** Downloads `{code}.zip`, extracts the single JSON entry inside it, writes it
 * to permanent on-device storage, builds the derived SQLite index, and
 * registers the translation as installed. Safe to re-run — an existing JSON
 * file is treated as already-downloaded and only the SQLite index is
 * (re)built from it. */
export async function downloadTranslation(
  entry: CatalogEntry,
  kv: KvBackend,
  onProgress?: (progress: DownloadProgress) => void,
): Promise<void> {
  assertValidTranslationCode(entry.code);
  const jsonFile = jsonFileFor(entry.code);

  if (!jsonFile.exists) {
    const zipDestination = new File(Paths.cache, `${entry.code}.download.zip`);
    if (zipDestination.exists) zipDestination.delete();

    const task = File.createDownloadTask(
      `https://api.prayerpulse.io/static/translations/${entry.code}.zip`,
      zipDestination,
      {
        onProgress: onProgress
          ? ({ bytesWritten, totalBytes }) => onProgress({ bytesWritten, totalBytes })
          : undefined,
      },
    );
    const downloaded = await task.downloadAsync();
    if (!downloaded) throw new Error(`Download of ${entry.code} did not complete`);

    const zipBytes = new Uint8Array(await downloaded.arrayBuffer());
    const entries = unzipSync(zipBytes);
    const jsonEntryName = Object.keys(entries).find((name) => name.endsWith('.json'));
    if (!jsonEntryName) throw new Error(`${entry.code}.zip did not contain a JSON file`);

    // Written as text, not copied as bytes, so this file is exactly the JSON
    // artifact the app promises to keep — human-readable, re-parseable even
    // if the SQLite builder below ever changes.
    jsonFile.write(new TextDecoder().decode(entries[jsonEntryName]));
    downloaded.delete();
  }

  const dbFile = new File(sqliteDirectory(), `${entry.code}.db`);
  await buildDatabaseFromJson(entry.code, jsonFile, dbFile);

  const meta: InstalledTranslationMeta = {
    code: entry.code,
    title: entry.title,
    year: entry.year,
    language: entry.language,
    languageName: entry.languageName,
    rtl: entry.rtl ?? false,
    downloadedAt: jsonFile.modificationTime ?? 0,
    bytes: jsonFile.size ?? 0,
  };
  const next = [...listInstalledTranslations().filter((t) => t.code !== entry.code), meta];
  const ok = writeInstalledTranslations(kv, next);
  if (!ok) throw new Error(`Failed to persist install record for ${entry.code}`);
}

/** Deletes the JSON artifact, the derived SQLite index, and the
 * installed-catalog entry — the three places a downloaded translation lives.
 * Frees the disk in full, per the Phase 8 done-when in docs/plan/00-PHASES.md. */
export function deleteTranslation(code: string, kv: KvBackend): void {
  assertValidTranslationCode(code);
  const jsonFile = jsonFileFor(code);
  if (jsonFile.exists) jsonFile.delete();

  const dbFile = new File(sqliteDirectory(), `${code}.db`);
  if (dbFile.exists) dbFile.delete();

  const next = listInstalledTranslations().filter((t) => t.code !== code);
  writeInstalledTranslations(kv, next);
}

/** Called by services/bible-db.ts when a downloaded translation's derived
 * `.db` is missing (fresh install, or the SQLite cache was cleared) — rebuilds
 * it from the permanently-cached JSON without touching the network. */
export async function rebuildDownloadedDatabase(code: string, destination: File): Promise<void> {
  const jsonFile = jsonFileFor(code);
  if (!jsonFile.exists) {
    throw new Error(`No cached JSON for ${code}; the translation must be re-downloaded`);
  }
  await buildDatabaseFromJson(code, jsonFile, destination);
}

function sqliteDirectory(): Directory {
  const sqlite = requireOptionalNativeModule('ExpoSQLite');
  // Mirrors services/bible-db.ts's own directory resolution so the derived
  // `.db` lands wherever `openDatabaseAsync` will actually look for it.
  const dirUri: string | undefined = sqlite?.defaultDatabaseDirectory;
  return dirUri ? new Directory(dirUri) : new Directory(Paths.document, 'SQLite');
}

async function buildDatabaseFromJson(code: string, jsonFile: File, destination: File): Promise<void> {
  const sqlite = (await import('expo-sqlite')) as typeof import('expo-sqlite');
  const dir = destination.parentDirectory;
  if (!dir.exists) dir.create({ intermediates: true });
  if (destination.exists) destination.delete();

  const rows = JSON.parse(jsonFile.textSync()) as RemoteVerseRow[];
  const db = await sqlite.openDatabaseAsync(destination.name, undefined, dir.uri);
  try {
    await db.execAsync(
      `CREATE TABLE ${code}_verses (book_id INTEGER NOT NULL, chapter INTEGER NOT NULL, verse INTEGER NOT NULL, text TEXT NOT NULL);
       CREATE INDEX ${code}_verses_lookup ON ${code}_verses (book_id, chapter);`,
    );
    await db.withTransactionAsync(async () => {
      const statement = await db.prepareAsync(
        `INSERT INTO ${code}_verses (book_id, chapter, verse, text) VALUES (?, ?, ?, ?)`,
      );
      try {
        for (const row of rows) {
          await statement.executeAsync(row.book, row.chapter, row.verse, sanitizeVerseText(row.text));
        }
      } finally {
        await statement.finalizeAsync();
      }
    });
  } finally {
    await db.closeAsync();
  }
}

/** A verse row whose ENTIRE `text` is base64 — confirmed live in HIOV (101 of
 * 31,102 rows, ~0.3%): PrayerPulse's own data has some rows double-encoded
 * this way while every other row is plain text. Real scripture text always
 * contains spaces, so this pattern (base64 alphabet only, no spaces, no
 * shorter than a real base64 payload) cannot occur legitimately — it is safe
 * to treat any full match as corruption to repair, never a coincidence. */
const BASE64_ROW_PATTERN = /^[A-Za-z0-9+/]{20,}={0,2}$/;

/** Manual base64 decode — no dependency on `atob`/`Buffer`, neither of which
 * is confirmed available in this Hermes runtime; this is the same ~15-line
 * algorithm either would wrap. */
const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/=+$/, '');
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const char of clean) {
    const value = BASE64_ALPHABET.indexOf(char);
    if (value === -1) continue;
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  return new Uint8Array(bytes);
}

/** Built from character codes, never a literal regex class — the C0/C1
 * control ranges it targets are themselves invisible/unsafe to paste into
 * source. Keeps `\n` (0x0A) and `\t` (0x09); drops everything else in
 * 0x00-0x1F and the C1 range 0x7F-0x9F. */
const CONTROL_CHAR_PATTERN = new RegExp(
  '[' +
    String.fromCharCode(0) + '-' + String.fromCharCode(8) +
    String.fromCharCode(11) + '-' + String.fromCharCode(12) +
    String.fromCharCode(14) + '-' + String.fromCharCode(31) +
    String.fromCharCode(127) + '-' + String.fromCharCode(159) +
    ']',
  'g',
);

function stripControlCharacters(text: string): string {
  return text.replace(CONTROL_CHAR_PATTERN, '');
}

/** Repairs the double-encoding described above and drops the stray C0/C1
 * control characters (e.g. byte 0x9D) that PrayerPulse's mis-encoding
 * injects mid-word in those same rows (confirmed: every row with a stray
 * control character in the HIOV sample was also one of the base64 rows —
 * one root cause, not two). */
function repairEncoding(text: string): string {
  const trimmed = text.trim();
  let repaired = text;
  if (BASE64_ROW_PATTERN.test(trimmed)) {
    try {
      repaired = new TextDecoder().decode(base64ToBytes(trimmed));
    } catch {
      // Matched the pattern but didn't decode to anything usable — leave the
      // original text alone rather than risk destroying real content.
    }
  }
  return stripControlCharacters(repaired);
}

/** PrayerPulse's `text` field embeds inline HTML for several translations —
 * confirmed live across a sample of MSG, NIV, AMP, NLT, WEB, ESV, NKJV, HIOV.
 * Bundled KJV/BSB never carry markup, so this only needs to run for
 * downloaded translations. Distinct cases, found by inspecting real verse
 * rows from each:
 *
 * - `<br>`/`<br/>` (MSG: 17,265 rows; NIV: 19,806; AMP: 6,650; NLT: 24,561)
 *   are poetic line breaks with NO surrounding whitespace in the source
 *   (`"Light!"<br/>And light appeared.`) — deleting the tag outright jams
 *   the words together ("Light!"And"). Replaced with a real newline instead,
 *   which reads as an intentional line break in the UI (`<Text>` renders
 *   `\n` as a line break) while `lib/passage-text.ts`'s tokenizer treats a
 *   single `\n` as ordinary whitespace, so word alignment for
 *   pronunciation-scoring is unaffected.
 * - `<pb/>` (HIOV) is the same idea one level up — a section/paragraph
 *   break — mapped to a blank line (`\n\n`) to match how verses are already
 *   joined between chapters (`lib/bible/chapter-passage.ts`).
 * - `<sup>ⓐ</sup>` / `<f>ⓐ</f>` footnote markers (HIOV: 5,413 + 42 rows)
 *   always sit directly against the preceding word/punctuation with no gap,
 *   and the following text already carries its own leading space —
 *   confirmed across sampled occurrences of both. Stripped as whole units
 *   (tag + marker glyph), not just the tags, since a bare "ⓐ" left behind
 *   would be its own artifact.
 * - `<i>`/`<b>`/`<e>`/`<t>` (ESV, NKJV, NLT, WEB, AMP, HIOV) wrap emphasized,
 *   supplied-word, or poetic-line spans inline. Most sampled occurrences
 *   already carry their own whitespace at the boundary, but AMP has a real
 *   counter-example: `<e>...heard in</e><e>Ramah</e>` — two tags directly
 *   adjacent with nothing between them, splitting "in Ramah" mid-phrase.
 *   Deleting both blindly produces "inRamah". `stripInlineTags` below
 *   handles this generally rather than special-casing AMP: it treats a
 *   maximal run of adjacent tags as one unit and inserts a single space if
 *   real word characters sit on both sides of that run, in any script. */
function sanitizeVerseText(text: string): string {
  const withBreaksResolved = repairEncoding(text)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<pb\s*\/?>/gi, '\n\n')
    .replace(/<(sup|f)>.*?<\/\1>/gi, '');
  return stripInlineTags(withBreaksResolved).trim();
}

/** A letter or digit in any script — used to decide whether removing a tag
 * run would fuse two real words together. Excludes whitespace, punctuation,
 * and `<`/`>` themselves, so a tag beside punctuation (the common case, e.g.
 * a footnote marker already handled above) never gets a spurious space. */
const WORD_CHAR = /[\p{L}\p{N}]/u;
function isWordChar(ch: string | undefined): boolean {
  return ch !== undefined && WORD_CHAR.test(ch);
}

/** Strips every remaining tag. A MAXIMAL RUN of directly-adjacent tags
 * (`</e><e>`, no text between them) is matched and replaced as one unit, so
 * the character checked on each side is real surrounding text — never
 * another tag's bracket — which is what makes the adjacent-tag case above
 * detectable at all. */
function stripInlineTags(text: string): string {
  return text.replace(/(?:<[^>]+>)+/g, (run, offset: number, full: string) => {
    const before = full[offset - 1];
    const after = full[offset + run.length];
    return isWordChar(before) && isWordChar(after) ? ' ' : '';
  });
}

/** Rehydrates the in-memory catalog mirror from disk — call once at startup,
 * before anything reads `isKnownTranslationCode`/`getInstalledTranslation`. */
export function hydrateInstalledTranslations(kv: KvBackend): void {
  setInstalledTranslations(readInstalledTranslations(kv));
}
