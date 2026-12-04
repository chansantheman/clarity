import { GlassContainer, GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { CircleUser, Flame } from 'lucide-react-native';
import { StyleSheet, Text, useColorScheme, View } from 'react-native';

import { PressableScale } from '@/components/pressable-scale';
import { palette } from '@/constants/colors';
import { fonts } from '@/constants/fonts';
import { railEdgeOffset, usePaneLayout } from '@/hooks/use-pane-layout';

const STREAK_FLAME = '#FF9500';
const RAIL_CIRCLE_SIZE = 48;
/** Height of the vertical GlassTabBar (4 * 48 + 8) + 14pt gap. */
const RAIL_BOTTOM_OFFSET = 214;

/** The screen-header trailing capsules shared by Home, Practice, Analytics and
 * Bible: streak flame + count, and the profile avatar. GlassContainer lets the
 * capsules merge fluidly when they get close.
 *
 * The avatar opens Settings. It was already an `isInteractive` glass capsule
 * with no `onPress` — a button that did nothing on four screens — so wiring it
 * gives Settings a persistent entry point and adds no new chrome. The Pressable
 * wraps the GlassView rather than the reverse: the native press response only
 * fires for touches landing inside the glass view's own subtree. */
export function HeaderActions({
  streak,
  onPressAvatar,
}: {
  streak: number;
  onPressAvatar?: () => void;
}) {
  const dark = useColorScheme() === 'dark';
  const colors = dark ? palette.dark : palette.light;
  const hasGlass = isLiquidGlassAvailable();
  const { isVerticalRail } = usePaneLayout();

  if (isVerticalRail) return null;

  const openSettings = () => {
    // "You changed a selection" — opening a preferences sheet, not committing
    // to an action (`docs/plan/06-design-philosophy.md` §6).
    Haptics.selectionAsync();
    if (onPressAvatar) onPressAvatar();
    else router.push('/settings');
  };

  return (
    <GlassContainer spacing={8} style={styles.row}>
      <GlassView isInteractive style={styles.streak}>
        <Flame size={24} color={STREAK_FLAME} fill={STREAK_FLAME} />
        <Text style={[styles.streakCount, { color: colors.foreground }]}>{streak}</Text>
      </GlassView>
      <PressableScale
        onPress={openSettings}
        active={!hasGlass}
        accessibilityRole="button"
        accessibilityLabel="Settings"
        hitSlop={8}>
        <GlassView isInteractive style={styles.avatar}>
          <CircleUser size={24} color={dark ? '#8E8E93' : '#98989E'} />
        </GlassView>
      </PressableScale>
    </GlassContainer>
  );
}

/**
 * Separate vertical Liquid Glass circles (streak + profile/settings) anchored
 * in the 84 pt side rail above `GlassTabBar` when `isVerticalRail` is active.
 */
export function VerticalRailActions({ streak }: { streak: number }) {
  const dark = useColorScheme() === 'dark';
  const colors = dark ? palette.dark : palette.light;
  const hasGlass = isLiquidGlassAvailable();
  const { insets, isVerticalRail, railEdge } = usePaneLayout();

  if (!isVerticalRail || !railEdge) return null;

  const edgeOffset = railEdgeOffset(
    railEdge === 'left' ? insets.left : insets.right,
    RAIL_CIRCLE_SIZE,
  );

  const openSettings = () => {
    Haptics.selectionAsync();
    router.push('/settings');
  };

  const fallbackBg = dark ? 'rgba(18,18,20,0.94)' : 'rgba(244,244,246,0.96)';

  const streakContent = (
    <View style={styles.railCircleInner} accessibilityLabel={`${streak} day streak`}>
      <Flame size={19} color={STREAK_FLAME} fill={STREAK_FLAME} />
      <Text style={[styles.railStreakText, { color: colors.foreground }]}>{streak}</Text>
    </View>
  );

  const profileContent = (
    <CircleUser size={22} color={dark ? '#8E8E93' : '#98989E'} />
  );

  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.railAnchor,
        {
          bottom: Math.max(insets.bottom, 16) + RAIL_BOTTOM_OFFSET,
          ...(railEdge === 'left' ? { left: edgeOffset } : { right: edgeOffset }),
        },
      ]}>
      <GlassContainer spacing={10} style={styles.railInner}>
        {hasGlass ? (
          <GlassView
            glassEffectStyle="clear"
            isInteractive
            style={[styles.railCircle, { backgroundColor: 'transparent' }]}>
            {streakContent}
          </GlassView>
        ) : (
          <View style={[styles.railCircle, { backgroundColor: fallbackBg }]}>
            {streakContent}
          </View>
        )}

        <PressableScale
          onPress={openSettings}
          active={!hasGlass}
          accessibilityRole="button"
          accessibilityLabel="Settings"
          hitSlop={8}>
          {hasGlass ? (
            <GlassView
              glassEffectStyle="clear"
              isInteractive
              style={[styles.railCircle, { backgroundColor: 'transparent' }]}>
              {profileContent}
            </GlassView>
          ) : (
            <View style={[styles.railCircle, { backgroundColor: fallbackBg }]}>
              {profileContent}
            </View>
          )}
        </PressableScale>
      </GlassContainer>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  streak: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 8,
    paddingRight: 14,
    paddingVertical: 8,
    borderRadius: 50,
    borderCurve: 'continuous',
  },
  streakCount: {
    fontSize: 16,
    fontFamily: fonts.medium,
  },
  avatar: {
    padding: 8,
    borderRadius: 50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  railAnchor: {
    position: 'absolute',
  },
  railInner: {
    alignItems: 'center',
    gap: 10,
  },
  railCircle: {
    width: RAIL_CIRCLE_SIZE,
    height: RAIL_CIRCLE_SIZE,
    borderRadius: RAIL_CIRCLE_SIZE / 2,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
  railCircleInner: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
  },
  railStreakText: {
    fontSize: 10.5,
    fontFamily: fonts.semibold,
    fontVariant: ['tabular-nums'],
  },
});
