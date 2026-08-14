import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import * as Haptics from 'expo-haptics';
import { ChevronDown } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, Text, useColorScheme, View } from 'react-native';
import Animated, { useAnimatedStyle, useDerivedValue, withSpring, withTiming } from 'react-native-reanimated';

import { DeltaLabel, TickBar } from '@/components/metrics';
import { PressableScale } from '@/components/pressable-scale';
import { fonts } from '@/constants/fonts';
import { metricColors, type MetricColors } from '@/constants/metrics';
import { spring, timing } from '@/constants/motion';
import type { BookRollup } from '@/lib/bible/rollup';

/** Matches `ProgressCard`'s hero meter so the two cards under "Your progress"
 * read as a pair rather than two designs. */
const TICK_COUNT = 35;

const THEME = {
  light: { badgeBg: '#1C1C21', badgeText: '#FFFFFF', divider: '#E4E4E9' },
  dark: { badgeBg: '#F2F2F5', badgeText: '#111114', divider: 'rgba(255,255,255,0.12)' },
} as const;

export type ScriptureProgressCardProps = {
  chaptersComplete: number;
  /** 1,189 for the whole canon — a real, finite, knowable denominator. */
  totalChapters: number;
  versesRead: number;
  /** Total time spent reading scripture aloud, in minutes. */
  minutes: number;
  /** Chapters complete ÷ chapters, per testament. */
  oldPercent: number;
  newPercent: number;
  /** Chapters spoken this week vs last. Null when there's no prior week. */
  weekDelta?: number | null;
  /** Per-book rollups, for the breakdown that opens on tap. */
  books: readonly BookRollup[];
};

/**
 * Half of the breakdown: one testament as a block, not a list row.
 *
 * Two blocks side by side is a comparison; ten stacked rows is an inventory.
 * The question the card answers when you open it is "how far into each half am
 * I", and that is a comparison.
 */
function TestamentBlock({
  label,
  complete,
  total,
  theme,
}: {
  label: string;
  complete: number;
  total: number;
  theme: MetricColors;
}) {
  return (
    <View style={styles.testament}>
      <Text style={[styles.testamentLabel, { color: theme.label }]}>{label}</Text>
      <View style={styles.testamentValue}>
        <Text style={[styles.testamentCount, { color: theme.ink }]}>{complete}</Text>
        <Text style={[styles.testamentTotal, { color: theme.unit }]}>of {total}</Text>
      </View>
      <TickBar fill={total === 0 ? 0 : complete / total} tickCount={16} height={10} tickWidth={3} />
    </View>
  );
}

function Stat({ value, unit, label, theme }: { value: string; unit: string; label: string; theme: MetricColors }) {
  return (
    <View style={styles.stat}>
      <View style={styles.statTop}>
        <Text style={[styles.statValue, { color: theme.ink }]}>{value}</Text>
        <Text style={[styles.statUnit, { color: theme.unit }]}>{unit}</Text>
      </View>
      <Text style={[styles.statLabel, { color: theme.unit }]}>{label}</Text>
    </View>
  );
}

/** Small numbers deserve a decimal — "0%" after your first chapter reads as
 * "nothing happened", and something did. */
function formatPercent(fraction: number): string {
  const percent = Math.max(0, Math.min(1, fraction)) * 100;
  if (percent === 0) return '0%';
  return percent < 10 ? `${percent.toFixed(1)}%` : `${Math.round(percent)}%`;
}

/**
 * Whole-Bible progress: how much scripture you have spoken.
 *
 * It sits ABOVE the existing `ProgressCard`, which keeps the speaking score.
 * Two cards, two questions — *how much scripture* and *how well you speak* —
 * and deliberately no third number combining them.
 *
 * The denominator is the whole point. 1,189 is finite and it ends, which is the
 * structural opposite of an engagement loop
 * (`docs/plan/06-design-philosophy.md` §3). Whole-Bible rather than
 * current-book, because current-book progress collapses to 0% at the exact
 * moment of the biggest win.
 */
export function ScriptureProgressCard({
  chaptersComplete,
  totalChapters,
  versesRead,
  minutes,
  oldPercent,
  newPercent,
  weekDelta,
  books,
}: ScriptureProgressCardProps) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const theme = metricColors[scheme];
  const chrome = THEME[scheme];
  const hasGlass = isLiquidGlassAvailable();

  const fraction = totalChapters === 0 ? 0 : chaptersComplete / totalChapters;
  const hours = minutes >= 60 ? Math.round(minutes / 60) : null;

  const [expanded, setExpanded] = useState(false);
  /**
   * Null until the drawer has been laid out once.
   *
   * A drawer pinned to `height: 0` never lets its content lay out, so it
   * measures zero and stays shut forever — which is exactly what happened when
   * this moved inside the card. So the first pass runs with NO height
   * constraint (and zero opacity, so nothing flashes), the real height lands,
   * and every pass after that animates against it. Opacity is safe here because
   * the drawer is a CHILD of the glass, not an ancestor of it — the rule that
   * breaks glass is animated opacity above it.
   */
  const [contentHeight, setContentHeight] = useState<number | null>(null);
  const open = useDerivedValue(() => withSpring(expanded ? 1 : 0, spring.exact), [expanded]);

  // BOTH keys in both branches. `useAnimatedStyle` applies what it returns and
  // does not clear what it returned last time, so dropping `opacity` from the
  // measured branch leaves the measuring pass's `opacity: 0` stuck on forever.
  const drawerStyle = useAnimatedStyle(() =>
    contentHeight == null
      ? { opacity: 0, height: undefined }
      : { opacity: 1, height: open.value * contentHeight },
  );
  const chevronStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${open.value * 180}deg` }],
  }));

  const testaments = [
    { label: 'OLD TESTAMENT', books: books.filter((b) => b.book.testament === 'old') },
    { label: 'NEW TESTAMENT', books: books.filter((b) => b.book.testament === 'new') },
  ].map(({ label, books: list }) => ({
    label,
    complete: list.reduce((sum, b) => sum + b.chaptersComplete, 0),
    total: list.reduce((sum, b) => sum + b.book.chapters, 0),
  }));

  const toggle = () => {
    Haptics.selectionAsync();
    setExpanded((value) => !value);
  };

  const heroBody = (
    <>
      <Text style={[styles.eyebrow, { color: theme.label }]}>BIBLE PROGRESS</Text>
      <View style={styles.valueRow}>
        {/* Plain Text, not AnimatedRoundedNumber, for the same reason
            `ScoreValue` is: the iOS rolling-number component renders inside a
            SwiftUI `Host`, which does not expose a text baseline to React
            Native's layout — so `alignItems: 'baseline'` floated "/1,189
            chapters" above the digits instead of beside them. This card is
            designed to pair with `ProgressCard`, and pairing means laying the
            hero value out the same way. The count changes once per completed
            chapter, almost always while this card is off-screen, so the rolling
            transition was buying nothing here. */}
        <View style={styles.valueGroup}>
          <Text style={[styles.value, { color: theme.ink }]}>
            {chaptersComplete.toLocaleString()}
          </Text>
          <Text style={[styles.unit, { color: theme.unit }]}>
            /{totalChapters.toLocaleString()} chapters
          </Text>
        </View>
        <View style={[styles.badge, { backgroundColor: chrome.badgeBg }]}>
          <Text style={[styles.badgeLabel, { color: chrome.badgeText }]}>
            {formatPercent(fraction)}
          </Text>
        </View>
      </View>
      <TickBar fill={fraction} tickCount={TICK_COUNT} height={20} />
      <View style={styles.metaRow}>
        <View style={styles.metaLeft}>
          <Text style={[styles.metaLabel, { color: theme.label }]}>
            {`OT ${formatPercent(oldPercent)} · NT ${formatPercent(newPercent)}`}
          </Text>
          <Animated.View style={chevronStyle}>
            <ChevronDown size={15} color={theme.label} strokeWidth={2.2} />
          </Animated.View>
        </View>
        {weekDelta != null && weekDelta !== 0 && (
          <DeltaLabel delta={weekDelta} suffix="this week" />
        )}
      </View>

      {/* Inside the card, not beneath it. The breakdown is the same object as
          the number above it — putting it on the page background made it read
          as a separate list that happened to follow. */}
      <Animated.View style={[styles.drawer, drawerStyle]}>
        <View
          style={styles.breakdown}
          onLayout={(event) => {
            const { height } = event.nativeEvent.layout;
            if (height > 0) setContentHeight((current) => (current === height ? current : height));
          }}>
          <View style={[styles.breakdownDivider, { backgroundColor: chrome.divider }]} />
          <View style={styles.testaments}>
            <TestamentBlock {...testaments[0]} theme={theme} />
            <View style={[styles.testamentDivider, { backgroundColor: chrome.divider }]} />
            <TestamentBlock {...testaments[1]} theme={theme} />
          </View>
        </View>
      </Animated.View>
    </>
  );

  return (
    <View>
      <PressableScale
        onPress={toggle}
        active={!hasGlass}
        accessibilityRole="button"
        accessibilityLabel={expanded ? 'Hide the breakdown' : 'Show the breakdown by testament'}>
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
      </PressableScale>

      <View style={styles.momentum}>
        <Stat
          value={chaptersComplete.toLocaleString()}
          unit=""
          label={chaptersComplete === 1 ? 'chapter' : 'chapters'}
          theme={theme}
        />
        <View style={[styles.momentumDivider, { backgroundColor: chrome.divider }]} />
        <Stat value={versesRead.toLocaleString()} unit="" label="verses" theme={theme} />
        <View style={[styles.momentumDivider, { backgroundColor: chrome.divider }]} />
        <Stat
          value={String(hours ?? Math.round(minutes))}
          unit={hours != null ? 'h' : 'min'}
          label="spoken"
          theme={theme}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: {
    padding: 20,
    borderRadius: 30,
    borderCurve: 'continuous',
    overflow: 'hidden',
    gap: 14,
  },
  eyebrow: { fontSize: 12, fontFamily: fonts.bold, letterSpacing: 1 },
  valueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: -2,
  },
  valueGroup: { flexDirection: 'row', alignItems: 'baseline', gap: 6, flexShrink: 1 },
  value: { fontSize: 40, fontFamily: fonts.heavy, letterSpacing: -0.5 },
  unit: { fontSize: 18, fontFamily: fonts.semibold },
  badge: {
    paddingVertical: 5,
    paddingHorizontal: 12,
    borderRadius: 50,
    borderCurve: 'continuous',
  },
  badgeLabel: { fontSize: 12, fontFamily: fonts.bold, letterSpacing: 0.5 },
  metaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  metaLeft: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  metaLabel: { fontSize: 13, fontFamily: fonts.medium },
  /** Static, not animated: `overflow` is not an animatable property and putting
   * it in the animated style is how you get a console warning per frame. */
  drawer: { overflow: 'hidden' },
  /** Rendered even while closed so its height can be measured; the drawer
   * clips it to zero. Two blocks are nothing to keep mounted. */
  breakdown: { gap: 14 },
  breakdownDivider: { height: StyleSheet.hairlineWidth },
  testaments: { flexDirection: 'row', alignItems: 'flex-start' },
  testament: { flex: 1, gap: 7 },
  testamentLabel: { fontSize: 11, fontFamily: fonts.bold, letterSpacing: 0.8 },
  testamentValue: { flexDirection: 'row', alignItems: 'baseline', gap: 5 },
  testamentCount: { fontSize: 24, fontFamily: fonts.heavy, letterSpacing: -0.4 },
  testamentTotal: { fontSize: 13, fontFamily: fonts.semibold },
  testamentDivider: { width: StyleSheet.hairlineWidth, alignSelf: 'stretch', marginHorizontal: 16 },
  momentum: { flexDirection: 'row', alignItems: 'center', marginTop: 16, paddingVertical: 2 },
  stat: { flex: 1, alignItems: 'center', gap: 3 },
  statTop: { flexDirection: 'row', alignItems: 'baseline', gap: 3 },
  statValue: { fontSize: 21, fontFamily: fonts.bold, letterSpacing: -0.3 },
  statUnit: { fontSize: 13, fontFamily: fonts.medium },
  statLabel: { fontSize: 12, fontFamily: fonts.medium },
  momentumDivider: { width: 1, height: 34 },
});
