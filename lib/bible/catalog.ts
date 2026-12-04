import { TRANSLATIONS } from './canon';

/** Metadata for a translation the user has downloaded from the PrayerPulse
 * catalog and installed on-device. This is the one thing actually persisted
 * for a downloaded translation — the derived SQLite index rebuilds from the
 * cached JSON whenever it's missing (see services/translation-download.ts). */
export type InstalledTranslationMeta = {
  code: string;
  title: string;
  /** Publication year, if the source title had one — kept separate so it
   * renders next to the abbreviation ("YLT · 1898") rather than wrapping
   * inside the title itself. */
  year: string | null;
  language: string;
  languageName: string;
  rtl: boolean;
  downloadedAt: number;
  bytes: number;
};

/** In-memory mirror of the persisted installed-translation list. Populated
 * once at startup (and after every install/delete) by lib/settings.ts, which
 * owns the actual MMKV read/write — this module stays free of storage and
 * react-native imports per AGENTS.md's "lib/ is pure" rule. */
let installed: Record<string, InstalledTranslationMeta> = {};
// Cached array reference — `useSyncExternalStore` requires getSnapshot to
// return the SAME reference between calls when nothing changed, or it
// re-renders forever comparing a fresh array to itself.
let installedList: InstalledTranslationMeta[] = [];
const listeners = new Set<() => void>();

/** For `useSyncExternalStore` consumers (the Settings card, the picker) to
 * re-render when a translation finishes downloading or is deleted. */
export function subscribeInstalledTranslations(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setInstalledTranslations(list: InstalledTranslationMeta[]): void {
  installed = Object.fromEntries(list.map((t) => [t.code, t]));
  installedList = list;
  for (const listener of listeners) listener();
}

export function getInstalledTranslation(code: string): InstalledTranslationMeta | undefined {
  return installed[code];
}

export function listInstalledTranslations(): InstalledTranslationMeta[] {
  return installedList;
}

/** True for a bundled translation (KJV/BSB) or any downloaded one currently
 * installed. Settings validation and the picker UI both gate on this rather
 * than the bundled-only TRANSLATIONS map. */
export function isKnownTranslationCode(code: string): boolean {
  return Object.prototype.hasOwnProperty.call(TRANSLATIONS, code) || code in installed;
}

/** Title for any known translation, bundled or downloaded — used anywhere the
 * UI shows a translation's name without caring which layer it came from. */
export function titleForTranslationCode(code: string): string | undefined {
  return TRANSLATIONS[code]?.title ?? installed[code]?.title;
}
