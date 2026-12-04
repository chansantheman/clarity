import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import * as Haptics from 'expo-haptics';
import { useEffect } from 'react';
import { StyleSheet, Text, useColorScheme, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { rarityColor, SUIT_ICON } from '@/components/bible/lexicon-chip';
import { palette } from '@/constants/colors';
import { fonts } from '@/constants/fonts';
import { metricColors } from '@/constants/metrics';
import { EASE, REDUCE, TRANSITION_MS } from '@/constants/motion';
import { rarityOf, type LexiconEntry } from '@/lib/lexicon';

/**
 * The in-session reveal for a lexicon find.
 *
 * **A chip, never a modal.** It must not cover the text being read: a person
 * mid-chapter is concentrating, and interrupting that to congratulate them is
 * the app inserting itself into a moment that is not about it
 * (`docs/plan/06-design-philosophy.md` §7). So it tucks under the top bar,
 * announces once, and leaves.
 *
 * **No animated opacity anywhere.** The chip is a `GlassView`, and iOS renders
 * glass empty beneath an ancestor whose opacity is animated — the codebase's
 * single most repeated finding. It enters and leaves on transform alone and
 * slides up behind `SessionTopBar`'s `ProgressiveBlur`, which supplies the fade
 * for free and looks better than a fade would.
 */

export type DiscoveryChipProps = {
  /** The find to announce, or null for nothing on screen. */
  entry: LexiconEntry | null;
};

export function DiscoveryChip({ entry }: DiscoveryChipProps) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const insets = useSafeAreaInsets();
  const hasGlass = isLiquidGlassAvailable();
  const colors = palette[scheme];

  const progress = useSharedValue(0);

  useEffect(() => {
    if (!entry) {
      progress.value = withTiming(0, { duration: TRANSITION_MS, easing: EASE, reduceMotion: REDUCE });
      return;
    }

    // Haptic frequency must be inversely proportional to event frequency
    // (§6). A common word can fire several times a chapter, so it stays under
    // the noise floor; a Singular find should feel different in your hand, not
    // just on screen.
    const rarity = rarityOf(entry.occurrences);
    if (rarity === 'rare' || rarity === 'singular') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } else {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }

    progress.value = withTiming(1, { duration: 220, easing: EASE, reduceMotion: REDUCE });
  }, [entry, progress]);

  const style = useAnimatedStyle(() => ({
    transform: [
      // Enters rising 12pt; leaves by travelling far enough to sit inside the
      // top bar's blur. The spec's -14 was measured to leave it visible just
      // below the blur's edge, which read as a glitch rather than an exit.
      { translateY: progress.value === 0 ? -40 : (1 - progress.value) * 12 },
      // Never from scale(0): real objects do not come from nowhere.
      { scale: 0.92 + progress.value * 0.08 },
    ],
  }));

  if (!entry) return null;

  const rarity = rarityOf(entry.occurrences);
  const Icon = SUIT_ICON[entry.suit];
  const tint = rarityColor(rarity, scheme);

  const body = (
    <>
      <Icon size={15} color={tint} strokeWidth={2} />
      <Text style={[styles.word, { color: colors.foreground }]} numberOfLines={1}>
        {entry.word}
      </Text>
    </>
  );

  return (
    <Animated.View
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      accessibilityLabel={`Found ${entry.word}, ${rarity}`}
      style={[styles.wrap, { top: insets.top + 6 + 44 + 12 }, style]}>
      {hasGlass ? (
        <GlassView glassEffectStyle="regular" style={styles.chip}>
          {body}
        </GlassView>
      ) : (
        <View style={[styles.chip, { backgroundColor: metricColors[scheme].solidFallback }]}>
          {body}
        </View>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  chip: {
    height: 34,
    borderRadius: 17,
    borderCurve: 'continuous',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 14,
  },
  word: { fontSize: 14, fontFamily: fonts.semibold },
});
