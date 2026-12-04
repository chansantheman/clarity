import { router } from 'expo-router';
import { BookOpen } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { StyleSheet, Text, useColorScheme, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { usePaneLayout } from '@/hooks/use-pane-layout';

import { BadgesCard } from '@/components/badges/badges-card';
import { BookChaptersPanel, chapterTileWidth } from '@/components/bible/book-chapters-panel';
import { BookRow } from '@/components/bible/book-row';
import { ContinueCard } from '@/components/bible/continue-card';
import { SectionHeader } from '@/components/practice/section-header';
import { SegmentedControl } from '@/components/segmented-control';
import { useMinimizeOnScroll } from '@/components/glass-tabs';
import { HeaderActions } from '@/components/header-actions';
import { IntroReveal } from '@/components/splash';
import { BIBLE_DIVISIONS } from '@/constants/bible-art';
import { palette } from '@/constants/colors';
import { fonts } from '@/constants/fonts';
import { BOOKS, type BookMeta } from '@/lib/bible/canon';
import { formatReadCount } from '@/lib/bible-format';
import { formatRef, parseChapterPassageId, type BibleRef } from '@/lib/bible/ref';
import { useTranslation } from '@/hooks/use-app-settings';
import { useBadgeSummary } from '@/hooks/use-badges';
import { useBibleProgress } from '@/hooks/use-bible-progress';
import { useMarkInteractive } from '@/hooks/use-mark-interactive';
import { useSessionRecords, useDerivedStats } from '@/hooks/use-session-history';

function openChapter(ref: BibleRef, from?: number) {
  // The destination route owns the database fetch and its unavailable-client
  // state. Navigation must remain safe even when this client lacks ExpoSQLite.
  const query = from != null ? `?from=${from}` : '';
  router.push(`/session/chapter/${formatRef(ref)}${query}` as never);
}

export default function BibleScreen() {
  useMarkInteractive();
  const { insets, paddingLeft, paddingRight, paddingBottom, isWide, singleColumnStyle, firstPaneWidth, secondPaneWidth } = usePaneLayout();
  const onScroll = useMinimizeOnScroll();
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const colors = palette[scheme];
  const [testament, setTestament] = useState(0);
  // The active translation is a setting, so switching it in Settings re-derives
  // this whole screen — the coverage rings, the resume card, and the book rows
  // all read the same code rather than one of them staying on the old canon.
  const code = useTranslation();
  const { getChapter, getBook } = useBibleProgress(code);
  const records = useSessionRecords();
  const stats = useDerivedStats();
  const badges = useBadgeSummary();

  const resume = useMemo(() => {
    const latest = [...records]
      .reverse()
      .map((record) => (record.mode === 'scripture' && record.passageId ? parseChapterPassageId(record.passageId) : null))
      .find((ref): ref is BibleRef => ref != null && ref.code === code);
    const ref = latest ?? { code, book: 1, chapter: 1 };
    const progress = getChapter(ref);
    const book = BOOKS[ref.book - 1];
    const nextVerse = progress.furthestVerse > 0 && progress.furthestVerse < progress.verseCount
      ? progress.furthestVerse + 1
      : undefined;
    return {
      ref,
      title: `${book.name} ${ref.chapter}`,
      caption: progress.furthestVerse > 0
        ? `verse ${Math.min(progress.furthestVerse, progress.verseCount)} of ${progress.verseCount} · ${formatReadCount(progress.versesRead, 'verse')} spoken`
        : 'The beginning · ready when you are',
      progress: progress.percent,
      nextVerse,
    };
  }, [code, getChapter, records]);

  const [selectedBookId, setSelectedBookId] = useState<number | null>(null);
  const selectedBook = useMemo(
    () => BOOKS.find((b) => b.id === (selectedBookId ?? resume.ref.book)) ?? BOOKS[0],
    [selectedBookId, resume.ref.book],
  );

  const books = testament === 0 ? BOOKS.filter((book) => book.testament === 'old') : BOOKS.filter((book) => book.testament === 'new');
  const divisions = BIBLE_DIVISIONS.filter((division) => books.some((book) => book.id >= division.start && book.id <= division.end));

  const onBook = (book: BookMeta) => {
    if (isWide) setSelectedBookId(book.id);
    else router.push(`/bible/${book.id}` as never);
  };

  if (isWide) {
    const rightColWidth = Math.max(240, secondPaneWidth - 20 - 12);
    const tileWidth = chapterTileWidth(rightColWidth, 2);
    return (
      <View style={styles.splitRow}>
        <View style={{ width: insets.left + firstPaneWidth }}>
          <Animated.ScrollView
            onScroll={onScroll}
            scrollEventThrottle={16}
            style={{ flex: 1 }}
            contentContainerStyle={{
              paddingTop: insets.top + 24,
              paddingLeft,
              paddingRight: 12,
              paddingBottom,
            }}>
          <View style={styles.header}>
            <IntroReveal order={0}><Text style={[styles.screenTitle, { color: colors.foreground }]}>Bible</Text></IntroReveal>
          </View>

          <IntroReveal order={1} fade={false} style={styles.card}>
            <ContinueCard
              ref={resume.ref}
              title={resume.title}
              caption={resume.caption}
              progress={resume.progress}
              onPress={(ref) => openChapter(ref, resume.nextVerse)}
            />
          </IntroReveal>

          <IntroReveal order={2} fade={false} style={styles.card}>
            <BadgesCard
              earned={badges.earned}
              total={badges.total}
              recent={badges.recent}
              next={badges.next}
              onOpen={() => router.push('/badges' as never)}
            />
          </IntroReveal>

          <IntroReveal order={3}>
            <SectionHeader title="Books" subtitle="66 books · 1,189 chapters" />
          </IntroReveal>
          <IntroReveal order={4} fade={false} style={styles.segmented}>
            <SegmentedControl
              segments={['Old Testament', 'New Testament']}
              selectedIndex={testament}
              onChange={setTestament}
            />
          </IntroReveal>

          {divisions.map((division, index) => (
            <IntroReveal key={division.id} order={5 + index} fade={false}>
              <SectionHeader title={division.title} />
              {books.filter((book) => book.id >= division.start && book.id <= division.end).map((book) => (
                <BookRow
                  key={book.id}
                  book={book}
                  progress={getBook(book)}
                  selected={book.id === selectedBook.id}
                  onPress={onBook}
                />
              ))}
            </IntroReveal>
          ))}
          </Animated.ScrollView>
        </View>

        <View style={styles.rightPane}>
          <Animated.ScrollView
            onScroll={onScroll}
            scrollEventThrottle={16}
            style={{ flex: 1 }}
            contentContainerStyle={{
              paddingTop: insets.top + 24,
              paddingLeft: 12,
              paddingRight,
              paddingBottom,
            }}>
            <View style={styles.rightTopActions}>
              <IntroReveal order={0} fade={false}><HeaderActions streak={stats.streak} /></IntroReveal>
            </View>
            <BookChaptersPanel
              key={selectedBook.id}
              book={selectedBook}
              tileWidth={tileWidth}
              onOpenChapter={(ref) => openChapter(ref)}
            />
          </Animated.ScrollView>
        </View>
      </View>
    );
  }

  return (
    <Animated.ScrollView
      onScroll={onScroll}
      scrollEventThrottle={16}
      style={{ flex: 1 }}
      contentContainerStyle={{ paddingTop: insets.top + 24, paddingLeft, paddingRight, paddingBottom }}>
      <View style={singleColumnStyle}>
        <View style={styles.header}>
          <IntroReveal order={0}><Text style={[styles.screenTitle, { color: colors.foreground }]}>Bible</Text></IntroReveal>
          <IntroReveal order={0} fade={false}><HeaderActions streak={stats.streak} /></IntroReveal>
        </View>

        <IntroReveal order={1} fade={false} style={styles.card}>
          <ContinueCard
            ref={resume.ref}
            title={resume.title}
            caption={resume.caption}
            progress={resume.progress}
            onPress={(ref) => openChapter(ref, resume.nextVerse)}
          />
        </IntroReveal>

        {/* Under the resume card, above the canon: the badges you have and the one
            you are closest to. `fade={false}` because it contains a GlassView, and
            iOS glass renders empty beneath an animated opacity. */}
        <IntroReveal order={2} fade={false} style={styles.card}>
          <BadgesCard
            earned={badges.earned}
            total={badges.total}
            recent={badges.recent}
            next={badges.next}
            onOpen={() => router.push('/badges' as never)}
          />
        </IntroReveal>

        <IntroReveal order={3}>
          <SectionHeader title="Books" subtitle="66 books · 1,189 chapters" />
        </IntroReveal>
        <IntroReveal order={4} fade={false} style={styles.segmented}>
          <SegmentedControl
            segments={['Old Testament', 'New Testament']}
            selectedIndex={testament}
            onChange={setTestament}
          />
        </IntroReveal>

        {divisions.map((division, index) => (
          <IntroReveal key={division.id} order={5 + index} fade={false}>
            <SectionHeader title={division.title} />
            {books.filter((book) => book.id >= division.start && book.id <= division.end).map((book) => (
              <BookRow key={book.id} book={book} progress={getBook(book)} onPress={onBook} />
            ))}
          </IntroReveal>
        ))}
      </View>
    </Animated.ScrollView>
  );
}

const styles = StyleSheet.create({
  splitRow: { flex: 1, flexDirection: 'row' },
  rightPane: { flex: 1 },
  rightTopActions: { alignItems: 'flex-end', marginBottom: 12 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  screenTitle: { fontSize: 34, fontFamily: fonts.bold, letterSpacing: -0.5 },
  card: { marginTop: 20 },
  segmented: { marginTop: 18 },
});
