import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { spacing, TAB_BAR_BOTTOM_CLEARANCE } from '@/constants/theme';
import { useVerticalBarEdge, type VerticalBarEdge } from '@/hooks/use-vertical-bar';

export type ScreenSafeInsets = {
  top: number;
  bottom: number;
  left: number;
  right: number;
  /** Raw safe area insets straight from react-native-safe-area-context. */
  raw: { top: number; bottom: number; left: number; right: number };
  /** Active iPhone Duo vertical rail edge, or `'none'`. */
  railEdge: VerticalBarEdge;
  /** Bottom scroll padding for tab screens: clears the horizontal tab bar when
   * docked at the bottom, or just the bottom safe area when tabs move to the rail. */
  tabBarBottomInset: number;
};

/**
 * Full-bleed safe-area insets for Clarity screens.
 *
 * Screens stay full-bleed (`flex: 1`) so scrolling content and horizontal rows
 * can overflow under the safe areas and iPhone Duo's vertical rail. Resting
 * content pads inward by these insets so nothing starts obscured by the status
 * bar, home indicator, or vertical rail chrome.
 */
export function useScreenInsets(): ScreenSafeInsets {
  const raw = useSafeAreaInsets();
  const railEdge = useVerticalBarEdge();

  // Side insets are applied natively by the SafeAreaView in app/_layout.tsx, so
  // screens inside it must not pad for them again. They are 0 here by design;
  // `raw` still carries the real values for chrome that is positioned against
  // the window edge (the Duo rail capsule).
  const tabBarBottomInset =
    railEdge === 'none'
      ? Math.max(raw.bottom + TAB_BAR_BOTTOM_CLEARANCE, spacing.xxxxl + spacing.xxxxl)
      : raw.bottom + spacing.xxxl;

  return {
    top: raw.top,
    bottom: raw.bottom,
    left: 0,
    right: 0,
    raw,
    railEdge,
    tabBarBottomInset,
  };
}
