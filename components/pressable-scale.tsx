import { forwardRef } from 'react';
import { Pressable, type PressableProps, type View, type ViewStyle, type StyleProp } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

import { PRESS_SCALE, spring } from '@/constants/motion';

/**
 * The app's one press response.
 *
 * **Scale, never opacity.** Opacity says *disabled*; scale says *pressed*. And
 * opacity is the single property this codebase already knows conflicts with
 * Liquid Glass — a `GlassView` beneath an ancestor with animated opacity
 * renders empty on iOS. Before this hook existed the app used five different
 * opacity values (0.6, 0.7, 0.72, 0.8, 0.85) for the same gesture across
 * thirteen call sites, which reads as inconsistency long before anyone can name
 * why.
 *
 * **`active` exists because glass has its own answer.** iOS 26's
 * `isInteractive` glass supplies a native press response — a specular shift and
 * a slight swell — that is better than anything we can draw, and doubling it
 * with a scale makes the control feel loose. So every call site passes
 * `active={!hasGlass}`: glass paths keep the native response, solid fallbacks
 * (Android, and iOS before 26) get the spring.
 *
 * Spring rather than timing so it stays interruptible: a fast double tap must
 * catch the scale mid-flight instead of queueing behind it.
 */
export function usePressScale(active = true) {
  const scale = useSharedValue(1);

  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  const onPressIn = () => {
    if (active) scale.value = withSpring(PRESS_SCALE, spring.press);
  };
  const onPressOut = () => {
    if (active) scale.value = withSpring(1, spring.press);
  };

  return { style, onPressIn, onPressOut };
}

export type PressableScaleProps = PressableProps & {
  /** False on a glass path, where the native interactive response already
   * answers the touch. */
  active?: boolean;
  style?: StyleProp<ViewStyle>;
};

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/**
 * `Pressable` with the app's press response already attached.
 *
 * The transform goes on the Pressable ITSELF, not on a wrapper view. A wrapper
 * would become the flex child, silently stranding every caller whose style
 * carries layout — `flex: 1` on the session control pill, `width: '48%'` on a
 * chapter tile, `alignSelf` on a text link. Keeping it to one node means this
 * component is a drop-in for `Pressable` with no layout consequences at all.
 */
export const PressableScale = forwardRef<View, PressableScaleProps>(function PressableScale(
  { active = true, style, children, onPressIn, onPressOut, ...rest },
  ref,
) {
  const press = usePressScale(active);

  return (
    <AnimatedPressable
      ref={ref}
      style={[style, press.style]}
      onPressIn={(event) => {
        press.onPressIn();
        onPressIn?.(event);
      }}
      onPressOut={(event) => {
        press.onPressOut();
        onPressOut?.(event);
      }}
      {...rest}>
      {children}
    </AnimatedPressable>
  );
});
