import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  type LayoutChangeEvent,
  type NativeSyntheticEvent,
  type TextLayoutEventData,
} from 'react-native';
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import type { ReactNode } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { fonts } from '@/constants/fonts';
import { useScreenInsets } from '@/hooks/use-screen-insets';
import { EASE, REDUCE } from '@/constants/motion';
import { sentenceAt, type TokenizedPassage } from '@/lib/passage-text';

const LINE_HEIGHT_FACTOR = 1.32;

/** Reading-text edge padding, wider than the app's screen padding so a full-width line of large text is easy to track. */
const CONTENT_PADDING = 24;
/** The active line is auto-scrolled to sit at this fraction of the viewport. */
const SCROLL_ANCHOR = 0.42;

export type TeleprompterColors = {
  foreground: string;
  dimmed: string;
  accent: string;
  accentFaded: string;
};

/**
 * A word that is not merely spoken but *worth something* — a Rare or Singular
 * lexicon entry.
 *
 * The reward lands on the TEXT rather than beside it. A chip in the corner
 * announces a find; the word going gold in the middle of the verse you are
 * reading makes the verse itself the thing that changed, which is what
 * `docs/plan/06-design-philosophy.md` §4 means by "the text is the interface".
 *
 * **The colour arrives only AFTER the word is spoken.** While a word is the
 * live one it is the same blue it has always been — the reading experience is
 * untouched, and the gold is unambiguously a reward for having said it rather
 * than a hint that something is coming.
 */
export type WordAccent = { color: string; hot: string };

/** Ignition, then settle. Short enough to land while the word is still under
 * the reader's eye. */
const FLARE_IN_MS = 160;
const FLARE_OUT_MS = 520;

/**
 * The current word stays as one native text node. Reanimated blends its color
 * directly on the UI runtime, so no React render or text reshaping happens on
 * animation frames.
 */
function LiveWord({
  word,
  accent,
  accentFaded,
  progress,
}: {
  word: string;
  accent: string;
  accentFaded: string;
  progress: SharedValue<number>;
}) {
  const animatedStyle = useAnimatedStyle(() => ({
    color: interpolateColor(
      progress.value,
      [0, 0.55, 1],
      [accentFaded, accentFaded, accent],
    ),
  }));

  return (
    <Animated.Text style={animatedStyle}>{word}</Animated.Text>
  );
}

/**
 * An already-spoken accented word, with an optional flare.
 *
 * The flare is a COLOR bloom, not a scale bounce, and that is a platform
 * constraint rather than a preference: a nested `<Text>` inside a paragraph is
 * an attributed-string fragment with no view of its own, so it cannot be
 * transformed. Colour is the one property that animates here — which is
 * already how `LiveWord` works — so the word ignites toward the page's
 * foreground and settles back into its rarity colour. The scale bounce lives on
 * the discovery chip, where there is a real view to scale.
 */
function AccentedWord({
  word,
  accent,
  from,
  flare,
}: {
  word: string;
  accent: WordAccent;
  /** The colour the word already was — the ordinary spoken blue. */
  from: string;
  flare: SharedValue<number> | null;
}) {
  if (!flare) return <Text style={{ color: accent.color }}>{word}</Text>;
  return <FlaringWord word={word} accent={accent} from={from} flare={flare} />;
}

/**
 * The word igniting.
 *
 * It travels blue → hot → gold and STAYS gold, so the animation is the moment
 * of earning it rather than a decoration that resets. Colour, not scale: a
 * nested `<Text>` inside a paragraph is an attributed-string fragment with no
 * view of its own and cannot be transformed. The scale bounce lives on the
 * discovery chip, where there is a real view.
 */
function FlaringWord({
  word,
  accent,
  from,
  flare,
}: {
  word: string;
  accent: WordAccent;
  from: string;
  flare: SharedValue<number>;
}) {
  const style = useAnimatedStyle(() => ({
    color: interpolateColor(flare.value, [0, 1, 2], [from, accent.hot, accent.color]),
  }));
  return <Animated.Text style={style}>{word}</Animated.Text>;
}

/**
 * Renders a word range, splitting it ONLY where an accent falls.
 *
 * The fast path matters: with no accents in range this emits the same single
 * joined string the teleprompter has always emitted, so every practice passage
 * and every chapter without a rare word costs exactly what it did before. When
 * accents are present the range becomes at most `2k+1` spans for `k` accented
 * words — runs of plain text stay whole rather than becoming one span per word.
 */
function renderRange(
  words: string[],
  start: number,
  end: number,
  baseColor: string,
  accents: ReadonlyMap<number, WordAccent> | undefined,
  flareIndex: number | null,
  flare: SharedValue<number>,
  trailingSpace: boolean,
): ReactNode {
  if (end <= start) return null;

  let accented = false;
  if (accents) {
    for (let i = start; i < end; i += 1) {
      if (accents.has(i)) {
        accented = true;
        break;
      }
    }
  }

  const tail = trailingSpace ? ' ' : '';

  if (!accented) {
    return <Text style={{ color: baseColor }}>{words.slice(start, end).join(' ') + tail}</Text>;
  }

  const nodes: ReactNode[] = [];
  let cursor = start;
  for (let i = start; i < end; i += 1) {
    const accent = accents!.get(i);
    if (!accent) continue;
    if (i > cursor) {
      nodes.push(
        <Text key={`p${cursor}`} style={{ color: baseColor }}>
          {words.slice(cursor, i).join(' ') + ' '}
        </Text>,
      );
    }
    nodes.push(
      <AccentedWord
        key={`a${i}`}
        word={words[i] + (i + 1 < end ? ' ' : tail)}
        accent={accent}
        from={baseColor}
        flare={flareIndex === i ? flare : null}
      />,
    );
    cursor = i + 1;
  }
  if (cursor < end) {
    nodes.push(
      <Text key={`p${cursor}`} style={{ color: baseColor }}>
        {words.slice(cursor, end).join(' ') + tail}
      </Text>,
    );
  }
  return nodes;
}

type StaticParagraphProps = {
  index: number;
  text: string;
  color: string;
  fontSize: number;
  lineHeight: number;
  spacing: number;
  onLayout: (index: number, e: LayoutChangeEvent) => void;
};

/** Past/future paragraph: one single-color <Text>, zero word spans, memoized
 * so live ticks never touch it. */
const StaticParagraph = memo(function StaticParagraph({
  index,
  text,
  color,
  fontSize,
  lineHeight,
  spacing,
  onLayout,
}: StaticParagraphProps) {
  return (
    <Text
      onLayout={(e) => onLayout(index, e)}
      style={[styles.paragraph, { color, fontSize, lineHeight, marginBottom: spacing }]}>
      {text}
    </Text>
  );
});

type ActiveParagraphProps = {
  tokenized: TokenizedPassage;
  paragraphIndex: number;
  /** Frontier index, clamped to this paragraph's range by the parent. */
  currentWordIndex: number;
  sentenceStart: number;
  sentenceEnd: number;
  colors: TeleprompterColors;
  wordProgress: SharedValue<number>;
  accents?: ReadonlyMap<number, WordAccent>;
  flareIndex: number | null;
  flare: SharedValue<number>;
  fontSize: number;
  lineHeight: number;
  spacing: number;
  onLayout: (index: number, e: LayoutChangeEvent) => void;
  onTextLayout: (index: number, e: NativeSyntheticEvent<TextLayoutEventData>) => void;
};

/** The paragraph being read: three chunks (dimmed completed sentences /
 * current-sentence spans / upcoming in foreground) plus the PartialWord leaf.
 * Re-renders only when the frontier crosses a word boundary. */
const ActiveParagraph = memo(function ActiveParagraph({
  tokenized,
  paragraphIndex,
  currentWordIndex,
  sentenceStart,
  sentenceEnd,
  colors,
  wordProgress,
  accents,
  flareIndex,
  flare,
  fontSize,
  lineHeight,
  spacing,
  onLayout,
  onTextLayout,
}: ActiveParagraphProps) {
  const p = tokenized.paragraphs[paragraphIndex];
  const words = tokenized.words;

  const spokenEnd = Math.min(currentWordIndex, p.end);
  const hasCurrent = currentWordIndex >= sentenceStart && currentWordIndex < Math.min(sentenceEnd, p.end);

  const currentWord = hasCurrent ? words[currentWordIndex] : null;
  const restStart = hasCurrent ? currentWordIndex + 1 : Math.max(spokenEnd, sentenceStart);
  const spokenEndClamped = Math.min(spokenEnd, sentenceEnd);

  // Accents apply to what has been READ, never to what is coming. A page
  // speckled with gold ahead of you telegraphs the finds and competes with the
  // text; the colour arriving as you reach the word is the whole effect.
  const completed = renderRange(words, p.start, sentenceStart, colors.dimmed, accents, flareIndex, flare, true);
  const spoken = renderRange(words, sentenceStart, spokenEndClamped, colors.accent, accents, flareIndex, flare, true);
  const rest = restStart < p.end ? words.slice(restStart, p.end).join(' ') : '';

  return (
    <Text
      onLayout={(e) => onLayout(paragraphIndex, e)}
      onTextLayout={(e) => onTextLayout(paragraphIndex, e)}
      style={[
        styles.paragraph,
        { color: colors.foreground, fontSize, lineHeight, marginBottom: spacing },
      ]}>
      {completed}
      {spoken}
      {currentWord != null ? (
        // The live word is untouched. Whatever it is worth, while you are
        // saying it, it is just the word you are saying.
        <LiveWord
          word={currentWord}
          accent={colors.accent}
          accentFaded={colors.accentFaded}
          progress={wordProgress}
        />
      ) : null}
      {rest !== '' ? (currentWord != null ? ' ' + rest : rest) : null}
    </Text>
  );
});

export type TeleprompterProps = {
  tokenized: TokenizedPassage;
  currentWordIndex: number;
  fontSize: number;
  colors: TeleprompterColors;
  wordProgress: SharedValue<number>;
  /** Word index → colour, for words worth marking. Absent on practice passages. */
  accents?: ReadonlyMap<number, WordAccent>;
  /** The word that was just banked; it ignites once and settles. */
  flareIndex?: number | null;
  /** Content padding above the first paragraph (below the header/fade). */
  topInset: number;
  /** Content padding below the last paragraph (so it can reach the anchor). */
  bottomInset: number;
  /** Override trailing padding when embedded in a two-pane left column. */
  paddingRightOverride?: number;
};

export const Teleprompter = memo(function Teleprompter({
  tokenized,
  currentWordIndex,
  fontSize,
  colors,
  wordProgress,
  accents,
  flareIndex = null,
  topInset,
  bottomInset,
  paddingRightOverride,
}: TeleprompterProps) {
  const insets = useSafeAreaInsets();
  const flare = useSharedValue(0);

  useEffect(() => {
    if (flareIndex == null) return;
    // 0 = the blue it already was · 1 = hot · 2 = the gold it settles into.
    flare.value = 0;
    flare.value = withSequence(
      withTiming(1, { duration: FLARE_IN_MS, easing: EASE, reduceMotion: REDUCE }),
      withTiming(2, { duration: FLARE_OUT_MS, easing: EASE, reduceMotion: REDUCE }),
    );
  }, [flare, flareIndex]);
  const insets = useScreenInsets();
  const scrollRef = useRef<ScrollView>(null);
  const viewportRef = useRef(0);
  const paragraphYsRef = useRef<number[]>([]);
  const activeLinesRef = useRef<{
    paragraphIndex: number;
    lines: { length: number; y: number }[];
  } | null>(null);
  const lastTargetRef = useRef(-1);

  const lineHeight = Math.round(fontSize * LINE_HEIGHT_FACTOR);
  const spacing = Math.round(fontSize * 1.1);

  const paragraphTexts = useMemo(
    () => tokenized.paragraphs.map((p) => tokenized.words.slice(p.start, p.end).join(' ')),
    [tokenized],
  );

  const activeParagraphIndex = useMemo(() => {
    const idx = tokenized.paragraphs.findIndex(
      (p) => currentWordIndex >= p.start && currentWordIndex < p.end,
    );
    return idx === -1 ? tokenized.paragraphs.length - 1 : idx;
  }, [tokenized, currentWordIndex]);

  const sentence = sentenceAt(tokenized, Math.min(currentWordIndex, tokenized.words.length - 1));

  // ---- Auto-scroll: paragraph-level target, refined to the current line via
  // the active paragraph's onTextLayout lines. -------------------------------
  const scrollToCurrent = useCallback(() => {
    const paraY = paragraphYsRef.current[activeParagraphIndex];
    if (paraY == null || viewportRef.current === 0) return;

    let lineY = 0;
    const rec = activeLinesRef.current;
    if (rec && rec.paragraphIndex === activeParagraphIndex) {
      const p = tokenized.paragraphs[activeParagraphIndex];
      const target = Math.min(currentWordIndex, p.end - 1);
      let charOffset = 0;
      for (let i = p.start; i < target; i++) charOffset += tokenized.words[i].length + 1;
      let acc = 0;
      for (const line of rec.lines) {
        lineY = line.y;
        if (charOffset < acc + line.length) break;
        acc += line.length;
      }
    }

    const targetY = Math.max(0, paraY + lineY - viewportRef.current * SCROLL_ANCHOR);
    // Only move once the target has drifted at least half a line — kills
    // per-word jitter while still following every line break.
    if (Math.abs(targetY - lastTargetRef.current) < lineHeight * 0.5) return;
    lastTargetRef.current = targetY;
    scrollRef.current?.scrollTo({ y: targetY, animated: true });
  }, [activeParagraphIndex, currentWordIndex, tokenized, lineHeight]);

  const scrollFnRef = useRef(scrollToCurrent);
  useLayoutEffect(() => {
    scrollFnRef.current = scrollToCurrent;
  }, [scrollToCurrent]);

  useEffect(() => {
    scrollToCurrent();
  }, [scrollToCurrent]);

  // Font-size changes re-flow everything; drop the jitter guard so the next
  // layout pass re-anchors.
  useEffect(() => {
    lastTargetRef.current = -1;
  }, [fontSize]);

  const handleParagraphLayout = useCallback((index: number, e: LayoutChangeEvent) => {
    paragraphYsRef.current[index] = e.nativeEvent.layout.y;
    scrollFnRef.current();
  }, []);

  const handleActiveTextLayout = useCallback(
    (index: number, e: NativeSyntheticEvent<TextLayoutEventData>) => {
      activeLinesRef.current = {
        paragraphIndex: index,
        lines: e.nativeEvent.lines.map((l) => ({ length: l.text.length, y: l.y })),
      };
      scrollFnRef.current();
    },
    [],
  );

  return (
    <ScrollView
      ref={scrollRef}
      style={styles.scroll}
      onLayout={(e) => {
        viewportRef.current = e.nativeEvent.layout.height;
      }}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{
        paddingTop: topInset,
        paddingBottom: bottomInset,
        paddingLeft: insets.left + 24,
        paddingRight: paddingRightOverride ?? insets.right + 24,
      }}>
      {tokenized.paragraphs.map((p, i) =>
        i === activeParagraphIndex ? (
          <ActiveParagraph
            key={`${p.start}-${p.end}`}
            tokenized={tokenized}
            paragraphIndex={i}
            currentWordIndex={currentWordIndex}
            sentenceStart={sentence.start}
            sentenceEnd={sentence.end}
            colors={colors}
            wordProgress={wordProgress}
            accents={accents}
            flareIndex={flareIndex}
            flare={flare}
            fontSize={fontSize}
            lineHeight={lineHeight}
            spacing={spacing}
            onLayout={handleParagraphLayout}
            onTextLayout={handleActiveTextLayout}
          />
        ) : (
          <StaticParagraph
            key={`${p.start}-${p.end}`}
            index={i}
            text={paragraphTexts[i]}
            color={i < activeParagraphIndex ? colors.dimmed : colors.foreground}
            fontSize={fontSize}
            lineHeight={lineHeight}
            spacing={spacing}
            onLayout={handleParagraphLayout}
          />
        ),
      )}
    </ScrollView>
  );
});

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
  },
  paragraph: {
    ...fonts.semibold,
    letterSpacing: -0.3,
  },
});
