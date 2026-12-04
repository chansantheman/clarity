import { useId, useMemo } from 'react';
import { StyleSheet, Text, useColorScheme, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Path, RadialGradient, Stop } from 'react-native-svg';

import { BADGE_ICON } from '@/constants/badge-icons';
import { HOLO_SWEEP, badgeArt, barColor, rimRamp } from '@/constants/badge-art';
import { fonts } from '@/constants/fonts';
import { metricColors } from '@/constants/metrics';
import { VOICEPRINT_BARS, voiceprint, type Badge } from '@/lib/badges';

import { bloomPath, inscribedRadius } from './pin-shape';

/**
 * A badge, as a collectible enamel pin whose face is a voiceprint.
 *
 * ## Why a pin, and why a voiceprint
 *
 * The app's one uncopyable property is that a chapter is only banked when the
 * recognizer hears you *say it*, so the reward is made of the thing you did: the
 * face carries a bar field in the same vocabulary as the speech ribbon
 * (`components/session/speech-ribbon.tsx`) that watched you read. Earning it plays
 * those bars rising into place — motion that explains where the object came from,
 * which is the bar `docs/plan/06-design-philosophy.md` §4 principle 5 sets.
 *
 * A pin rather than a medal or a plaque because a pin is a *collectible*: hard
 * enamel, a raised metal ridge between colour fields, a domed gloss. It reads as
 * an object at 100pt in the grid and holds up at 220pt in the ceremony.
 *
 * ## How it is built
 *
 * SVG for the geometry (silhouette, rim, banner, enamel field) because those are
 * static and `react-native-svg` is already a dependency. React Native views for
 * everything that MOVES — bars, gloss, specular sweep, dim — because Reanimated
 * drives those on the UI thread and animating SVG props is both slower and worse.
 *
 * Layer order, bottom to top:
 *
 *   1. metal bloom — the rim, lit top-left and shaded bottom-right
 *   2. enamel bloom — the field, inset by the rim's width
 *   3. voiceprint bars, mirrored about the centre line
 *   4. the banner, with the mark engraved on it
 *   5. gloss — the domed highlight, which is what says "glass over colour"
 *   6. the specular sweep, parked off-canvas until the pin is struck
 *   7. the dim scrim, for a pin that has not been lit yet
 */

export type Tilt = { x: number; y: number };

export type BadgeSealProps = {
  badge: Badge;
  size: number;
  /** −1..1 per axis. Drives the gloss and the bars' parallax. Absent parks the
   * highlight at a flattering angle, which is the grid case. */
  tilt?: SharedValue<Tilt>;
  /**
   * 0 = struck but unlit, 1 = fully lit. The ceremony ramps it while the sweep
   * crosses, so the pin comes alive as the light passes over it.
   */
  lit?: SharedValue<number>;
  /** 0..1 sends the specular highlight across the face. */
  sweep?: SharedValue<number>;
  /**
   * 0..1 raises the voiceprint bars from the baseline. Absent means fully raised.
   * The ceremony animates it, and each bar lags the one before it, so the field
   * fills left to right like a phrase being spoken.
   */
  reveal?: SharedValue<number>;
  style?: StyleProp<ViewStyle>;
};

/** Layout, all as fractions of the pin's size, so one set of numbers works at
 * every size the app draws. */
const GEO = {
  /** Rim thickness. */
  rim: 0.055,
  /** Where the bar field's centre line sits — above centre, to leave the banner
   * room without squashing the waveform. */
  waveCentre: 0.42,
  /** Half-height of the tallest bar. Kept so the field's lower edge clears the
   * banner with a visible gap — bars that die behind the ribbon read as clipped
   * rather than as a waveform. */
  waveReach: 0.17,
  /** Width of the bar field. */
  waveWidth: 0.58,
  /** Bar width as a fraction of the slot, so the gaps scale with the bars. At
   * 0.62 the gap is a little over half a bar — enough to separate them, not
   * enough to turn the field into a picket fence. */
  barFill: 0.62,
  /** Banner geometry. Narrower than the field it sits under, so it reads as a
   * ribbon laid across the pin rather than a second plate. */
  bannerTop: 0.62,
  bannerHeight: 0.185,
  bannerWidth: 0.64,
} as const;

/** How far the gloss and the bars slide at full tilt. The spread between them is
 * the depth cue — a matched slide reads as a sticker. */
const PARALLAX = { gloss: 0.12, wave: 0.03, banner: 0.018 } as const;

export function BadgeSeal({ badge, size, tilt, lit, sweep, reveal, style }: BadgeSealProps) {
  const art = badgeArt(badge);
  const ramp = useMemo(() => rimRamp(badge), [badge]);
  const bar = useMemo(() => barColor(badge), [badge]);
  // Gradient ids must be unique per mounted instance or two pins on screen share
  // one gradient and the second renders with the first's colours.
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');

  const bars = useMemo(() => voiceprint(badge.id, VOICEPRINT_BARS), [badge.id]);

  const restTilt = useSharedValue<Tilt>({ x: 0.24, y: -0.14 });
  const restLit = useSharedValue(1);
  const restSweep = useSharedValue(0);
  const restReveal = useSharedValue(1);

  const t = tilt ?? restTilt;
  const light = lit ?? restLit;
  const strike = sweep ?? restSweep;
  const rise = reveal ?? restReveal;

  const rim = size * GEO.rim;
  const outer = useMemo(() => bloomPath(size), [size]);
  const inner = useMemo(() => bloomPath(size, rim, 0.55), [rim, size]);
  const field = useMemo(() => inscribedRadius(size, rim, 0.55), [rim, size]);

  const waveWidth = size * GEO.waveWidth;
  const slot = waveWidth / bars.length;
  const barWidth = Math.max(1.5, slot * GEO.barFill);

  const glossStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: t.value.x * size * PARALLAX.gloss },
      { translateY: t.value.y * size * PARALLAX.gloss },
    ],
    // A lit pin is glossier. An unlit one is dead enamel.
    opacity: 0.35 + light.value * 0.65,
  }));

  const waveStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: -t.value.x * size * PARALLAX.wave },
      { translateY: -t.value.y * size * PARALLAX.wave },
    ],
  }));

  const bannerStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: -t.value.x * size * PARALLAX.banner },
      { translateY: -t.value.y * size * PARALLAX.banner },
    ],
  }));

  const sweepStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: interpolate(strike.value, [0, 1], [-size * 1.15, size * 1.15]) },
      { rotate: '-18deg' },
    ],
    opacity: strike.value > 0 && strike.value < 1 ? 1 : 0,
  }));

  const dimStyle = useAnimatedStyle(() => ({ opacity: (1 - light.value) * 0.66 }));

  return (
    <View style={[{ width: size, height: size }, style]}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Defs>
          {/* The rim, as polished metal: near-white specular edge at the top-left,
              saturated mid, dark shadow edge at the bottom-right. The stops are
              computed mixes of the division's own colours (`rimRamp`) — stop alpha
              cannot do this, because gradient stops go translucent rather than
              compositing over what is beneath them. */}
          <LinearGradient id={`metal${uid}`} x1="10%" y1="0%" x2="90%" y2="100%">
            <Stop offset="0" stopColor={ramp[0]} />
            <Stop offset="0.24" stopColor={ramp[1]} />
            <Stop offset="0.62" stopColor={ramp[2]} />
            <Stop offset="1" stopColor={ramp[3]} />
          </LinearGradient>
          {/* The enamel field, deepest at the bottom-right where the rim shades
              it. */}
          <LinearGradient id={`enamel${uid}`} x1="18%" y1="4%" x2="86%" y2="100%">
            <Stop offset="0" stopColor={art.base[0]} stopOpacity="1" />
            <Stop offset="1" stopColor={art.base[1]} stopOpacity="1" />
          </LinearGradient>
          {/* A pool of the division's highlight colour under the waveform, so the
              bars sit in light rather than on flat colour. */}
          <RadialGradient id={`pool${uid}`} cx="34%" cy="26%" r="58%">
            <Stop offset="0" stopColor={art.blob[0]} stopOpacity="0.5" />
            <Stop offset="1" stopColor={art.blob[1]} stopOpacity="0" />
          </RadialGradient>
        </Defs>

        <Path d={outer} fill={`url(#metal${uid})`} />
        {/* A hairline of shadow around the silhouette. Without it the lobes bleed
            into the screen and the pin reads as a soft sticker rather than a
            struck object with an edge. */}
        <Path d={outer} fill="none" stroke="rgba(0,0,0,0.28)" strokeWidth={Math.max(0.75, size * 0.007)} />
        <Path d={inner} fill={`url(#enamel${uid})`} />
        <Path d={inner} fill={`url(#pool${uid})`} />
        {/* Inner shadow where the enamel meets the metal — the enamel is poured
            INTO a recess, so its edge is in shade. This is the single cheapest
            thing that makes the two materials look like two materials. */}
        <Path
          d={inner}
          fill="none"
          stroke="rgba(0,0,0,0.3)"
          strokeWidth={Math.max(1, size * 0.022)}
        />
      </Svg>

      {/* The voiceprint. Plain views so each bar can be animated on the UI
          thread; mirrored about the centre line, which is what makes it read as a
          waveform rather than a chart. */}
      <Animated.View style={[StyleSheet.absoluteFill, waveStyle]} pointerEvents="none">
        {bars.map((level, index) => (
          <Bar
            key={index}
            index={index}
            count={bars.length}
            level={level}
            size={size}
            slot={slot}
            width={barWidth}
            waveWidth={waveWidth}
            color={bar}
            reveal={rise}
          />
        ))}
      </Animated.View>

      {/* The banner: a raised metal ribbon with the mark engraved on it. Pins
          nearly always have one, and it is what gives the mark somewhere to live
          that isn't on top of the waveform. */}
      <Animated.View
        style={[
          styles.banner,
          {
            top: size * GEO.bannerTop,
            height: size * GEO.bannerHeight,
            width: size * GEO.bannerWidth,
            left: (size * (1 - GEO.bannerWidth)) / 2,
            borderRadius: (size * GEO.bannerHeight) / 2,
            // The same metal ramp as the rim, so the banner is the same material
            // rather than a third one.
            experimental_backgroundImage: `linear-gradient(168deg, ${ramp[0]} 0%, ${ramp[1]} 38%, ${ramp[2]} 100%)`,
            borderWidth: Math.max(0.75, size * 0.006),
            borderColor: 'rgba(0,0,0,0.22)',
          },
          bannerStyle,
        ]}
        pointerEvents="none">
        <Mark badge={badge} size={size} />
      </Animated.View>

      {/* Gloss, sweep and dim live inside the enamel's inscribed circle, so they
          never spill onto the metal rim or leak out of the bloom's valleys. */}
      <View
        style={[
          styles.field,
          {
            top: size / 2 - field,
            left: size / 2 - field,
            width: field * 2,
            height: field * 2,
            borderRadius: field,
          },
        ]}
        pointerEvents="none">
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            {
              experimental_backgroundImage: `radial-gradient(ellipse ${size * 0.9}px ${size * 0.62}px at 26% 4%, rgba(255,255,255,0.52) 0%, rgba(255,255,255,0.14) 44%, transparent 72%)`,
            },
            glossStyle,
          ]}
        />
        <Animated.View
          style={[
            styles.sweep,
            { left: 0, width: size * 0.7, experimental_backgroundImage: HOLO_SWEEP },
            sweepStyle,
          ]}
        />
        <Animated.View style={[StyleSheet.absoluteFill, styles.dim, dimStyle]} />
      </View>
    </View>
  );
}

/**
 * One bar of the voiceprint.
 *
 * `reveal` runs 0→1 across the whole field and each bar reads a *window* of it,
 * so bar 0 finishes rising before bar 15 starts. That staggering is the earn
 * animation: the field fills left to right, the way a phrase is spoken.
 */
function Bar({
  index,
  count,
  level,
  size,
  slot,
  width,
  waveWidth,
  color,
  reveal,
}: {
  index: number;
  count: number;
  level: number;
  size: number;
  slot: number;
  width: number;
  waveWidth: number;
  color: string;
  reveal: SharedValue<number>;
}) {
  const full = size * GEO.waveReach * 2 * level;
  const centre = size * GEO.waveCentre;
  const left = (size - waveWidth) / 2 + slot * index + (slot - width) / 2;
  // Each bar gets its own slice of the reveal, overlapping its neighbours so the
  // fill is continuous rather than a row of separate pops.
  const start = (index / count) * 0.55;
  const end = start + 0.45;

  const style = useAnimatedStyle(() => {
    const local = interpolate(reveal.value, [start, end], [0, 1], 'clamp');
    const height = Math.max(width, full * local);
    return {
      height,
      top: centre - height / 2,
      opacity: 0.35 + local * 0.65,
    };
  });

  return (
    <Animated.View
      style={[
        styles.bar,
        { left, width, borderRadius: width / 2, backgroundColor: color },
        style,
      ]}
    />
  );
}

/**
 * The mark on the banner.
 *
 * Territory pins are typographic — `GEN` reads across a room where a tiny book
 * glyph does not, and it distinguishes all 66 books with no extra art. Everything
 * else takes its numeral or its icon. Either way it is engraved: a dark copy a
 * hair below a light one is how a stamped surface catches light.
 */
function Mark({ badge, size }: { badge: Badge; size: number }) {
  const ink = 'rgba(28,20,10,0.92)';
  const emboss = 'rgba(255,255,255,0.5)';

  if (badge.mark.kind === 'text') {
    const text = badge.mark.text;
    const fontSize = size * (text.length >= 5 ? 0.095 : text.length >= 4 ? 0.11 : 0.13);
    return (
      <View>
        <Text
          style={[styles.markText, { fontSize, color: emboss, transform: [{ translateY: 1 }] }]}
          numberOfLines={1}>
          {text}
        </Text>
        <Text
          style={[StyleSheet.absoluteFill, styles.markText, { fontSize, color: ink }]}
          numberOfLines={1}>
          {text}
        </Text>
      </View>
    );
  }

  const Icon = BADGE_ICON[badge.mark.icon];
  const glyph = Math.max(10, Math.round(size * 0.13));
  return (
    <View>
      <View style={{ transform: [{ translateY: 1 }] }}>
        <Icon size={glyph} color={emboss} strokeWidth={2.4} />
      </View>
      <View style={StyleSheet.absoluteFill}>
        <Icon size={glyph} color={ink} strokeWidth={2.4} />
      </View>
    </View>
  );
}

/**
 * An unearned badge: the pin as an unstruck blank.
 *
 * The same silhouette, in the surface's own greys, with the voiceprint drawn flat
 * along the centre line — the shape of something not yet said. The criterion is
 * rendered by the caller as the caption, always, because a badge whose
 * requirement is hidden is a nag (`docs/plan/03-product-ux.md` §5.6).
 *
 * Deliberately not a padlock and not a dashed box: it is recognizably the same
 * object, waiting.
 */
export function BadgeGhost({
  badge,
  size,
  style,
}: {
  badge: Badge;
  size: number;
  style?: StyleProp<ViewStyle>;
}) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const metric = metricColors[scheme];
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');

  const rim = size * GEO.rim;
  const outer = useMemo(() => bloomPath(size), [size]);
  const inner = useMemo(() => bloomPath(size, rim, 0.55), [rim, size]);
  const bars = useMemo(() => voiceprint(badge.id, VOICEPRINT_BARS), [badge.id]);

  const waveWidth = size * GEO.waveWidth;
  const slot = waveWidth / bars.length;
  const barWidth = Math.max(1.5, slot * GEO.barFill);
  const flat = Math.max(1.5, barWidth);

  const edge = scheme === 'dark' ? 'rgba(255,255,255,0.16)' : 'rgba(17,17,20,0.13)';
  const field = scheme === 'dark' ? 'rgba(255,255,255,0.05)' : 'rgba(17,17,20,0.045)';

  return (
    <View style={[{ width: size, height: size }, style]}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id={`ghost${uid}`} x1="12%" y1="0%" x2="88%" y2="100%">
            <Stop offset="0" stopColor={metric.label} stopOpacity="0.3" />
            <Stop offset="1" stopColor={metric.label} stopOpacity="0.12" />
          </LinearGradient>
        </Defs>
        <Path d={outer} fill={`url(#ghost${uid})`} />
        <Path d={inner} fill={field} />
      </Svg>

      {/* Flat-lined: the voiceprint is there, at rest. */}
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        {bars.map((_, index) => (
          <View
            key={index}
            style={{
              position: 'absolute',
              left: (size - waveWidth) / 2 + slot * index + (slot - barWidth) / 2,
              top: size * GEO.waveCentre - flat / 2,
              width: barWidth,
              height: flat,
              borderRadius: flat / 2,
              backgroundColor: edge,
            }}
          />
        ))}
      </View>

      <View
        style={[
          styles.banner,
          {
            top: size * GEO.bannerTop,
            height: size * GEO.bannerHeight,
            width: size * GEO.bannerWidth,
            left: (size * (1 - GEO.bannerWidth)) / 2,
            borderRadius: (size * GEO.bannerHeight) / 2,
            backgroundColor: edge,
          },
        ]}
        pointerEvents="none">
        <GhostMark badge={badge} size={size} color={metric.label} />
      </View>
    </View>
  );
}

function GhostMark({ badge, size, color }: { badge: Badge; size: number; color: string }) {
  if (badge.mark.kind === 'text') {
    const text = badge.mark.text;
    const fontSize = size * (text.length >= 5 ? 0.095 : text.length >= 4 ? 0.11 : 0.13);
    return (
      <Text style={[styles.markText, { fontSize, color, opacity: 0.75 }]} numberOfLines={1}>
        {text}
      </Text>
    );
  }
  const Icon = BADGE_ICON[badge.mark.icon];
  return (
    <View style={{ opacity: 0.75 }}>
      <Icon size={Math.max(10, Math.round(size * 0.13))} color={color} strokeWidth={2.2} />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { position: 'absolute' },
  banner: {
    position: 'absolute',
    borderCurve: 'continuous',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  markText: {
    fontFamily: fonts.heavy,
    letterSpacing: 0.4,
    textAlign: 'center',
  },
  field: { position: 'absolute', overflow: 'hidden' },
  sweep: { position: 'absolute', top: '-30%', bottom: '-30%' },
  dim: { backgroundColor: '#000000' },
});
