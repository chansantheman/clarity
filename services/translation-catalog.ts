import { File, Paths } from 'expo-file-system';

/** One entry as returned by PrayerPulse's `GET /bible/get-languages/` — the
 * live schema has only these fields (verified against the live response; no
 * license/copyright field exists anywhere in the API). `title` has any
 * trailing publication year stripped out into `year` (see
 * `parseTranslationTitle`), so it never reads like "New King James Version,
 * 1982" next to its own "NKJV, 1982" row caption. */
export type CatalogEntry = {
  code: string;
  title: string;
  year: string | null;
  language: string;
  languageName: string;
  rtl: boolean;
  updatedAt: number;
};

/** PrayerPulse's `full_name` sometimes carries a publication year as a
 * suffix — `", 1982"`, `" (1998)"`, or a bare trailing `" 2009"` — which
 * otherwise ends up duplicated: once wrapping onto its own line in the title,
 * once absent from the code caption below it. Pulls the year out so it can
 * live next to the abbreviation instead (`NKJV · 1982`).
 *
 * Deliberately conservative: only strips a year found at the very end of the
 * string. A name like "Magyar Bibliatársulat újfordítású Bibliája, 2014
 * (protestáns)" has more text after the year, so it's left alone rather than
 * risk mangling a title that doesn't fit the simple patterns. */
export function parseTranslationTitle(fullName: string): { title: string; year: string | null } {
  const trimmed = fullName.trim();
  const parenAtEnd = /^(.*?)[\s,]*\((\d{4})\)\s*$/.exec(trimmed);
  if (parenAtEnd) return { title: parenAtEnd[1].trim(), year: parenAtEnd[2] };

  const commaAtEnd = /^(.*?),\s*(\d{4})\s*$/.exec(trimmed);
  if (commaAtEnd) return { title: commaAtEnd[1].trim(), year: commaAtEnd[2] };

  const bareAtEnd = /^(.*\S)\s+(\d{4})$/.exec(trimmed);
  if (bareAtEnd) return { title: bareAtEnd[1].trim(), year: bareAtEnd[2] };

  return { title: trimmed, year: null };
}

type RemoteTranslation = {
  short_name: string;
  full_name: string;
  updated: number;
  dir?: string;
};

type RemoteLanguageGroup = {
  language: string;
  language_name?: string;
  translations: RemoteTranslation[];
};

/** BSB and KJV are already bundled — skip them by abbreviation regardless of
 * how their full_name string drifts in the API's data (confirmed live: the
 * static docs and the live payload disagree on BSB's full name, but the code
 * is a stable match). */
const ALREADY_BUNDLED = new Set(['BSB', 'KJV']);

const CATALOG_CACHE = new File(Paths.document, 'bible-catalog.json');
const CATALOG_URL = 'https://api.prayerpulse.io/bible/get-languages/';

/** Bumped whenever `CatalogEntry`'s shape changes meaning (a field renamed,
 * retyped, or removed — not just added). Confirmed live: a cache written
 * before `title`/`year` replaced `fullName` was trusted as-is by the old
 * `listAvailableTranslations`, rendering every row with a blank title and
 * only its gray code caption — the exact bug this version stamp closes off.
 * A version bump makes every existing on-device cache invalid at once,
 * which is the point: `listAvailableTranslations` then reads as empty and
 * the picker's own effect (`!hasValidCachedCatalog()`) silently refetches,
 * no manual pull-to-refresh required. */
const CATALOG_CACHE_VERSION = 1;

type CatalogCacheFile = { version: number; entries: CatalogEntry[] };

function isValidCatalogEntry(value: unknown): value is CatalogEntry {
  if (value == null || typeof value !== 'object') return false;
  const e = value as Record<string, unknown>;
  return (
    typeof e.code === 'string'
    && typeof e.title === 'string'
    && (e.year === null || typeof e.year === 'string')
    && typeof e.language === 'string'
    && typeof e.languageName === 'string'
    && typeof e.rtl === 'boolean'
    && typeof e.updatedAt === 'number'
  );
}

function flatten(groups: RemoteLanguageGroup[]): CatalogEntry[] {
  const entries: CatalogEntry[] = [];
  for (const group of groups) {
    for (const t of group.translations ?? []) {
      if (ALREADY_BUNDLED.has(t.short_name.toUpperCase())) continue;
      const { title, year } = parseTranslationTitle(t.full_name);
      entries.push({
        code: t.short_name,
        title,
        year,
        language: group.language,
        languageName: group.language_name ?? group.language,
        rtl: t.dir === 'rtl',
        updatedAt: t.updated,
      });
    }
  }
  return entries;
}

/** Fetches the live catalog and writes it to a local cache file. Call only
 * from an explicit user action (e.g. pull-to-refresh in the picker) — never
 * on a timer or on every app open, per the "don't call the API on every use"
 * requirement this whole feature exists to satisfy. */
export async function refreshCatalog(): Promise<CatalogEntry[]> {
  const response = await fetch(CATALOG_URL);
  if (!response.ok) throw new Error(`Failed to fetch translation catalog: ${response.status}`);
  const groups = (await response.json()) as RemoteLanguageGroup[];
  const entries = flatten(groups);
  const file: CatalogCacheFile = { version: CATALOG_CACHE_VERSION, entries };
  CATALOG_CACHE.write(JSON.stringify(file));
  return entries;
}

/** Reads the cached catalog. Returns an empty list (never throws) for a
 * missing, corrupt, version-mismatched, or shape-mismatched cache — every
 * one of those reads as "nothing fetched yet," so the picker shows its
 * empty state (or silently refetches, see `hasValidCachedCatalog`) rather
 * than rendering rows built from a shape it doesn't recognize. */
export function listAvailableTranslations(): CatalogEntry[] {
  if (!CATALOG_CACHE.exists) return [];
  try {
    const parsed = JSON.parse(CATALOG_CACHE.textSync());
    if (
      parsed == null
      || typeof parsed !== 'object'
      || parsed.version !== CATALOG_CACHE_VERSION
      || !Array.isArray(parsed.entries)
      || !parsed.entries.every(isValidCatalogEntry)
    ) {
      return [];
    }
    return parsed.entries as CatalogEntry[];
  } catch {
    return [];
  }
}

/** True only for a cache that exists AND is the current version/shape.
 * The picker's auto-refresh effect gates on this (not just file existence),
 * so a stale cache from before a schema change self-heals on next open
 * instead of silently showing blank-title rows until someone happens to
 * pull to refresh. */
export function hasValidCachedCatalog(): boolean {
  return listAvailableTranslations().length > 0;
}

export type LanguageGroup = { language: string; languageName: string; entries: CatalogEntry[] };

/** Groups entries by language for the picker's language filter, sorted by
 * translation count descending so the largest languages surface first. */
export function groupByLanguage(entries: CatalogEntry[]): LanguageGroup[] {
  const byLanguage = new Map<string, LanguageGroup>();
  for (const entry of entries) {
    const existing = byLanguage.get(entry.language);
    if (existing) existing.entries.push(entry);
    else byLanguage.set(entry.language, { language: entry.language, languageName: entry.languageName, entries: [entry] });
  }
  return [...byLanguage.values()].sort((a, b) => b.entries.length - a.entries.length);
}
