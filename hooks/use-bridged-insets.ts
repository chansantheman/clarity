import { useEffect, useReducer } from 'react';
import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export type Insets = { top: number; bottom: number; left: number; right: number };

/** How long a resized window may keep its remembered insets before the live
 * values are trusted anyway (the live insets can legitimately equal the old). */
const STALE_TIMEOUT_MS = 500;

// Shared by every caller so the whole tree agrees within a render pass.
const shared: {
  poseKey: string | null;
  stale: boolean;
  liveAtFlip: Insets;
  settled: Record<string, Insets>;
} = { poseKey: null, stale: false, liveAtFlip: { top: 0, bottom: 0, left: 0, right: 0 }, settled: {} };

const same = (a: Insets, b: Insets) =>
  a.top === b.top && a.bottom === b.bottom && a.left === b.left && a.right === b.right;

/**
 * Safe-area insets, bridged across a window resize (rotate, fold, unfold).
 *
 * The window size reaches JS first; the safe-area insets arrive only when the
 * OS rotation animation ends (measured on iPhone Duo with a 60fps screen
 * recording: ~115ms of frames with the new window size and the old insets).
 * Everything derived from them (header padding, the Duo rail versus the bottom
 * tab bar, bottom clearance) rendered in the old pose and then snapped.
 *
 * After the window size changes, this keeps the insets last settled at that
 * exact window size until the live ones change. All four edges move together,
 * so the rail edge derived from them can never disagree with the padding.
 * A window size never seen before (first rotation after launch) uses the live
 * values, so behavior there is unchanged.
 */
export function useBridgedInsets(): Insets {
  const live = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [, bump] = useReducer((n: number) => n + 1, 0);
  const poseKey = `${Math.round(width)}x${Math.round(height)}`;

  if (shared.poseKey !== poseKey) {
    shared.poseKey = poseKey;
    shared.stale = true;
    shared.liveAtFlip = { top: live.top, bottom: live.bottom, left: live.left, right: live.right };
  } else if (shared.stale && !same(live, shared.liveAtFlip)) {
    shared.stale = false;
  }
  if (!shared.stale) {
    shared.settled[poseKey] = { top: live.top, bottom: live.bottom, left: live.left, right: live.right };
  }

  useEffect(() => {
    if (!shared.stale) return;
    const id = setTimeout(() => {
      shared.stale = false;
      bump();
    }, STALE_TIMEOUT_MS);
    return () => clearTimeout(id);
  }, [poseKey, live.top, live.bottom, live.left, live.right]);

  const remembered = shared.settled[poseKey];
  return shared.stale && remembered ? remembered : live;
}
