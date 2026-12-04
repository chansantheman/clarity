import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export const WIDE_BREAKPOINT = 820;
export const DEFAULT_CONTENT_PADDING = 20;

export type PaneLayout = {
  windowWidth: number;
  windowHeight: number;
  insets: ReturnType<typeof useSafeAreaInsets>;
  /** Drawable width inside horizontal safe area insets. */
  safeWidth: number;
  /** Left content padding: `insets.left + gutter`. */
  paddingLeft: number;
  /** Right content padding: `insets.right + gutter`. */
  paddingRight: number;
  /** True on unfolded landscape (`windowWidth >= 820`) where two 360+ pt panes fit cleanly. */
  isWide: boolean;
  /** True when iOS places system chrome in a vertical side rail (~84 pt). */
  isVerticalRail: boolean;
  /** Which edge holds the vertical rail, if any. */
  railEdge: 'left' | 'right' | null;
  /** Bottom scroll clearance: compact when the tab bar moves to the side rail. */
  paddingBottom: number;
  /** Constrains single-column content on wide-ish screens (e.g. Inner Portrait) to 560 pt. */
  singleColumnStyle: { width: '100%'; maxWidth: number; alignSelf: 'center' } | undefined;
  /** Leading pane width aligned to the window center (fold) minus `insets.left`. */
  firstPaneWidth: number;
  /** Trailing pane width inside `safeWidth`. */
  secondPaneWidth: number;
};

/**
 * Centers a vertical-rail element of `itemWidth` directly under iOS 27.1's
 * status ring (~49 pt from the outer edge inside an 84 pt vertical bar).
 */
export function railEdgeOffset(inset: number, itemWidth: number): number {
  const centerFromEdge = Math.max(inset / 2 + 7, itemWidth / 2 + 8);
  return Math.max(8, centerFromEdge - itemWidth / 2);
}

/**
 * Responsive layout metrics that handle asymmetric horizontal safe areas
 * (such as iPhone Duo's 84 pt vertical system bar) and two-pane splits.
 */
export function usePaneLayout(gutter = DEFAULT_CONTENT_PADDING): PaneLayout {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  const safeWidth = Math.max(0, windowWidth - insets.left - insets.right);
  const isWide = windowWidth >= WIDE_BREAKPOINT;
  const isVerticalRail = insets.right >= 60 || insets.left >= 60;
  const railEdge: 'left' | 'right' | null = isVerticalRail
    ? insets.left >= 60 && insets.right < 60
      ? 'left'
      : 'right'
    : null;
  const paddingBottom = isVerticalRail ? Math.max(insets.bottom, 16) + 24 : 140;
  const singleColumnStyle =
    !isWide && safeWidth > 580 ? ({ width: '100%', maxWidth: 560, alignSelf: 'center' } as const) : undefined;

  // Split at the window's physical midpoint so the divider lands on the fold
  // when full-screen on iPhone Duo, while remaining harmless in Split View.
  const rawFirst = windowWidth / 2 - insets.left;
  const firstPaneWidth = Math.max(0, Math.min(safeWidth, rawFirst));
  const secondPaneWidth = Math.max(0, safeWidth - firstPaneWidth);

  return {
    windowWidth,
    windowHeight,
    insets,
    safeWidth,
    paddingLeft: insets.left + gutter,
    paddingRight: insets.right + gutter,
    paddingBottom,
    isWide,
    isVerticalRail,
    railEdge,
    singleColumnStyle,
    firstPaneWidth,
    secondPaneWidth,
  };
}
