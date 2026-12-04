/**
 * User preferences: the daily goal, the reading defaults, and the active
 * translation.
 *
 * PURE module — no React, no `services/`, no react-native imports. Runs under
 * bun for `scripts/test-settings.ts` against `createMemoryKv()`, the same rule
 * `lib/history-schema.ts` and everything under `lib/bible/` follow.
 *
 * Two invariants carried over from the history store, for the same reasons:
 *
 *   - **Reading is total.** Every getter yields a usable value or the default.
 *     A malformed or out-of-range stored number must never reach the goal ring,
 *     because a goal of 0 divides by zero and a goal of NaN poisons every
 *     percentage downstream of it.
 *   - **Write-then-verify.** `set`, read back, compare; on mismatch restore the
 *     previous value. Memory must equal disk, so the in-memory snapshot is only
 *     replaced once the write is known to have landed.
 *
 * There are no persisted derived values here — a goal is an input, not a score.
 */

import { META_KEY } from './history-schema';
import type { KvBackend } from './history-store';
import type { TranslationCode } from './bible/canon';
import {
  isKnownTranslationCode,
  setInstalledTranslations,
  type InstalledTranslationMeta,
} from './bible/catalog';
import type { DailyGoal } from './stats';

/** Which unit the daily goal counts. A Bible reader thinks in chapters; a
 * speech-coach user thinks in minutes, and this app is both. */
export type GoalUnit = 'minutes' | 'chapters';

export const GOAL_UNITS: readonly GoalUnit[] = ['minutes', 'chapters'];

/** Bounds and step for each unit. `fallback` is what an absent or unusable
 * stored value reads as — never 0, which would make the goal unreachable. */
export const GOAL_RANGE: Record<GoalUnit, { min: number; max: number; step: number; fallback: number }> = {
  minutes: { min: 5, max: 120, step: 5, fallback: 20 },
  chapters: { min: 1, max: 20, step: 1, fallback: 1 },
};

/** How many teleprompter presets exist. Kept as a count rather than importing
 * `TELEPROMPTER_TEXT_SIZES` so this module stays free of `constants/`, whose
 * other members pull in React components. */
export const TELEPROMPTER_SIZE_COUNT = 3;
const TELEPROMPTER_SIZE_FALLBACK = 1;

export type AppSettings = {
  goalUnit: GoalUnit;
  dailyGoalMinutes: number;
  dailyGoalChapters: number;
  translation: TranslationCode;
  /** Index into `TELEPROMPTER_TEXT_SIZES`, 0–2. */
  teleprompterSizeIndex: number;
  autoContinue: boolean;
  /**
   * Whether a Rare or Singular lexicon word takes a gold ink in the text once
   * it has been spoken.
   *
   * **Off by default, deliberately.** The reading surface is the one thing in
   * this app that should be calm, and the chips already announce every find
   * without touching the scripture. This is for people who want the marks; it
   * is not something to opt out of.
   */
  markLexiconWords: boolean;
  /**
   * Preview switch for the badge grid: shows every badge as earned so its art
   * can be reviewed without actually reading the whole Bible.
   *
   * Purely cosmetic — it never touches `award-store.ts` or the ceremony queue,
   * so turning it off hands back exactly the earned/unearned state the reader's
   * real history produces.
   */
  previewAllBadges: boolean;
};

export const DEFAULT_SETTINGS: AppSettings = {
  goalUnit: 'minutes',
  dailyGoalMinutes: GOAL_RANGE.minutes.fallback,
  dailyGoalChapters: GOAL_RANGE.chapters.fallback,
  translation: 'KJV',
  teleprompterSizeIndex: TELEPROMPTER_SIZE_FALLBACK,
  autoContinue: true,
  markLexiconWords: false,
  previewAllBadges: false,
};

/** Snap to the unit's step and clamp into range. Applied on read as well as on
 * write, so a value stored by a build with different bounds still lands
 * somewhere the stepper can reach. */
export function clampGoal(unit: GoalUnit, amount: number): number {
  const range = GOAL_RANGE[unit];
  if (!Number.isFinite(amount)) return range.fallback;
  const snapped = Math.round(amount / range.step) * range.step;
  return Math.min(range.max, Math.max(range.min, snapped));
}

/** The goal as `lib/stats.ts` consumes it. One definition of "today's goal",
 * shared by the ring, the week strip, and the Settings preview. */
export function dailyGoal(settings: AppSettings): DailyGoal {
  return settings.goalUnit === 'chapters'
    ? { unit: 'chapters', amount: settings.dailyGoalChapters }
    : { unit: 'minutes', amount: settings.dailyGoalMinutes };
}

/** "20 min" / "3 chapters" — the denominator, spelled out. */
export function formatGoal(goal: DailyGoal): string {
  if (goal.unit === 'minutes') return `${goal.amount} min`;
  return `${goal.amount} chapter${goal.amount === 1 ? '' : 's'}`;
}

// --- store -------------------------------------------------------------------

export type SettingsStoreDeps = {
  kv: KvBackend;
  onWarn?: (message: string, detail?: unknown) => void;
};

function readUnit(kv: KvBackend): GoalUnit {
  const raw = kv.getString(META_KEY.goalUnit);
  return raw === 'chapters' || raw === 'minutes' ? raw : DEFAULT_SETTINGS.goalUnit;
}

function readTranslation(kv: KvBackend): TranslationCode {
  const raw = kv.getString(META_KEY.bibleTranslation);
  // Guard on the known-code set (bundled ∪ installed) rather than a literal
  // union: a code this build doesn't recognize — bundled or downloaded —
  // must fall back, not be trusted into a query.
  return raw != null && isKnownTranslationCode(raw)
    ? (raw as TranslationCode)
    : DEFAULT_SETTINGS.translation;
}

/** Reads the downloaded-translation catalog and mirrors it into
 * `lib/bible/catalog.ts`'s in-memory cache, so `isKnownTranslationCode` and
 * `getInstalledTranslation` (used by services/bible-db.ts) reflect disk state
 * as soon as settings are read. A malformed blob parses as empty rather than
 * throwing — parsing here is total, same as every other stored payload. */
export function readInstalledTranslations(kv: KvBackend): InstalledTranslationMeta[] {
  const raw = kv.getString(META_KEY.installedTranslations);
  if (raw == null) {
    setInstalledTranslations([]);
    return [];
  }
  try {
    const parsed = JSON.parse(raw);
    const list: InstalledTranslationMeta[] = Array.isArray(parsed)
      ? parsed.filter(
          (t): t is InstalledTranslationMeta =>
            t != null
            && typeof t.code === 'string'
            && typeof t.title === 'string'
            && (t.year === null || typeof t.year === 'string')
            && typeof t.language === 'string'
            && typeof t.languageName === 'string'
            && typeof t.rtl === 'boolean'
            && typeof t.downloadedAt === 'number'
            && typeof t.bytes === 'number',
        )
      : [];
    setInstalledTranslations(list);
    return list;
  } catch {
    setInstalledTranslations([]);
    return [];
  }
}

/** Write-then-verify, same discipline as every other persisted field. Updates
 * the in-memory catalog mirror only after the write is confirmed on disk. */
export function writeInstalledTranslations(
  kv: KvBackend,
  list: InstalledTranslationMeta[],
): boolean {
  const key = META_KEY.installedTranslations;
  const value = JSON.stringify(list);
  try {
    kv.set(key, value);
    if (kv.getString(key) !== value) throw new Error('verify mismatch');
    setInstalledTranslations(list);
    return true;
  } catch {
    setInstalledTranslations(readInstalledTranslations(kv));
    return false;
  }
}

function readSizeIndex(kv: KvBackend): number {
  const raw = kv.getNumber(META_KEY.teleprompterSize);
  if (raw == null || !Number.isInteger(raw) || raw < 0 || raw >= TELEPROMPTER_SIZE_COUNT) {
    return DEFAULT_SETTINGS.teleprompterSizeIndex;
  }
  return raw;
}

function readSettings(kv: KvBackend): AppSettings {
  // Populate the catalog mirror before anything below depends on it —
  // readTranslation() validates against it.
  readInstalledTranslations(kv);
  return {
    goalUnit: readUnit(kv),
    dailyGoalMinutes: clampGoal(
      'minutes',
      kv.getNumber(META_KEY.dailyGoalMinutes) ?? DEFAULT_SETTINGS.dailyGoalMinutes,
    ),
    dailyGoalChapters: clampGoal(
      'chapters',
      kv.getNumber(META_KEY.dailyGoalChapters) ?? DEFAULT_SETTINGS.dailyGoalChapters,
    ),
    translation: readTranslation(kv),
    teleprompterSizeIndex: readSizeIndex(kv),
    autoContinue: kv.getBoolean(META_KEY.autoContinue) ?? DEFAULT_SETTINGS.autoContinue,
    markLexiconWords:
      kv.getBoolean(META_KEY.markLexiconWords) ?? DEFAULT_SETTINGS.markLexiconWords,
    previewAllBadges:
      kv.getBoolean(META_KEY.previewAllBadges) ?? DEFAULT_SETTINGS.previewAllBadges,
  };
}

/** Normalizes a patch before it is written, so no clamping rule lives at a call
 * site. Unknown-shaped values are dropped rather than persisted. */
function normalize(patch: Partial<AppSettings>, current: AppSettings): AppSettings {
  const next: AppSettings = { ...current };
  if (patch.goalUnit === 'minutes' || patch.goalUnit === 'chapters') next.goalUnit = patch.goalUnit;
  if (patch.dailyGoalMinutes != null) next.dailyGoalMinutes = clampGoal('minutes', patch.dailyGoalMinutes);
  if (patch.dailyGoalChapters != null) next.dailyGoalChapters = clampGoal('chapters', patch.dailyGoalChapters);
  if (patch.translation != null && isKnownTranslationCode(patch.translation)) {
    next.translation = patch.translation;
  }
  if (
    patch.teleprompterSizeIndex != null
    && Number.isInteger(patch.teleprompterSizeIndex)
    && patch.teleprompterSizeIndex >= 0
    && patch.teleprompterSizeIndex < TELEPROMPTER_SIZE_COUNT
  ) {
    next.teleprompterSizeIndex = patch.teleprompterSizeIndex;
  }
  if (typeof patch.autoContinue === 'boolean') next.autoContinue = patch.autoContinue;
  if (typeof patch.markLexiconWords === 'boolean') next.markLexiconWords = patch.markLexiconWords;
  if (typeof patch.previewAllBadges === 'boolean') next.previewAllBadges = patch.previewAllBadges;
  return next;
}

const FIELD_KEY: Record<keyof AppSettings, string> = {
  goalUnit: META_KEY.goalUnit,
  dailyGoalMinutes: META_KEY.dailyGoalMinutes,
  dailyGoalChapters: META_KEY.dailyGoalChapters,
  translation: META_KEY.bibleTranslation,
  teleprompterSizeIndex: META_KEY.teleprompterSize,
  autoContinue: META_KEY.autoContinue,
  markLexiconWords: META_KEY.markLexiconWords,
  previewAllBadges: META_KEY.previewAllBadges,
};

export function createSettingsStore(deps: SettingsStoreDeps) {
  const { kv } = deps;
  const warn = deps.onWarn ?? (() => {});

  // Cached so `getAll` returns a STABLE reference between changes —
  // `useSyncExternalStore` compares snapshots by identity and re-reading the
  // backend on every render would loop forever.
  let snapshot: AppSettings | null = null;
  const listeners = new Set<() => void>();

  function current(): AppSettings {
    if (!snapshot) snapshot = readSettings(kv);
    return snapshot;
  }

  function notify() {
    for (const listener of listeners) listener();
  }

  /** Writes one field and reads it back. Returns false and restores the prior
   * value if the read-back disagrees, so a partially applied patch never
   * becomes the in-memory truth. */
  function writeField(key: string, value: string | number | boolean): boolean {
    const previous = kv.contains(key)
      ? (kv.getString(key) ?? kv.getNumber(key) ?? kv.getBoolean(key))
      : undefined;
    try {
      kv.set(key, value);
      const readBack = typeof value === 'string'
        ? kv.getString(key)
        : typeof value === 'number'
          ? kv.getNumber(key)
          : kv.getBoolean(key);
      if (readBack !== value) throw new Error('verify mismatch');
      return true;
    } catch (error) {
      warn(`[settings] failed to persist ${key}`, error);
      try {
        if (previous === undefined) kv.remove(key);
        else kv.set(key, previous);
      } catch (restoreError) {
        warn(`[settings] failed to restore ${key}`, restoreError);
      }
      return false;
    }
  }

  return {
    getAll(): AppSettings {
      return current();
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    /** Applies a patch, persisting only the fields that actually changed.
     * Returns the settings as they now are — which is the previous value for
     * any field whose write failed. */
    update(patch: Partial<AppSettings>): AppSettings {
      const before = current();
      const desired = normalize(patch, before);

      const committed: AppSettings = { ...before };
      let changed = false;
      for (const field of Object.keys(FIELD_KEY) as (keyof AppSettings)[]) {
        if (desired[field] === before[field]) continue;
        if (writeField(FIELD_KEY[field], desired[field])) {
          (committed as Record<string, unknown>)[field] = desired[field];
          changed = true;
        }
      }

      if (changed) {
        snapshot = committed;
        notify();
      }
      return snapshot ?? before;
    },
    /** Drops every stored preference so the defaults apply again. */
    reset(): void {
      for (const key of Object.values(FIELD_KEY)) {
        try {
          kv.remove(key);
        } catch (error) {
          warn(`[settings] failed to clear ${key}`, error);
        }
      }
      snapshot = readSettings(kv);
      notify();
    },
  };
}

export type SettingsStore = ReturnType<typeof createSettingsStore>;
