import { GlassView, isLiquidGlassAvailable, ProgressiveBlur } from 'expo-glass-effect';
import * as Haptics from 'expo-haptics';
import { Flame } from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import { Dimensions, StyleSheet, Text, useColorScheme, View } from 'react-native';
import Animated, {
  Easing,
  Extrapolation,
  interpolate,
  interpolateColor,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { palette } from '@/constants/colors';
import { fonts } from '@/constants/fonts';
import { metricColors } from '@/constants/metrics';
import { BEAT_LONG_MS, spring, timing } from '@/constants/motion';
import { sessionColors } from '@/constants/session-theme';

const { width, height } = Dimensions.get('window');

const THEME = {
  light: {
    glassTint: 'rgba(255,255,255,0.45)',
    solidFallback: 'rgba(255,255,255,0.96)',
    secondary: '#77777E',
    badgeBg: '#E5E5EA',
    badgeText: '#000',
  },
  dark: {
    glassTint: 'rgba(10,10,12,0.55)',
    solidFallback: 'rgba(26,26,30,0.96)',
    secondary: '#9E9EA6',
    badgeBg: '#2C2C2E',
    badgeText: '#FFF',
  },
} as const;

// Represents the four states of the Hearth
function heatColor(level: number, scheme: 'light' | 'dark') {
  'worklet';
  return interpolateColor(
    level,
    [0, 1, 2, 3],
    [
      '#FF3B30', // Ember (Red)
      '#FF6A00', // Campfire (Orange)
      sessionColors[scheme].warn, // Furnace (Gold)
      sessionColors[scheme].accent, // Supernova (Blue)
    ]
  );
}

// -----------------------------------------------------------------------------
// The Flame Orb (Visualizer)
// -----------------------------------------------------------------------------
function AnimatedFlame({ heatLevel, size = 48 }: { heatLevel: Animated.SharedValue<number>; size?: number }) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  
  const style = useAnimatedStyle(() => {
    return {
      width: size,
      height: size,
      borderRadius: size / 2,
      backgroundColor: heatColor(heatLevel.value, scheme),
      transform: [
        { scale: interpolate(heatLevel.value, [0, 3], [1, 1.4], Extrapolation.CLAMP) },
      ],
      shadowColor: heatColor(heatLevel.value, scheme),
      shadowOpacity: interpolate(heatLevel.value, [0, 3], [0.4, 0.9]),
      shadowRadius: interpolate(heatLevel.value, [0, 3], [8, 24]),
      shadowOffset: { width: 0, height: 0 },
    };
  });

  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View style={style} />
      <Flame size={size * 0.5} color="#FFF" style={{ position: 'absolute' }} strokeWidth={2.5} />
    </View>
  );
}

// -----------------------------------------------------------------------------
// The Full-Screen Fueling Ceremony
// -----------------------------------------------------------------------------
type Spark = { id: string; word: string; x: number; y: number; delay: number };

export function FuelingCeremony({
  words,
  onComplete,
}: {
  words: string[];
  onComplete: () => void;
}) {
  const reduceMotion = useReducedMotion();
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';

  // State
  const [sparks, setSparks] = useState<Spark[]>([]);
  
  // Shared Values
  const stage = useSharedValue(0); // 0 = enter, 1 = drop, 2 = clear
  const heat = useSharedValue(0); // Grows as words hit
  
  useEffect(() => {
    if (reduceMotion) {
      onComplete();
      return;
    }

    // Cap the visual words to 40 for 60fps performance
    const sample = words.slice(0, 40);
    const generated: Spark[] = sample.map((w, i) => ({
      id: `spark-${i}`,
      word: w,
      x: Math.random() * (width - 60) + 30, // Random X across screen
      y: Math.random() * (height * 0.6) + 100, // Random Y in top 60%
      delay: Math.random() * 600, // Random drop stagger
    }));
    setSparks(generated);

    // Sequence Choreography
    stage.value = withSequence(
      withTiming(0, { duration: 0 }), // Reset
      // 1. The Held Beat (Words hang in zero gravity)
      withDelay(BEAT_LONG_MS, 
        // 2. The Funnel (Words drop)
        withTiming(1, { duration: 900, easing: Easing.in(Easing.cubic) }, () => {
          // 3. The Clear
          stage.value = withTiming(2, timing.screen, () => {
            runOnJS(onComplete)();
          });
        })
      )
    );
  }, [words, reduceMotion]);

  // Overlay Blur Style
  const overlayStyle = useAnimatedStyle(() => ({
    opacity: interpolate(stage.value, [1.8, 2], [1, 0], Extrapolation.CLAMP),
  }));

  // Fire Surge Style
  const fireWrapperStyle = useAnimatedStyle(() => ({
    transform: [
      { scale: interpolate(stage.value, [0, 1, 2], [0.8, 1.3, 1]) },
    ],
    opacity: interpolate(stage.value, [0, 0.2], [0, 1], Extrapolation.CLAMP),
  }));

  return (
    <Animated.View style={[StyleSheet.absoluteFill, { zIndex: 1000 }, overlayStyle]}>
      {/* Background Blur */}
      <View style={StyleSheet.absoluteFill}>
        <ProgressiveBlur
          intensity={80}
          tint={scheme}
          style={StyleSheet.absoluteFill}
        />
      </View>

      {/* The Floating Words */}
      {sparks.map((spark) => (
        <AnimatedSpark key={spark.id} spark={spark} stage={stage} heat={heat} />
      ))}

      {/* The Campfire Target */}
      <Animated.View style={[styles.targetFire, fireWrapperStyle]}>
        <AnimatedFlame heatLevel={heat} size={80} />
      </Animated.View>
    </Animated.View>
  );
}

function AnimatedSpark({
  spark,
  stage,
  heat,
}: {
  spark: Spark;
  stage: Animated.SharedValue<number>;
  heat: Animated.SharedValue<number>;
}) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  
  const style = useAnimatedStyle(() => {
    // Stage 0: Enter scale, hold position
    // Stage 1: Drop to bottom center
    
    // Using simple interpolation for the drop trajectory
    const currentY = interpolate(
      stage.value,
      [0, 0.3 + (spark.delay / 1000), 1], // Staggered drop start
      [spark.y, spark.y, height - 150],
      Extrapolation.CLAMP
    );

    const currentX = interpolate(
      stage.value,
      [0, 0.3 + (spark.delay / 1000), 1],
      [spark.x, spark.x, width / 2],
      Extrapolation.CLAMP
    );

    // Enter with scale
    const scale = interpolate(stage.value, [0, 0.1], [0.5, 1], Extrapolation.CLAMP) * 
                  interpolate(stage.value, [0.8, 1], [1, 0], Extrapolation.CLAMP); // Shrink into fire

    return {
      position: 'absolute',
      left: currentX - 40,
      top: currentY - 20,
      transform: [{ scale }],
    };
  });

  // Haptic collision detection
  const hasHit = useSharedValue(false);
  useAnimatedStyle(() => {
    if (stage.value > 0.8 && !hasHit.value) {
      // It's close to the fire
      hasHit.value = true;
      heat.value = withSpring(heat.value + 0.1, spring.settle);
      
      // We stagger the haptics so it doesn't just buzz randomly
      runOnJS(Haptics.impactAsync)(Haptics.ImpactFeedbackStyle.Light);
      
      // If it's one of the last sparks, upgrade the fire completely
      if (stage.value > 0.98) {
        runOnJS(Haptics.notificationAsync)(Haptics.NotificationFeedbackType.Success);
      }
    }
    return {};
  });

  return (
    <Animated.View style={[style, styles.sparkPill, { backgroundColor: THEME[scheme].badgeBg }]}>
      <Text style={[styles.sparkText, { color: THEME[scheme].badgeText }]} numberOfLines={1}>
        {spark.word}
      </Text>
    </Animated.View>
  );
}


// -----------------------------------------------------------------------------
// The Hearth Card (Home Screen)
// -----------------------------------------------------------------------------
export type HearthCardProps = {
  wordsSpokenInLast72Hours: number;
};

export function HearthCard({ wordsSpokenInLast72Hours }: HearthCardProps) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const theme = THEME[scheme];
  const hasGlass = isLiquidGlassAvailable();

  // Convert words to a 0-3 heat level
  const heatLevel = useSharedValue(0);
  
  useEffect(() => {
    let targetHeat = 0;
    if (wordsSpokenInLast72Hours > 3000) targetHeat = 3;
    else if (wordsSpokenInLast72Hours > 1000) targetHeat = 2;
    else if (wordsSpokenInLast72Hours > 200) targetHeat = 1;
    
    heatLevel.value = withTiming(targetHeat, timing.ceremony);
  }, [wordsSpokenInLast72Hours, heatLevel]);

  const body = (
    <View style={styles.cardBody}>
      <View style={styles.copy}>
        <Text style={[styles.title, { color: palette[scheme].foreground }]}>The Hearth</Text>
        <Text style={[styles.subtitle, { color: theme.secondary }]}>
          {wordsSpokenInLast72Hours.toLocaleString()} words fueling your fire
        </Text>
      </View>
      <AnimatedFlame heatLevel={heatLevel} size={56} />
    </View>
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
    padding: 20,
    overflow: 'hidden',
  },
  cardBody: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  copy: {
    flex: 1,
    gap: 4,
  },
  title: {
    fontSize: 22,
    fontFamily: fonts.bold,
    letterSpacing: -0.3,
  },
  subtitle: {
    fontSize: 15,
    fontFamily: fonts.regular,
  },
  targetFire: {
    position: 'absolute',
    bottom: 110,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sparkPill: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
    width: 80,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
  sparkText: {
    fontSize: 14,
    fontFamily: fonts.bold,
  },
});
