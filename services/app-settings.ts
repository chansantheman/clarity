import { createSettingsStore } from '@/lib/settings';
import { kv } from './kv';

/**
 * The app's one preferences store, bound to the shared MMKV backend.
 *
 * Preferences live in the `meta/` namespace and are deliberately NOT cleared by
 * `clearHistory()` (`lib/history-store.ts:612-635` only removes records, words,
 * quarantine, and the sequence counters) — erasing your history should not also
 * reset your daily goal.
 */
export const appSettings = createSettingsStore({
  kv,
  onWarn: (message, detail) => console.warn(message, detail),
});
