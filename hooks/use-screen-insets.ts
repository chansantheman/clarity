import { useEffect, useReducer } from 'react';
import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  spacing,
  TAB_BAR_BOTTOM_CLEARANCE,
  VERTICAL_RAIL_CLEARANCE,
} from '@/constants/theme';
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

type Orientation = 'portrait' | 'landscape';

/** How long a flipped window may keep its remembered top inset before the live
 * value is trusted anyway (the live inset can legitimately equal the old one). */
const STALE_TOP_TIMEOUT_MS = 500;

// Shared by every caller so all screens agree within a render pass.
const topShared: {
  orientation: Orientation | null;
  stale: boolean;
  rawTopAtFlip: number;
  settled: Partial<Record<Orientation, number>>;
} = { orientation: null, stale: false, rawTopAtFlip: 0, settled: {} };

/**
 * The top inset, bridged across a rotation.
 *
 * On rotate/unfold the window size reaches JS first and the safe-area insets
 * arrive only when the OS rotation animation ends (measured on device with a
 * 60fps screen recording: ~115ms of frames with the new window size and the old
 * top inset). Headers padded by that stale value sit against the screen edge and
 * then drop below the status bar in one jump. After an orientation flip we keep
 * the last settled top inset for the new orientation until the live one changes.
 * With nothing remembered yet (first rotation after launch) the live value is
 * used, so behavior is unchanged there.
 */
function useBridgedTop(rawTop: number): number {
  const { width, height } = useWindowDimensions();
  const [, bump] = useReducer((n: number) => n + 1, 0);
  const orientation: Orientation = width > height ? 'landscape' : 'portrait';

  if (topShared.orientation !== orientation) {
    topShared.orientation = orientation;
    topShared.stale = true;
    topShared.rawTopAtFlip = rawTop;
  } else if (topShared.stale && rawTop !== topShared.rawTopAtFlip) {
    topShared.stale = false;
  }
  if (!topShared.stale) topShared.settled[orientation] = rawTop;

  useEffect(() => {
    if (!topShared.stale) return;
    const id = setTimeout(() => {
      topShared.stale = false;
      topShared.settled[topShared.orientation ?? orientation] = rawTop;
      bump();
    }, STALE_TOP_TIMEOUT_MS);
    return () => clearTimeout(id);
  }, [orientation, rawTop]);

  const remembered = topShared.settled[orientation];
  return topShared.stale && remembered !== undefined ? remembered : rawTop;
}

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
  const top = useBridgedTop(raw.top);

  const left =
    railEdge === 'leading' ? Math.max(raw.left, VERTICAL_RAIL_CLEARANCE) : raw.left;
  const right =
    railEdge === 'trailing' ? Math.max(raw.right, VERTICAL_RAIL_CLEARANCE) : raw.right;
  const tabBarBottomInset =
    railEdge === 'none'
      ? Math.max(raw.bottom + TAB_BAR_BOTTOM_CLEARANCE, spacing.xxxxl + spacing.xxxxl)
      : raw.bottom + spacing.xxxl;

  return {
    top,
    bottom: raw.bottom,
    left,
    right,
    raw,
    railEdge,
    tabBarBottomInset,
  };
}
