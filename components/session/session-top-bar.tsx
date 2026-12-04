import { GlassContainer, GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { ChevronDown } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { StyleSheet, Text, useColorScheme, View } from 'react-native';
import { useDuoFold } from '@/hooks/use-duo-fold';
import { railEdgeOffset, usePaneLayout } from '@/hooks/use-pane-layout';

import { CHROME_BLUR_BLEED, ProgressiveBlur } from '@/components/glass-tabs';
import { PressableScale } from '@/components/pressable-scale';
import { palette } from '@/constants/colors';
import { fonts } from '@/constants/fonts';
import { sessionColors } from '@/constants/session-theme';

const BUTTON_SIZE = 44;

type CircleButtonProps = {
  onPress: () => void;
  accessibilityLabel: string;
  children: ReactNode;
};

function CircleButton({ onPress, accessibilityLabel, children }: CircleButtonProps) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const colors = sessionColors[scheme];
  const hasGlass = isLiquidGlassAvailable();

  return (
    <PressableScale
      onPress={onPress}
      hitSlop={8}
      active={!hasGlass}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}>
      {hasGlass ? (
        <GlassView glassEffectStyle="regular" isInteractive style={styles.circle}>
          {children}
        </GlassView>
      ) : (
        <View style={[styles.circle, { backgroundColor: colors.circleButton }]}>{children}</View>
      )}
    </PressableScale>
  );
}

export type SessionTopBarProps = {
  onDismiss: () => void;
  /** Renders an "Aa" text-size button on the right when provided. */
  onTextSize?: () => void;
  /** Center slot (e.g. the live WPM header on the practice screen). */
  children?: ReactNode;
  /** Override trailing safe-area inset when scoped to a left pane. */
  insetRight?: number;
};

/** Shared session header: circular glass dismiss chevron (left), optional
 * "Aa" text-size button (right), and a centered content slot. Absolutely
 * positioned over the screen so content scrolls beneath it. */
export function SessionTopBar({ onDismiss, onTextSize, children, insetRight }: SessionTopBarProps) {
  const { insets, isVerticalRail, railEdge } = usePaneLayout();
  const { railOcclusionBottom } = useDuoFold();
  const rightPadding = (insetRight ?? insets.right) + 16;
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const foreground = palette[scheme].foreground;
  const hasGlass = isLiquidGlassAvailable();

  if (isVerticalRail && railEdge && insetRight == null) {
    const edgeOffset = railEdgeOffset(
      railEdge === 'left' ? insets.left : insets.right,
      BUTTON_SIZE,
    );

    return (
      <>
        <ProgressiveBlur
          direction="top"
          tint={scheme}
          style={[
            styles.blur,
            { height: insets.top + 6 + BUTTON_SIZE + CHROME_BLUR_BLEED },
          ]}
        />
        <View
          style={[
            styles.bar,
            { top: insets.top + 6, paddingLeft: insets.left + 16, paddingRight: rightPadding },
          ]}
          pointerEvents="box-none">
          <View style={styles.center} pointerEvents="none">
            {children}
          </View>
        </View>
        <View
          pointerEvents="box-none"
          style={[
            styles.railAnchor,
            { top: Math.max(railOcclusionBottom + 14, insets.top + 184) },
            railEdge === 'left' ? { left: edgeOffset } : { right: edgeOffset },
          ]}>
          <GlassContainer spacing={10} style={styles.railInner}>
            <CircleButton onPress={onDismiss} accessibilityLabel="Close session">
              <ChevronDown size={24} color={foreground} strokeWidth={2} />
            </CircleButton>
            {onTextSize ? (
              <CircleButton onPress={onTextSize} accessibilityLabel="Change text size">
                <Text style={[styles.textSizeLabel, { color: foreground }]}>Aa</Text>
              </CircleButton>
            ) : null}
          </GlassContainer>
        </View>
      </>
    );
  }

  return (
    <>
      <ProgressiveBlur
        direction="top"
        tint={scheme}
        style={[
          styles.blur,
          { height: insets.top + 6 + BUTTON_SIZE + CHROME_BLUR_BLEED },
        ]}
      />
      <View
        style={[
          styles.bar,
          { top: insets.top + 6, paddingLeft: insets.left + 16, paddingRight: rightPadding },
        ]}
        pointerEvents="box-none">
        <CircleButton onPress={onDismiss} accessibilityLabel="Close session">
          <ChevronDown size={24} color={foreground} strokeWidth={2} />
        </CircleButton>

        <View style={styles.center} pointerEvents="none">
          {children}
        </View>

        {onTextSize ? (
          <CircleButton onPress={onTextSize} accessibilityLabel="Change text size">
            <Text style={[styles.textSizeLabel, { color: foreground }]}>Aa</Text>
          </CircleButton>
        ) : (
          <View style={styles.spacer} />
        )}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  blur: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
  },
  circle: {
    width: BUTTON_SIZE,
    height: BUTTON_SIZE,
    borderRadius: BUTTON_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  spacer: {
    width: BUTTON_SIZE,
    height: BUTTON_SIZE,
  },
  textSizeLabel: {
    fontSize: 17,
    fontFamily: fonts.semibold,
  },
  railAnchor: {
    position: 'absolute',
  },
  railInner: {
    alignItems: 'center',
    gap: 10,
  },
});
