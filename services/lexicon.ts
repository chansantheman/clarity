import { createDiscoveryStore } from '@/lib/lexicon/discovery-store';
import { kv } from './kv';

/**
 * The app's one lexicon discovery store.
 *
 * Discoveries live in the `lx/` namespace and are deliberately NOT touched by
 * `clearHistory()` (`lib/history-store.ts` clears only records, words,
 * quarantine and its own counters). Erasing your practice history should not
 * erase words you found by reading them out loud — those were earned, and the
 * app never destroys earned state without being asked.
 */
export const discoveryStore = createDiscoveryStore({
  kv,
  onWarn: (message, detail) => console.warn(message, detail),
});
