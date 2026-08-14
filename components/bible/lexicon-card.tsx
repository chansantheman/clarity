import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import * as Haptics from 'expo-haptics';
import { Gem } from 'lucide-react-native';
import { StyleSheet, Text, useColorScheme, View } from 'react-native';

import { LexiconChip, SUIT_ICON } from '@/components/bible/lexicon-chip';
import { TickBar } from '@/components/metrics';
import { PressableScale } from '@/components/pressable-scale';
import { palette } from '@/constants/colors';
import { fonts } from '@/constants/fonts';
import { metricColors } from '@/constants/metrics';
import { SUIT_LABELS, SUITS, type LexiconEntry, type SuitId } from '@/lib/lexicon';

const THEME = {
  light: {
    glassTint: 'rgba(255,255,255,0.45)',
    solidFallback: 'rgba(255,255,255,0.96)',
    secondary: '#77777E',
    divider: 'rgba(17,17,20,0.06)',
    badgeBg: '#1C1C21',
    badgeText: '#FFFFFF',
  },
  dark: {
    glassTint: 'rgba(10,10,12,0.55)',
    solidFallback: 'rgba(26,26,30,0.96)',
    secondary: '#9E9EA6',
    divider: 'rgba(255,255,255,0.06)',
    badgeBg: '#F2F2F5',
    badgeText: '#111114',
  },
} as const;

export type LexiconCardProps = {
  found: number;
  total: number;
  bySuit: Record<SuitId, { found: number; total: number }>;
  /** The most recent finds. The card always has something new on it, which is
   * the entire reason it earns a prime slot on Home. */
  latest: readonly LexiconEntry[];
  onOpen: () => void;
};

/**
 * "The Lexicon" on Home.
 *
 * Every number here has a real, finite denominator taken from the generated
 * table — never a literal. A finite denominator is the structural opposite of
 * an engagement loop: 4,224 entries is a destination, not a treadmill
 * (`docs/plan/06-design-philosophy.md` §3).
 */
export function LexiconCard({ found, total, bySuit, latest, onOpen }: LexiconCardProps) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const theme = THEME[scheme];
  const metric = metricColors[scheme];
  const colors = palette[scheme];
  const hasGlass = isLiquidGlassAvailable();

  const open = () => {
    Haptics.selectionAsync();
    onOpen();
  };

  const body = (
    <>
      <View style={styles.header}>
        <Text style={[styles.summary, { color: theme.secondary }]}>
          {found.toLocaleString()} of {total.toLocaleString()} found
        </Text>
        <PressableScale
          onPress={open}
          accessibilityRole="button"
          accessibilityLabel="Open the Lexicon"
          hitSlop={8}
          style={[styles.openPill, { backgroundColor: theme.badgeBg }]}>
          <Gem size={13} color={theme.badgeText} />
          <Text style={[styles.openLabel, { color: theme.badgeText }]}>Open</Text>
        </PressableScale>
      </View>

      {SUITS.map((suit, index) => {
        const Icon = SUIT_ICON[suit];
        const counts = bySuit[suit];
        return (
          <View key={suit}>
            {index > 0 ? (
              <View style={[styles.divider, { backgroundColor: theme.divider }]} />
            ) : null}
            <View style={styles.row}>
              <View style={[styles.iconTile, { backgroundColor: metric.iconTile }]}>
                <Icon size={18} color={metric.ink} strokeWidth={1.9} />
              </View>
              <View style={styles.rowCopy}>
                <Text style={[styles.suitName, { color: colors.foreground }]}>
                  {SUIT_LABELS[suit]}
                </Text>
                <Text style={[styles.suitCount, { color: theme.secondary }]}>
                  {counts.found.toLocaleString()} / {counts.total.toLocaleString()}
                </Text>
              </View>
              <TickBar
                fill={counts.total === 0 ? 0 : counts.found / counts.total}
                tickCount={14}
                height={8}
                tickWidth={3}
                style={styles.meter}
              />
            </View>
          </View>
        );
      })}

      {latest.length > 0 ? (
        <View style={styles.latest}>
          {latest.map((entry) => (
            <LexiconChip key={entry.norm} entry={entry} />
          ))}
        </View>
      ) : null}
    </>
  );

  return hasGlass ? (
    <GlassView glassEffectStyle="regular" style={[styles.card, { backgroundColor: theme.glassTint }]}>
      {body}
    </GlassView>
  ) : (
    <View style={[styles.card, { backgroundColor: theme.solidFallback }]}>{body}</View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 30,
    borderCurve: 'continuous',
    overflow: 'hidden',
    paddingVertical: 6,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 18,
    paddingRight: 12,
    paddingTop: 12,
    paddingBottom: 10,
  },
  summary: { fontSize: 15, fontFamily: fonts.semibold },
  openPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 50,
    borderCurve: 'continuous',
  },
  openLabel: { fontSize: 14, fontFamily: fonts.semibold },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: 18 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingLeft: 18,
    paddingRight: 12,
    paddingVertical: 10,
  },
  iconTile: {
    width: 36,
    height: 36,
    borderRadius: 12,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowCopy: { flex: 1, gap: 2 },
  suitName: { fontSize: 16, fontFamily: fonts.semibold, letterSpacing: -0.2 },
  suitCount: { fontSize: 13, fontFamily: fonts.regular },
  meter: { width: 70 },
  latest: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 18,
    paddingTop: 4,
    paddingBottom: 12,
  },
});
