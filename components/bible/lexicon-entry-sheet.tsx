import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { Play, X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, useColorScheme, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { rarityColor, SUIT_ICON } from '@/components/bible/lexicon-chip';
import { PressableScale } from '@/components/pressable-scale';
import { palette } from '@/constants/colors';
import { fonts } from '@/constants/fonts';
import { metricColors } from '@/constants/metrics';
import { ENTER_SCALE, timing } from '@/constants/motion';
import { sessionColors } from '@/constants/session-theme';
import { bookById } from '@/lib/bible/canon';
import { getChapter } from '@/lib/bible/queries';
import { formatRef, type BibleRef } from '@/lib/bible/ref';
import { rarityOf, SUIT_LABELS, type LexiconEntry } from '@/lib/lexicon';
import { normalizeToken } from '@/lib/passage-text';
import { useDiscoveries } from '@/hooks/use-lexicon';

const RARITY_LABEL: Record<string, string> = {
  singular: 'Singular',
  rare: 'Rare',
  uncommon: 'Uncommon',
  common: 'Common',
};

/**
 * One entry, opened from the collection.
 *
 * The last element is the important one: a `Read this chapter` pill. A
 * collection screen that only lets you admire what you have is a dead end; this
 * one hands you back to scripture, which is the only place the next entry can
 * come from.
 *
 * There are no glosses. Writing 4,224 definitions would mean inventing most of
 * them, and an invented definition in a Bible app is worse than none — so the
 * sheet shows the verse the word actually lives in, which is real data and says
 * more than a dictionary line would.
 */
export function LexiconEntrySheet({
  entry,
  onClose,
}: {
  entry: LexiconEntry | null;
  onClose: () => void;
}) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const colors = palette[scheme];
  const metric = metricColors[scheme];
  const session = sessionColors[scheme];
  const insets = useSafeAreaInsets();
  const discoveries = useDiscoveries();

  const [verse, setVerse] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  const enter = useSharedValue(0);
  useEffect(() => {
    enter.value = withTiming(entry ? 1 : 0, timing.transition);
  }, [enter, entry]);

  // Where the USER found it, falling back to where it first appears.
  const discovery = entry ? discoveries.get(entry.norm) : undefined;
  const at: BibleRef | null = entry
    ? {
        code: 'KJV',
        book: discovery?.b ?? entry.first.book,
        chapter: discovery?.c ?? entry.first.chapter,
      }
    : null;
  const atVerse = discovery?.s ?? entry?.first.verse ?? 1;

  useEffect(() => {
    let cancelled = false;
    setVerse(null);
    setLoadFailed(false);
    if (!entry || !at) return;

    void getChapter(at)
      .then((rows) => {
        if (cancelled) return;
        setVerse(rows.find((row) => row.verse === atVerse)?.text ?? null);
      })
      .catch(() => {
        // A build without the SQLite module still shows the entry; it just
        // cannot quote the verse. Never let a missing native module blank a
        // screen the user already opened.
        if (!cancelled) setLoadFailed(true);
      });

    return () => {
      cancelled = true;
    };
  }, [at?.book, at?.chapter, atVerse, entry?.norm]);

  const backdropStyle = useAnimatedStyle(() => ({ opacity: enter.value * 0.55 }));
  const sheetStyle = useAnimatedStyle(() => ({
    opacity: enter.value > 0 ? 1 : 0,
    transform: [
      { translateY: (1 - enter.value) * 12 },
      { scale: ENTER_SCALE + enter.value * (1 - ENTER_SCALE) },
    ],
  }));

  if (!entry || !at) return null;

  const rarity = rarityOf(entry.occurrences);
  const tint = rarityColor(rarity, scheme);
  const Icon = SUIT_ICON[entry.suit];
  const book = bookById(at.book);
  const where = `${book?.name ?? ''} ${at.chapter}:${atVerse}`;

  const read = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    onClose();
    router.push(`/session/chapter/${formatRef(at)}` as never);
  };

  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close">
        <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, backdropStyle]} />
      </Pressable>

      <Animated.View
        style={[
          styles.sheet,
          { backgroundColor: colors.card, paddingBottom: insets.bottom + 16 },
          sheetStyle,
        ]}>
        <PressableScale
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close"
          hitSlop={10}
          style={[styles.close, { backgroundColor: metric.iconTile }]}>
          <X size={18} color={metric.label} strokeWidth={2.2} />
        </PressableScale>

        <Text style={[styles.word, { color: colors.foreground }]}>{entry.word}</Text>

        <View style={styles.meta}>
          <View style={[styles.rarityChip, { backgroundColor: `${tint}22` }]}>
            <Icon size={13} color={tint} strokeWidth={2} />
            <Text style={[styles.rarityLabel, { color: tint }]}>{RARITY_LABEL[rarity]}</Text>
          </View>
          <Text style={[styles.suit, { color: metric.label }]}>{SUIT_LABELS[entry.suit]}</Text>
        </View>

        <Text style={[styles.where, { color: metric.label }]}>
          {discovery ? 'Found in' : 'First appears in'} {where}
        </Text>

        <View style={[styles.verseBox, { backgroundColor: metric.iconTile }]}>
          {verse != null ? (
            <Text style={[styles.verse, { color: colors.foreground }]}>
              {highlight(verse, entry.norm, session.accent)}
            </Text>
          ) : loadFailed ? (
            <Text style={[styles.verse, { color: metric.label }]}>
              The verse text is unavailable in this build.
            </Text>
          ) : (
            <ActivityIndicator color={metric.label} />
          )}
        </View>

        <Text style={[styles.occurrences, { color: metric.label }]}>
          Appears {entry.occurrences === 1 ? 'once' : `${entry.occurrences.toLocaleString()} times`} in
          the whole Bible
        </Text>

        <PressableScale
          onPress={read}
          accessibilityRole="button"
          style={[styles.readPill, { backgroundColor: session.pillDark }]}>
          <Play size={18} color={session.pillDarkText} fill={session.pillDarkText} />
          <Text style={[styles.readLabel, { color: session.pillDarkText }]}>
            Read {book?.name} {at.chapter}
          </Text>
        </PressableScale>
      </Animated.View>
    </View>
  );
}

/**
 * Inks every occurrence of the entry inside the verse. Splits on whitespace and
 * compares NORMALIZED tokens, so "Melchizedek," and "MELCHIZEDEK" both match the
 * same way discovery matched them — one normalizer, everywhere.
 */
function highlight(text: string, norm: string, accent: string) {
  return text.split(/(\s+)/).map((token, index) =>
    normalizeToken(token) === norm ? (
      <Text key={index} style={{ color: accent, fontFamily: fonts.semibold }}>
        {token}
      </Text>
    ) : (
      token
    ),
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
    paddingTop: 22,
    borderTopLeftRadius: 34,
    borderTopRightRadius: 34,
    borderCurve: 'continuous',
  },
  close: {
    position: 'absolute',
    top: 16,
    right: 16,
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  word: { fontSize: 34, fontFamily: fonts.bold, letterSpacing: -0.5, paddingRight: 44 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10 },
  rarityChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 50,
    borderCurve: 'continuous',
  },
  rarityLabel: { fontSize: 12, fontFamily: fonts.bold, letterSpacing: 0.4 },
  suit: { fontSize: 13, fontFamily: fonts.medium },
  where: { fontSize: 13, fontFamily: fonts.medium, marginTop: 14 },
  verseBox: {
    marginTop: 8,
    padding: 14,
    borderRadius: 20,
    borderCurve: 'continuous',
    minHeight: 72,
    justifyContent: 'center',
  },
  verse: { fontSize: 16, fontFamily: fonts.regular, lineHeight: 23 },
  occurrences: { fontSize: 13, fontFamily: fonts.medium, marginTop: 12 },
  readPill: {
    height: 56,
    borderRadius: 28,
    borderCurve: 'continuous',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    marginTop: 16,
  },
  readLabel: { fontSize: 17, fontFamily: fonts.semibold },
});
