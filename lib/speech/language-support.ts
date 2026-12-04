import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition';

/**
 * Whether a given language actually has speech recognition on THIS device —
 * queried at runtime via `getSupportedLocales()`, never a hardcoded doc list.
 * Apple's and Google's real support is device- and OS-version-dependent, so
 * a fixed list would silently go stale (see docs/translations.md).
 */

let cached: { locales: Set<string>; installed: Set<string> } | null = null;

async function loadSupportedLocales(): Promise<{ locales: Set<string>; installed: Set<string> }> {
  if (cached) return cached;
  try {
    const result = await ExpoSpeechRecognitionModule.getSupportedLocales({});
    cached = {
      locales: new Set(result.locales.map((l) => l.toLowerCase())),
      installed: new Set(result.installedLocales.map((l) => l.toLowerCase())),
    };
  } catch {
    // Android 12 and below, or a missing recognition service, both return
    // here rather than throwing further up — treat as "nothing supported"
    // rather than crashing the translation picker or a practice screen.
    cached = { locales: new Set(), installed: new Set() };
  }
  return cached;
}

/** BCP-47-ish locale a language code most plausibly maps to for a
 * getSupportedLocales() lookup. Deliberately narrow: only the languages the
 * PrayerPulse catalog actually offers today (see docs/translations.md) get an
 * entry — an unmapped language reads as unsupported rather than guessing. */
const LANGUAGE_TO_LOCALE: Record<string, string> = {
  english: 'en-us',
  spanish: 'es-es',
  portuguese: 'pt-br',
  ukrainian: 'uk-ua',
  russian: 'ru-ru',
  chinese: 'zh-cn',
  korean: 'ko-kr',
  japanese: 'ja-jp',
  german: 'de-de',
  french: 'fr-fr',
  hebrew: 'he-il',
  greek: 'el-gr',
  arabic: 'ar-sa',
  farsi: 'fa-ir',
  dutch: 'nl-nl',
  czech: 'cs-cz',
  hindi: 'hi-in',
  indonesian: 'id-id',
  polish: 'pl-pl',
  romanian: 'ro-ro',
  norwegian: 'nb-no',
  swedish: 'sv-se',
  vietnamese: 'vi-vn',
  italian: 'it-it',
  afrikaans: 'af-za',
};

export type SpeechSupport = 'installed' | 'downloadable' | 'unsupported';

/** Whether pronunciation-coached practice (drills, freestyle scoring) should
 * be offered for a translation's language on this device. Reading and
 * chapter-tracking stay available regardless — only the coached-practice UI
 * gates on this. */
export async function speechSupportForLanguage(language: string): Promise<SpeechSupport> {
  const locale = LANGUAGE_TO_LOCALE[language.toLowerCase()];
  if (!locale) return 'unsupported';
  const { locales, installed } = await loadSupportedLocales();
  if (installed.has(locale)) return 'installed';
  if (locales.has(locale)) return 'downloadable';
  return 'unsupported';
}

/** Clears the cached probe — call after the OS installs/removes an on-device
 * language pack, or in tests. */
export function resetSpeechSupportCache(): void {
  cached = null;
}
