import { GlassContainer, GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { CircleUser, Flame } from 'lucide-react-native';
import { StyleSheet, Text, useColorScheme } from 'react-native';

import { PressableScale } from '@/components/pressable-scale';
import { palette } from '@/constants/colors';
import { fonts } from '@/constants/fonts';

const STREAK_FLAME = '#FF9500';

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
});
