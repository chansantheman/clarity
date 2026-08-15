import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import * as Haptics from 'expo-haptics';
import { Gem } from 'lucide-react-native';
import { useEffect, useMemo } from 'react';
import { StyleSheet, Text, useColorScheme, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDecay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
  withDelay,
} from 'react-native-reanimated';

import { LexiconChip } from '@/components/bible/lexicon-chip';
import { PressableScale } from '@/components/pressable-scale';
import { fonts } from '@/constants/fonts';
import { staggerDelay, spring, timing } from '@/constants/motion';
import { entryFor, RARITY_ORDER, rarityOf, type LexiconEntry } from '@/lib/lexicon';
import { useDiscoveries } from '@/hooks/use-lexicon';

const THEME = {
  light: {
    glassTint: 'rgba(255,255,255,0.45)',
    solidFallback: 'rgba(255,255,255,0.96)',
    secondary: '#77777E',
    badgeBg: '#1C1C21',
    badgeText: '#FFFFFF',
  },
  dark: {
    glassTint: 'rgba(10,10,12,0.55)',
    solidFallback: 'rgba(26,26,30,0.96)',
    secondary: '#9E9EA6',
    badgeBg: '#F2F2F5',
    badgeText: '#111114',
  },
} as const;

// Cap how many gems render at once — this is a display limit, not a data
// limit; `found`/`total` above the canvas always reflect the true count.
const MAX_VISIBLE = 60;

// How many distinct sunflower slots exist. A word's slot comes from a hash of
// its own text, not from its position in a sorted list, so the shape of the
// cloud is stable: finding a new word never reshuffles where the words
// already on screen sit. Collisions (two words landing on the same slot) are
// rare and cosmetic at this count.
const SLOT_COUNT = 300;
const SPIRAL_SPACING = 32;
const GOLDEN_ANGLE = 137.5 * (Math.PI / 180);

type ConstellationNode = {
  id: string;
  entry: LexiconEntry;
  x: number;
  y: number;
};

/** FNV-1a — small, dependency-free, and stable across runs/platforms, which is
 * the only property that matters here (not cryptographic strength). */
function hashNorm(norm: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < norm.length; i++) {
    h ^= norm.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function layoutFor(entry: LexiconEntry): { x: number; y: number } {
  const slot = hashNorm(entry.norm) % SLOT_COUNT;
  const r = SPIRAL_SPACING * Math.sqrt(slot + 1);
  const theta = slot * GOLDEN_ANGLE;
  return { x: r * Math.cos(theta), y: r * Math.sin(theta) };
}

// Rarest, then newest — what earns a spot in the visible cap when there are
// more discoveries than room on the canvas.
function rankForCap(entry: LexiconEntry, discoveredAt: number): [number, number] {
  return [RARITY_ORDER.indexOf(rarityOf(entry.occurrences)), -discoveredAt];
}

function generateConstellation(entries: LexiconEntry[]): ConstellationNode[] {
  return entries.map((entry) => ({ id: entry.norm, entry, ...layoutFor(entry) }));
}

function FloatingChip({ node, index }: { node: ConstellationNode; index: number }) {
  const reduceMotion = useReducedMotion();
  const enterScale = useSharedValue(reduceMotion ? 1 : 0.93);
  const floatY = useSharedValue(0);

  useEffect(() => {
    if (reduceMotion) return;

    // Entrance stagger.
    enterScale.value = withDelay(
      staggerDelay(index % 20), // Cap stagger so it doesn't take 5 seconds
      withSpring(1, spring.settle),
    );

    // Subtle floating idle animation (desynchronized by index).
    const floatDuration = 2500 + (index % 5) * 400;
    const startTimer = setTimeout(
      () => {
        floatY.value = withRepeat(
          withSequence(
            withTiming(-4, { duration: floatDuration, easing: timing.transition.easing }),
            withTiming(4, { duration: floatDuration, easing: timing.transition.easing }),
          ),
          -1,
          true,
        );
      },
      (index % 10) * 200,
    );

    return () => clearTimeout(startTimer);
  }, [reduceMotion, index, enterScale, floatY]);

  const style = useAnimatedStyle(() => ({
    position: 'absolute',
    left: '50%',
    top: '50%',
    transform: [
      { translateX: node.x },
      { translateY: node.y + floatY.value },
      { scale: enterScale.value },
    ],
  }));

  return (
    <Animated.View style={style}>
      <LexiconChip entry={node.entry} />
    </Animated.View>
  );
}

export type LexiconConstellationProps = {
  found: number;
  total: number;
  onOpen: () => void;
};

export function LexiconConstellation({ found, total, onOpen }: LexiconConstellationProps) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const theme = THEME[scheme];
  const hasGlass = isLiquidGlassAvailable();

  const discoveries = useDiscoveries();
  const nodes = useMemo(() => {
    const ranked: { entry: LexiconEntry; rank: [number, number] }[] = [];
    for (const [norm, discovery] of discoveries) {
      const entry = entryFor(norm);
      // A discovery whose entry no longer exists (the extraction rules
      // changed under it) still counts as nothing rather than crashing a grid.
      if (!entry) continue;
      ranked.push({ entry, rank: rankForCap(entry, discovery.t) });
    }
    ranked.sort((a, b) => a.rank[0] - b.rank[0] || a.rank[1] - b.rank[1]);
    return generateConstellation(ranked.slice(0, MAX_VISIBLE).map((r) => r.entry));
  }, [discoveries]);

  // Pan gesture state — the whole cloud drags as one sheet, like panning a
  // star map, with momentum on release.
  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  const offsetX = useSharedValue(0);
  const offsetY = useSharedValue(0);

  const panGesture = Gesture.Pan()
    .onStart(() => {
      offsetX.value = translateX.value;
      offsetY.value = translateY.value;
    })
    .onUpdate((e) => {
      translateX.value = offsetX.value + e.translationX;
      translateY.value = offsetY.value + e.translationY;
    })
    .onEnd((e) => {
      translateX.value = withDecay({ velocity: e.velocityX });
      translateY.value = withDecay({ velocity: e.velocityY });
    });

  const canvasStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }, { translateY: translateY.value }],
  }));

  const open = () => {
    Haptics.selectionAsync();
    onOpen();
  };

  const body = (
    <>
      <View style={styles.header} pointerEvents="box-none">
        <Text style={[styles.summary, { color: theme.secondary }]}>
          {found.toLocaleString()} of {total.toLocaleString()} found
        </Text>
        <PressableScale
          onPress={open}
          accessibilityRole="button"
          accessibilityLabel="Open the Lexicon"
          hitSlop={8}
          style={[styles.openPill, { backgroundColor: theme.badgeBg }]}>
          <Gem size={13} color={theme.badgeText} />
          <Text style={[styles.openLabel, { color: theme.badgeText }]}>Open</Text>
        </PressableScale>
      </View>

      <GestureDetector gesture={panGesture}>
        <Animated.View style={styles.canvasContainer}>
          <Animated.View style={[styles.canvas, canvasStyle]}>
            {nodes.length > 0 ? (
              nodes.map((node, i) => <FloatingChip key={node.id} node={node} index={i} />)
            ) : (
              <View style={styles.emptyState}>
                <Text style={[styles.emptyText, { color: theme.secondary }]}>Singular words await...</Text>
              </View>
            )}
          </Animated.View>
        </Animated.View>
      </GestureDetector>
    </>
  );

  return hasGlass ? (
    <GlassView glassEffectStyle="regular" style={[styles.card, { backgroundColor: theme.glassTint }]}>
      {body}
    </GlassView>
  ) : (
    <View style={[styles.card, { backgroundColor: theme.solidFallback }]}>{body}</View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 30,
    borderCurve: 'continuous',
    overflow: 'hidden',
    height: 240, // Fixed height to provide a "window" into the constellation
  },
  header: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 18,
    paddingRight: 12,
    paddingTop: 12,
  },
  summary: { fontSize: 15, fontFamily: fonts.semibold },
  openPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 50,
    borderCurve: 'continuous',
  },
  openLabel: { fontSize: 14, fontFamily: fonts.semibold },
  canvasContainer: {
    flex: 1,
    overflow: 'hidden',
  },
  canvas: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    flex: 1,
  },
  emptyText: {
    fontSize: 15,
    fontFamily: fonts.medium,
  },
});
