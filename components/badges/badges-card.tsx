import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import * as Haptics from 'expo-haptics';
import { Award } from 'lucide-react-native';
import { StyleSheet, Text, useColorScheme, View } from 'react-native';

import { BadgeGhost, BadgeSeal } from '@/components/badges/badge-seal';
import { TickBar } from '@/components/metrics';
import { PressableScale } from '@/components/pressable-scale';
import { palette } from '@/constants/colors';
import { fonts } from '@/constants/fonts';
import { metricColors } from '@/constants/metrics';
import type { BadgeState } from '@/lib/badges';

/** Big enough that the mark is legible, small enough that four fit a row with
 * their captions on a 375pt device. */
const SEAL = 62;

const THEME = {
  light: {
    glassTint: 'rgba(255,255,255,0.45)',
    solidFallback: 'rgba(255,255,255,0.96)',
    secondary: '#77777E',
    badgeBg: '#1C1C21',
    badgeText: '#FFFFFF',
  },
  dark: {
    glassTint: 'rgba(10,10,12,0.55)',
    solidFallback: 'rgba(26,26,30,0.96)',
    secondary: '#9E9EA6',
    badgeBg: '#F2F2F5',
    badgeText: '#111114',
  },
} as const;

export type BadgesCardProps = {
  earned: number;
  total: number;
  /** Most recently earned first. */
  recent: readonly BadgeState[];
  /** The nearest unearned badge — what is next, stated plainly. */
  next: BadgeState | null;
  onOpen: () => void;
};

/**
 * "Badges" on the Bible tab.
 *
 * Structurally the Lexicon card's twin (`components/bible/lexicon-card.tsx`) —
 * same radius, same glass tint, same "Open" pill — because they are the same kind
 * of object: a finite collection with a real denominator. Reusing the shape is why
 * a new card looks like an old one.
 *
 * The bottom row is the part that earns the slot: **what is next**, with its
 * criterion and a bar against the real denominator. Not "you're on a roll" and
 * not a countdown — just the nearest specific thing, which is the only honest
 * form of encouragement this app allows itself.
 *
 * No glass nesting: the card's `GlassView` is the outer surface and the "Open"
 * pill inside it is a plain view, because nested glass does not render on iOS 26
 * (`components/practice/freestyle-card.tsx`).
 */
export function BadgesCard({ earned, total, recent, next, onOpen }: BadgesCardProps) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const theme = THEME[scheme];
  const metric = metricColors[scheme];
  const colors = palette[scheme];
  const hasGlass = isLiquidGlassAvailable();

  const open = () => {
    Haptics.selectionAsync();
    onOpen();
  };

  const body = (
    <>
      <View style={styles.header}>
        <Text style={[styles.summary, { color: theme.secondary }]}>
          {earned} of {total} earned
        </Text>
        <PressableScale
          onPress={open}
          accessibilityRole="button"
          accessibilityLabel="Open badges"
          hitSlop={8}
          style={[styles.openPill, { backgroundColor: theme.badgeBg }]}>
          <Award size={13} color={theme.badgeText} />
          <Text style={[styles.openLabel, { color: theme.badgeText }]}>Open</Text>
        </PressableScale>
      </View>

      {recent.length > 0 ? (
        <View style={styles.seals}>
          {recent.map((state) => (
            <View key={state.badge.id} style={{ width: SEAL }}>
              <BadgeSeal badge={state.badge} size={SEAL} />
              <Text
                style={[styles.sealName, { color: colors.foreground }]}
                numberOfLines={1}>
                {state.badge.name}
              </Text>
            </View>
          ))}
        </View>
      ) : (
        /* Nothing earned yet. Showing the FIRST badge as a ghost beats an empty
           state: it says what to do (read a chapter) by showing the thing that
           happens when you do. */
        next != null ? (
          <View style={styles.seals}>
            <View style={{ width: SEAL }}>
              <BadgeGhost badge={next.badge} size={SEAL} />
              <Text style={[styles.sealName, { color: metric.label }]} numberOfLines={1}>
                {next.badge.name}
              </Text>
            </View>
            <Text style={[styles.emptyCopy, { color: theme.secondary }]}>
              Every badge here is for scripture spoken aloud. Read a chapter and the
              first one is yours.
            </Text>
          </View>
        ) : null
      )}

      {next != null ? (
        <View style={styles.nextBlock}>
          <View style={styles.nextCopy}>
            <Text style={[styles.nextLabel, { color: colors.foreground }]} numberOfLines={1}>
              Next: {next.badge.name}
            </Text>
            <Text style={[styles.nextCriterion, { color: theme.secondary }]} numberOfLines={1}>
              {next.badge.criterion}
            </Text>
          </View>
          <TickBar
            fill={next.target === 0 ? 0 : next.current / next.target}
            tickCount={14}
            height={8}
            tickWidth={3}
            style={styles.meter}
          />
        </View>
      ) : null}
    </>
  );

  return hasGlass ? (
    <GlassView glassEffectStyle="regular" style={[styles.card, { backgroundColor: theme.glassTint }]}>
      {body}
    </GlassView>
  ) : (
    <View style={[styles.card, { backgroundColor: theme.solidFallback }]}>{body}</View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 30,
    borderCurve: 'continuous',
    overflow: 'hidden',
    paddingBottom: 14,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 18,
    paddingRight: 12,
    paddingTop: 12,
    paddingBottom: 12,
  },
  summary: { fontSize: 15, fontFamily: fonts.semibold },
  openPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 50,
    borderCurve: 'continuous',
  },
  openLabel: { fontSize: 14, fontFamily: fonts.semibold },
  seals: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingHorizontal: 18,
  },
  sealName: { fontSize: 11, fontFamily: fonts.semibold, marginTop: 6 },
  emptyCopy: { flex: 1, fontSize: 13, fontFamily: fonts.regular, lineHeight: 18 },
  nextBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 18,
    paddingTop: 14,
  },
  nextCopy: { flex: 1, gap: 2 },
  nextLabel: { fontSize: 15, fontFamily: fonts.semibold, letterSpacing: -0.2 },
  nextCriterion: { fontSize: 13, fontFamily: fonts.regular },
  meter: { width: 70 },
});
