import * as Haptics from 'expo-haptics';
import { ArrowRight, Check, LayoutGrid } from 'lucide-react-native';
import { useEffect, useMemo } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  useColorScheme,
  useWindowDimensions,
  View,
} from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { G, Polygon } from 'react-native-svg';

import { BadgeSeal } from '@/components/badges/badge-seal';
import { useSealTilt } from '@/components/badges/use-seal-tilt';
import { PressableScale } from '@/components/pressable-scale';
import { badgeArt } from '@/constants/badge-art';
import { palette } from '@/constants/colors';
import { fonts } from '@/constants/fonts';
import {
  BEAT_LONG_MS,
  BEAT_MS,
  CEREMONY_MS,
  ENTER_DY,
  ENTER_SCALE,
  ENTRANCE_MS,
  REDUCE,
  STAGGER_MS,
  TRANSITION_MS,
  spring,
  timing,
} from '@/constants/motion';
import type { BadgeState } from '@/lib/badges';

/**
 * This screen is full-bleed saturated artwork in BOTH schemes, so its type is
 * scheme-independent — white on the bloom, the way copy over a photograph works.
 * Reading `palette[scheme].foreground` here would put near-black text on a dark
 * gradient in light mode. The primary pill borrows the two existing palette
 * tokens; the secondary is a material alpha, like every glass tint in the app.
 */
const OVERLAY = {
  ink: '#FFFFFF',
  inkDim: 'rgba(255,255,255,0.76)',
  pill: 'rgba(255,255,255,0.18)',
} as const;

/**
 * The moment a badge is earned.
 *
 * ## The choreography, which is the whole thing
 *
 * Every value is from `constants/motion.ts`; none is invented here.
 *
 *   1. **A beat of nothing** — `BEAT_MS`, or `BEAT_LONG_MS` for a book, which
 *      happens 66 times ever. Instant celebration reads as automated; a held beat
 *      reads as *the app noticed*. This is the cheapest feeling in the entire
 *      application and the step everyone skips.
 *   2. `impactAsync(Light)` — *something landed* — as the bloom fades up and the
 *      seal arrives from below at `ENTER_SCALE`, never from `scale(0)`, because
 *      real objects do not come from nowhere.
 *   3. **The strike.** A specular highlight crosses the face over `ENTRANCE_MS`
 *      while the seal's material lights up over `CEREMONY_MS`. This is the payoff
 *      image: light passes over the badge and it comes alive.
 *   4. At the highlight's midpoint — the brightest instant —
 *      `notificationAsync(Success)`, the seal *pops* (a `RESPONSE_MS` punch out,
 *      then `spring.settle`, whose 0.82 damping is what says *this thing has
 *      weight*), and the rays flare outward and fade.
 *   5. The name and the line rise on the `STAGGER_MS` beat every other entrance
 *      in this app uses, so a ceremony reads as the same application as the home
 *      screen.
 *
 * Then it just sits there and you can play with it: drag the seal, or tilt the
 * phone, and the light moves across it.
 *
 * ## Why this is theatre and not a loot box
 *
 * The distinction `docs/plan/06-design-philosophy.md` §2 draws is whether a
 * mechanic makes you glad you opened the app or anxious about not opening it. So:
 * nothing here is random, nothing is hidden before it is opened, and there is no
 * variable-ratio schedule. Every badge's criterion was visible on the grid before
 * it was met, which means this animation celebrates something the user *chose to
 * go and do*. The drama is entirely in the choreography, which is exactly where
 * it belongs — and it is bounded by a finite catalog that ends.
 *
 * ## Interruptible, always
 *
 * The backdrop is a `Pressable` covering the screen: a tap advances the queue at
 * any point, mid-animation included. A ceremony you cannot escape is a cutscene.
 */

/** Ray geometry. Alternating long/short makes a starburst rather than a wheel. */
const RAY_COUNT = 14;

/**
 * The mote burst — fixed, not random.
 *
 * A designed burst beats a random one twice over: it can be tuned, and a badge
 * that bursts identically every time is behaving like an object rather than a
 * slot machine. The pairs are (angle in degrees, distance as a fraction of the
 * seal).
 */
const MOTES: readonly [number, number][] = [
  [12, 0.95], [48, 0.72], [77, 1.08], [104, 0.66], [131, 0.9],
  [158, 1.12], [186, 0.7], [212, 0.98], [239, 0.78], [266, 1.05],
  [292, 0.68], [318, 0.92], [341, 1.15], [26, 1.3],
];

export type BadgeAwardProps = {
  /** The badge being presented, or null when the queue is empty. */
  state: BadgeState | null;
  /** 1-based position in the queue, and its length. A single award shows neither. */
  index: number;
  count: number;
  /** Advance to the next award, or finish. */
  onNext: () => void;
  /** Finish the queue and open the collection. */
  onViewAll: () => void;
};

export function BadgeAward({ state, index, count, onNext, onViewAll }: BadgeAwardProps) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const colors = palette[scheme];
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();

  /** Big, because this is the one screen in the app allowed to be theatrical —
   * but capped so it never crowds the copy on a 375pt device. */
  const seal = Math.min(228, width * 0.56);
  /** Kept inside the stage's own width so the starburst is never clipped by it —
   * a clipped fan reads as a rendering bug, which is exactly how it looked. */
  const rayField = Math.min(seal * 2.1, width - 48);

  const badge = state?.badge ?? null;
  const art = useMemo(() => (badge ? badgeArt(badge) : null), [badge]);
  const family = badge?.family ?? null;

  const bloom = useSharedValue(0);
  const enter = useSharedValue(0);
  const lit = useSharedValue(0);
  const sweep = useSharedValue(0);
  /** Raises the voiceprint bars. The payoff image: the pin assembles out of the
   * words you spoke, left to right. */
  const reveal = useSharedValue(0);
  const pop = useSharedValue(1);
  const flare = useSharedValue(0);
  const spin = useSharedValue(0);
  const copy = useSharedValue(0);

  /**
   * Destructured, deliberately.
   *
   * `bloomDrift` below is a worklet, and a worklet serializes everything its
   * closure touches. Referring to `handle.tilt.value` would capture the whole
   * handle — including its `PanGesture`, which Reanimated cannot copy — and the
   * screen dies with `[Worklets] Cannot copy value of type 'PanGesture'`. Taking
   * the shared value out by name keeps the gesture out of the closure.
   */
  const { tilt, gesture: tiltGesture, style: tiltStyle } = useSealTilt(seal);

  // `state?.badge.id` rather than `state`: a new object identity for the same
  // badge must not restart the ceremony, and a genuinely different badge must.
  const badgeId = badge?.id ?? null;

  useEffect(() => {
    if (badgeId == null) {
      bloom.value = 0;
      enter.value = 0;
      lit.value = 0;
      sweep.value = 0;
      flare.value = 0;
      copy.value = 0;
      reveal.value = 0;
      pop.value = 1;
      return;
    }

    // A book completes 66 times ever, so it gets the longer hold.
    const beat = family === 'territory' ? BEAT_LONG_MS : BEAT_MS;
    const strikeAt = beat + TRANSITION_MS;
    const peakAt = strikeAt + ENTRANCE_MS / 2;

    // Reset, then schedule. Every step is a delay on a shared value rather than a
    // chain of timeouts, so a tap that unmounts this cancels all of it at once.
    bloom.value = 0;
    enter.value = 0;
    lit.value = 0;
    sweep.value = 0;
    flare.value = 0;
    copy.value = 0;
    reveal.value = 0;
    pop.value = 1;

    bloom.value = withDelay(beat, withTiming(1, timing.transition), REDUCE);
    enter.value = withDelay(beat, withTiming(1, timing.entrance), REDUCE);
    sweep.value = withDelay(strikeAt, withTiming(1, timing.entrance), REDUCE);
    lit.value = withDelay(strikeAt, withTiming(1, timing.ceremony), REDUCE);
    // The bars rise with the light, so the pin is visibly being made rather than
    // being uncovered.
    reveal.value = withDelay(strikeAt, withTiming(1, timing.ceremony), REDUCE);
    flare.value = withDelay(peakAt, withTiming(1, timing.ceremony), REDUCE);
    pop.value = withDelay(
      peakAt,
      withSequence(withTiming(1.055, timing.response), withSpring(1, spring.settle)),
      REDUCE,
    );
    copy.value = withDelay(strikeAt + STAGGER_MS, withTiming(1, timing.entrance), REDUCE);
    // The rays turn for the whole ceremony. Not a loop — a ceremony that keeps
    // spinning after it has landed is a loading spinner.
    spin.value = 0;
    spin.value = withDelay(beat, withTiming(1, { duration: CEREMONY_MS * 3, reduceMotion: REDUCE }));

    const landing = setTimeout(
      () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light),
      beat,
    );
    const peak = setTimeout(
      () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success),
      peakAt,
    );

    return () => {
      clearTimeout(landing);
      clearTimeout(peak);
    };
  }, [badgeId, bloom, copy, enter, family, flare, lit, pop, reveal, spin, sweep]);

  const bloomStyle = useAnimatedStyle(() => ({ opacity: bloom.value }));

  /** The bloom drifts AGAINST the seal, which is what makes the seal read as
   * floating in front of it rather than pasted onto it. */
  const bloomDrift = useAnimatedStyle(() => ({
    transform: [{ translateX: -tilt.value.x * 26 }, { translateY: -tilt.value.y * 18 }],
  }));

  const sealStyle = useAnimatedStyle(() => ({
    opacity: enter.value,
    transform: [
      { translateY: (1 - enter.value) * ENTER_DY * 1.6 },
      { scale: (ENTER_SCALE + enter.value * (1 - ENTER_SCALE)) * pop.value },
    ],
  }));

  const rayStyle = useAnimatedStyle(() => ({
    // Present but dim during the wind-up, so the burst comes from somewhere
    // rather than materializing. `f(1-f)` peaks at the halfway point and returns
    // to nothing, which is a flare; a plain ramp would be a light switch.
    opacity: enter.value * 0.22 + flare.value * (1 - flare.value) * 2.6,
    transform: [
      { rotate: `${spin.value * 26}deg` },
      { scale: 0.82 + flare.value * 0.5 },
    ],
  }));

  const copyStyle = useAnimatedStyle(() => ({
    opacity: copy.value,
    transform: [{ translateY: (1 - copy.value) * ENTER_DY }],
  }));

  if (state == null || badge == null || art == null) return null;

  const eyebrow = badge.family === 'territory' ? 'BOOK COMPLETE' : 'BADGE EARNED';
  const last = index >= count;

  return (
    <View style={StyleSheet.absoluteFill}>
      {/* The bloom: the badge's own artwork, enormous and soft. A plain view —
          there is no GlassView anywhere in this tree, which is the only reason
          anything here is allowed to animate its opacity at all. */}
      <Animated.View
        style={[StyleSheet.absoluteFill, { backgroundColor: colors.background }, bloomStyle]}>
        <Animated.View style={[StyleSheet.absoluteFill, bloomDrift]}>
          <View
            style={[
              StyleSheet.absoluteFill,
              {
                experimental_backgroundImage: `radial-gradient(ellipse ${width * 1.5}px ${height * 0.8}px at 50% 34%, ${art.base[0]} 0%, ${art.base[1]} 48%, transparent 100%)`,
              },
            ]}
          />
          <View
            style={[
              StyleSheet.absoluteFill,
              {
                experimental_backgroundImage: `radial-gradient(ellipse ${width * 1.1}px ${height * 0.5}px at 18% 12%, ${art.blob[0]} 0%, ${art.blob[1]} 34%, transparent 100%)`,
              },
            ]}
          />
        </Animated.View>
        {/* Enough ink under the copy that a gold gradient cannot eat the text. */}
        <View style={[StyleSheet.absoluteFill, styles.legibility]} />
      </Animated.View>

      {/* Tap anywhere to move on, at any point, including mid-animation. */}
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={onNext}
        accessibilityRole="button"
        accessibilityLabel={last ? 'Done' : 'Next badge'}
      />

      <View style={[styles.content, { paddingTop: insets.top + 40, paddingBottom: insets.bottom + 24 }]}>
        <Animated.View style={copyStyle} pointerEvents="none">
          <Text style={[styles.eyebrow, { color: OVERLAY.ink }]}>
            {eyebrow}
            {count > 1 ? `   ·   ${index} OF ${count}` : ''}
          </Text>
        </Animated.View>

        <View style={[styles.stage, { height: rayField }]} pointerEvents="box-none">
          <Animated.View style={[styles.rays, { width: rayField, height: rayField }, rayStyle]} pointerEvents="none">
            <Rays size={rayField} />
          </Animated.View>

          <Motes size={seal} flare={flare} />

          {/* Explicit stacking. The rays and motes are absolutely positioned
              siblings, and document order alone did not keep them behind the pin
              once the pin's own perspective transform put it on its own layer. */}
          <GestureDetector gesture={tiltGesture}>
            {/* Explicit width/height. A view carrying a 3D `perspective` +
                `rotateX/rotateY` transform whose size comes from its children
                gets the wrong layer bounds on iOS and is clipped mid-face —
                which looked exactly like a rendering wedge cut out of the pin. */}
            <Animated.View
              style={[styles.sealLayer, { width: seal, height: seal }, tiltStyle, sealStyle]}>
              <BadgeSeal
                badge={badge}
                size={seal}
                tilt={tilt}
                lit={lit}
                sweep={sweep}
                reveal={reveal}
              />
            </Animated.View>
          </GestureDetector>
        </View>

        <Animated.View style={[styles.copy, copyStyle]} pointerEvents="none">
          <Text style={[styles.name, { color: OVERLAY.ink }]} numberOfLines={2}>
            {badge.name}
          </Text>
          <Text style={[styles.line, { color: OVERLAY.ink }]}>{badge.ceremonyLine}</Text>
          {/* The criterion again, quietly. It was visible before it was met and it
              stays visible after — the badge is never a mystery, in either
              direction. */}
          <Text style={[styles.criterion, { color: OVERLAY.inkDim }]}>{badge.criterion}</Text>
        </Animated.View>

        <Animated.View style={[styles.footer, copyStyle]}>
          <PressableScale
            onPress={onViewAll}
            accessibilityRole="button"
            style={[styles.pill, { backgroundColor: OVERLAY.pill }]}>
            <LayoutGrid size={19} color={OVERLAY.ink} strokeWidth={2.2} />
            <Text style={[styles.pillLabel, { color: OVERLAY.ink }]}>All badges</Text>
          </PressableScale>
          <PressableScale
            onPress={onNext}
            accessibilityRole="button"
            style={[styles.pill, { backgroundColor: palette.light.card }]}>
            <Text style={[styles.pillLabel, { color: palette.light.foreground }]}>
              {last ? 'Done' : 'Next'}
            </Text>
            {last ? (
              <Check size={19} color={palette.light.foreground} strokeWidth={2.2} />
            ) : (
              <ArrowRight size={19} color={palette.light.foreground} strokeWidth={2.2} />
            )}
          </PressableScale>
        </Animated.View>
      </View>
    </View>
  );
}

/**
 * The starburst behind the seal.
 *
 * Tapered triangles from the centre, alternating long and short. Drawn in SVG
 * because `react-native-svg` is already a dependency and a conic gradient is not
 * available in React Native's gradient support (`StyleSheetTypes.d.ts:425` allows
 * linear and radial only).
 */
function Rays({ size }: { size: number }) {
  const centre = size / 2;
  const rays = useMemo(
    () =>
      Array.from({ length: RAY_COUNT }, (_, index) => {
        const long = index % 2 === 0;
        const half = size * (long ? 0.016 : 0.009);
        // Rays stop short of the centre so they read as light coming FROM the pin
        // rather than as a fan whose apex sits on top of it.
        const from = size * 0.2;
        const to = long ? size * 0.015 : size * 0.14;
        return {
          points: `${centre - half},${to} ${centre + half},${to} ${centre + half * 0.35},${from} ${centre - half * 0.35},${from}`,
          rotation: (360 / RAY_COUNT) * index,
          // Low alpha on purpose: hard white geometry over a saturated bloom looks
          // cheap. These should be felt as light, not counted as shapes.
          fill: long ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.09)',
        };
      }),
    [centre, size],
  );

  return (
    <Svg width={size} height={size}>
      {rays.map((ray, index) => (
        // `<G rotation origin>` rather than a `transform` string: react-native-svg
        // parses these props directly, where the SVG `rotate(a cx cy)` shorthand
        // silently failed to apply and stacked every ray at 0°.
        <G key={index} rotation={ray.rotation} origin={`${centre}, ${centre}`}>
          <Polygon points={ray.points} fill={ray.fill} />
        </G>
      ))}
    </Svg>
  );
}

/** Sparks thrown outward at the strike, easing to a stop and fading. Each one is
 * transform + opacity on a plain 4pt view — no glass, no SVG, no per-frame JS. */
function Motes({ size, flare }: { size: number; flare: SharedValue<number> }) {
  return (
    <View style={styles.motes} pointerEvents="none">
      {MOTES.map(([angle, distance], index) => (
        <Mote key={index} angle={angle} distance={distance * size * 0.72} flare={flare} />
      ))}
    </View>
  );
}

function Mote({
  angle,
  distance,
  flare,
}: {
  angle: number;
  distance: number;
  flare: SharedValue<number>;
}) {
  const radians = (angle * Math.PI) / 180;
  const style = useAnimatedStyle(() => {
    const travel = flare.value;
    return {
      // Starts INSIDE the seal, so the sparks come off the object rather than
      // appearing in the air around it.
      transform: [
        { translateX: Math.cos(radians) * distance * (0.25 + travel * 0.75) },
        { translateY: Math.sin(radians) * distance * (0.25 + travel * 0.75) },
        { scale: 0.6 + travel * 0.4 },
      ],
      opacity: travel < 0.12 ? travel / 0.12 : Math.max(0, 1 - (travel - 0.12) / 0.88),
    };
  });

  return <Animated.View style={[styles.mote, style]} />;
}

const styles = StyleSheet.create({
  legibility: { backgroundColor: 'rgba(0,0,0,0.28)' },
  content: {
    flex: 1,
    paddingHorizontal: 24,
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  eyebrow: { fontSize: 11, fontFamily: fonts.bold, letterSpacing: 1.6 },
  stage: { alignItems: 'center', justifyContent: 'center', alignSelf: 'stretch' },
  rays: { position: 'absolute', alignItems: 'center', justifyContent: 'center', zIndex: 0 },
  sealLayer: { zIndex: 2 },
  motes: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1,
  },
  mote: {
    position: 'absolute',
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.92)',
  },
  copy: { alignItems: 'center', gap: 8, paddingHorizontal: 8 },
  name: { fontSize: 34, fontFamily: fonts.bold, letterSpacing: -0.5, textAlign: 'center' },
  line: { fontSize: 17, fontFamily: fonts.regular, textAlign: 'center', lineHeight: 23 },
  criterion: { fontSize: 13, fontFamily: fonts.medium, textAlign: 'center', marginTop: 2 },
  footer: { flexDirection: 'row', gap: 12, alignSelf: 'stretch' },
  pill: {
    flex: 1,
    height: 56,
    borderRadius: 28,
    borderCurve: 'continuous',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  pillLabel: { fontSize: 17, fontFamily: fonts.semibold },
});
