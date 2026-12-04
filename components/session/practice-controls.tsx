import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { Pause, Play, RotateCcw, Square } from 'lucide-react-native';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { SharedValue } from 'react-native-reanimated';

import { CHROME_BLUR_BLEED, ProgressiveBlur } from '@/components/glass-tabs';
import { palette } from '@/constants/colors';
import { PressableScale } from '@/components/pressable-scale';
import { fonts } from '@/constants/fonts';
import { sessionColors } from '@/constants/session-theme';
import type { PracticeError, PracticeStatus } from '@/types/session';

import { LiveWaveform } from './live-waveform';

const SECONDARY = { light: '#77777E', dark: '#9E9EA6' } as const;
const CIRCLE = 56;

export type PracticeControlsProps = {
  status: PracticeStatus;
  error: PracticeError | null;
  elapsedMs: number;
  meterLevel: SharedValue<number>;
  onPauseToggle: () => void;
  onRestart: () => void;
  onStop: () => void;
  onErrorDismiss: () => void;
  /** When true, renders inline for the wide two-pane right margin instead of fixed to the bottom. */
  docked?: boolean;
};

/** Floating glass control card: waveform + timer row over a
 * `[restart] [Pause ↔ Resume] [stop]` row. Swaps to a message + actions
 * layout when the session errors. */
export function PracticeControls({
  status,
  error,
  elapsedMs,
  meterLevel,
  onPauseToggle,
  onRestart,
  onStop,
  onErrorDismiss,
  docked = false,
}: PracticeControlsProps) {
  const insets = useSafeAreaInsets();
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const colors = sessionColors[scheme];
  const foreground = palette[scheme].foreground;
  const secondary = SECONDARY[scheme];
  const hasGlass = isLiquidGlassAvailable();

  const processing = status === 'processing';
  const paused = status === 'paused';

  const pillContent = processing ? (
    <>
      <ActivityIndicator size="small" color={colors.pillDarkText} />
      <Text style={[styles.pillLabel, { color: colors.pillDarkText }]}>Scoring…</Text>
    </>
  ) : (
    <>
      {paused ? (
        <Play size={20} color={colors.pillDarkText} fill={colors.pillDarkText} />
      ) : (
        <Pause size={20} color={colors.pillDarkText} fill={colors.pillDarkText} />
      )}
      <Text style={[styles.pillLabel, { color: colors.pillDarkText }]}>
        {paused ? 'Resume' : 'Pause'}
      </Text>
    </>
  );

  const glassCard = (
    <View style={styles.card}>
      {/* Glass as an absolute sibling under the content — the solid buttons
          inside are never nested in another glass effect. */}
      {hasGlass ? (
        <GlassView
          glassEffectStyle="regular"
          style={[StyleSheet.absoluteFill, styles.cardShape, { backgroundColor: colors.controlCard }]}
        />
      ) : (
        <View
          style={[
            StyleSheet.absoluteFill,
            styles.cardShape,
            { backgroundColor: colors.controlCardSolid },
          ]}
        />
      )}

      {status === 'error' ? (
        <View style={styles.errorWrap}>
          <Text style={[styles.errorTitle, { color: foreground }]}>Something went wrong</Text>
          <Text style={[styles.errorMessage, { color: secondary }]}>
            {error?.message ?? 'Speech recognition is unavailable right now.'}
          </Text>
          <View style={styles.controlsRow}>
            <PressableScale
              onPress={onErrorDismiss}
              style={[styles.pill, { backgroundColor: colors.circleButton }]}>
              <Text style={[styles.pillLabel, { color: foreground }]}>Dismiss</Text>
            </PressableScale>
            <PressableScale
              onPress={onRestart}
              style={[styles.pill, { backgroundColor: colors.pillDark }]}>
              <Text style={[styles.pillLabel, { color: colors.pillDarkText }]}>Try Again</Text>
            </PressableScale>
          </View>
        </View>
      ) : (
        <>
          <LiveWaveform
            meterLevel={meterLevel}
            elapsedMs={elapsedMs}
            barColor={colors.waveformBar}
            timerColor={foreground}
          />
          <View style={styles.controlsRow}>
            {/* Opacity survives here and ONLY here: it is marking the
                DISABLED state while a take is being saved, which is exactly
                what opacity means. The press itself is the shared spring. */}
            <PressableScale
              onPress={onRestart}
              disabled={processing}
              active={!processing}
              style={[
                styles.circle,
                { backgroundColor: colors.circleButton },
                processing && styles.disabled,
              ]}>
              <RotateCcw size={24} color={foreground} strokeWidth={1.8} />
            </PressableScale>

            <PressableScale
              onPress={onPauseToggle}
              disabled={processing}
              active={!processing}
              style={[styles.pill, { backgroundColor: colors.pillDark }]}>
              {pillContent}
            </PressableScale>

            <PressableScale
              onPress={onStop}
              disabled={processing}
              active={!processing}
              style={[
                styles.circle,
                { backgroundColor: colors.circleButton },
                processing && styles.disabled,
              ]}>
              <Square size={22} color={foreground} fill={foreground} />
            </PressableScale>
          </View>
        </>
      )}
    </View>
  );

  if (docked) return glassCard;

  return (
    <View
      style={[
        styles.wrap,
        { bottom: insets.bottom + 8, left: insets.left + 12, right: insets.right + 12 },
      ]}
      pointerEvents="box-none">
      <ProgressiveBlur
        direction="bottom"
        tint={scheme}
        style={[
          styles.blur,
          {
            top: -CHROME_BLUR_BLEED,
            bottom: -(insets.bottom + 8),
            left: -(insets.left + 12),
            right: -(insets.right + 12),
          },
        ]}
      />
      {glassCard}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
  },
  blur: {
    position: 'absolute',
  },
  card: {
    padding: 16,
    borderRadius: 40,
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
  cardShape: {
    borderRadius: 40,
    borderCurve: 'continuous',
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 14,
  },
  circle: {
    width: CIRCLE,
    height: CIRCLE,
    borderRadius: CIRCLE / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pill: {
    flex: 1,
    height: CIRCLE,
    borderRadius: CIRCLE / 2,
    borderCurve: 'continuous',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  pillLabel: {
    fontSize: 17,
    fontFamily: fonts.semibold,
  },
  /** DISABLED, not pressed. The press response is `PressableScale`'s spring;
   * opacity is reserved for "you cannot use this right now". */
  disabled: {
    opacity: 0.75,
  },
  errorWrap: {
    alignItems: 'center',
    paddingTop: 6,
  },
  errorTitle: {
    fontSize: 17,
    fontFamily: fonts.semibold,
  },
  errorMessage: {
    fontSize: 14,
    fontFamily: fonts.medium,
    textAlign: 'center',
    marginTop: 4,
    marginBottom: 4,
    paddingHorizontal: 8,
  },
});
