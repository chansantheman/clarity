import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import { useMemo } from 'react';
import { StyleSheet, Text, useColorScheme, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { BookChaptersPanel, chapterTileWidth } from '@/components/bible/book-chapters-panel';
import { PressableScale } from '@/components/pressable-scale';
import { palette } from '@/constants/colors';
import { fonts } from '@/constants/fonts';
import { BOOKS } from '@/lib/bible/canon';
import { CHAPTER_STATS } from '@/lib/bible/chapter-stats.generated';
import { formatChapterDuration } from '@/lib/bible-format';
import { formatRef, type BibleRef } from '@/lib/bible/ref';
import { useTranslation } from '@/hooks/use-app-settings';
import { useBibleProgress } from '@/hooks/use-bible-progress';
import { usePaneLayout } from '@/hooks/use-pane-layout';

export default function BibleBookScreen() {
  const { bookId: rawBookId } = useLocalSearchParams<{ bookId: string }>();
  const bookId = Number(rawBookId);
  const book = BOOKS.find((item) => item.id === bookId) ?? BOOKS[0];
  const { insets, safeWidth, paddingLeft, paddingRight, isWide } = usePaneLayout();
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const colors = palette[scheme];
  const code = useTranslation();
  const { getBook } = useBibleProgress(code);
  const bookProgress = getBook(book);
  const stats = CHAPTER_STATS[code]?.[book.id - 1] ?? [];

  // Mean chapter length, not the sum. Summing every chapter's words and calling
  // the result an "average" put "~294 min average" under Genesis — that is how
  // long the whole book takes, and no chapter in it is close.
  const averageDuration = useMemo(() => {
    if (stats.length === 0) return `${book.chapters} chapters`;
    const words = stats.reduce((sum, stat) => sum + stat[1], 0);
    return `${formatChapterDuration(words / stats.length)} average`;
  }, [book.chapters, stats]);

  const openChapter = (ref: BibleRef) => {
    // The destination route owns the database fetch and its unavailable-client
    // state. Do not prefetch here: a missing native module must never block the
    // press or surface as an unhandled development-runtime rejection.
    router.push(`/session/chapter/${formatRef(ref)}` as never);
  };

  const back = () => {
    Haptics.selectionAsync();
    router.back();
  };
  const hasGlass = isLiquidGlassAvailable();
  const circle = scheme === 'dark' ? '#2A2A2F' : '#EDEDF0';
  const tileWidth = isWide ? chapterTileWidth(safeWidth - 40, 4) : undefined;

  return (
    <Animated.ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ paddingTop: insets.top + 16, paddingLeft, paddingRight, paddingBottom: 140 }}>
      <BookChaptersPanel
        book={book}
        onOpenChapter={openChapter}
        tileWidth={tileWidth}
        header={
          <View style={styles.header}>
            <PressableScale onPress={back} hitSlop={8} active={!hasGlass}>
              {hasGlass ? (
                <GlassView glassEffectStyle="regular" isInteractive style={styles.back}><ChevronLeft size={24} color={colors.foreground} /></GlassView>
              ) : (
                <View style={[styles.back, { backgroundColor: circle }]}><ChevronLeft size={24} color={colors.foreground} /></View>
              )}
            </PressableScale>
            <View style={styles.headerCopy}>
              <Text style={[styles.title, { color: colors.foreground }]}>{book.name}</Text>
              <Text style={[styles.subtitle, { color: scheme === 'dark' ? '#9E9EA6' : '#77777E' }]}>
                {book.chapters} chapters · {bookProgress.complete} read · {averageDuration}
              </Text>
            </View>
          </View>
        }
      />
    </Animated.ScrollView>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  back: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  headerCopy: { flex: 1 },
  title: { fontSize: 34, fontFamily: fonts.bold, letterSpacing: -0.5 },
  subtitle: { fontSize: 15, fontFamily: fonts.regular, marginTop: 4 },
});
