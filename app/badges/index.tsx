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

import { BadgeGhost, BadgeSeal } from '@/components/badges/badge-seal';
import { BadgeSheet } from '@/components/badges/badge-sheet';
import { PressableScale } from '@/components/pressable-scale';
import { SegmentedControl } from '@/components/segmented-control';
import { palette } from '@/constants/colors';
import { fonts } from '@/constants/fonts';
import { metricColors } from '@/constants/metrics';
import {
  BADGE_FAMILIES,
  FAMILY_CAPTIONS,
  FAMILY_LABELS,
  type BadgeState,
} from '@/lib/badges';
import { useBadgeStates } from '@/hooks/use-badges';
import { useMarkInteractive } from '@/hooks/use-mark-interactive';

const GRID_GAP = 12;
const SCREEN_PADDING = 20;
/** Two caption lines at 12/11pt plus their margins. Fixed so `getItemLayout` can
 * do its job — a grid that has to measure cannot jump to a row. */
const CAPTION_HEIGHT = 46;

function useTileSize(columns: number): number {
  const { safeWidth } = usePaneLayout(SCREEN_PADDING);
  return (safeWidth - SCREEN_PADDING * 2 - GRID_GAP * (columns - 1)) / columns;
}

/**
 * The badge collection.
 *
 * ## Every tile states its criterion
 *
 * Earned or not, each tile carries its name and, beneath it, either what it took
 * or how far along it is. There are no mystery badges and no "???" tiles:
 * *knowing what's next is motivation; hiding it is a nag*
 * (`docs/plan/03-product-ux.md` §5.6). Unearned tiles are a dashed outline with
 * the mark ghosted through it — the same silhouette language the Lexicon uses for
 * a word not yet spoken, rather than a padlock.
 *
 * ## Why a FlatList, and why the tiles are not interactive
 *
 * Territory alone is 66 tiles, each an earned seal built from six gradient
 * layers. The list is windowed, and no grid tile registers a device-motion
 * listener or a gesture — that belongs to the hero instances in the sheet and the
 * ceremony. Sixty motion subscriptions to draw sixty static badges is how the
 * Lexicon grid once reached 2.6 GB resident.
 */
export default function BadgesScreen() {
  useMarkInteractive();
  const { insets, paddingLeft, paddingRight, isWide } = usePaneLayout(SCREEN_PADDING);
  const columns = isWide ? 4 : 3;
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const colors = palette[scheme];
  const metric = metricColors[scheme];
  const hasGlass = isLiquidGlassAvailable();

  const tile = useTileSize(columns);
  const [familyIndex, setFamilyIndex] = useState(0);
  const [selected, setSelected] = useState<BadgeState | null>(null);

  const states = useBadgeStates();
  const family = BADGE_FAMILIES[familyIndex];

  const inFamily = useMemo(
    () => states.filter((state) => state.badge.family === family),
    [family, states],
  );
  const earnedInFamily = useMemo(
    () => inFamily.reduce((count, state) => count + (state.earned ? 1 : 0), 0),
    [inFamily],
  );
  const earnedOverall = useMemo(
    () => states.reduce((count, state) => count + (state.earned ? 1 : 0), 0),
    [states],
  );

  const back = () => {
    Haptics.selectionAsync();
    router.back();
  };

  const open = useCallback((state: BadgeState) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setSelected(state);
  }, []);

  const circle = scheme === 'dark' ? '#2A2A2F' : '#EDEDF0';

  const renderItem = useCallback(
    ({ item }: { item: BadgeState }) => <Tile state={item} size={tile} onPress={open} />,
    [open, tile],
  );

  const getItemLayout = useCallback(
    (_: unknown, index: number) => ({
      length: tile + CAPTION_HEIGHT + GRID_GAP,
      offset: (tile + CAPTION_HEIGHT + GRID_GAP) * Math.floor(index / columns),
      index,
    }),
    [columns, tile],
  );

  return (
    <>
      <FlatList
        key={columns}
        style={{ flex: 1, backgroundColor: colors.background }}
        data={inFamily}
        keyExtractor={(state) => state.badge.id}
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
        initialNumToRender={12}
        windowSize={5}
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
                <Text style={[styles.title, { color: colors.foreground }]}>Badges</Text>
                {/* Counted from the catalog, never written down. A finite
                    denominator is the structural opposite of a treadmill. */}
                <Text style={[styles.subtitle, { color: metric.label }]}>
                  {earnedOverall} of {states.length} earned · every one of them for scripture
                  spoken aloud
                </Text>
              </View>
            </View>

            <SegmentedControl
              segments={BADGE_FAMILIES.map((id) => FAMILY_LABELS[id])}
              selectedIndex={familyIndex}
              onChange={(index) => {
                Haptics.selectionAsync();
                setFamilyIndex(index);
              }}
              labelSize={13}
              style={styles.control}
            />

            <Text style={[styles.familyMeta, { color: metric.label }]}>
              {FAMILY_CAPTIONS[family]} · {earnedInFamily} of {inFamily.length} earned
            </Text>
          </View>
        }
      />

      <BadgeSheet state={selected} onClose={() => setSelected(null)} />
    </>
  );
}

const Tile = memo(function Tile({
  state,
  size,
  onPress,
}: {
  state: BadgeState;
  size: number;
  onPress: (state: BadgeState) => void;
}) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const colors = palette[scheme];
  const metric = metricColors[scheme];
  const { badge, earned, current, target } = state;

  /**
   * The second line. An earned badge says what it took; an unearned one says how
   * far in it is against the real denominator, or the criterion itself when there
   * is nothing to count. Never blank, and never a lock.
   */
  const caption = earned
    ? badge.criterion
    : target > 1
      ? `${current.toLocaleString()} of ${target.toLocaleString()}`
      : badge.criterion;

  return (
    <PressableScale
      onPress={() => onPress(state)}
      accessibilityRole="button"
      accessibilityLabel={`${badge.name}. ${earned ? 'Earned' : 'Not yet earned'}. ${badge.criterion}`}
      style={{ width: size }}>
      {earned ? (
        <BadgeSeal badge={badge} size={size} />
      ) : (
        <BadgeGhost badge={badge} size={size} />
      )}
      <Text
        style={[styles.name, { color: earned ? colors.foreground : metric.label }]}
        numberOfLines={1}>
        {badge.name}
      </Text>
      <Text style={[styles.caption, { color: metric.caption }]} numberOfLines={2}>
        {caption}
      </Text>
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
  familyMeta: {
    fontSize: 13,
    fontFamily: fonts.medium,
    marginTop: 14,
    marginLeft: 4,
    marginBottom: 10,
  },
  row: { gap: GRID_GAP, marginBottom: GRID_GAP },
  name: { fontSize: 12, fontFamily: fonts.semibold, marginTop: 8, letterSpacing: -0.1 },
  caption: { fontSize: 11, fontFamily: fonts.regular, marginTop: 2, lineHeight: 14 },
});
