/**
 * Badges — the catalog, the derivation, and the acknowledgement store.
 *
 * PURE. `scripts/test-badges.ts` imports straight from here under bun, which is
 * the reason none of these three files may ever import React, `react-native`, or
 * anything under `services/`.
 */

export {
  BADGES,
  BADGE_FAMILIES,
  BADGE_TOTALS,
  DAWN_HOURS,
  FAITHFUL_DAYS,
  FAMILY_CAPTIONS,
  FAMILY_LABELS,
  GENEALOGY,
  PSALM_117,
  PSALM_119,
  VIGIL_HOURS,
  badgeById,
  badgesInFamily,
  ceremonyRank,
  type Badge,
  type BadgeFamily,
  type BadgeIconKey,
  type BadgeMark,
} from './catalog';

export {
  earnedIds,
  evaluateBadges,
  inOrderRun,
  localHourOf,
  nextDistance,
  type BadgeInput,
  type BadgeState,
} from './derive';

export { VOICEPRINT_BARS, voiceprint } from './voiceprint';

export {
  AWARD_SCHEMA_VERSION,
  awardKey,
  createAwardStore,
  parseAward,
  parseAwardKey,
  type Award,
  type AwardStore,
} from './award-store';
