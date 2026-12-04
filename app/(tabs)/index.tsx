import { router } from 'expo-router';
import { BookOpen, TrendingUp } from 'lucide-react-native';
import { useMemo } from 'react';
import { StyleSheet, Text, useColorScheme, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { usePaneLayout } from '@/hooks/use-pane-layout';

import { ChapterHistoryRow } from '@/components/bible/chapter-history-row';
import { LexiconCard } from '@/components/bible/lexicon-card';
import { ScriptureProgressCard } from '@/components/bible/scripture-progress-card';
import { DailyGoalCard } from '@/components/daily-goal-card';
import { EmptyStateCard } from '@/components/empty-state-card';
import { useMinimizeOnScroll } from '@/components/glass-tabs';
import { HeaderActions } from '@/components/header-actions';
import { PassageCarousel, type PassageItem } from '@/components/passage-carousel';
import { PressableScale } from '@/components/pressable-scale';
import { ProgressCard } from '@/components/progress-card';
import { IntroReveal } from '@/components/splash';
import { WeeklyProgress } from '@/components/weekly-progress';
import { WordsToMaster } from '@/components/words-to-master';
import { divisionForBook } from '@/constants/bible-art';
import { palette } from '@/constants/colors';
import { fonts } from '@/constants/fonts';
import { sessionColors } from '@/constants/session-theme';
import { useAppSettings, useDailyGoal } from '@/hooks/use-app-settings';
import { useBibleRollup } from '@/hooks/use-bible-progress';
import { useLexiconSummary } from '@/hooks/use-lexicon';
import { useMarkInteractive } from '@/hooks/use-mark-interactive';
import { useSessionRecords, useDerivedStats, useWords } from '@/hooks/use-session-history';
import { useNow } from '@/hooks/use-now';
import { useSpeakingSummary } from '@/hooks/use-speaking-summary';
import { TOTAL_CHAPTERS } from '@/lib/bible/canon';
import { LEXICON_TOTALS } from '@/lib/lexicon';
import { formatChapterRef, formatRef, type BibleRef } from '@/lib/bible/ref';
import { recentChapters, scriptureCompletions, testamentProgress } from '@/lib/bible/rollup';
import { upNext, type UpNextItem } from '@/lib/bible/up-next';
import { formatChapterDuration, formatRelativeRead } from '@/lib/bible-format';
import { formatGoal } from '@/lib/settings';
import { recordsBetween, recordsSince, startOfLocalDayOffset, totals, WINDOW_DAYS } from '@/lib/stats';

/** Takes `now` from the shared clock so it refreshes on foreground instead of
 * being frozen at whatever hour the screen first mounted. */
function greeting(now: number) {
  const hour = new Date(now).getHours();
  if (hour < 5) return 'Good Evening';
  if (hour < 12) return 'Good Morning';
  if (hour < 17) return 'Good Afternoon';
  return 'Good Evening';
}

/**
 * The carousel's second line. It carries a non-duration string for the
 * `unfinished` pick, which is fine — `PassageItem.duration` is typed `string`
 * and documented as a display string, not a measurement.
 */
function detailFor(item: UpNextItem): string {
  if (item.kind === 'unfinished' && item.words > 0) {
    return `${Math.round((1 - item.wordsLeft / item.words) * 100)}% done`;
  }
  if (item.kind === 'continue' && item.wordsLeft < item.words) {
    return `${formatChapterDuration(item.wordsLeft)} left`;
  }
  return formatChapterDuration(item.words);
}

function openChapter(ref: BibleRef, from?: number) {
  // The destination route owns the database fetch and its unavailable-client
  // state, so navigation stays safe on a build without ExpoSQLite.
  const query = from != null ? `?from=${from}` : '';
  router.push(`/session/chapter/${formatRef(ref)}${query}` as never);
}

export default function HomeScreen() {
  // The launch route: its mark is what EAS Observe records as the app's TTI.
  // History comes from the synchronous store, so the first render is the
  // finished screen — nothing to wait on beyond the splash.
  useMarkInteractive();

  const onScroll = useMinimizeOnScroll();
  const { insets, paddingLeft, paddingRight, paddingBottom, isWide, singleColumnStyle, firstPaneWidth } = usePaneLayout();
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const dark = scheme === 'dark';
  const colors = palette[scheme];
  const accent = sessionColors[scheme].accent;

  const now = useNow();
  const stats = useDerivedStats();
  const records = useSessionRecords();
  const goal = useDailyGoal();
  const { translation } = useAppSettings();
  const rollup = useBibleRollup(translation);
  // The same rolling-7-day figures Analytics leads with, so the two tabs can
  // never disagree about this week.
  const summary = useSpeakingSummary();
  const lexicon = useLexiconSummary();
  const percent = Math.round(stats.todayProgress * 100);

  // --- Up next ---------------------------------------------------------------
  // Four chapters chosen from real coverage. The carousel takes `PassageItem`
  // unchanged; a chapter already fits that shape, so nothing about the
  // component had to move to point it at scripture instead of PASSAGES.
  const upNextItems = useMemo(() => upNext(rollup, translation), [rollup, translation]);
  const carousel = useMemo<PassageItem[]>(
    () =>
      upNextItems.map((item) => ({
        id: formatRef(item.ref),
        title: item.title,
        duration: detailFor(item),
        artwork: divisionForBook(item.ref.book).artwork,
      })),
    [upNextItems],
  );
  const resume = upNextItems[0];

  const startSpeaking = () => {
    if (resume) openChapter(resume.ref, resume.fromVerse);
    else router.push('/bible');
  };

  // --- Recently spoken -------------------------------------------------------
  const recent = useMemo(() => recentChapters(rollup, 3), [rollup]);

  // --- Whole-Bible progress --------------------------------------------------
  const testaments = useMemo(() => testamentProgress(rollup), [rollup]);
  // Chapters spoken this week against the week before, on the same
  // calendar-aligned window `speakingSummary` uses — so the two "this week"
  // badges on this screen describe the same seven days.
  const chapterDelta = useMemo(() => {
    const weekStart = startOfLocalDayOffset(now, -(WINDOW_DAYS - 1));
    const priorStart = startOfLocalDayOffset(weekStart, -WINDOW_DAYS);
    const prior = recordsBetween(records, priorStart, weekStart);
    if (prior.length === 0) return null;
    return (
      scriptureCompletions(recordsSince(records, weekStart), translation)
      - scriptureCompletions(prior, translation)
    );
  }, [now, records, translation]);

  // Progress + trouble words are derived only from real history — never demo
  // data. With nothing recorded yet, `progress` is null and the section shows
  // an empty state that says so rather than inventing numbers.
  const progress = useMemo(() => {
    if (records.length === 0) return null;
    const t = totals(records);
    return {
      totalMinutes: Math.round(t.minutes),
      totalSessions: t.sessions,
      longestStreak: t.longestStreak,
    };
  }, [records]);

  // From the running per-word aggregates, which know whether a word is actually
  // improving. `challengingWords` on a record only ever held a lossy top-5, so it
  // could not tell a word the user has since mastered from one they still miss.
  const { toMaster } = useWords(5);

  const subtitleColor = dark ? '#9E9EA6' : '#77777E';
  // Size the left column so the 24pt gutter between panes lands on the fold.
  const leftColWidth = Math.max(280, firstPaneWidth - 20 - 12);

  const todayColumn = (
    <>
      <IntroReveal order={1}>
        <WeeklyProgress todayProgress={stats.todayProgress} history={stats.weeklyHistory} />
      </IntroReveal>
      <IntroReveal order={2} fade={false}>
        <DailyGoalCard
          percent={percent}
          goalLabel={formatGoal(goal)}
          onStartPractice={startSpeaking}
        />
      </IntroReveal>

      <IntroReveal order={3}>
        <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Up next</Text>
        <Text style={[styles.sectionSubtitle, { color: subtitleColor }]}>
          Where you left off, and what&apos;s next
        </Text>
      </IntroReveal>
      <IntroReveal order={4} fade={false}>
        <PassageCarousel
          items={carousel}
          horizontalPadding={isWide ? 0 : 20}
          containerWidth={isWide ? leftColWidth : undefined}
          onStart={(item) => {
            const target = upNextItems.find((candidate) => formatRef(candidate.ref) === item.id);
            if (target) openChapter(target.ref, target.fromVerse);
          }}
        />
      </IntroReveal>
    </>
  );

  const progressColumn = (
    <>
      <IntroReveal order={5}>
        <Text style={[styles.sectionTitle, isWide && styles.wideFirstSection, { color: colors.foreground }]}>
          Recently spoken
        </Text>
        <Text style={[styles.sectionSubtitle, { color: subtitleColor }]}>
          The last chapters you read aloud
        </Text>
      </IntroReveal>
      <IntroReveal order={6} fade={false} style={styles.sectionCard}>
        {recent.length > 0 ? (
          <>
            {recent.map((chapter) => (
              <ChapterHistoryRow
                key={formatRef(chapter.ref)}
                chapterRef={chapter.ref}
                title={formatChapterRef(chapter.ref)}
                meta={[
                  formatRelativeRead(chapter.lastReadAt, now),
                  `${Math.max(1, Math.round(chapter.totalMs / 60_000))} min`,
                  `${Math.round(chapter.percent * 100)}%`,
                ].join(' · ')}
                percent={chapter.percent}
                complete={chapter.complete}
                onPress={(ref) => openChapter(ref)}
              />
            ))}
            <PressableScale
              accessibilityRole="button"
              onPress={() => router.push('/bible')}
              hitSlop={12}
              style={styles.seeAllWrap}>
              <Text style={[styles.seeAll, { color: accent }]}>See all</Text>
            </PressableScale>
          </>
        ) : (
          <EmptyStateCard
            icon={BookOpen}
            title="Nothing spoken yet"
            subtitle="Read a chapter aloud and it'll show up here."
          />
        )}
      </IntroReveal>

      <IntroReveal order={7}>
        <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Your progress</Text>
        <Text style={[styles.sectionSubtitle, { color: subtitleColor }]}>
          How much scripture you&apos;ve spoken, and how your speaking stands
        </Text>
      </IntroReveal>
      <IntroReveal order={8} fade={false} style={styles.sectionCard}>
        <ScriptureProgressCard
          chaptersComplete={rollup.overall.chaptersComplete}
          totalChapters={TOTAL_CHAPTERS}
          versesRead={rollup.overall.versesRead}
          minutes={rollup.overall.totalMs / 60_000}
          oldPercent={testaments.old.percent}
          newPercent={testaments.new.percent}
          weekDelta={chapterDelta}
          books={rollup.byBook}
        />
      </IntroReveal>
      <IntroReveal order={9} fade={false} style={styles.sectionCard}>
        {progress ? (
          <ProgressCard
            {...progress}
            score={summary.score}
            scoreDelta={summary.scoreDelta ?? undefined}
          />
        ) : (
          <EmptyStateCard
            icon={TrendingUp}
            title="No progress yet"
            subtitle="Finish your first practice session and your best score, streak, and minutes will show up here."
          />
        )}
      </IntroReveal>

      <IntroReveal order={10}>
        <Text style={[styles.sectionTitle, { color: colors.foreground }]}>The Lexicon</Text>
        <Text style={[styles.sectionSubtitle, { color: subtitleColor }]}>
          {lexicon.found > 0
            ? 'Words you found by saying them out loud'
            : `${LEXICON_TOTALS.singular.toLocaleString()} of these words appear exactly once in the whole Bible`}
        </Text>
      </IntroReveal>
      <IntroReveal order={11} fade={false} style={styles.sectionCard}>
        <LexiconCard
          found={lexicon.found}
          total={lexicon.total}
          bySuit={lexicon.bySuit}
          latest={lexicon.latest}
          onOpen={() => router.push('/lexicon')}
        />
      </IntroReveal>

      {toMaster.length > 0 && (
        <>
          <IntroReveal order={12}>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Hard to say</Text>
            <Text style={[styles.sectionSubtitle, { color: subtitleColor }]}>
              Names and words that keep tripping you
            </Text>
          </IntroReveal>
          <IntroReveal order={13} fade={false} style={styles.sectionCard}>
            <WordsToMaster words={toMaster} onPracticeAll={() => router.push('/practice')} />
          </IntroReveal>
        </>
      )}
    </>
  );

  if (isWide) {
    return (
      <View style={[styles.twoPaneScreen, { backgroundColor: colors.background }]}>
        <View style={[styles.wideTopBar, { paddingTop: insets.top + 24, paddingLeft, paddingRight }]}>
          <IntroReveal order={0}>
            <Text style={[styles.greeting, { color: colors.foreground }]}>{greeting(now)}</Text>
          </IntroReveal>
          <IntroReveal order={0} fade={false}>
            <HeaderActions streak={stats.streak} />
          </IntroReveal>
        </View>
        <View style={styles.twoPaneBody}>
          <View style={{ width: insets.left + firstPaneWidth }}>
            <Animated.ScrollView
              onScroll={onScroll}
              scrollEventThrottle={16}
              showsVerticalScrollIndicator={false}
              style={{ flex: 1 }}
              contentContainerStyle={{
                paddingTop: 12,
                paddingLeft,
                paddingRight: 12,
                paddingBottom,
              }}>
              {todayColumn}
            </Animated.ScrollView>
          </View>
          <View style={styles.rightColumn}>
            <Animated.ScrollView
              onScroll={onScroll}
              scrollEventThrottle={16}
              showsVerticalScrollIndicator={false}
              style={{ flex: 1 }}
              contentContainerStyle={{
                paddingTop: 12,
                paddingLeft: 12,
                paddingRight,
                paddingBottom,
              }}>
              {progressColumn}
            </Animated.ScrollView>
          </View>
        </View>
      </View>
    );
  }

  return (
    <Animated.ScrollView
      onScroll={onScroll}
      scrollEventThrottle={16}
      style={{ flex: 1 }}
      contentContainerStyle={{
        paddingTop: insets.top + 24,
        paddingLeft,
        paddingRight,
        paddingBottom,
      }}>
      {/* Intro stagger: chrome (header, slot 0 with the tab bar) first, then
          the content cascades top-to-bottom. Anything holding a GlassView
          animates transform-only (fade: false) — glass breaks under animated
          opacity — and gets its fade-in from the splash overlay instead. */}
      <View style={singleColumnStyle}>
        <View style={styles.header}>
          <IntroReveal order={0}>
            <Text style={[styles.greeting, { color: colors.foreground }]}>{greeting(now)}</Text>
          </IntroReveal>
          <IntroReveal order={0} fade={false}>
            <HeaderActions streak={stats.streak} />
          </IntroReveal>
        </View>

        {todayColumn}
        {progressColumn}
      </View>
    </Animated.ScrollView>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 20,
  },
  greeting: {
    fontSize: 34,
    fontFamily: fonts.bold,
    letterSpacing: -0.5,
  },
  sectionTitle: {
    fontSize: 22,
    fontFamily: fonts.bold,
    letterSpacing: -0.3,
    marginTop: 28,
  },
  sectionSubtitle: {
    fontSize: 15,
    fontFamily: fonts.regular,
    marginTop: 4,
    marginBottom: 4,
  },
  // Breathing room between a section's title/description block and its card.
  sectionCard: {
    marginTop: 12,
  },
  seeAllWrap: {
    alignSelf: 'flex-end',
    marginTop: 12,
  },
  seeAll: {
    fontSize: 15,
    fontFamily: fonts.semibold,
  },
  twoPaneScreen: {
    flex: 1,
  },
  wideTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 8,
  },
  twoPaneBody: {
    flex: 1,
    flexDirection: 'row',
  },
  rightColumn: {
    flex: 1,
  },
  wideFirstSection: {
    marginTop: 0,
  },
});
