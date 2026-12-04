/**
 * SHELVED — not wired into any screen. Pulled from the Home tab per product
 * feedback ("looks basic/lame") after several passes (flat card → three-reel
 * slot machine → dark display window + pull lever). Kept here rather than
 * deleted in case the "Surprise Me" concept comes back with a fresh visual
 * direction; if it's picked back up, re-import `PassageRoulette` into
 * `app/(tabs)/index.tsx` where `PassageCarousel`'s "Up next" section starts.
 */
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import * as Haptics from 'expo-haptics';
import { Play } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import {
  AccessibilityInfo,
  StyleSheet,
  Text,
  useColorScheme,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  clamp,
  Easing,
  Extrapolation,
  interpolate,
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { PressableScale } from '@/components/pressable-scale';
import { BOOKS } from '@/lib/bible/canon';
import type { BibleRef } from '@/lib/bible/ref';
import { fonts } from '@/constants/fonts';
import { metricColors } from '@/constants/metrics';
import { BEAT_MS, EASE, REDUCE, spring, timing } from '@/constants/motion';

const ITEM_HEIGHT = 44;
const SPIN_ITEMS = 25; // Length of a reel
const WINDOW_HEIGHT = ITEM_HEIGHT * 3;

// Real slot machines stop their reels left to right, one after another, not
// all at once — same start, staggered finish, each duration inside the
// Ceremony tier's 600-1200ms band (`constants/motion.ts`). Every reel then
// overshoots its stop by a fraction of a row and springs back, the same
// under-damped settle `SPRING_SETTLE` uses everywhere else for "something
// with weight, moved" — a real reel doesn't click to a dead stop, it rocks.
const BOOK_SPIN_MS = 900;
const CHAPTER_SPIN_MS = 1100;
const OVERSHOOT = ITEM_HEIGHT * 0.18;

const LEVER_HEIGHT = WINDOW_HEIGHT;
const LEVER_KNOB = 42;
const LEVER_TRAVEL = LEVER_HEIGHT - LEVER_KNOB;

/**
 * The reels sit in their own display, not the card's surface — like an
 * odometer or a scoreboard, always dark and always lit, whether the app
 * around it is in light or dark mode. That's what makes it read as a
 * machine instead of a label: one deliberately un-themed surface, entirely
 * grayscale, no hue anywhere.
 */
const WINDOW_BG = 'rgba(9,9,11,0.95)';
const WINDOW_DIGIT = '#F5F5F7';
const WINDOW_DIVIDER = 'rgba(255,255,255,0.16)';
const WINDOW_HAIRLINE = 'rgba(255,255,255,0.3)';
const WINDOW_VIGNETTE = 'rgba(0,0,0,0.88)';
const WINDOW_SHEEN = 'rgba(255,255,255,0.09)';

type BarrelItem = { key: string; label: string };
type Chapter = { book: number; bookName: string; chapter: number };

function generateRandomChapter(): Chapter {
  const book = BOOKS[Math.floor(Math.random() * BOOKS.length)];
  const chapter = Math.floor(Math.random() * book.chapters) + 1;
  return { book: book.id, bookName: book.name, chapter };
}

/** `seed` busts the item keys on every re-spin so React treats each reel as a
 * fresh mount instead of diffing 25 relabeled rows. */
function generateBookBarrel(target: Chapter, seed: number): BarrelItem[] {
  const items: BarrelItem[] = [];
  for (let i = 0; i < SPIN_ITEMS - 1; i++) {
    items.push({ key: `${seed}-book-${i}`, label: BOOKS[Math.floor(Math.random() * BOOKS.length)].name });
  }
  items.push({ key: `${seed}-book-target`, label: target.bookName });
  return items;
}

function generateChapterBarrel(target: Chapter, seed: number): BarrelItem[] {
  const items: BarrelItem[] = [];
  for (let i = 0; i < SPIN_ITEMS - 1; i++) {
    items.push({ key: `${seed}-ch-${i}`, label: String(Math.floor(Math.random() * 150) + 1) });
  }
  items.push({ key: `${seed}-ch-target`, label: String(target.chapter) });
  return items;
}

/** One row of a reel. Its own component so `useAnimatedStyle` runs once per
 * mounted row instead of inside a `.map` in the parent's render — calling a
 * hook from a loop works only by accident (a fixed, never-changing item
 * count), and breaks the moment that assumption does. */
function BarrelRow({
  item,
  index,
  scrollY,
  fontSize,
}: {
  item: BarrelItem;
  index: number;
  scrollY: SharedValue<number>;
  fontSize: number;
}) {
  const style = useAnimatedStyle(() => {
    const distanceFromCenter = Math.abs(scrollY.value + index * ITEM_HEIGHT);
    const opacity = interpolate(
      distanceFromCenter,
      [0, ITEM_HEIGHT, ITEM_HEIGHT * 2],
      [1, 0.35, 0],
      Extrapolation.CLAMP,
    );
    const scale = interpolate(distanceFromCenter, [0, ITEM_HEIGHT * 2], [1, 0.8], Extrapolation.CLAMP);
    return { opacity, transform: [{ scale }] };
  });

  return (
    <Animated.View style={[styles.slotItem, style]}>
      <Text
        style={[styles.slotText, { color: WINDOW_DIGIT, fontSize }]}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.7}>
        {item.label}
      </Text>
    </Animated.View>
  );
}

/** A spinning reel: a fixed-height window onto a tall column of rows,
 * translated by `scrollY`. While `spinning`, the whole column stretches and
 * dims a touch — a cheap stand-in for motion blur that clears right before
 * the reel locks, which is what makes the stop read as a stop. */
function Reel({
  barrel,
  scrollY,
  fontSize,
  spinning,
  spinMs,
  style,
}: {
  barrel: BarrelItem[];
  scrollY: SharedValue<number>;
  fontSize: number;
  spinning: boolean;
  spinMs: number;
  style?: StyleProp<ViewStyle>;
}) {
  const reduceMotion = useReducedMotion();
  const blur = useSharedValue(0);

  useEffect(() => {
    if (spinning && !reduceMotion) {
      blur.value = withSequence(
        withTiming(1, { duration: 0 }),
        withTiming(0, { duration: spinMs, easing: Easing.in(Easing.cubic) }),
      );
    }
  }, [spinning, spinMs, reduceMotion, blur]);

  const barrelStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: scrollY.value }],
  }));

  const blurStyle = useAnimatedStyle(() => ({
    opacity: 1 - blur.value * 0.22,
    transform: [{ scaleY: 1 + blur.value * 0.12 }],
  }));

  return (
    <View style={[styles.reelWindow, style]}>
      <Animated.View style={[styles.slotContainer, blurStyle]}>
        <Animated.View style={barrelStyle}>
          {barrel.map((item, index) => (
            <BarrelRow key={item.key} item={item} index={index} scrollY={scrollY} fontSize={fontSize} />
          ))}
        </Animated.View>
      </Animated.View>
    </View>
  );
}

/** The spin trigger. A pull, not a tap — drag the knob down and release (or
 * simply tap it) and it plays out the full pull-through on its own, so a
 * hurried flick and a deliberate drag land the same way. One control does
 * both the first spin and every re-spin after it, same as a real machine:
 * there's no separate "reset" step, just pull again. Before it's ever been
 * touched, it breathes gently — the one looping animation in the whole
 * component, and it stops for good the moment it's served its purpose. */
function PullLever({
  onTrigger,
  disabled,
  invitational,
  accessibilityLabel,
  trackColor,
  knobGradient,
  railColor,
}: {
  onTrigger: () => void;
  disabled: boolean;
  invitational: boolean;
  accessibilityLabel: string;
  trackColor: string;
  knobGradient: string;
  railColor: string;
}) {
  const reduceMotion = useReducedMotion();
  const knobY = useSharedValue(0);
  const idlePulse = useSharedValue(1);

  useEffect(() => {
    if (invitational && !reduceMotion) {
      idlePulse.value = withRepeat(
        withSequence(
          withTiming(1.08, { duration: 900, easing: EASE, reduceMotion: REDUCE }),
          withTiming(1, { duration: 900, easing: EASE, reduceMotion: REDUCE }),
        ),
        -1,
        true,
      );
    } else {
      idlePulse.value = withTiming(1, { duration: 200, reduceMotion: REDUCE });
    }
  }, [invitational, reduceMotion, idlePulse]);

  const play = useCallback(() => {
    onTrigger();
    if (reduceMotion) {
      knobY.value = 0;
      return;
    }
    knobY.value = withTiming(LEVER_TRAVEL, { duration: 90, easing: EASE, reduceMotion: REDUCE }, (finished) => {
      if (finished) knobY.value = withDelay(140, withSpring(0, spring.settle));
    });
  }, [onTrigger, reduceMotion, knobY]);

  // A drag is caught by `pan`, which follows the finger. But a plain,
  // near-stationary tap can end before Pan's recognizer ever promotes itself
  // to ACTIVE — on a real device that reads as "the lever didn't respond" —
  // so `tap` races alongside it and wins for anything that isn't a real pull.
  const tap = Gesture.Tap()
    .enabled(!disabled)
    .maxDistance(10)
    .onEnd((_e, success) => {
      if (success) runOnJS(play)();
    });

  const pan = Gesture.Pan()
    .enabled(!disabled)
    .minDistance(0)
    .onUpdate((e) => {
      knobY.value = clamp(e.translationY, 0, LEVER_TRAVEL);
    })
    .onEnd((_e, success) => {
      if (success) runOnJS(play)();
    });

  const gesture = Gesture.Race(tap, pan);

  const knobStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: knobY.value }, { scale: idlePulse.value }],
  }));

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View
        accessible
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityState={{ disabled }}
        onAccessibilityTap={disabled ? undefined : play}
        style={[styles.leverTrack, { backgroundColor: trackColor, opacity: disabled ? 0.45 : 1 }]}>
        <View style={[styles.leverRail, { backgroundColor: railColor }]} />
        <Animated.View style={[styles.leverKnob, knobStyle]}>
          <View style={[StyleSheet.absoluteFill, styles.leverKnobBase, { experimental_backgroundImage: knobGradient }]} />
          <View style={styles.leverGrip} />
          <View style={styles.leverGrip} />
        </Animated.View>
      </Animated.View>
    </GestureDetector>
  );
}

export type PassageRouletteProps = {
  translation: string;
  onStart: (ref: BibleRef) => void;
};

export function PassageRoulette({ translation, onStart }: PassageRouletteProps) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const theme = metricColors[scheme];
  const hasGlass = isLiquidGlassAvailable();
  const reduceMotion = useReducedMotion();

  // A chrome ball: a bright highlight near the top-left, deepening toward the
  // opposite edge, so the lever reads as a sphere with weight rather than a
  // flat dot — the one place this component uses more than one shade at once,
  // and it's still pure grayscale.
  const knobGradient = scheme === 'dark'
    ? 'radial-gradient(circle at 32% 28%, #FFFFFF 0%, #E4E4E9 45%, #B7B7C0 100%)'
    : 'radial-gradient(circle at 32% 28%, #55555C 0%, #232327 50%, #0A0A0C 100%)';

  const [seed, setSeed] = useState(0);
  const [target, setTarget] = useState(generateRandomChapter);
  const [bookBarrel, setBookBarrel] = useState(() => generateBookBarrel(target, 0));
  const [chapterBarrel, setChapterBarrel] = useState(() => generateChapterBarrel(target, 0));
  const [spinning, setSpinning] = useState(false);
  const [settled, setSettled] = useState(false);
  const [hasSpunOnce, setHasSpunOnce] = useState(false);

  const bookScrollY = useSharedValue(0);
  const chapterScrollY = useSharedValue(0);
  const chapterHapticIndex = useSharedValue(0);
  const versionPulse = useSharedValue(1);
  const paylineFlash = useSharedValue(0);
  const wakeFlash = useSharedValue(0);
  const startAppear = useSharedValue(0);

  // Haptic clicks track the chapter reel (it stops last, so it carries the
  // tension) rather than both reels at once, which would double up ticks.
  useAnimatedReaction(
    () => Math.round(Math.abs(chapterScrollY.value) / ITEM_HEIGHT),
    (currentIndex, prevIndex) => {
      if (currentIndex !== prevIndex && currentIndex > chapterHapticIndex.value && !reduceMotion) {
        chapterHapticIndex.value = currentIndex;
        runOnJS(Haptics.selectionAsync)();
      }
    },
  );

  const announce = useCallback((chapter: Chapter) => {
    AccessibilityInfo.announceForAccessibility(`Spun ${chapter.bookName} ${chapter.chapter}`);
  }, []);

  // One control, every time: pulling the lever always deals a fresh
  // book/chapter and spins for it, whether this is the first pull or the
  // fifth. The target used below is a local value, never the `target` state —
  // reading state here would race the setState that's about to replace it.
  const spin = useCallback(() => {
    if (spinning) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

    const nextSeed = seed + 1;
    const nextTarget = generateRandomChapter();

    setSeed(nextSeed);
    setTarget(nextTarget);
    setBookBarrel(generateBookBarrel(nextTarget, nextSeed));
    setChapterBarrel(generateChapterBarrel(nextTarget, nextSeed));
    setSettled(false);
    setSpinning(true);
    setHasSpunOnce(true);
    chapterHapticIndex.value = 0;
    paylineFlash.value = 0;
    startAppear.value = 0;
    // The window "wakes up" the instant the lever is pulled — a quick
    // brightening across the display before the reels even start moving.
    wakeFlash.value = withSequence(
      withTiming(1, { duration: 90, easing: timing.response.easing, reduceMotion: REDUCE }),
      withTiming(0, { duration: 280, easing: EASE, reduceMotion: REDUCE }),
    );

    const targetY = -(SPIN_ITEMS - 1) * ITEM_HEIGHT;

    if (reduceMotion) {
      bookScrollY.value = targetY;
      chapterScrollY.value = targetY;
      setSettled(true);
      setSpinning(false);
      startAppear.value = 1;
      announce(nextTarget);
      return;
    }

    bookScrollY.value = withSequence(
      withTiming(targetY - OVERSHOOT, { duration: BOOK_SPIN_MS, easing: EASE, reduceMotion: REDUCE }),
      withSpring(targetY, spring.settle, (finished) => {
        if (finished) runOnJS(Haptics.impactAsync)(Haptics.ImpactFeedbackStyle.Light);
      }),
    );

    chapterScrollY.value = withSequence(
      withTiming(targetY - OVERSHOOT, { duration: CHAPTER_SPIN_MS, easing: EASE, reduceMotion: REDUCE }),
      withSpring(targetY, spring.settle, (finished) => {
        if (finished) {
          runOnJS(Haptics.impactAsync)(Haptics.ImpactFeedbackStyle.Medium);
          runOnJS(setSettled)(true);
          runOnJS(setSpinning)(false);
          runOnJS(announce)(nextTarget);
          versionPulse.value = withSequence(
            withTiming(1.08, { duration: 120, easing: timing.response.easing, reduceMotion: REDUCE }),
            withTiming(1, { duration: 180, easing: timing.response.easing, reduceMotion: REDUCE }),
          );
          paylineFlash.value = withSequence(
            withTiming(1, { duration: 120, easing: timing.response.easing, reduceMotion: REDUCE }),
            withDelay(220, withTiming(0, { duration: 320, easing: EASE, reduceMotion: REDUCE })),
          );
          startAppear.value = withDelay(BEAT_MS, withTiming(1, timing.transition));
        }
      }),
    );
  }, [
    spinning,
    seed,
    reduceMotion,
    bookScrollY,
    chapterScrollY,
    chapterHapticIndex,
    paylineFlash,
    versionPulse,
    wakeFlash,
    startAppear,
    announce,
  ]);

  const versionStyle = useAnimatedStyle(() => ({
    transform: [{ scale: versionPulse.value }],
  }));

  const paylineStyle = useAnimatedStyle(() => ({
    borderTopWidth: interpolate(paylineFlash.value, [0, 1], [StyleSheet.hairlineWidth, 1.5]),
    borderBottomWidth: interpolate(paylineFlash.value, [0, 1], [StyleSheet.hairlineWidth, 1.5]),
  }));

  const paylineFillStyle = useAnimatedStyle(() => ({
    opacity: 0.035 + paylineFlash.value * 0.145,
  }));

  const wakeFlashStyle = useAnimatedStyle(() => ({
    opacity: wakeFlash.value * 0.18,
  }));

  const startStyle = useAnimatedStyle(() => ({
    opacity: startAppear.value,
    transform: [{ scale: interpolate(startAppear.value, [0, 1], [0.94, 1], Extrapolation.CLAMP) }],
  }));

  const eyebrowLabel = spinning ? 'SPINNING…' : settled ? 'YOUR CHAPTER' : 'SURPRISE ME';

  const heroBody = (
    <View style={styles.content}>
      <Text style={[styles.eyebrow, { color: theme.label }]}>{eyebrowLabel}</Text>

      <View style={styles.tableRow}>
        <View style={styles.machine}>
          <View style={styles.reelsFrame}>
            <View style={styles.reelsRow}>
              <Reel
                barrel={bookBarrel}
                scrollY={bookScrollY}
                fontSize={21}
                spinning={spinning}
                spinMs={BOOK_SPIN_MS}
                style={{ flex: 1.9 }}
              />
              <View style={styles.divider} />
              <Reel
                barrel={chapterBarrel}
                scrollY={chapterScrollY}
                fontSize={32}
                spinning={spinning}
                spinMs={CHAPTER_SPIN_MS}
                style={{ flex: 1 }}
              />
              <View style={styles.divider} />
              <Animated.View style={[styles.reelWindow, styles.versionWindow, { flex: 1 }, versionStyle]}>
                <Text style={styles.versionText} numberOfLines={1} adjustsFontSizeToFit>
                  {translation}
                </Text>
              </Animated.View>
            </View>

            {/* Sheen, vignette, and payline sit above every reel, shared
                across the row so the three windows read as one lit display
                rather than three separate cards. */}
            <View style={styles.sheen} pointerEvents="none">
              <View style={[StyleSheet.absoluteFill, { experimental_backgroundImage: `linear-gradient(to bottom, ${WINDOW_SHEEN} 0%, transparent 100%)` }]} />
            </View>
            <View style={styles.vignetteTop} pointerEvents="none">
              <View style={[StyleSheet.absoluteFill, { experimental_backgroundImage: `linear-gradient(to bottom, ${WINDOW_VIGNETTE} 0%, transparent 100%)` }]} />
            </View>
            <View style={styles.vignetteBottom} pointerEvents="none">
              <View style={[StyleSheet.absoluteFill, { experimental_backgroundImage: `linear-gradient(to top, ${WINDOW_VIGNETTE} 0%, transparent 100%)` }]} />
            </View>
            <Animated.View style={[styles.wakeFlash, wakeFlashStyle]} pointerEvents="none" />
            <Animated.View style={[styles.selectionOverlay, { borderColor: WINDOW_HAIRLINE }, paylineStyle]} pointerEvents="none">
              <Animated.View style={[StyleSheet.absoluteFill, styles.paylineFill, paylineFillStyle]} />
            </Animated.View>
          </View>

          <View style={styles.labelsRow} pointerEvents="none">
            <Text style={[styles.reelLabel, { color: theme.label, flex: 1.9 }]}>BOOK</Text>
            <Text style={[styles.reelLabel, { color: theme.label, flex: 1 }]}>CHAPTER</Text>
            <Text style={[styles.reelLabel, { color: theme.label, flex: 1 }]}>VERSION</Text>
          </View>
        </View>

        <PullLever
          onTrigger={spin}
          disabled={spinning}
          invitational={!hasSpunOnce}
          accessibilityLabel={settled ? 'Pull to spin again' : 'Pull to spin'}
          trackColor={theme.iconTile}
          knobGradient={knobGradient}
          railColor={theme.divider}
        />
      </View>

      {hasSpunOnce ? (
        <Animated.View style={startStyle}>
          <PressableScale
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
              onStart({ code: translation, book: target.book, chapter: target.chapter });
            }}
            disabled={!settled}
            accessibilityRole="button"
            accessibilityLabel={`Start reading ${target.bookName} ${target.chapter}`}
            style={[styles.button, styles.startButton, { backgroundColor: theme.ink }]}>
            <Play size={18} color={theme.solidFallback} fill={theme.solidFallback} />
            <Text style={[styles.buttonText, { color: theme.solidFallback }]}>Start Speaking</Text>
          </PressableScale>
        </Animated.View>
      ) : null}
    </View>
  );

  return (
    <View style={styles.container}>
      {hasGlass ? (
        <GlassView
          glassEffectStyle="regular"
          isInteractive
          style={[styles.hero, { backgroundColor: theme.glassTint }]}>
          {heroBody}
        </GlassView>
      ) : (
        <View style={[styles.hero, { backgroundColor: theme.solidFallback }]}>{heroBody}</View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginVertical: 12,
  },
  hero: {
    padding: 20,
    borderRadius: 30,
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
  content: {
    alignItems: 'center',
    gap: 14,
  },
  eyebrow: {
    fontSize: 12,
    fontFamily: fonts.bold,
    letterSpacing: 1,
  },
  tableRow: {
    flexDirection: 'row',
    width: '100%',
    alignItems: 'flex-start',
    gap: 14,
  },
  machine: {
    flex: 1,
  },
  reelsFrame: {
    borderRadius: 20,
    borderCurve: 'continuous',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.3,
    shadowRadius: 14,
    elevation: 8,
  },
  reelsRow: {
    flexDirection: 'row',
    height: WINDOW_HEIGHT,
    overflow: 'hidden',
    borderRadius: 20,
    borderCurve: 'continuous',
    backgroundColor: WINDOW_BG,
  },
  reelWindow: {
    height: WINDOW_HEIGHT,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  versionWindow: {
    alignItems: 'center',
  },
  versionText: {
    fontSize: 17,
    fontFamily: fonts.bold,
    letterSpacing: 0.5,
    color: WINDOW_DIGIT,
  },
  divider: {
    width: StyleSheet.hairlineWidth,
    marginVertical: ITEM_HEIGHT * 0.55,
    backgroundColor: WINDOW_DIVIDER,
  },
  slotContainer: {
    height: ITEM_HEIGHT, // Center the target row inside the window
    marginTop: ITEM_HEIGHT,
  },
  slotItem: {
    height: ITEM_HEIGHT,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  slotText: {
    fontFamily: fonts.heavy,
    letterSpacing: -0.5,
  },
  sheen: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    height: 28,
  },
  vignetteTop: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    height: ITEM_HEIGHT,
  },
  vignetteBottom: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: ITEM_HEIGHT,
  },
  wakeFlash: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: WINDOW_DIGIT,
  },
  selectionOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: ITEM_HEIGHT,
    height: ITEM_HEIGHT,
    overflow: 'hidden',
  },
  paylineFill: {
    backgroundColor: WINDOW_DIGIT,
  },
  labelsRow: {
    flexDirection: 'row',
    width: '100%',
    marginTop: 6,
  },
  reelLabel: {
    fontSize: 10,
    fontFamily: fonts.bold,
    letterSpacing: 0.8,
    textAlign: 'center',
  },
  leverTrack: {
    width: LEVER_KNOB + 10,
    height: LEVER_HEIGHT,
    borderRadius: (LEVER_KNOB + 10) / 2,
    borderCurve: 'continuous',
    alignItems: 'center',
    paddingVertical: 5,
  },
  leverRail: {
    position: 'absolute',
    top: 10,
    bottom: 10,
    width: 2,
    borderRadius: 1,
  },
  leverKnob: {
    width: LEVER_KNOB,
    height: LEVER_KNOB,
    borderRadius: LEVER_KNOB / 2,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.35,
    shadowRadius: 5,
    elevation: 5,
  },
  leverKnobBase: {
    borderRadius: LEVER_KNOB / 2,
  },
  leverGrip: {
    width: 14,
    height: 2,
    borderRadius: 1,
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  button: {
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 100,
    borderCurve: 'continuous',
  },
  startButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  buttonText: {
    fontSize: 17,
    fontFamily: fonts.bold,
  },
});
