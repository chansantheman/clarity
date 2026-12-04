import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { VerticalBarEdge } from '@/modules/vertical-bar';

export type { VerticalBarEdge };

/** The iPhone Duo vertical rail adds ~84pt to a side safe-area inset; no other
 * pose or device puts more than a notch or home-indicator's worth there. */
const RAIL_INSET_MIN = 60;

/**
 * Which screen edge holds the iPhone Duo vertical rail (`'none'` everywhere
 * else).
 *
 * Derived from the same safe-area insets the layout already reads, in the same
 * render. The native `verticalBarEdge` trait (modules/vertical-bar) arrives
 * asynchronously, ~300ms after the insets do, so reading it left a third
 * relayout pass on every rotation: window size, then insets, then edge, with
 * the app briefly rendering a rail edge that had no inset behind it (measured
 * on device; see the [rot] trace in git history). Insets and edge now move
 * together, so a rotation is two passes instead of three.
 */
export function useVerticalBarEdge(): VerticalBarEdge {
  const insets = useSafeAreaInsets();
  if (insets.right >= RAIL_INSET_MIN) return 'trailing';
  if (insets.left >= RAIL_INSET_MIN) return 'leading';
  return 'none';
}
