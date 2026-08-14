import { useEffect } from 'react';
import { Gesture } from 'react-native-gesture-handler';
import {
  Easing,
  SensorType,
  useAnimatedSensor,
  useAnimatedStyle,
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { REDUCE, spring } from '@/constants/motion';
import type { Tilt } from './badge-seal';

/**
 * Holding a badge up to the light.
 *
 * Three inputs feed one tilt, in order of precedence:
 *
 *   1. **A drag.** Always available, on every device, and the one people find by
 *      accident. It wins while the finger is down.
 *   2. **The device's own attitude**, through Reanimated's
 *      `useAnimatedSensor(SensorType.ROTATION)` — no new dependency and no config
 *      plugin; the hook ships with react-native-reanimated 4.5.0
 *      (`node_modules/react-native-reanimated/lib/typescript/hook/useAnimatedSensor.d.ts`).
 *      Physically tilting the phone turns the seal. `isAvailable` gates it, so a
 *      device or simulator without motion hardware silently falls through.
 *      UNVERIFIED: whether the iOS Simulator reports `isAvailable: false` or
 *      reports true and never updates — the drift below covers both.
 *   3. **A slow ambient drift**, so a seal sitting on screen is never dead.
 *
 * ## Why the sensor is measured against a baseline
 *
 * Absolute pitch and roll are useless here: a phone held at a comfortable reading
 * angle is already ~40° down, which would peg the tilt at its limit before the
 * user did anything. So the first sample becomes the rest position and everything
 * after it is a *delta*. Whatever way you happen to be holding the phone when the
 * badge appears is "flat", which is the only definition that feels right.
 *
 * ## Reduce Motion
 *
 * Kills the drift and the sensor entirely; a drag still works, because a drag is
 * a direct response to the user's own finger rather than motion imposed on them.
 */

/** How far the whole pin leans into the tilt, in points and degrees. Small: the
 * pin should look like it is being turned in the light, not thrown around. The
 * depth is carried by the parallax between its internal layers. */
const LEAN_PX = 7;
const LEAN_DEG = 3.5;

/** One full drift cycle. Slow enough to read as *ambient* rather than as an
 * animation that is going somewhere. The curve is `Easing.inOut(Easing.sin)`,
 * which is already the app's ambient curve — `speech-ribbon.tsx:113-114` breathes
 * on it. */
const DRIFT_MS = 4200;

/** Radians of device rotation that map to full tilt. ~0.55 rad ≈ 31°, which is
 * about as far as a wrist turns comfortably. */
const SENSOR_RANGE = 0.55;

/** How much of the tilt the sensor is allowed to own. Kept under 1 so physical
 * tilt modulates the drift rather than replacing it — the seal always has some
 * life of its own. */
const SENSOR_WEIGHT = 0.8;

function clampTo(value: number, limit: number): number {
  'worklet';
  return value < -limit ? -limit : value > limit ? limit : value;
}

/**
 * The handle: `tilt` goes to `BadgeSeal`'s `tilt` prop, `gesture` to a
 * `GestureDetector`, and `style` on the view immediately around the seal.
 * Inferred rather than declared — an explicit `ReturnType<typeof
 * useAnimatedStyle>` widens to reanimated's `DefaultStyle` and then will not go
 * back onto an `Animated.View`.
 */
export type SealTiltHandle = ReturnType<typeof useSealTilt>;

export function useSealTilt(size: number) {
  const reduced = useReducedMotion();

  const dragX = useSharedValue(0);
  const dragY = useSharedValue(0);
  /** 0 → drift/sensor owns the tilt, 1 → the finger does. Animated rather than
   * boolean so releasing hands control back smoothly instead of snapping. */
  const held = useSharedValue(0);
  const drift = useSharedValue(0);

  const rotation = useAnimatedSensor(SensorType.ROTATION, {
    adjustToInterfaceOrientation: true,
  });
  const sensorLive = rotation.isAvailable && !reduced;

  /** NaN until the first sample. See "measured against a baseline" above. */
  const baseRoll = useSharedValue(Number.NaN);
  const basePitch = useSharedValue(Number.NaN);

  useEffect(() => {
    if (reduced) {
      drift.value = 0;
      return;
    }
    drift.value = withRepeat(
      withTiming(1, { duration: DRIFT_MS, easing: Easing.inOut(Easing.sin), reduceMotion: REDUCE }),
      -1,
      true,
    );
  }, [drift, reduced]);

  const tilt = useDerivedValue<Tilt>(() => {
    // The ambient pass. X swings side to side; Y runs at half amplitude and a
    // different phase, so the motion traces a lazy figure rather than a line.
    const phase = drift.value;
    let x = (phase - 0.5) * 0.7;
    let y = Math.sin(phase * Math.PI * 2) * 0.22;

    if (sensorLive) {
      const { roll, pitch } = rotation.sensor.value;
      if (Number.isNaN(baseRoll.value)) {
        baseRoll.value = roll;
        basePitch.value = pitch;
      }
      const dx = clampTo((roll - baseRoll.value) / SENSOR_RANGE, 1);
      const dy = clampTo((pitch - basePitch.value) / SENSOR_RANGE, 1);
      x = x * (1 - SENSOR_WEIGHT) + dx * SENSOR_WEIGHT;
      y = y * (1 - SENSOR_WEIGHT) + dy * SENSOR_WEIGHT;
    }

    const grip = held.value;
    return {
      x: x * (1 - grip) + dragX.value * grip,
      y: y * (1 - grip) + dragY.value * grip,
    };
  });

  const gesture = Gesture.Pan()
    .onBegin(() => {
      held.value = withSpring(1, spring.press);
    })
    .onUpdate((event) => {
      // Half the seal's width is full deflection, so the near edge follows the
      // finger rather than lagging behind it.
      dragX.value = clampTo(event.translationX / (size * 0.5), 1);
      dragY.value = clampTo(event.translationY / (size * 0.5), 1);
    })
    .onFinalize(() => {
      // Springs, not timing, so a second grab catches it mid-flight. An object
      // that ignores your hand feels like a video of an object.
      held.value = withSpring(0, spring.settle);
      dragX.value = withSpring(0, spring.settle);
      dragY.value = withSpring(0, spring.settle);
    });

  /**
   * The tilt, as a 2D transform.
   *
   * It started as `perspective` + `rotateX` + `rotateY`, which is the obvious way
   * to do this and does not work here: a 3D-rotated view containing an SVG gets
   * clipped along a straight line partway across its own face on iOS — the pin
   * rendered with a triangular wedge missing. Giving the view explicit bounds did
   * not fix it; the clip is the 3D projection, not the layout.
   *
   * So the depth comes from PARALLAX instead, and it is better anyway. Every layer
   * inside the pin — the two holographic bands, the gloss, the bars, the mark —
   * slides at a different rate off this same tilt value, which is the cue the eye
   * actually reads as a curved surface. What is left here is the small part 2D can
   * do honestly: a slight lean, and a lift toward the light.
   */
  const style = useAnimatedStyle(() => ({
    transform: [
      { translateX: tilt.value.x * LEAN_PX },
      { translateY: tilt.value.y * LEAN_PX * 0.6 },
      { rotateZ: `${tilt.value.x * LEAN_DEG}deg` },
      { scale: 1 + Math.abs(tilt.value.x) * 0.012 },
    ],
  }));

  return { tilt, gesture, style };
}
