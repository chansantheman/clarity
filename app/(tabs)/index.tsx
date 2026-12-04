import { usePaywall } from '@/hooks/use-paywall';
import { isUpgradeError } from '@/services/pro-access';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { Alert, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { BookOpen, TrendingUp } from 'lucide-react-native';
import { useMemo, useState } from 'react';

import { DailyGoalCard } from '@/components/daily-goal-card';
import { EmptyStateCard } from '@/components/empty-state-card';
import { useMinimizeOnScroll } from '@/components/glass-tabs';
import { HeaderActions } from '@/components/header-actions';
import { ChapterHistoryRow } from '@/components/bible/chapter-history-row';
import { LexiconCard } from '@/components/bible/lexicon-card';
import { ScriptureProgressCard } from '@/components/bible/scripture-progress-card';
import { PassageCarousel, type PassageItem } from '@/components/passage-carousel';
import { PressableScale } from '@/components/pressable-scale';
import { ProgressCard } from '@/components/progress-card';
import { IntroReveal } from '@/components/splash';
import { WeeklyProgress } from '@/components/weekly-progress';
import { SectionHeader, ThemedText } from '@/components/ui';
import { WordsToMaster } from '@/components/words-to-master';
import { divisionForBook } from '@/constants/bible-art';
import { spacing } from '@/constants/theme';
import { useAppSettings, useDailyGoal } from '@/hooks/use-app-settings';
import { useBibleRollup } from '@/hooks/use-bible-progress';
import { useLexiconSummary } from '@/hooks/use-lexicon';
import { useMarkInteractive } from '@/hooks/use-mark-interactive';
import { useScreenInsets } from '@/hooks/use-screen-insets';
import { useSessionRecords, useDerivedStats, useWords } from '@/hooks/use-session-history';
import { useNow } from '@/hooks/use-now';
import { useSpeakingSummary } from '@/hooks/use-speaking-summary';
import { formatChapterDuration, formatRelativeRead } from '@/lib/bible-format';
import { TOTAL_CHAPTERS } from '@/lib/bible/canon';
import { formatChapterRef, formatRef, type BibleRef } from '@/lib/bible/ref';
import { recentChapters, scriptureCompletions, testamentProgress } from '@/lib/bible/rollup';
import { upNext, type UpNextItem } from '@/lib/bible/up-next';
import { LEXICON_TOTALS } from '@/lib/lexicon';
import { formatGoal } from '@/lib/settings';
import { recordsBetween, recordsSince, startOfLocalDayOffset, totals, WINDOW_DAYS } from '@/lib/stats';
import { generateWordPracticePassage } from '@/services/practice-generation';
import { speakWord } from '@/services/word-pronunciation';

/** Takes `now` from the shared clock so it refreshes on foreground instead of
 * being frozen at whatever hour the screen first mounted.
 *
 * The time of day is the whole greeting. The account's `displayName` is
 * deliberately NOT in it: the name is for Settings, not for the header. */
function greeting(now: number) {
  const hour = new Date(now).getHours();
  if (hour < 5) return 'Good Evening';
  if (hour < 12) return 'Good Morning';
  if (hour < 17) return 'Good Afternoon';
  return 'Good Evening';
}

/**
 * The carousel's second line. It carries a non-duration string for the
 * `unfinished` pick, which is fine: `PassageItem.duration` is a display string.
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
  const { requirePro } = usePaywall();
  const insets = useScreenInsets();

  const now = useNow();
  const stats = useDerivedStats();
  const records = useSessionRecords();
  // The same rolling-7-day figures Analytics leads with, so the two tabs can
  // never disagree about this week.
  const summary = useSpeakingSummary();
  const percent = Math.round(stats.todayProgress * 100);
  const goal = useDailyGoal();
  const { translation } = useAppSettings();
  const rollup = useBibleRollup(translation);
  const lexicon = useLexiconSummary();

  // --- Up next: four chapters chosen from real coverage. A chapter already fits
  // the carousel's `PassageItem` shape, so the component did not have to change.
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

  // --- Recently spoken and whole-Bible progress.
  const recent = useMemo(() => recentChapters(rollup, 3), [rollup]);
  const testaments = useMemo(() => testamentProgress(rollup), [rollup]);
  // Chapters spoken this week against the week before, on the same
  // calendar-aligned window `speakingSummary` uses, so both "this week" badges
  // on this screen describe the same seven days.
  const chapterDelta = useMemo(() => {
    const weekStart = startOfLocalDayOffset(now, -(WINDOW_DAYS - 1));
    const priorStart = startOfLocalDayOffset(weekStart, -WINDOW_DAYS);
    const prior = recordsBetween(records, priorStart, weekStart);
    if (prior.length === 0) return null;
    return (
      scriptureCompletions(recordsSince(records, weekStart), translation) -
      scriptureCompletions(prior, translation)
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

  const [generatingPractice, setGeneratingPractice] = useState(false);
  const [speakingWord, setSpeakingWord] = useState<string | null>(null);

  const handlePracticeAll = async () => {
    if (generatingPractice) return;
    setGeneratingPractice(true);
    try {
      const generate = async () => {
        const passage = await generateWordPracticePassage(toMaster.map((w) => w.word));
        router.push(`/session/${passage.id}`);
      };
      try { await generate(); } catch (cause) {
        if (isUpgradeError(cause)) await requirePro(generate, 'exercise');
        else throw cause;
      }
    } catch (error) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      Alert.alert(
        'Passage not created',
        error instanceof Error ? error.message : 'Passage generation is unavailable right now.',
      );
    } finally {
      setGeneratingPractice(false);
    }
  };

  const handleSpeak = async (word: string) => {
    if (speakingWord) return;
    setSpeakingWord(word);
    try {
      try { await speakWord(word); } catch (cause) {
        if (isUpgradeError(cause)) await requirePro(() => speakWord(word), 'pronunciation');
        else throw cause;
      }
    } catch (error) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      Alert.alert(
        'Pronunciation unavailable',
        error instanceof Error ? error.message : 'Pronunciation audio is unavailable right now.',
      );
    } finally {
      setSpeakingWord(null);
    }
  };

  return (
    <Animated.ScrollView
      onScroll={onScroll}
      scrollEventThrottle={16}
      showsVerticalScrollIndicator={false}
      style={{ flex: 1 }}
      contentContainerStyle={{
        paddingTop: insets.top + spacing.xxl,
        paddingLeft: insets.left + spacing.xl,
        paddingRight: insets.right + spacing.xl,
        paddingBottom: insets.tabBarBottomInset,
      }}>
      {/* Intro stagger: chrome (header, slot 0 with the tab bar) first, then
          the content cascades top-to-bottom. Anything holding a GlassView
          animates transform-only (fade: false) — glass breaks under animated
          opacity — and gets its fade-in from the splash overlay instead. */}
      <View style={styles.header}>
        {/* flexShrink: the header row also holds the actions, so the title
            yields width to them and wraps onto a second line rather than
            pushing them off screen or truncating to "Good Afternoo…". */}
        <IntroReveal order={0} style={styles.greeting}>
          <ThemedText variant="largeTitle" numberOfLines={2}>
            {greeting(now)}
          </ThemedText>
        </IntroReveal>
        <IntroReveal order={0} fade={false}>
          <HeaderActions streak={stats.streak} />
        </IntroReveal>
      </View>
      <IntroReveal order={1}>
        <WeeklyProgress todayProgress={stats.todayProgress} history={stats.weeklyHistory} />
      </IntroReveal>
      <IntroReveal order={2} fade={false}>
        <DailyGoalCard percent={percent} goalLabel={formatGoal(goal)} onStartPractice={startSpeaking} />
      </IntroReveal>
      <IntroReveal order={3}>
        <SectionHeader title="Up next" subtitle="Where you left off, and what's next" />
      </IntroReveal>
      <IntroReveal order={4} fade={false}>
        <PassageCarousel
          items={carousel}
          onStart={(item) => {
            const target = upNextItems.find((candidate) => formatRef(candidate.ref) === item.id);
            if (target) openChapter(target.ref, target.fromVerse);
          }}
        />
      </IntroReveal>

      <IntroReveal order={5}>
        <SectionHeader title="Recently spoken" subtitle="The last chapters you read aloud" />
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
              <ThemedText variant="subhead" weight="semibold" tone="accent">
                See all
              </ThemedText>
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
        <SectionHeader
          title="Your progress"
          subtitle="How much scripture you've spoken, and how your speaking stands"
        />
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
        <SectionHeader
          title="The Lexicon"
          subtitle={
            lexicon.found > 0
              ? 'Words you found by saying them out loud'
              : `${LEXICON_TOTALS.singular.toLocaleString()} of these words appear exactly once in the whole Bible`
          }
        />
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
            <SectionHeader title="Words to master" subtitle="The ones that trip you up most often" />
          </IntroReveal>
          <IntroReveal order={13} fade={false} style={styles.sectionCard}>
            <WordsToMaster
              words={toMaster}
              onPracticeAll={handlePracticeAll}
              generating={generatingPractice}
              onSpeak={handleSpeak}
              speakingWord={speakingWord}
            />
          </IntroReveal>
        </>
      )}
    </Animated.ScrollView>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    marginBottom: spacing.xl,
  },
  greeting: {
    flexShrink: 1,
  },
  // Breathing room between a section's title/description block and its card.
  sectionCard: {
    marginTop: spacing.md,
  },
  seeAllWrap: {
    alignSelf: 'flex-end',
    marginTop: spacing.md,
  },
});
