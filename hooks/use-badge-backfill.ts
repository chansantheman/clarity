import { useEffect } from 'react';

import { backfillBadges } from '@/services/badges';

import { useTranslation } from './use-app-settings';

/**
 * Acknowledges everything already earned, once, on the first launch that has this
 * feature.
 *
 * Mounted at the root so it runs whatever screen the app opens on. Without it the
 * first chapter a returning reader finishes would queue a ceremony for every
 * badge their existing history already satisfied — Genesis, First Words,
 * Featherweight, Faithful — and the one they actually just earned would be lost
 * in that crowd.
 *
 * After the first run this is a single boolean read, so calling it on every
 * launch costs nothing. It reads the record store synchronously, which is safe:
 * `lib/history-store.ts` hydrates on first access rather than asynchronously.
 */
export function useBadgeBackfill(): void {
  const code = useTranslation();

  useEffect(() => {
    backfillBadges(code);
  }, [code]);
}
