import { ActivityIndicator, StyleSheet, Text, useColorScheme, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { BibleControls } from '@/components/session/bible-controls';
import { ChapterCompleteSheet } from '@/components/session/chapter-complete-sheet';
import { DiscoveryChip } from '@/components/session/discovery-chip';
import { LEXICON_HOT, LEXICON_INK } from '@/components/bible/lexicon-chip';
import type { WordAccent } from '@/components/session/teleprompter';
import { ReadingSession, type WriteResult } from '@/components/session/reading-session';
import { VerseReference } from '@/components/session/verse-reference';
import { palette } from '@/constants/colors';
import { fonts } from '@/constants/fonts';
import { BOOKS, bookById } from '@/lib/bible/canon';
import { buildChapterPassage, verseBankThreshold, verseIndexAt, type ChapterPassage } from '@/lib/bible/chapter-passage';
import { isChapterComplete, isVerseRead, versesRead } from '@/lib/bible/progress-schema';
import { formatChapterRef, formatRef, type BibleRef, parseRef } from '@/lib/bible/ref';
import { rarityOf } from '@/lib/lexicon';
import { getChapter as fetchChapter, type VerseRow } from '@/lib/bible/queries';
import { bibleProgressStore } from '@/services/bible-progress';
import { BibleDatabaseUnavailableError } from '@/services/bible-db';
import { useAppSettings } from '@/hooks/use-app-settings';
import { useChapterDiscovery } from '@/hooks/use-chapter-discovery';
import { useBibleRollup } from '@/hooks/use-bible-progress';
import { useDerivedStats } from '@/hooks/use-session-history';
import { useMarkInteractive } from '@/hooks/use-mark-interactive';
import type { SessionEndedReason } from '@/types/history';
import type { SessionResult } from '@/types/session';

function nextChapter(ref: BibleRef): BibleRef | null {
  const book = bookById(ref.book);
  if (!book) return null;
  if (ref.chapter < book.chapters) return { ...ref, chapter: ref.chapter + 1 };
  const nextBook = BOOKS.find((candidate) => candidate.id === ref.book + 1);
  return nextBook ? { code: ref.code, book: nextBook.id, chapter: 1 } : null;
}

export default function BibleChapterScreen() {
  const { ref: rawRef, from: rawFrom } = useLocalSearchParams<{ ref: string; from?: string }>();
  const ref = useMemo(() => parseRef(rawRef), [rawRef]);
  const parsedFrom = rawFrom == null ? NaN : Number(rawFrom);
  const fromVerse = Number.isFinite(parsedFrom) ? Math.max(1, parsedFrom) : undefined;
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const colors = palette[scheme];
  const { autoContinue, markLexiconWords } = useAppSettings();
  const [rows, setRows] = useState<VerseRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [completed, setCompleted] = useState(false);
  /** Set when the ceremony is dismissed without choosing a direction; the
   * control pill underneath then takes the forward action back, countdown and
   * all, so backdrop-dismiss lands somewhere sensible rather than nowhere. */
  const [sheetDismissed, setSheetDismissed] = useState(false);
  /** What the chapter actually amounted to, snapshotted at the moment it
   * finished. Held in state rather than re-derived on render so the sheet can
   * not change its numbers underneath the user mid-ceremony. */
  const [summary, setSummary] = useState<{ versesRead: number; verseCount: number; minutes: number; mispronounced: number } | null>(null);
  useMarkInteractive(Boolean(ref && rows));

  // Both re-derive after the session record and the verse bitmap are written, so
  // the counters show the totals INCLUDING the chapter just finished.
  const rollup = useBibleRollup(ref?.code ?? 'KJV');
  const stats = useDerivedStats();

  useEffect(() => {
    let cancelled = false;
    if (!ref) return;
    setRows(null);
    setError(null);
    void fetchChapter(ref)
      .then((value) => {
        if (!cancelled) setRows(value);
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        setError(
          cause instanceof BibleDatabaseUnavailableError
            ? cause.message
            : 'This chapter could not be opened.',
        );
      });
    return () => { cancelled = true; };
  }, [rawRef]);

  const chapter = useMemo<ChapterPassage | null>(() => {
    if (!ref || !rows) return null;
    const source = fromVerse == null ? rows : rows.filter((row) => row.verse >= fromVerse);
    return buildChapterPassage(ref, source, { fromVerse });
  }, [fromVerse, ref, rows]);

  // Lexicon discovery rides the SAME frontier callback that banks verses, so a
  // word can only be found by the recognizer actually reaching it.
  const discovery = useChapterDiscovery(ref, chapter);

  /**
   * Which words the text itself marks.
   *
   * Only Rare and Singular. Common and Uncommon entries are real finds but not
   * special enough to interrupt a page — and in a genealogy like Genesis 10,
   * colouring every entry would leave almost nothing uncoloured, which is no
   * emphasis at all.
   *
   * All of them take the SAME gold. Which tier a word is belongs on the chip
   * and in the collection; mid-verse, the only thing worth saying is that it is
   * worth something.
   */
  const wordAccents = useMemo(() => {
    const map = new Map<number, WordAccent>();
    // Off by default. An empty map puts the teleprompter back on its original
    // single-joined-string path, so the reading page is byte-for-byte what it
    // was before any of this existed. Discovery, chips and the collection are
    // untouched either way — this only governs ink on scripture.
    if (!markLexiconWords) return map;
    for (const [index, entry] of discovery.hits) {
      const rarity = rarityOf(entry.occurrences);
      if (rarity === 'rare' || rarity === 'singular') {
        map.set(index, { color: LEXICON_INK[scheme], hot: LEXICON_HOT });
      }
    }
    return map;
  }, [discovery.hits, markLexiconWords, scheme]);

  const next = ref ? nextChapter(ref) : null;
  const nextLabel = next ? `${bookById(next.book)?.abbr ?? bookById(next.book)?.name ?? ''} ${next.chapter}` : 'Results';
  const bankedVerseIndex = useRef(-1);
  const verseCursor = useRef(0);
  const finalVerseEntered = useRef(false);

  useEffect(() => {
    bankedVerseIndex.current = -1;
    verseCursor.current = 0;
    finalVerseEntered.current = false;
  }, [rawRef, fromVerse]);

  const bankAtIndex = useCallback((wordIndex: number) => {
    discovery.onFrontier(wordIndex);
    if (!chapter || !ref || chapter.verses.length === 0) return;

    const verses = chapter.verses;
    const clampedIndex = Math.max(0, Math.min(wordIndex, verses[verses.length - 1].wordEnd));
    let cursor = Math.max(0, verseCursor.current);
    while (cursor < verses.length) {
      const verse = verses[cursor];
      const threshold = verseBankThreshold(verse);
      if (clampedIndex < threshold) break;
      if (cursor > bankedVerseIndex.current) {
        const existing = bibleProgressStore.get(ref);
        const alreadyRead = existing != null && isVerseRead(existing, verse.verse);
        const committed = bibleProgressStore.markVerseRead(ref, verse.verse);
        if (!committed && !alreadyRead) break;
        bankedVerseIndex.current = cursor;
      }
      cursor += 1;
    }
    verseCursor.current = cursor;

    const currentIndex = verseIndexAt(chapter, clampedIndex);
    const currentVerse = currentIndex >= 0 ? verses[currentIndex] : verses[verses.length - 1];
    if (currentIndex >= verses.length - 1 || clampedIndex >= verses[verses.length - 1].wordStart) {
      finalVerseEntered.current = true;
    }
    if (currentVerse) bibleProgressStore.markFurthest(ref, currentVerse.verse);
  }, [chapter, discovery, ref]);

  const onFinished = useCallback((result: SessionResult, endedReason: SessionEndedReason, written: WriteResult) => {
    if (!ref || !chapter) return;
    // The recognizer's spoken-word count is an effort measure, not a display-word
    // frontier. The last frontier callback is the source of truth for coverage.
    const finalVerse = chapter.verses[chapter.verses.length - 1];
    const progress = bibleProgressStore.get(ref);
    const complete = Boolean(
      finalVerse
      && finalVerseEntered.current
      && progress
      && isChapterComplete(progress, rows?.length ?? chapter.verses.length),
    );
    // The frontier never moves past the last word, so the chapter's final word
    // would otherwise be permanently undiscoverable.
    discovery.onChapterEnd(chapter.verses[chapter.verses.length - 1].wordEnd - 1);

    if (endedReason === 'completed' && complete) {
      setCompleted(true);
      setSheetDismissed(false);
      setSummary({
        versesRead: progress ? versesRead(progress) : 0,
        verseCount: rows?.length ?? chapter.verses.length,
        minutes: result.durationMs / 60_000,
        mispronounced: result.words.filter((word) => word.status === 'mispronounced').length,
      });
    } else {
      router.push('/session/results');
    }
    void written;
  }, [chapter, discovery, ref, rows]);

  const onDone = useCallback(() => {
    // Home, not the book browser: "Recently spoken" now leads with the chapter
    // that was just read, so the loop closes where it started.
    try {
      router.dismissTo('/');
    } catch {
      router.dismissAll();
    }
  }, []);

  const onContinue = useCallback(() => {
    if (next) {
      router.replace(`/session/chapter/${formatRef(next)}` as never);
    } else {
      router.push('/session/results');
    }
  }, [next]);

  if (!ref) return <View style={[styles.center, { backgroundColor: colors.background }]}><Text style={[styles.message, { color: colors.foreground }]}>Chapter not found.</Text></View>;
  if (error) return <View style={[styles.center, { backgroundColor: colors.background }]}><Text style={[styles.message, { color: colors.foreground }]}>{error}</Text></View>;
  if (!chapter) return <View style={[styles.center, { backgroundColor: colors.background }]}><ActivityIndicator color={colors.foreground} /><Text style={[styles.loading, { color: scheme === 'dark' ? '#9E9EA6' : '#77777E' }]}>Opening chapter…</Text></View>;

  return (
    <>
      <ReadingSession
        passage={chapter.passage}
        meta={{ mode: 'scripture', passageId: chapter.passage.id, contentTitle: chapter.passage.title }}
        navigateToResults={false}
        onFinished={onFinished}
        onContinue={onContinue}
        onWordIndex={bankAtIndex}
        wordAccents={wordAccents}
        flareIndex={markLexiconWords ? discovery.flareIndex : null}
        renderTopBarChild={(session) => {
          const index = Math.max(0, Math.min(session.currentWordIndex, chapter.verses.length ? chapter.verses[chapter.verses.length - 1].wordEnd - 1 : 0));
          const verseIndex = verseIndexAt(chapter, index);
          const verse = verseIndex >= 0 ? chapter.verses[verseIndex].verse : chapter.verses[chapter.verses.length - 1]?.verse ?? 1;
          return <VerseReference code={ref.code} book={ref.book} chapter={ref.chapter} verse={verse} verseCount={rows?.length ?? chapter.verses.length} />;
        }}
        renderControls={(session, handlers) => (
          <BibleControls
            status={completed ? 'done' : session.status}
            error={session.error}
            meterLevel={session.meterLevel}
            currentWordIndex={session.currentWordIndex}
            totalWords={session.words.length}
            nextLabel={nextLabel}
            onPauseToggle={handlers.onPauseToggle}
            onRestart={handlers.onRestart}
            onFinish={handlers.onStop}
            onDismiss={handlers.onErrorDismiss}
            onContinue={handlers.onContinue}
            // The ceremony owns the moment; the pill's three-second roll-on only
            // starts once the sheet is out of the way, so the two never race.
            autoAdvance={autoContinue && sheetDismissed}
          />
        )}
      />
      <DiscoveryChip entry={discovery.current} />
      {summary != null && ref ? (
        <ChapterCompleteSheet
          visible={completed && !sheetDismissed}
          title={formatChapterRef(ref)}
          versesRead={summary.versesRead}
          verseCount={summary.verseCount}
          complete
          minutes={summary.minutes}
          chaptersRead={rollup.overall.chaptersComplete}
          streak={stats.streak}
          nextLabel={next ? formatChapterRef(next) : null}
          mispronouncedCount={summary.mispronounced}
          found={discovery.found}
          onDone={onDone}
          onNext={onContinue}
          onReviewWords={() => router.push('/session/results')}
          onDismiss={() => setSheetDismissed(true)}
        />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  message: { fontSize: 17, fontFamily: fonts.semibold, textAlign: 'center' },
  loading: { fontSize: 15, fontFamily: fonts.regular, marginTop: 12 },
});

