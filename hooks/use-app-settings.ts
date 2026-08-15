import { useCallback, useMemo, useSyncExternalStore } from 'react';

import {
  listInstalledTranslations,
  subscribeInstalledTranslations,
  type InstalledTranslationMeta,
} from '@/lib/bible/catalog';
import { dailyGoal, type AppSettings } from '@/lib/settings';
import type { DailyGoal } from '@/lib/stats';
import { appSettings } from '@/services/app-settings';

/** The current preferences. The store caches its snapshot, so this re-renders
 * only when a setting actually changes. */
export function useAppSettings(): AppSettings {
  return useSyncExternalStore(appSettings.subscribe, appSettings.getAll, appSettings.getAll);
}

/** Preferences plus the setter, for the screens that write them. */
export function useSettingsUpdate(): (patch: Partial<AppSettings>) => void {
  return useCallback((patch: Partial<AppSettings>) => {
    appSettings.update(patch);
  }, []);
}

/** Today's goal in whichever unit is selected — the one definition shared by
 * the ring, the week strip, and the Settings preview.
 *
 * Memoized on the settings snapshot: `dailyGoal()` builds a fresh object every
 * call, and an unstable reference here would defeat the `useMemo` in every
 * consumer that takes the goal as a dependency. */
export function useDailyGoal(): DailyGoal {
  const settings = useAppSettings();
  return useMemo(() => dailyGoal(settings), [settings]);
}

/** The translation every Bible surface reads. Kept behind a hook so switching
 * it re-renders the book list, the chapter grid, and the progress cards
 * together instead of leaving one of them on the old canon. */
export function useTranslation() {
  return useAppSettings().translation;
}

/** Downloaded (non-bundled) translations currently installed on-device.
 * Re-renders whenever one finishes downloading or is deleted. */
export function useInstalledTranslations(): InstalledTranslationMeta[] {
  return useSyncExternalStore(
    subscribeInstalledTranslations,
    listInstalledTranslations,
    listInstalledTranslations,
  );
}
