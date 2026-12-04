import { useMemo, useState } from 'react';
import { StyleSheet, Text, useColorScheme, View } from 'react-native';

import { ChapterTile } from '@/components/bible/chapter-tile';
import { SegmentedControl } from '@/components/segmented-control';
import { IntroReveal } from '@/components/splash';
import { fonts } from '@/constants/fonts';
import { useBibleProgress } from '@/hooks/use-bible-progress';
import { useTranslation } from '@/hooks/use-app-settings';
import { formatChapterDuration } from '@/lib/bible-format';
import { CHAPTER_STATS } from '@/lib/bible/chapter-stats.generated';
import type { BookMeta } from '@/lib/bible/canon';
import type { BibleRef } from '@/lib/bible/ref';

export type BookChaptersPanelProps = {
  book: BookMeta;
  onOpenChapter: (ref: BibleRef) => void;
  /** Explicit tile width when computing even multi-column grids. */
  tileWidth?: number;
  /** Optional header element (e.g. back button + title, or pane title). */
  header?: React.ReactNode;
};

const CHAPTER_GRID_GAP = 12;

export function chapterTileWidth(containerWidth: number, columns: number): number {
  return Math.max(120, Math.floor((containerWidth - CHAPTER_GRID_GAP * (columns - 1)) / columns));
}

export function BookChaptersPanel({
  book,
  onOpenChapter,
  tileWidth,
  header,
}: BookChaptersPanelProps) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const [filter, setFilter] = useState(0);
  const code = useTranslation();
  const { getChapter, getBook } = useBibleProgress(code);
  const bookProgress = getBook(book);
  const stats = CHAPTER_STATS[code]?.[book.id - 1] ?? [];

  const chapters = useMemo(() => {
    return Array.from({ length: book.chapters }, (_, index) => {
      const chapter = index + 1;
      const ref = { code, book: book.id, chapter };
      const progress = getChapter(ref);
      return { chapter, ref, progress, stat: stats[index] };
    }).filter(({ progress }) => filter === 0 || (filter === 1 ? !progress.complete : progress.complete));
  }, [book, code, filter, getChapter, stats]);

  const averageDuration = useMemo(() => {
    if (stats.length === 0) return `${book.chapters} chapters`;
    const words = stats.reduce((sum, stat) => sum + stat[1], 0);
    return `${formatChapterDuration(words / stats.length)} average`;
  }, [book.chapters, stats]);

  return (
    <>
      {header ?? (
        <View style={styles.paneHeader}>
          <Text style={[styles.title, { color: scheme === 'dark' ? '#FFFFFF' : '#111114' }]}>
            {book.name}
          </Text>
          <Text style={[styles.subtitle, { color: scheme === 'dark' ? '#9E9EA6' : '#77777E' }]}>
            {book.chapters} chapters · {bookProgress.complete} read · {averageDuration}
          </Text>
        </View>
      )}

      <IntroReveal order={1} style={styles.control}>
        <SegmentedControl segments={['All', 'Unread', 'Read']} selectedIndex={filter} onChange={setFilter} />
      </IntroReveal>

      <IntroReveal order={2} fade={false} style={styles.grid}>
        {chapters.map(({ chapter, ref, progress, stat }) => (
          <ChapterTile
            key={chapter}
            ref={ref}
            title={`Chapter ${chapter}`}
            words={stat?.[1] ?? 0}
            progress={progress}
            width={tileWidth}
            onPress={onOpenChapter}
          />
        ))}
      </IntroReveal>
      {chapters.length === 0 ? (
        <Text style={[styles.empty, { color: scheme === 'dark' ? '#9E9EA6' : '#77777E' }]}>
          Nothing here yet.
        </Text>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  paneHeader: { marginBottom: 2 },
  title: { fontSize: 28, fontFamily: fonts.bold, letterSpacing: -0.4 },
  subtitle: { fontSize: 15, fontFamily: fonts.regular, marginTop: 4 },
  control: { marginTop: 18 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: CHAPTER_GRID_GAP, marginTop: 12 },
  empty: { fontSize: 15, fontFamily: fonts.regular, textAlign: 'center', marginTop: 28 },
});
