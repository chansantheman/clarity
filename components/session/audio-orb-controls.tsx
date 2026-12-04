import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import * as Haptics from 'expo-haptics';
import { ChevronDown, Play } from 'lucide-react-native';
import { memo, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, useColorScheme, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  interpolateColor,
  ReduceMotion,
  runOnJS,
  useAnimatedProps,
  useAnimatedStyle,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
  type FrameInfo,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';

import { PressableScale } from '@/components/pressable-scale';
import { palette } from '@/constants/colors';
import { spring } from '@/constants/motion';
import { sessionColors } from '@/constants/session-theme';
import { usePaneLayout } from '@/hooks/use-pane-layout';
import type { PracticeStatus } from '@/types/session';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

const ORB_SIZE = 68;
const RING_STROKE = 2.5;
const RING_RADIUS = (ORB_SIZE - RING_STROKE * 2) / 2;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const BAR_COUNT = 9;
const BAR_SAMPLE_MS = 50;
const BAR_ENVELOPE = [0.42, 0.62, 0.82, 0.95, 1.0, 0.95, 0.82, 0.62, 0.42] as const;

type Corner = 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left';

const OrbBar = memo(function OrbBar({
  index,
  samples,
  scheme,
}: {
  index: number;
  samples: SharedValue<number[]>;
  scheme: 'light' | 'dark';
}) {
  const theme = sessionColors[scheme];
  const style = useAnimatedStyle(() => {
    const prev = samples.value[Math.max(0, index - 1)] ?? 0;
    const curr = samples.value[index] ?? 0;
    const next = samples.value[Math.min(BAR_COUNT - 1, index + 1)] ?? 0;
    const smooth = (prev + curr + next) / 3;
    const scaleY = withTiming(Math.max(0.18, (0.18 + smooth * 0.82) * BAR_ENVELOPE[index]), {
      duration: BAR_SAMPLE_MS,
      easing: Easing.out(Easing.quad),
      reduceMotion: ReduceMotion.System,
    });
    return {
      transform: [{ scaleY }],
      backgroundColor: interpolateColor(smooth, [0, 1], [theme.waveformBar, theme.accent]),
    };
  });
  return <Animated.View style={[styles.orbBar, style]} />;
});

export type AudioOrbControlsProps = {
  meterLevel: SharedValue<number>;
  status: PracticeStatus;
  /** Progress 0..1 for the orb's perimeter ring. */
  progress: number;
  /** Expanded control card (`BibleControls` / `PracticeControls` in `docked` mode). */
  children: ReactNode;
};

/**
 * Floating, corner-snapping Liquid Glass Audio Orb for unfolded reading:
 * stays tucked in a corner of the black margin showing live audio bars and
 * progress, and expands on tap (or auto-expands on error/done). Drag the orb
 * to snap to any corner, or swipe the expanded card toward the edge to tuck
 * it back into the orb.
 */
export function AudioOrbControls({
  meterLevel,
  status,
  progress,
  children,
}: AudioOrbControlsProps) {
  const scheme = (useColorScheme() === 'dark' ? 'dark' : 'light') as 'light' | 'dark';
  const theme = sessionColors[scheme];
  const foreground = palette[scheme].foreground;
  const hasGlass = isLiquidGlassAvailable();
  const reducedMotion = useReducedMotion();
  const { windowWidth, windowHeight, insets, firstPaneWidth } = usePaneLayout();

  const [corner, setCorner] = useState<Corner>('bottom-right');
  const [expanded, setExpanded] = useState(false);

  // Auto-expand when finished or errored so Continue / Try Again is immediate.
  useEffect(() => {
    if (status === 'done' || status === 'error') {
      setExpanded(true);
    }
  }, [status]);

  const cornerCoords = useMemo(() => {
    const leftX = insets.left + 16;
    const rightX = windowWidth - insets.right - 16 - ORB_SIZE;
    const topY = insets.top + 64;
    const bottomY = windowHeight - Math.max(insets.bottom, 16) - ORB_SIZE - 8;
    return {
      'top-left': { x: leftX, y: topY },
      'top-right': { x: rightX, y: topY },
      'bottom-left': { x: leftX, y: bottomY },
      'bottom-right': { x: rightX, y: bottomY },
    } satisfies Record<Corner, { x: number; y: number }>;
  }, [insets.bottom, insets.left, insets.right, insets.top, windowHeight, windowWidth]);

  const target = cornerCoords[corner];
  const posX = useSharedValue(target.x);
  const posY = useSharedValue(target.y);
  const dragStartX = useSharedValue(0);
  const dragStartY = useSharedValue(0);
  const swipeX = useSharedValue(0);

  useEffect(() => {
    posX.value = withSpring(target.x, spring.settle);
    posY.value = withSpring(target.y, spring.settle);
  }, [posX, posY, target.x, target.y]);

  const ringProgress = useSharedValue(progress);
  useEffect(() => {
    ringProgress.value = withTiming(Math.max(0, Math.min(1, progress)), {
      duration: 900,
      easing: Easing.out(Easing.cubic),
      reduceMotion: ReduceMotion.System,
    });
  }, [progress, ringProgress]);

  const ringProps = useAnimatedProps(() => ({
    strokeDashoffset: RING_CIRCUMFERENCE * (1 - ringProgress.value),
  }));

  // Live audio sampling for the 9-bar orb equalizer.
  const samples = useSharedValue<number[]>(new Array(BAR_COUNT).fill(0));
  const accumulated = useSharedValue(0);
  const haloLevel = useSharedValue(0);

  const sample = useCallback((frame: FrameInfo) => {
    'worklet';
    accumulated.value += frame.timeSincePreviousFrame ?? 0;
    const lvl = meterLevel.value;
    haloLevel.value = haloLevel.value * 0.8 + lvl * 0.2;
    if (accumulated.value < BAR_SAMPLE_MS) return;
    accumulated.value = 0;
    const next = samples.value.slice(1);
    next.push(lvl);
    samples.value = next;
  }, [accumulated, haloLevel, meterLevel, samples]);

  useFrameCallback(sample, !expanded && status === 'listening' && !reducedMotion);

  const haloStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 0.92 + haloLevel.value * 0.22 }],
    opacity: 0.14 + haloLevel.value * 0.28,
  }));

  const snapToNearest = useCallback(
    (x: number, y: number) => {
      const midX = windowWidth / 2;
      const midY = windowHeight / 2;
      const horiz = x + ORB_SIZE / 2 < midX ? 'left' : 'right';
      const vert = y + ORB_SIZE / 2 < midY ? 'top' : 'bottom';
      const nextCorner = `${vert}-${horiz}` as Corner;
      Haptics.selectionAsync();
      setCorner(nextCorner);
    },
    [windowHeight, windowWidth],
  );

  const openExpanded = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    swipeX.value = 0;
    setExpanded(true);
  }, [swipeX]);

  const collapse = useCallback(() => {
    Haptics.selectionAsync();
    swipeX.value = 0;
    setExpanded(false);
  }, [swipeX]);

  const orbPan = useMemo(
    () =>
      Gesture.Pan()
        .minDistance(8)
        .onStart(() => {
          dragStartX.value = posX.value;
          dragStartY.value = posY.value;
        })
        .onUpdate((e) => {
          posX.value = dragStartX.value + e.translationX;
          posY.value = dragStartY.value + e.translationY;
        })
        .onEnd((e) => {
          runOnJS(snapToNearest)(
            dragStartX.value + e.translationX + e.velocityX * 0.08,
            dragStartY.value + e.translationY + e.velocityY * 0.08,
          );
        }),
    [dragStartX, dragStartY, posX, posY, snapToNearest],
  );

  const orbTap = useMemo(
    () =>
      Gesture.Tap().onEnd((_e, ok) => {
        if (ok) runOnJS(openExpanded)();
      }),
    [openExpanded],
  );

  const orbGesture = useMemo(() => Gesture.Race(orbPan, orbTap), [orbPan, orbTap]);

  const orbPositionStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: posX.value }, { translateY: posY.value }],
  }));

  const cardSwipe = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetX([-12, 12])
        .failOffsetY([-18, 18])
        .onUpdate((e) => {
          swipeX.value = e.translationX;
        })
        .onEnd((e) => {
          if (Math.abs(e.translationX) > 64 || Math.abs(e.velocityX) > 420) {
            runOnJS(collapse)();
          } else {
            swipeX.value = withSpring(0, spring.settle);
          }
        }),
    [collapse, swipeX],
  );

  const cardSwipeStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: swipeX.value }],
  }));

  if (expanded) {
    const isLeft = corner.endsWith('left');
    const isTop = corner.startsWith('top');
    const cardWidth = Math.min(360, Math.max(280, firstPaneWidth - 24));

    return (
      <GestureDetector gesture={cardSwipe}>
        <Animated.View
          pointerEvents="box-none"
          style={[
            styles.expandedAnchor,
            {
              width: cardWidth,
              ...(isLeft ? { left: insets.left + 16 } : { right: insets.right + 16 }),
              ...(isTop
                ? { top: insets.top + 64 }
                : { bottom: Math.max(insets.bottom, 16) }),
            },
            cardSwipeStyle,
          ]}>
          <View style={styles.collapseRow}>
            <PressableScale
              onPress={collapse}
              accessibilityRole="button"
              accessibilityLabel="Minimize audio controls"
              hitSlop={10}
              style={[
                styles.collapsePill,
                {
                  backgroundColor:
                    scheme === 'dark' ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.08)',
                },
              ]}>
              <ChevronDown size={14} color={foreground} strokeWidth={2.2} />
            </PressableScale>
          </View>
          {children}
        </Animated.View>
      </GestureDetector>
    );
  }

  const orbInner = (
    <View style={styles.orbContent}>
      <Animated.View
        style={[
          styles.halo,
          { backgroundColor: theme.accent },
          haloStyle,
        ]}
      />
      <Svg width={ORB_SIZE} height={ORB_SIZE} style={StyleSheet.absoluteFill}>
        <Circle
          cx={ORB_SIZE / 2}
          cy={ORB_SIZE / 2}
          r={RING_RADIUS}
          stroke={scheme === 'dark' ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.08)'}
          strokeWidth={RING_STROKE}
          fill="none"
        />
        <AnimatedCircle
          cx={ORB_SIZE / 2}
          cy={ORB_SIZE / 2}
          r={RING_RADIUS}
          stroke={theme.accent}
          strokeWidth={RING_STROKE}
          strokeLinecap="round"
          strokeDasharray={RING_CIRCUMFERENCE}
          animatedProps={ringProps}
          fill="none"
          rotation={-90}
          origin={`${ORB_SIZE / 2}, ${ORB_SIZE / 2}`}
        />
      </Svg>

      {status === 'paused' ? (
        <Play size={22} color={foreground} fill={foreground} />
      ) : (
        <View style={styles.barsRow}>
          {BAR_ENVELOPE.map((_, i) => (
            <OrbBar key={i} index={i} samples={samples} scheme={scheme} />
          ))}
        </View>
      )}
    </View>
  );

  return (
    <GestureDetector gesture={orbGesture}>
      <Animated.View style={[styles.orbAnchor, orbPositionStyle]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Audio controls">
          {hasGlass ? (
            <GlassView
              glassEffectStyle="regular"
              isInteractive
              style={[styles.orb, { backgroundColor: theme.controlCard }]}>
              {orbInner}
            </GlassView>
          ) : (
            <View style={[styles.orb, { backgroundColor: theme.controlCardSolid }]}>
              {orbInner}
            </View>
          )}
        </Pressable>
      </Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  orbAnchor: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
  orb: {
    width: ORB_SIZE,
    height: ORB_SIZE,
    borderRadius: ORB_SIZE / 2,
    borderCurve: 'continuous',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  orbContent: {
    width: ORB_SIZE,
    height: ORB_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  halo: {
    position: 'absolute',
    width: 40,
    height: 40,
    borderRadius: 20,
  },
  barsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2.5,
    height: 28,
  },
  orbBar: {
    width: 2.5,
    height: 26,
    borderRadius: 1.5,
  },
  expandedAnchor: {
    position: 'absolute',
  },
  collapseRow: {
    alignItems: 'flex-end',
    marginBottom: 6,
    paddingRight: 8,
  },
  collapsePill: {
    width: 28,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
