import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { StyleSheet, Text, useColorScheme, View } from 'react-native';

import { DeltaLabel, TickBar } from '@/components/metrics';
import { fonts } from '@/constants/fonts';
import { metricColors, type MetricColors } from '@/constants/metrics';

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
};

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
}: ScriptureProgressCardProps) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const theme = metricColors[scheme];
  const chrome = THEME[scheme];
  const hasGlass = isLiquidGlassAvailable();

  const fraction = totalChapters === 0 ? 0 : chaptersComplete / totalChapters;
  const hours = minutes >= 60 ? Math.round(minutes / 60) : null;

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
        <Text style={[styles.metaLabel, { color: theme.label }]}>
          {`OT ${formatPercent(oldPercent)} · NT ${formatPercent(newPercent)}`}
        </Text>
        {weekDelta != null && weekDelta !== 0 && (
          <DeltaLabel delta={weekDelta} suffix="this week" />
        )}
      </View>
    </>
  );

  return (
    <View>
      {hasGlass ? (
        <GlassView glassEffectStyle="regular" style={[styles.hero, { backgroundColor: theme.glassTint }]}>
          {heroBody}
        </GlassView>
      ) : (
        <View style={[styles.hero, { backgroundColor: theme.solidFallback }]}>{heroBody}</View>
      )}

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
  metaLabel: { fontSize: 13, fontFamily: fonts.medium },
  momentum: { flexDirection: 'row', alignItems: 'center', marginTop: 16, paddingVertical: 2 },
  stat: { flex: 1, alignItems: 'center', gap: 3 },
  statTop: { flexDirection: 'row', alignItems: 'baseline', gap: 3 },
  statValue: { fontSize: 21, fontFamily: fonts.bold, letterSpacing: -0.3 },
  statUnit: { fontSize: 13, fontFamily: fonts.medium },
  statLabel: { fontSize: 12, fontFamily: fonts.medium },
  momentumDivider: { width: 1, height: 34 },
});
