import { X } from 'lucide-react-native';
import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, useColorScheme, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BadgeGhost, BadgeSeal } from '@/components/badges/badge-seal';
import { useSealTilt } from '@/components/badges/use-seal-tilt';
import { TickBar } from '@/components/metrics';
import { PressableScale } from '@/components/pressable-scale';
import { palette } from '@/constants/colors';
import { fonts } from '@/constants/fonts';
import { metricColors } from '@/constants/metrics';
import { ENTER_SCALE, timing } from '@/constants/motion';
import { FAMILY_LABELS, type BadgeState } from '@/lib/badges';
import { useAwards } from '@/hooks/use-badges';

const HERO = 172;

/**
 * One badge, opened from the grid.
 *
 * This is where a badge becomes an object you can handle: the seal is at hero
 * size and it is **tilt-interactive** — drag it, or tilt the phone, and the light
 * crosses it. Only the hero instances get that, because each one registers a
 * device-motion listener (`use-seal-tilt.ts`).
 *
 * Unearned badges open too, and that is the point. The sheet states the criterion
 * in full and shows a `TickBar` against the real denominator, because the honest
 * answer to "what is this one" is more motivating than a padlock
 * (`docs/plan/06-design-philosophy.md` §4, principle 4). A horizontal bar, not a
 * ring: bars are what this app already uses to mean *progress*, everywhere from
 * the Lexicon card to the skill rows.
 */
export function BadgeSheet({
  state,
  onClose,
}: {
  state: BadgeState | null;
  onClose: () => void;
}) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const colors = palette[scheme];
  const metric = metricColors[scheme];
  const insets = useSafeAreaInsets();
  const awards = useAwards();

  const enter = useSharedValue(0);
  useEffect(() => {
    enter.value = withTiming(state ? 1 : 0, timing.transition);
  }, [enter, state]);

  // Destructured for the same reason as the ceremony: never let a worklet's
  // closure reach the handle's `PanGesture`, which Reanimated cannot copy.
  const { tilt, gesture: tiltGesture, style: tiltStyle } = useSealTilt(HERO);

  const backdropStyle = useAnimatedStyle(() => ({ opacity: enter.value * 0.55 }));
  const sheetStyle = useAnimatedStyle(() => ({
    opacity: enter.value > 0 ? 1 : 0,
    transform: [
      { translateY: (1 - enter.value) * 12 },
      { scale: ENTER_SCALE + enter.value * (1 - ENTER_SCALE) },
    ],
  }));

  if (!state) return null;

  const { badge, earned, current, target } = state;
  const awardedAt = awards.get(badge.id)?.t ?? null;

  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close">
        <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, backdropStyle]} />
      </Pressable>

      <Animated.View
        style={[
          styles.sheet,
          { backgroundColor: colors.card, paddingBottom: insets.bottom + 20 },
          sheetStyle,
        ]}>
        <PressableScale
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close"
          hitSlop={10}
          style={[styles.close, { backgroundColor: metric.iconTile }]}>
          <X size={18} color={metric.label} strokeWidth={2.2} />
        </PressableScale>

        {earned ? (
          <GestureDetector gesture={tiltGesture}>
            {/* Explicit size — see the note in badge-award.tsx: a 3D-transformed
                view sized by its children is clipped mid-face on iOS. */}
            <Animated.View style={[{ width: HERO, height: HERO }, tiltStyle]}>
              <BadgeSeal badge={badge} size={HERO} tilt={tilt} />
            </Animated.View>
          </GestureDetector>
        ) : (
          <BadgeGhost badge={badge} size={HERO} />
        )}

        <Text style={[styles.family, { color: metric.label }]}>
          {FAMILY_LABELS[badge.family].toUpperCase()}
        </Text>
        <Text style={[styles.name, { color: colors.foreground }]}>{badge.name}</Text>
        <Text style={[styles.criterion, { color: metric.caption }]}>{badge.criterion}</Text>

        {earned ? (
          <View style={styles.earnedRow}>
            <Text style={[styles.earnedLabel, { color: colors.foreground }]}>
              {badge.ceremonyLine}
            </Text>
            {awardedAt != null ? (
              <Text style={[styles.earnedDate, { color: metric.label }]}>
                Earned {formatDate(awardedAt)}
              </Text>
            ) : null}
          </View>
        ) : (
          <View style={styles.progressBlock}>
            <TickBar
              fill={target === 0 ? 0 : current / target}
              tickCount={24}
              height={10}
              tickWidth={3}
            />
            <Text style={[styles.progressLabel, { color: metric.label }]}>
              {current.toLocaleString()} of {target.toLocaleString()}
            </Text>
          </View>
        )}
      </Animated.View>
    </View>
  );
}

/** "3 Aug 2026". No relative dates: "2 months ago" is a worse answer than the
 * day it happened for something the user will look at years from now. */
function formatDate(ms: number): string {
  return new Date(ms).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

const styles = StyleSheet.create({
  backdrop: { backgroundColor: '#000000' },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 24,
    paddingTop: 28,
    borderTopLeftRadius: 34,
    borderTopRightRadius: 34,
    borderCurve: 'continuous',
    alignItems: 'center',
  },
  close: {
    position: 'absolute',
    top: 16,
    right: 16,
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  family: { fontSize: 11, fontFamily: fonts.bold, letterSpacing: 1.4, marginTop: 20 },
  name: { fontSize: 28, fontFamily: fonts.bold, letterSpacing: -0.4, marginTop: 6, textAlign: 'center' },
  criterion: { fontSize: 15, fontFamily: fonts.regular, marginTop: 6, textAlign: 'center', lineHeight: 21 },
  earnedRow: { alignItems: 'center', gap: 4, marginTop: 18 },
  earnedLabel: { fontSize: 15, fontFamily: fonts.semibold, textAlign: 'center' },
  earnedDate: { fontSize: 13, fontFamily: fonts.regular },
  progressBlock: { alignSelf: 'stretch', alignItems: 'center', gap: 10, marginTop: 20 },
  progressLabel: { fontSize: 13, fontFamily: fonts.medium },
});
