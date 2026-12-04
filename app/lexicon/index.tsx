import * as Haptics from 'expo-haptics';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { router } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import { memo, useCallback, useMemo, useState } from 'react';
import {
  FlatList,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from 'react-native';

import { usePaneLayout } from '@/hooks/use-pane-layout';

import { AnimatedDashedBorder } from '@/components/animated-dashed-border';
import { rarityColor } from '@/components/bible/lexicon-chip';
import { LexiconEntrySheet } from '@/components/bible/lexicon-entry-sheet';
import { PressableScale } from '@/components/pressable-scale';
import { SegmentedControl } from '@/components/segmented-control';
import { palette } from '@/constants/colors';
import { fonts } from '@/constants/fonts';
import { metricColors } from '@/constants/metrics';
import { useDiscoveries } from '@/hooks/use-lexicon';
import { useMarkInteractive } from '@/hooks/use-mark-interactive';
import {
  entriesInSuit,
  LEXICON_TOTALS,
  rarityOf,
  redact,
  SUIT_CAPTIONS,
  SUIT_LABELS,
  SUITS,
  type LexiconEntry,
} from '@/lib/lexicon';

const GRID_GAP = 10;
const SCREEN_PADDING = 20;

/** Percentage widths plus a gap overflow the row, so the tile size is computed
 * from the actual window instead of hoped for. */
function useTileSize(columns: number): number {
  const { safeWidth } = usePaneLayout(SCREEN_PADDING);
  return (safeWidth - SCREEN_PADDING * 2 - GRID_GAP * (columns - 1)) / columns;
}

/**
 * The collection.
 *
 * ## The redaction
 *
 * The design decision worth defending hardest. A padlock says *you don't have
 * this*; a silhouette says *there is something specific here and you can almost
 * see it* — and it teaches word length, which is the exact tell that makes you
 * notice the word when you finally read it aloud. Every other collection app
 * reaches for a lock glyph.
 *
 * ## Why this is a FlatList and not a wrapped View
 *
 * Names alone is 2,603 entries. Rendering them all at once — each undiscovered
 * one an SVG dashed border with its own infinite marching animation — measured
 * at **2.6 GB resident** on the simulator, which iOS would kill outright on a
 * real device. The grid is windowed, and the borders in it are static
 * (`animated={false}`); the marching version stays where it belongs, on the
 * single "Add your own" row in Practice.
 */
export default function LexiconScreen() {
  useMarkInteractive();
  const { insets, paddingLeft, paddingRight, isWide } = usePaneLayout(SCREEN_PADDING);
  const columns = isWide ? 6 : 3;
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const colors = palette[scheme];
  const metric = metricColors[scheme];
  const hasGlass = isLiquidGlassAvailable();

  const tile = useTileSize(columns);
  const [suitIndex, setSuitIndex] = useState(0);
  const [selected, setSelected] = useState<LexiconEntry | null>(null);
  const discoveries = useDiscoveries();
  const suit = SUITS[suitIndex];

  const entries = useMemo(() => entriesInSuit(suit), [suit]);
  const foundInSuit = useMemo(
    () => entries.reduce((count, entry) => count + (discoveries.has(entry.norm) ? 1 : 0), 0),
    [discoveries, entries],
  );

  const back = () => {
    Haptics.selectionAsync();
    router.back();
  };

  const open = useCallback((entry: LexiconEntry) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setSelected(entry);
  }, []);

  const circle = scheme === 'dark' ? '#2A2A2F' : '#EDEDF0';

  const renderItem = useCallback(
    ({ item }: { item: LexiconEntry }) => (
      <Tile
        entry={item}
        size={tile}
        found={discoveries.has(item.norm)}
        onPress={open}
      />
    ),
    [discoveries, open, tile],
  );

  // Fixed-size cells, so the list can jump to any row without measuring.
  const getItemLayout = useCallback(
    (_: unknown, index: number) => ({
      length: tile + GRID_GAP,
      offset: (tile + GRID_GAP) * Math.floor(index / columns),
      index,
    }),
    [columns, tile],
  );

  return (
    <>
      <FlatList
        key={columns}
        style={{ flex: 1, backgroundColor: colors.background }}
        data={entries}
        keyExtractor={(entry) => entry.norm}
        renderItem={renderItem}
        getItemLayout={getItemLayout}
        numColumns={columns}
        columnWrapperStyle={styles.row}
        contentContainerStyle={{
          paddingTop: insets.top + 16,
          paddingLeft,
          paddingRight,
          paddingBottom: 140,
        }}
        initialNumToRender={18}
        windowSize={7}
        removeClippedSubviews
        ListHeaderComponent={
          <View>
            <View style={styles.header}>
              <PressableScale onPress={back} hitSlop={8} active={!hasGlass}>
                {hasGlass ? (
                  <GlassView glassEffectStyle="regular" isInteractive style={styles.back}>
                    <ChevronLeft size={24} color={colors.foreground} />
                  </GlassView>
                ) : (
                  <View style={[styles.back, { backgroundColor: circle }]}>
                    <ChevronLeft size={24} color={colors.foreground} />
                  </View>
                )}
              </PressableScale>
              <View style={styles.headerCopy}>
                <Text style={[styles.title, { color: colors.foreground }]}>The Lexicon</Text>
                {/* The pitch, and it is a fact rather than a hook: this number
                    is counted at build time from the corpus, never written by
                    hand. */}
                <Text style={[styles.subtitle, { color: metric.label }]}>
                  {LEXICON_TOTALS.singular.toLocaleString()} of these words appear exactly once in
                  the whole Bible
                </Text>
              </View>
            </View>

            {/* Four segments do not fit at the default 15pt on a 375pt device —
                "Places" and "Relics" are the long ones — so the labels drop. */}
            <SegmentedControl
              segments={SUITS.map((id) => SUIT_LABELS[id])}
              selectedIndex={suitIndex}
              onChange={(index) => {
                Haptics.selectionAsync();
                setSuitIndex(index);
              }}
              labelSize={13}
              style={styles.control}
            />

            <Text style={[styles.suitMeta, { color: metric.label }]}>
              {SUIT_CAPTIONS[suit]} · {foundInSuit.toLocaleString()} of{' '}
              {entries.length.toLocaleString()} found
            </Text>
          </View>
        }
      />

      <LexiconEntrySheet entry={selected} onClose={() => setSelected(null)} />
    </>
  );
}

const Tile = memo(function Tile({
  entry,
  size,
  found,
  onPress,
}: {
  entry: LexiconEntry;
  size: number;
  found: boolean;
  onPress: (entry: LexiconEntry) => void;
}) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const colors = palette[scheme];
  const metric = metricColors[scheme];
  const hasGlass = isLiquidGlassAvailable();

  if (!found) {
    const dashed = scheme === 'dark' ? 'rgba(255,255,255,0.18)' : 'rgba(17,17,20,0.16)';
    return (
      <View style={{ width: size, height: size }}>
        <AnimatedDashedBorder
          style={styles.tile}
          borderRadius={20}
          strokeColor={dashed}
          strokeWidth={1.5}
          dashLength={5}
          gapLength={5}
          animated={false}>
          <View style={styles.tileInner}>
            <Text style={[styles.redacted, { color: metric.label }]} numberOfLines={1}>
              {redact(entry.word)}
            </Text>
          </View>
        </AnimatedDashedBorder>
      </View>
    );
  }

  const dot = rarityColor(rarityOf(entry.occurrences), scheme);
  const body = (
    <View style={styles.tileInner}>
      <Text style={[styles.word, { color: colors.foreground }]} numberOfLines={2}>
        {entry.word}
      </Text>
      <View style={[styles.dot, { backgroundColor: dot }]} />
    </View>
  );

  return (
    <PressableScale
      onPress={() => onPress(entry)}
      accessibilityRole="button"
      accessibilityLabel={entry.word}
      active={!hasGlass}
      style={{ width: size, height: size }}>
      {hasGlass ? (
        <GlassView
          glassEffectStyle="regular"
          isInteractive
          style={[styles.tile, { backgroundColor: metric.glassTint }]}>
          {body}
        </GlassView>
      ) : (
        <View style={[styles.tile, { backgroundColor: metric.solidFallback }]}>{body}</View>
      )}
    </PressableScale>
  );
});

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  back: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  headerCopy: { flex: 1 },
  title: { fontSize: 34, fontFamily: fonts.bold, letterSpacing: -0.5 },
  subtitle: { fontSize: 14, fontFamily: fonts.regular, marginTop: 4, lineHeight: 19 },
  control: { marginTop: 18 },
  suitMeta: { fontSize: 13, fontFamily: fonts.medium, marginTop: 14, marginLeft: 4, marginBottom: 10 },
  row: { gap: GRID_GAP, marginBottom: GRID_GAP },
  tile: { flex: 1, borderRadius: 20, borderCurve: 'continuous', overflow: 'hidden' },
  tileInner: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 8 },
  word: { fontSize: 15, fontFamily: fonts.semibold, textAlign: 'center' },
  redacted: { fontSize: 13, fontFamily: fonts.semibold, letterSpacing: 0.5 },
  dot: { position: 'absolute', top: 8, right: 8, width: 6, height: 6, borderRadius: 3 },
});
