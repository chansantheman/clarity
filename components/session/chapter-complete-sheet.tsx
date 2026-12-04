import * as Haptics from 'expo-haptics';
import { ArrowRight, BookOpen, Check, ChevronRight, Clock, Flame } from 'lucide-react-native';
import { useEffect, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, useColorScheme, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AnimatedRoundedNumber } from '@/components/animated-rounded-number';
import { LexiconChip } from '@/components/bible/lexicon-chip';
import { CounterCard } from '@/components/metrics';
import { PressableScale } from '@/components/pressable-scale';
import { TickGauge } from '@/components/session/tick-gauge';
import { palette } from '@/constants/colors';
import { fonts } from '@/constants/fonts';
import { metricColors } from '@/constants/metrics';
import {
  BEAT_MS,
  ENTER_SCALE,
  REDUCE,
  STAGGER_MS,
  TRANSITION_MS,
  timing,
} from '@/constants/motion';
import { sessionColors } from '@/constants/session-theme';
import type { LexiconEntry } from '@/lib/lexicon';

/**
 * "Chapter banked" — the moment a chapter lands.
 *
 * ## Why a sheet and not a screen
 *
 * The measured distribution forces it. The median chapter is ~4:48, but 68
 * chapters round to a minute or less and Psalm 117 is fifteen seconds. A
 * full-screen results ceremony after a fifteen-second Psalm is exactly the
 * "added junk" this app is trying not to be — and it breaks the flow of someone
 * reading three chapters in a sitting, which is the behaviour the whole app
 * exists to produce. Finishing a *book* gets the full ceremony; a chapter gets
 * this. (`docs/plan/03-product-ux.md` §4.1, `06-design-philosophy.md` §7:
 * "Quiet by default; loud when earned.")
 *
 * ## What it deliberately does NOT show
 *
 * No speaking score, no skill cards, no fillers, no pacing, no articulation, no
 * AI coach. Those measure *performance*, and someone reading scripture aloud is
 * not performing. **The unit of achievement here is scripture spoken.** That one
 * substitution — verses instead of a score — is what makes this screen right for
 * a Bible reader instead of wrong.
 *
 * The single exception is opt-in and quiet: if three or more words came back
 * mispronounced, one unemphatic row appears at the bottom. Nine chapters in ten
 * never see it.
 *
 * ## The sequence, which matters more than any single value
 *
 *   1. The last word lands. **A beat of nothing — {@link BEAT_MS}.**
 *   2. `notificationAsync(Success)`.
 *   3. The sheet enters, `scale 0.94 → 1` and `translateY 12 → 0`, from the
 *      bottom — origin-aware, because it comes from where you were.
 *   4. The gauge fills over the ceremony duration, once the sheet has landed.
 *   5. The counters stagger in at {@link STAGGER_MS}, the same beat as a
 *      screen's first paint, so it reads as the same app.
 *
 * **Step 1 is the one everyone skips and it is the most important.** Instant
 * celebration reads as automated; a held beat reads as *the app noticed*. It is
 * the cheapest feeling in the entire application — a timer and the confidence to
 * leave the screen still.
 *
 * There is deliberately no auto-advance here. The control pill beneath keeps the
 * three-second roll-on it was given in Phase 6, and starts it only once this
 * sheet is gone. A ceremony that navigates away on its own is not a ceremony.
 */

/**
 * Gauge geometry. Deliberately smaller than `docs/plan/03-product-ux.md` §4.2's
 * `outerRadius: 78`, for two measured reasons: a 163pt gauge plus a title, a
 * counter row and a footer cannot fit the same document's ~360pt budget, and at
 * `tickLength: 20` the hollow was too narrow for three stacked lines — the
 * verse count ran under the ticks. A thinner ring at a smaller radius yields a
 * WIDER hollow (inner radius = outer − length), which is what the text needed.
 */
const GAUGE_RADIUS = 62;
const GAUGE_TICK_LENGTH = 14;
const SHEET_RADIUS = 34;

export type ChapterCompleteSheetProps = {
  visible: boolean;
  /** "Genesis 1". */
  title: string;
  versesRead: number;
  verseCount: number;
  complete: boolean;
  /** This session's time aloud, in minutes. */
  minutes: number;
  /** The RUNNING whole-Bible total, not this session's 1 — the number that
   * keeps growing is the one worth showing. */
  chaptersRead: number;
  streak: number;
  /** "Genesis 2"; null at Revelation 22. */
  nextLabel: string | null;
  /** Only rendered at 3 or more. */
  mispronouncedCount: number;
  /** New lexicon finds from THIS sitting. The row is not rendered at all when
   * empty — there is no "0 discovered" filler, because a zero is not news. */
  found: readonly LexiconEntry[];
  onDone: () => void;
  onNext: () => void;
  onReviewWords: () => void;
  /** Backdrop tap — hands control back to the pill underneath. */
  onDismiss: () => void;
};

/**
 * One staggered entrance slot. Transform-only, with no fade: these wrap
 * `CounterCard`s, and a `GlassView` under an ancestor whose opacity is animated
 * renders empty on iOS. Same constraint as `IntroReveal fade={false}`.
 */
function Rise({
  order,
  play,
  grow = true,
  children,
}: {
  order: number;
  play: boolean;
  /** False for chips, which size to their content rather than filling a row. */
  grow?: boolean;
  children: ReactNode;
}) {
  const progress = useSharedValue(0);

  useEffect(() => {
    progress.value = play
      ? withDelay(TRANSITION_MS + order * STAGGER_MS, withTiming(1, timing.entrance), REDUCE)
      : 0;
  }, [order, play, progress]);

  const style = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - progress.value) * 10 }],
  }));

  return <Animated.View style={[grow ? styles.riseSlot : null, style]}>{children}</Animated.View>;
}

export function ChapterCompleteSheet({
  visible,
  title,
  versesRead,
  verseCount,
  complete,
  minutes,
  chaptersRead,
  streak,
  nextLabel,
  mispronouncedCount,
  found,
  onDone,
  onNext,
  onReviewWords,
  onDismiss,
}: ChapterCompleteSheetProps) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const colors = palette[scheme];
  const metric = metricColors[scheme];
  const session = sessionColors[scheme];
  const insets = useSafeAreaInsets();

  const ratio = verseCount > 0 ? Math.min(1, versesRead / verseCount) : 0;

  const backdrop = useSharedValue(0);
  const enter = useSharedValue(0);
  const fill = useSharedValue(0);

  useEffect(() => {
    if (!visible) {
      backdrop.value = withTiming(0, timing.transition);
      enter.value = withTiming(0, timing.transition);
      fill.value = 0;
      return;
    }

    // THE BEAT. Nothing happens for a quarter of a second, on purpose.
    const timer = setTimeout(() => {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      backdrop.value = withTiming(1, timing.transition);
      enter.value = withTiming(1, timing.transition);
      // Starts once the sheet has landed, so the fill is something you watch
      // rather than something that happened while the sheet was still moving.
      fill.value = withDelay(TRANSITION_MS, withTiming(ratio, timing.ceremony), REDUCE);
    }, BEAT_MS);

    return () => clearTimeout(timer);
  }, [backdrop, enter, fill, ratio, visible]);

  const backdropStyle = useAnimatedStyle(() => ({ opacity: backdrop.value * 0.55 }));

  // Transform-only: the sheet holds glass counter cards, and animated opacity on
  // an ancestor would render them empty. The fade comes from the backdrop.
  const sheetStyle = useAnimatedStyle(() => ({
    opacity: enter.value > 0 ? 1 : 0,
    transform: [
      { translateY: (1 - enter.value) * 12 },
      { scale: ENTER_SCALE + enter.value * (1 - ENTER_SCALE) },
    ],
  }));

  const stateWord = complete ? 'COMPLETE' : `${Math.round(ratio * 100)}% READ`;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents={visible ? 'auto' : 'none'}>
      {/* A plain view, never glass — this is the one thing here allowed to
          animate its opacity, and it is what the sheet borrows its fade from. */}
      <Pressable style={StyleSheet.absoluteFill} onPress={onDismiss} accessibilityLabel="Dismiss">
        <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, backdropStyle]} />
      </Pressable>

      <Animated.View
        style={[
          styles.sheet,
          { backgroundColor: colors.card, paddingBottom: insets.bottom + 16 },
          sheetStyle,
        ]}>
        <Text style={[styles.title, { color: colors.foreground }]}>{title}</Text>

        <TickGauge
          tickCount={18}
          startAngle={135}
          sweep={270}
          outerRadius={GAUGE_RADIUS}
          tickLength={GAUGE_TICK_LENGTH}
          tickWidth={6}
          progress={fill}
          fill={colors.foreground}
          track={scheme === 'dark' ? 'rgba(255,255,255,0.22)' : 'rgba(17,17,20,0.22)'}
          style={styles.gauge}>
          <AnimatedRoundedNumber
            text={String(versesRead)}
            value={versesRead}
            color={colors.foreground}
            fontSize={34}
            fontFamily={fonts.heavy}
            weight="heavy"
            duration={0.6}
          />
          <Text style={[styles.gaugeUnit, { color: metric.unit }]}>of {verseCount} verses</Text>
          <Text style={[styles.stateWord, { color: metric.label }]}>{stateWord}</Text>
        </TickGauge>

        {/* Solid, not glass. A `GlassView` over an opaque sheet has nothing to
            refract and reads as an unstyled blank — glass needs something behind
            it. Overriding the background keeps the component verbatim while
            giving it a surface that shows up here. Labels are single words
            because three cards across 362pt leaves ~80pt of label width, and
            "Time aloud" truncated to "Time alo…". */}
        <View style={styles.counters}>
          <Rise order={0} play={visible}>
            <CounterCard
              icon={Clock}
              label="Aloud"
              value={Math.max(1, Math.round(minutes))}
              unit="min"
              style={[styles.counterCard, { backgroundColor: metric.iconTile }]}
            />
          </Rise>
          <Rise order={1} play={visible}>
            <CounterCard
              icon={BookOpen}
              label="Chapters"
              value={chaptersRead}
              unit="read"
              style={[styles.counterCard, { backgroundColor: metric.iconTile }]}
            />
          </Rise>
          <Rise order={2} play={visible}>
            <CounterCard
              icon={Flame}
              label="Streak"
              value={streak}
              unit={streak === 1 ? 'day' : 'days'}
              style={[styles.counterCard, { backgroundColor: metric.iconTile }]}
            />
          </Rise>
        </View>

        {/* The haul. Staggered on the same 80ms beat as everything else that
            enters in this app, and capped: five chips is a row, not a list. */}
        {found.length > 0 ? (
          <View style={styles.haul}>
            {found.slice(0, 5).map((entry, index) => (
              <Rise key={entry.norm} order={3 + index} play={visible} grow={false}>
                <LexiconChip entry={entry} />
              </Rise>
            ))}
          </View>
        ) : null}

        {/* One line, no judgement, and absent for the nine chapters in ten that
            do not need it. This is how the engine's real value survives without
            becoming the point. */}
        {mispronouncedCount >= 3 ? (
          <PressableScale
            onPress={onReviewWords}
            accessibilityRole="button"
            hitSlop={8}
            style={styles.reviewRow}>
            <Text style={[styles.reviewLabel, { color: metric.label }]}>
              {mispronouncedCount} words to revisit
            </Text>
            <ChevronRight size={17} color={metric.label} strokeWidth={2} />
          </PressableScale>
        ) : null}

        <View style={styles.footer}>
          <PressableScale
            onPress={onDone}
            accessibilityRole="button"
            style={[styles.pill, { backgroundColor: session.circleButton }]}>
            <Check size={20} color={colors.foreground} strokeWidth={2.2} />
            <Text style={[styles.pillLabel, { color: colors.foreground }]}>Done</Text>
          </PressableScale>
          {/* The forward action is the inked one. In an app whose thesis is
              "read the whole Bible", the next chapter is the reward. */}
          <PressableScale
            onPress={onNext}
            accessibilityRole="button"
            style={[styles.pill, { backgroundColor: session.pillDark }]}>
            <Text style={[styles.pillLabel, { color: session.pillDarkText }]} numberOfLines={1}>
              {nextLabel ?? 'Finish'}
            </Text>
            <ArrowRight size={20} color={session.pillDarkText} strokeWidth={2.2} />
          </PressableScale>
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { backgroundColor: '#000000' },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 20,
    paddingTop: 18,
    borderTopLeftRadius: SHEET_RADIUS,
    borderTopRightRadius: SHEET_RADIUS,
    borderCurve: 'continuous',
    alignItems: 'center',
  },
  title: { fontSize: 22, fontFamily: fonts.bold, letterSpacing: -0.3 },
  gauge: { marginTop: 4 },
  gaugeUnit: { fontSize: 12, fontFamily: fonts.semibold, marginTop: -1 },
  stateWord: { fontSize: 10, fontFamily: fonts.bold, letterSpacing: 1, marginTop: 5 },
  counters: { flexDirection: 'row', gap: 10, alignSelf: 'stretch', marginTop: 12 },
  haul: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center', marginTop: 12 },
  /** Tighter than the analytics-screen default so three of them plus a gauge and
   * a footer stay inside a sheet rather than becoming a screen. */
  counterCard: { padding: 12, gap: 6, borderRadius: 22 },
  riseSlot: { flex: 1 },
  reviewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'center',
    marginTop: 12,
  },
  reviewLabel: { fontSize: 15, fontFamily: fonts.semibold },
  footer: { flexDirection: 'row', gap: 12, alignSelf: 'stretch', marginTop: 14 },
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
