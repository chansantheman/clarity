import { useCallback, useRef, useState, type ReactNode } from 'react';
import { useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

type ClearOfSidesProps = {
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
};

/**
 * Pads presented modals/sheets only where their window frame actually overlaps
 * horizontal safe-area insets (e.g. iPhone Duo's outer-display vertical bar),
 * without shrinking centered floating modals on the inner display.
 */
export function ClearOfSides({ style, children }: ClearOfSidesProps) {
  const { width: windowWidth } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const ref = useRef<View>(null);
  const [frame, setFrame] = useState<{ x: number; width: number } | null>(null);

  const measure = useCallback(() => {
    ref.current?.measureInWindow((x, _y, width) => {
      if (width) {
        setFrame((was) => (was?.x === x && was?.width === width ? was : { x, width }));
      }
    });
  }, []);

  const x = frame?.x ?? 0;
  const width = frame?.width ?? windowWidth;
  const paddingLeft = Math.max(0, insets.left - x);
  const paddingRight = Math.max(0, x + width - (windowWidth - insets.right));

  return (
    <View
      ref={ref}
      onLayout={measure}
      style={[{ flex: 1, paddingLeft, paddingRight }, style]}>
      {children}
    </View>
  );
}
