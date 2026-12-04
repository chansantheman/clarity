import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, StyleSheet, useColorScheme, View } from 'react-native';

import { useDuoFold } from '@/hooks/use-duo-fold';
import { usePaneLayout } from '@/hooks/use-pane-layout';
import type { ReactNode } from 'react';

import { AudioOrbControls } from '@/components/session/audio-orb-controls';
import { SessionTopBar } from '@/components/session/session-top-bar';
import { Teleprompter, type TeleprompterColors, type WordAccent } from '@/components/session/teleprompter';
import { palette } from '@/constants/colors';
import { sessionColors, TELEPROMPTER_TEXT_SIZES } from '@/constants/session-theme';
import { useAppSettings } from '@/hooks/use-app-settings';
import { usePracticeSession, type PracticeSession } from '@/hooks/use-practice-session';
import { useSessionCheckpoint } from '@/hooks/use-session-checkpoint';
import { tokenizePassage } from '@/lib/passage-text';
import { recordSession } from '@/services/session-history';
import type { SessionEndedReason, SessionMode } from '@/types/history';
import type { Passage, SessionResult } from '@/types/session';
import { useSessionContext } from '@/app/session/_layout';

function dismissToHome() {
  try {
    router.dismissTo('/');
  } catch {
    router.dismissAll();
  }
}

export type SessionHandlers = {
  onPauseToggle: () => void;
  onRestart: () => void;
  onStop: () => void;
  onErrorDismiss: () => void;
  onContinue: () => void;
  docked?: boolean;
};

export type WriteResult = ReturnType<typeof recordSession>;

export type ReadingSessionProps = {
  passage: Passage;
  meta: { mode: SessionMode; passageId?: string; topicId?: string; contentTitle?: string };
  renderTopBarChild: (s: PracticeSession) => ReactNode;
  renderControls: (s: PracticeSession, h: SessionHandlers) => ReactNode;
  onFinished?: (result: SessionResult, endedReason: SessionEndedReason, written: WriteResult) => void;
  onWordIndex?: (index: number) => void;
  /** Bible sessions hold the completed state for the next-chapter affordance. */
  navigateToResults?: boolean;
  onContinue?: () => void;
  /** Words worth marking in the text itself — scripture only. */
  wordAccents?: ReadonlyMap<number, WordAccent>;
  /** The word that just earned something; it ignites once. */
  flareIndex?: number | null;
  /** Optional companion panel rendered above the docked controls in wide two-pane mode. */
  renderRightCompanion?: (s: PracticeSession) => ReactNode;
};

export function ReadingSession({
  passage,
  meta,
  renderTopBarChild,
  renderControls,
  onFinished,
  onWordIndex,
  navigateToResults = true,
  onContinue,
  wordAccents,
  flareIndex,
  renderRightCompanion,
}: ReadingSessionProps) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const colors = sessionColors[scheme];
  const screenPalette = palette[scheme];
  const { insets, windowHeight, isWide, firstPaneWidth } = usePaneLayout();
  const { isTabletop, division } = useDuoFold();
  const { setResult, retryToken } = useSessionContext();
  const { teleprompterSizeIndex: defaultSizeIndex } = useAppSettings();

  const session = usePracticeSession(passage);
  const tokenized = useMemo(() => tokenizePassage(passage.text), [passage.text]);

  // Seeded from Settings, then owned by the session: the `Aa` button still
  // cycles it mid-read without writing the preference back, so a one-off
  // adjustment for a dim room doesn't silently become the new default.
  const [sizeIndex, setSizeIndex] = useState(defaultSizeIndex);
  const fontSize = TELEPROMPTER_TEXT_SIZES[sizeIndex];

  const sessionRef = useRef(session);
  const navigatedRef = useRef(false);
  const terminalRef = useRef(false);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  const prevWordIndexRef = useRef(session.currentWordIndex);
  useEffect(() => {
    if (session.currentWordIndex !== prevWordIndexRef.current) {
      prevWordIndexRef.current = session.currentWordIndex;
      onWordIndex?.(session.currentWordIndex);
    }
  }, [session.currentWordIndex, onWordIndex]);

  useEffect(() => {
    void sessionRef.current.start();
    return () => {
      // A terminal operation may have already called stop() and navigated away;
      // cancelling here would abort its audio processing and delete its files.
      const s = sessionRef.current;
      if (!terminalRef.current && (s.status === 'listening' || s.status === 'paused')) s.cancel();
    };
  }, []);

  const prevRetryRef = useRef(retryToken);

  const checkpoint = useSessionCheckpoint({
    status: session.status,
    elapsedMs: session.elapsedMs,
    spokenWords: session.currentWordIndex,
    fillerCount: session.fillerCount,
    meta: { ...meta, targetWpm: passage.targetWpm },
    onBackground: () => sessionRef.current.pause(),
  });

  useEffect(() => {
    if (retryToken === prevRetryRef.current) return;
    prevRetryRef.current = retryToken;
    navigatedRef.current = false;
    terminalRef.current = false;
    sessionRef.current.restart();
    checkpoint.begin();
  }, [checkpoint, retryToken]);

  const finishSession = useCallback(
    async (endedReason: SessionEndedReason = 'stopped') => {
      if (navigatedRef.current) return;
      navigatedRef.current = true;
      terminalRef.current = true;
      try {
        const rawResult = await sessionRef.current.stop();
        const result = meta.mode === 'scripture' ? { ...rawResult, mode: 'scripture' as const } : rawResult;
        const written = recordSession(result, { ...meta, endedReason });
        // A failed durable write must leave the checkpoint available for crash
        // recovery. Silence is a deliberate discard and can be cleared safely.
        if (written.ok || (written.ok === false && written.reason === 'no-speech')) checkpoint.end();
        setResult(result, written.ok ? written.record.id : null);
        onFinished?.(result, endedReason, written);
        if (navigateToResults) router.push('/session/results');
      } catch {
        navigatedRef.current = false;
      }
    },
    [setResult, meta, checkpoint, onFinished, navigateToResults],
  );

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!terminalRef.current) {
        void finishSession('stopped');
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [finishSession]);

  useEffect(() => {
    if (session.status === 'done') finishSession('completed');
  }, [session.status, finishSession]);

  const handleDismiss = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const s = sessionRef.current;
    if (s.status === 'processing') return;
    const shouldPersist = s.status === 'listening' || s.status === 'paused' || s.status === 'error';
    navigatedRef.current = true;
    terminalRef.current = true;
    if (shouldPersist) {
      const endedReason: SessionEndedReason = s.status === 'error' ? 'error' : 'abandoned';
      void s
        .stop()
        .then((result) => {
          const written = recordSession(result, { ...meta, endedReason });
          if (written.ok || (written.ok === false && written.reason === 'no-speech')) checkpoint.end();
        })
        .catch(() => {});
    } else {
      checkpoint.end();
    }
    dismissToHome();
  }, [meta, checkpoint]);

  const handleTextSize = useCallback(() => {
    Haptics.selectionAsync();
    setSizeIndex((i) => (i + 1) % TELEPROMPTER_TEXT_SIZES.length);
  }, []);

  const handlePauseToggle = useCallback(() => {
    const s = sessionRef.current;
    if (s.status === 'listening') {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      s.pause();
    } else if (s.status === 'paused') {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      s.resume();
    }
  }, []);

  const handleRestart = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const s = sessionRef.current;
    if (s.status !== 'listening' && s.status !== 'paused') {
      navigatedRef.current = false;
      terminalRef.current = false;
      s.restart();
      checkpoint.begin();
      return;
    }
    navigatedRef.current = true;
    terminalRef.current = true;
    void s
      .stop()
      .then((result) => recordSession(result, { ...meta, endedReason: 'abandoned' }))
      .catch(() => {})
      .finally(() => {
        navigatedRef.current = false;
        terminalRef.current = false;
        sessionRef.current.restart();
        checkpoint.begin();
      });
  }, [meta, checkpoint]);

  const handleStop = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    finishSession('stopped');
  }, [finishSession]);

  const teleColors: TeleprompterColors = useMemo(
    () => ({
      foreground: screenPalette.foreground,
      dimmed: colors.dimmed,
      accent: colors.accent,
      accentFaded: colors.accentFaded,
    }),
    [screenPalette, colors],
  );

  const contentTop = insets.top + 82;
  const handlers = useMemo(() => ({
    onPauseToggle: handlePauseToggle,
    onRestart: handleRestart,
    onStop: handleStop,
    onErrorDismiss: handleDismiss,
    onContinue: onContinue ?? (() => router.push('/session/results')),
  }), [handlePauseToggle, handleRestart, handleStop, handleDismiss, onContinue]);

  // Tabletop / Lectern pose: horizontal fold in portrait — raised top half
  // holds the scripture page, flat bottom half holds the touch controls.
  if (isTabletop && division) {
    const topHalfHeight = Math.max(200, division.y);
    const foldGapHeight = Math.max(16, division.height);
    return (
      <View style={[styles.screen, { backgroundColor: screenPalette.background }]}>
        <View style={{ height: topHalfHeight }}>
          <Teleprompter
            tokenized={tokenized}
            currentWordIndex={session.currentWordIndex}
            wordProgress={session.currentWordFraction}
            fontSize={fontSize}
            colors={teleColors}
            accents={wordAccents}
            flareIndex={flareIndex}
            topInset={contentTop}
            bottomInset={28}
          />
          <SessionTopBar onDismiss={handleDismiss} onTextSize={handleTextSize}>
            {renderTopBarChild(session)}
          </SessionTopBar>
        </View>

        <View
          style={[
            styles.tabletopControls,
            {
              marginTop: foldGapHeight,
              paddingBottom: insets.bottom + 16,
              paddingLeft: insets.left + 20,
              paddingRight: insets.right + 20,
            },
          ]}>
          {renderControls(session, { ...handlers, docked: true })}
        </View>
      </View>
    );
  }

  if (isWide) {
    const wordTotal = tokenized.words.length;
    const progress = wordTotal > 0 ? session.currentWordIndex / wordTotal : 0;
    return (
      <View style={[styles.screen, { backgroundColor: screenPalette.background }]}>
        <View style={styles.wideReaderWrap}>
          <View style={styles.wideReaderColumn}>
            <Teleprompter
              tokenized={tokenized}
              currentWordIndex={session.currentWordIndex}
              wordProgress={session.currentWordFraction}
              fontSize={fontSize}
              colors={teleColors}
              accents={wordAccents}
              flareIndex={flareIndex}
              topInset={contentTop}
              bottomInset={80}
            />
          </View>
        </View>

        <SessionTopBar onDismiss={handleDismiss} onTextSize={handleTextSize}>
          {renderTopBarChild(session)}
        </SessionTopBar>

        <AudioOrbControls
          meterLevel={session.meterLevel}
          status={session.status}
          progress={progress}>
          {renderControls(session, { ...handlers, docked: true })}
        </AudioOrbControls>
      </View>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: screenPalette.background }]}>
      <Teleprompter
        tokenized={tokenized}
        currentWordIndex={session.currentWordIndex}
        wordProgress={session.currentWordFraction}
        fontSize={fontSize}
        colors={teleColors}
        accents={wordAccents}
        flareIndex={flareIndex}
        topInset={contentTop}
        bottomInset={windowHeight * 0.55}
      />

      <SessionTopBar onDismiss={handleDismiss} onTextSize={handleTextSize}>
        {renderTopBarChild(session)}
      </SessionTopBar>

      {renderControls(session, handlers)}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  wideReaderWrap: {
    flex: 1,
    alignItems: 'center',
  },
  wideReaderColumn: {
    flex: 1,
    width: '100%',
    maxWidth: 640,
  },
  wideControlsAnchor: {
    position: 'absolute',
  },
  tabletopControls: {
    flex: 1,
    justifyContent: 'center',
  },
});
