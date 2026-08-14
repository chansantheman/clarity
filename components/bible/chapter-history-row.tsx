import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import * as Haptics from 'expo-haptics';
import { Pressable, StyleSheet, Text, useColorScheme, View } from 'react-native';

import { ChapterState } from '@/components/bible/chapter-state';
import { PressableScale } from '@/components/pressable-scale';
import { divisionForBook } from '@/constants/bible-art';
import { fonts } from '@/constants/fonts';
import type { BibleRef } from '@/lib/bible/ref';

export type ChapterHistoryRowProps = {
  chapterRef: BibleRef;
  /** "Genesis 1". */
  title: string;
  /** "2 days ago · 4 min · 100%". */
  meta: string;
  percent: number;
  complete: boolean;
  onPress: (ref: BibleRef) => void;
};

/**
 * One line of the "Recently spoken" log. Same metrics as `BookRow` (56pt thumb
 * at radius 18, 26pt card, 12pt top margin) so the two lists stack without a
 * seam.
 *
 * It is a LOG, not a leaderboard: when, how long, how far — no score, no delta,
 * no comparison to yesterday.
 */
export function ChapterHistoryRow({
  chapterRef,
  title,
  meta,
  percent,
  complete,
  onPress,
}: ChapterHistoryRowProps) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const hasGlass = isLiquidGlassAvailable();
  const theme = scheme === 'dark'
    ? { glass: 'rgba(10,10,12,0.55)', fallback: 'rgba(26,26,30,0.96)', foreground: '#FFFFFF', secondary: '#9E9EA6' }
    : { glass: 'rgba(255,255,255,0.45)', fallback: 'rgba(244,244,246,0.96)', foreground: '#111114', secondary: '#77777E' };
  const artwork = divisionForBook(chapterRef.book).artwork;

  const body = (
    <>
      <View style={styles.thumb}>
        <View
          style={[
            StyleSheet.absoluteFill,
            { experimental_backgroundImage: `linear-gradient(to bottom, ${artwork.base[0]} 0%, ${artwork.base[1]} 100%)` },
          ]}
        />
        <View
          style={[
            StyleSheet.absoluteFill,
            { experimental_backgroundImage: `radial-gradient(ellipse 56px 56px at 100% 0%, ${artwork.blob[0]} 0%, ${artwork.blob[1]} 40%, transparent 100%)` },
          ]}
        />
      </View>
      <View style={styles.textCol}>
        <Text style={[styles.title, { color: theme.foreground }]} numberOfLines={1}>{title}</Text>
        <Text style={[styles.meta, { color: theme.secondary }]} numberOfLines={1}>{meta}</Text>
      </View>
      <ChapterState progress={percent} complete={complete} showLabel={false} />
    </>
  );

  return (
    <PressableScale
      active={!hasGlass}
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${meta}`}
      onPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        onPress(chapterRef);
      }}>
      {hasGlass ? (
        <GlassView glassEffectStyle="regular" isInteractive style={[styles.row, { backgroundColor: theme.glass }]}>
          {body}
        </GlassView>
      ) : (
        <View style={[styles.row, { backgroundColor: theme.fallback }]}>{body}</View>
      )}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 12,
    borderRadius: 26,
    borderCurve: 'continuous',
    marginTop: 12,
  },
  thumb: { width: 56, height: 56, borderRadius: 18, borderCurve: 'continuous', overflow: 'hidden' },
  textCol: { flex: 1, gap: 3 },
  title: { fontSize: 17, fontFamily: fonts.semibold, letterSpacing: -0.2 },
  meta: { fontSize: 13, fontFamily: fonts.regular },
});
