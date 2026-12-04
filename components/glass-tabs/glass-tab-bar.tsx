import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import * as Haptics from 'expo-haptics';
import type { LucideIcon } from 'lucide-react-native';
import { Children, createContext, use, useCallback, useEffect, useMemo } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  useColorScheme,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Extrapolation,
  interpolate,
  interpolateColor,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  type AnimatedStyle,
  type SharedValue,
} from 'react-native-reanimated';
import { railEdgeOffset, usePaneLayout } from '@/hooks/use-pane-layout';
import type { TabListProps, TabTriggerSlotProps } from 'expo-router/ui';

import { fonts } from '@/constants/fonts';
import { spring } from '@/constants/motion';

import { MINIMIZE_SPRING, setMinimized, useMinimizeState } from './minimize-context';
import { CHROME_BLUR_BLEED, ProgressiveBlur } from './progressive-blur';

const AnimatedGlassView = Animated.createAnimatedComponent(GlassView);

const EXPANDED_HEIGHT = 58;
const MINIMIZED_HEIGHT = 44;
/** Fixed per-tab widths — the pill hugs its content instead of spanning the
 * screen; minimizing shrinks each item so the pill contracts in both axes. */
const ITEM_WIDTH_EXPANDED = 80;
const ITEM_WIDTH_MINIMIZED = 58;
/** Inner inset between the capsule wall and the tab items. */
const VERTICAL_WIDTH = 56;
const VERTICAL_ITEM_HEIGHT = 48;
const VERTICAL_PAD_V = 4;
const VERTICAL_HIGHLIGHT_SIZE = 48;
const ROW_PAD_H = 4;
const LABEL_HEIGHT = 13;
const ICON_SIZE = 21;
/** Space between icon and label — folded into the label's animated height so
 * it fully disappears when minimized (keeps the icon perfectly centered). */
const ITEM_GAP = 2;
const LABEL_BLOCK = LABEL_HEIGHT + ITEM_GAP;
const ITEM_PAD_V = 7;
/** Highlight content heights — radius must track h/2 for a true capsule. */
const HIGHLIGHT_EXPANDED = ICON_SIZE + LABEL_BLOCK + ITEM_PAD_V * 2;
const HIGHLIGHT_MINIMIZED = ICON_SIZE + ITEM_PAD_V * 2;
/**
 * Slide spring: interruptible by design — rapid tab-hopping retargets with
 * preserved velocity. Slight under-damping gives the pill a tiny settle,
 * safe here because it's transform-only (no layout involved).
 */
/** Under-damped: a small overshoot and settle, because the pill is something
 * the user DID move. `constants/motion.ts` explains why that differs from the
 * critically damped minimize spring. */
const SLIDE_SPRING = spring.settle;

export type GlassTabBarTheme = {
  activeTint: string;
  inactiveTint: string;
  /** Sliding highlight pill color. */
  highlight: string;
  /** Tint layered over the liquid glass. */
  glassTint: string;
  /** Opaque-ish background used when liquid glass is unavailable. */
  solidFallback: string;
};

const DARK_THEME: GlassTabBarTheme = {
  activeTint: '#FFFFFF',
  inactiveTint: '#9E9EA6',
  highlight: 'rgba(255,255,255,0.14)',
  glassTint: 'transparent',
  solidFallback: 'rgba(18,18,20,0.94)',
};

const LIGHT_THEME: GlassTabBarTheme = {
  activeTint: '#111114',
  inactiveTint: '#77777E',
  highlight: 'rgba(0,0,0,0.07)',
  glassTint: 'transparent',
  solidFallback: 'rgba(244,244,246,0.96)',
};

export type GlassTabItem = {
  name: string;
  label: string;
  /** Filled glyph — used for both tint layers. */
  icon: LucideIcon;
};

type BarContextValue = {
  slideIndex: SharedValue<number>;
  isDragging: SharedValue<boolean>;
  theme: GlassTabBarTheme;
  vertical: boolean;
};

const BarContext = createContext<BarContextValue | null>(null);

export type GlassTabBarProps = TabListProps & {
  /** Called when a tab is chosen by tap or scrub release. */
  onIndexSelected?: (index: number) => void;
  theme?: Partial<GlassTabBarTheme>;
  /** Haptic tick while the scrub crosses tab boundaries (iOS). */
  haptics?: boolean;
  /** Extra (animated) style on the bar's root — e.g. the app-intro entrance.
   * A prop instead of a wrapper view because expo-router's TabList must keep
   * the bar as its direct `asChild` element for trigger parsing. */
  entranceStyle?: StyleProp<AnimatedStyle<ViewStyle>>;
};

/**
 * Floating liquid-glass tab bar with Revolut-style minimize-on-scroll,
 * a sliding highlight, and finger scrubbing. Use via `TabList asChild`
 * with expo-router's headless tabs.
 */
export function GlassTabBar({
  children,
  onIndexSelected,
  theme: themeOverrides,
  haptics = true,
  entranceStyle,
  ...props
}: GlassTabBarProps) {
  const { insets, isVerticalRail } = usePaneLayout();
  const railOnLeft = insets.left >= 60 && insets.right < 60;
  const scheme = useColorScheme();
  const minimized = useMinimizeState();
  const progress = minimized.progress;
  const slideIndex = useSharedValue(0);
  const isDragging = useSharedValue(false);
  const lastTicked = useSharedValue(-1);
  const tabCount = Math.max(Children.count(children), 1);
  const theme = useMemo(
    () => ({ ...(scheme === 'dark' ? DARK_THEME : LIGHT_THEME), ...themeOverrides }),
    [scheme, themeOverrides],
  );

  // Picker-style tick while the highlight crosses tab boundaries mid-drag.
  const tick = useCallback(() => {
    if (haptics && Platform.OS === 'ios') {
      Haptics.selectionAsync();
    }
  }, [haptics]);

  // Navigation happens only on release — switching screens live while
  // scrubbing makes the content jump under the finger.
  const selectIndex = useCallback((index: number) => onIndexSelected?.(index), [onIndexSelected]);

  // Scrubbing: the highlight tracks the finger 1:1 while dragging (no spring
  // — it must feel attached), haptic ticks fire on boundary crossings, and
  // navigation happens only on release. Taps are handled by a Tap gesture
  // racing the pan — the detector consumes the bar's touches, so the inner
  // Pressables never receive them.
  const gesture = useMemo(() => {
    const indexAtX = (x: number, minimizedValue: number) => {
      'worklet';
      const itemWidth = interpolate(
        minimizedValue,
        [0, 1],
        [ITEM_WIDTH_EXPANDED, ITEM_WIDTH_MINIMIZED],
        Extrapolation.CLAMP,
      );
      const raw = (x - ROW_PAD_H) / itemWidth - 0.5;
      return Math.min(Math.max(raw, 0), tabCount - 1);
    };

    const indexAtY = (y: number) => {
      'worklet';
      const raw = (y - VERTICAL_PAD_V) / VERTICAL_ITEM_HEIGHT - 0.5;
      return Math.min(Math.max(raw, 0), tabCount - 1);
    };

    const pan = Gesture.Pan()
      .activeOffsetX(isVerticalRail ? [-999, 999] : [-6, 6])
      .failOffsetY(isVerticalRail ? [-999, 999] : [-14, 14])
      .activeOffsetY(isVerticalRail ? [-6, 6] : [-999, 999])
      .failOffsetX(isVerticalRail ? [-14, 14] : [-999, 999])
      .onStart(() => {
        isDragging.value = true;
        lastTicked.value = Math.round(slideIndex.value);
        // Scrubbing is a deliberate bar interaction — surface the labels.
        setMinimized(minimized, 0);
      })
      .onUpdate((event) => {
        const index = isVerticalRail ? indexAtY(event.y) : indexAtX(event.x, progress.value);
        slideIndex.value = index;

        const rounded = Math.round(index);
        if (rounded !== lastTicked.value) {
          lastTicked.value = rounded;
          runOnJS(tick)();
        }
      })
      .onFinalize(() => {
        // Fires on failure too (e.g. the touch was a tap) — only act when
        // the pan actually activated, or we'd stomp the tap's navigation.
        if (!isDragging.value) {
          return;
        }
        const rounded = Math.round(slideIndex.value);
        slideIndex.value = withSpring(rounded, SLIDE_SPRING);
        runOnJS(selectIndex)(rounded);
        isDragging.value = false;
      });

    const tap = Gesture.Tap()
      // Real fingers drift a few points — the default tolerance (~2pt)
      // makes ordinary taps fail. Past 6pt horizontal the pan takes over.
      .maxDistance(16)
      .maxDuration(400)
      .onEnd((event, success) => {
        if (!success) {
          return;
        }
        const index = Math.round(
          isVerticalRail ? indexAtY(event.y) : indexAtX(event.x, progress.value),
        );
        slideIndex.value = withSpring(index, SLIDE_SPRING);
        setMinimized(minimized, 0);
        runOnJS(selectIndex)(index);
      });

    return Gesture.Race(pan, tap);
  }, [isVerticalRail, tabCount, selectIndex, tick, isDragging, lastTicked, slideIndex, minimized, progress]);

  const barStyle = useAnimatedStyle(() => {
    const height = interpolate(
      progress.value,
      [0, 1],
      [EXPANDED_HEIGHT, MINIMIZED_HEIGHT],
      Extrapolation.CLAMP,
    );
    const itemWidth = interpolate(
      progress.value,
      [0, 1],
      [ITEM_WIDTH_EXPANDED, ITEM_WIDTH_MINIMIZED],
      Extrapolation.CLAMP,
    );
    return {
      height,
      // Revolut-style: the pill shrinks in both dimensions.
      width: itemWidth * tabCount + ROW_PAD_H * 2,
    };
  });

  // The capsule shape lives on the glass view itself: iOS 26 glass renders
  // its own native corner configuration (true squircle + rim lighting).
  // Clipping a rectangular glass with an RN mask breaks that.
  const shapeStyle = useAnimatedStyle(() => {
    const height = interpolate(
      progress.value,
      [0, 1],
      [EXPANDED_HEIGHT, MINIMIZED_HEIGHT],
      Extrapolation.CLAMP,
    );
    return { borderRadius: height / 2 };
  });

  // One shared highlight that slides between tabs (transform-only → GPU).
  // All geometry derives from shared values, never from layout callbacks.
  const highlightStyle = useAnimatedStyle(() => {
    const barHeight = interpolate(
      progress.value,
      [0, 1],
      [EXPANDED_HEIGHT, MINIMIZED_HEIGHT],
      Extrapolation.CLAMP,
    );
    const height = interpolate(
      progress.value,
      [0, 1],
      [HIGHLIGHT_EXPANDED, HIGHLIGHT_MINIMIZED],
      Extrapolation.CLAMP,
    );
    const itemWidth = interpolate(
      progress.value,
      [0, 1],
      [ITEM_WIDTH_EXPANDED, ITEM_WIDTH_MINIMIZED],
      Extrapolation.CLAMP,
    );
    return {
      height,
      width: itemWidth,
      borderRadius: height / 2,
      top: (barHeight - height) / 2,
      transform: [{ translateX: ROW_PAD_H + itemWidth * slideIndex.value }],
    };
  });

  const bottomOffset = Math.max(insets.bottom - 16, 12);
  const barContext = useMemo(
    () => ({ slideIndex, isDragging, theme, vertical: isVerticalRail }),
    [slideIndex, isDragging, theme, isVerticalRail],
  );

  const verticalHighlightStyle = useAnimatedStyle(() => ({
    width: VERTICAL_HIGHLIGHT_SIZE,
    height: VERTICAL_HIGHLIGHT_SIZE,
    borderRadius: VERTICAL_HIGHLIGHT_SIZE / 2,
    left: (VERTICAL_WIDTH - VERTICAL_HIGHLIGHT_SIZE) / 2,
    top: 0,
    transform: [{ translateY: VERTICAL_PAD_V + VERTICAL_ITEM_HEIGHT * slideIndex.value }],
  }));

  const barContent = (
    <>
      <Animated.View
        style={[
          {
            position: 'absolute',
            left: 0,
            backgroundColor: theme.highlight,
            borderCurve: 'continuous',
          },
          isVerticalRail ? verticalHighlightStyle : highlightStyle,
        ]}
      />
      <View
        style={
          isVerticalRail
            ? {
                flex: 1,
                flexDirection: 'column',
                alignItems: 'center',
                paddingVertical: VERTICAL_PAD_V,
              }
            : {
                flex: 1,
                flexDirection: 'row',
                alignItems: 'center',
                paddingHorizontal: ROW_PAD_H,
              }
        }>
        <BarContext.Provider value={barContext}>{children}</BarContext.Provider>
      </View>
    </>
  );

  if (isVerticalRail) {
    const verticalHeight = tabCount * VERTICAL_ITEM_HEIGHT + VERTICAL_PAD_V * 2;
    const edgeOffset = railEdgeOffset(
      railOnLeft ? insets.left : insets.right,
      VERTICAL_WIDTH,
    );

    return (
      <Animated.View
        {...props}
        pointerEvents="box-none"
        style={[
          {
            position: 'absolute',
            bottom: Math.max(insets.bottom, 16),
            ...(railOnLeft ? { left: edgeOffset } : { right: edgeOffset }),
          },
          entranceStyle,
        ]}>
        <GestureDetector gesture={gesture}>
          {isLiquidGlassAvailable() ? (
            <GlassView
              glassEffectStyle="clear"
              isInteractive
              style={{
                width: VERTICAL_WIDTH,
                height: verticalHeight,
                borderRadius: VERTICAL_WIDTH / 2,
                borderCurve: 'continuous',
                backgroundColor: theme.glassTint,
              }}>
              {barContent}
            </GlassView>
          ) : (
            <View
              style={{
                width: VERTICAL_WIDTH,
                height: verticalHeight,
                borderRadius: VERTICAL_WIDTH / 2,
                borderCurve: 'continuous',
                backgroundColor: theme.solidFallback,
              }}>
              {barContent}
            </View>
          )}
        </GestureDetector>
      </Animated.View>
    );
  }

  return (
    <Animated.View
      {...props}
      pointerEvents="box-none"
      style={[{ position: 'absolute', left: 0, right: 0, bottom: 0 }, entranceStyle]}>
      {/* Progressive blur rising from the screen's bottom edge behind the pill. */}
      <ProgressiveBlur
        direction="bottom"
        tint={scheme === 'dark' ? 'dark' : 'light'}
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          height: bottomOffset + EXPANDED_HEIGHT + CHROME_BLUR_BLEED,
        }}
      />
      <View
        pointerEvents="box-none"
        style={{
          alignItems: 'center',
          marginBottom: bottomOffset,
          paddingLeft: insets.left,
          paddingRight: insets.right,
        }}>
        <GestureDetector gesture={gesture}>
          {/* The glass view IS the bar container: touches on the tabs land
              inside its native bounds, so `isInteractive` responds to presses.
              As a detached sibling it never receives them. */}
          {isLiquidGlassAvailable() ? (
            <AnimatedGlassView
              glassEffectStyle="clear"
              isInteractive
              style={[
                { backgroundColor: theme.glassTint, borderCurve: 'continuous' },
                barStyle,
                shapeStyle,
              ]}>
              {barContent}
            </AnimatedGlassView>
          ) : (
            <Animated.View
              style={[
                { backgroundColor: theme.solidFallback, borderCurve: 'continuous' },
                barStyle,
                shapeStyle,
              ]}>
              {barContent}
            </Animated.View>
          )}
        </GestureDetector>
      </View>
    </Animated.View>
  );
}

/** Icon rendered at a fixed tint (used twice for the crossfade layers). */
function TabGlyph({ item, tint }: { item: GlassTabItem; tint: string }) {
  return (
    <View style={{ height: ICON_SIZE, justifyContent: 'center' }}>
      <item.icon size={ICON_SIZE} color={tint} fill={tint} />
    </View>
  );
}

/** One tab trigger: icon + label that fades when minimized. */
export function GlassTabButton({
  item,
  index,
  isFocused,
  onPress,
  ...props
}: TabTriggerSlotProps & { item: GlassTabItem; index: number }) {
  const minimized = useMinimizeState();
  const progress = minimized.progress;
  const scheme = useColorScheme();
  const bar = use(BarContext);
  const theme = bar?.theme ?? (scheme === 'dark' ? DARK_THEME : LIGHT_THEME);
  const slideIndex = bar?.slideIndex;

  // Covers programmatic navigation too (deep links, back gestures). While
  // scrubbing, the finger owns the highlight — never fight it with a spring.
  useEffect(() => {
    if (isFocused && bar && !bar.isDragging.value) {
      bar.slideIndex.value = withSpring(index, SLIDE_SPRING);
    }
  }, [isFocused, index, bar]);

  // Tint follows the sliding highlight, not navigation focus: whatever the
  // pill is over lights up — live while scrubbing, traveling on taps.
  const activeGlyphStyle = useAnimatedStyle(() => ({
    opacity: slideIndex ? 1 - Math.min(Math.abs(slideIndex.value - index), 1) : isFocused ? 1 : 0,
  }));

  const labelStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 0.4], [1, 0], Extrapolation.CLAMP),
    color: slideIndex
      ? interpolateColor(
          Math.min(Math.abs(slideIndex.value - index), 1),
          [0, 1],
          [theme.activeTint, theme.inactiveTint],
        )
      : isFocused
        ? theme.activeTint
        : theme.inactiveTint,
  }));

  // Height is animated EXPLICITLY (not derived from children) so the icon
  // stays perfectly centered every frame — layout-driven sizing lags behind
  // UI-thread animation.
  const boxStyle = useAnimatedStyle(() => ({
    height: interpolate(
      progress.value,
      [0, 1],
      [HIGHLIGHT_EXPANDED, HIGHLIGHT_MINIMIZED],
      Extrapolation.CLAMP,
    ),
  }));

  return (
    <Pressable
      {...props}
      onPress={(event) => {
        // The GestureDetector normally consumes touches; this still fires
        // for accessibility activation (VoiceOver) and keyboard focus.
        if (bar) bar.slideIndex.value = withSpring(index, SLIDE_SPRING);
        setMinimized(minimized, 0);
        onPress?.(event);
      }}
      style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
      {bar?.vertical ? (
        <View style={{ height: VERTICAL_ITEM_HEIGHT, alignItems: 'center', justifyContent: 'center' }}>
          <View>
            <TabGlyph item={item} tint={theme.inactiveTint} />
            <Animated.View
              style={[
                StyleSheet.absoluteFill,
                { alignItems: 'center', justifyContent: 'center' },
                activeGlyphStyle,
              ]}>
              <TabGlyph item={item} tint={theme.activeTint} />
            </Animated.View>
          </View>
        </View>
      ) : (
        <Animated.View
          style={[
            { alignSelf: 'stretch', alignItems: 'center', paddingTop: ITEM_PAD_V, overflow: 'hidden' },
            boxStyle,
          ]}>
          {/* Inactive glyph underneath, active glyph crossfading on top. */}
          <View>
            <TabGlyph item={item} tint={theme.inactiveTint} />
            <Animated.View
              style={[
                StyleSheet.absoluteFill,
                { alignItems: 'center', justifyContent: 'center' },
                activeGlyphStyle,
              ]}>
              <TabGlyph item={item} tint={theme.activeTint} />
            </Animated.View>
          </View>
          {/* Fades out and is clipped by the shrinking box — no layout anim. */}
          <Animated.Text
            numberOfLines={1}
            style={[{ fontSize: 9.5, fontFamily: fonts.semibold, marginTop: ITEM_GAP }, labelStyle]}>
            {item.label}
          </Animated.Text>
        </Animated.View>
      )}
    </Pressable>
  );
}
