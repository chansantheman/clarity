import { useEffect, useState } from 'react';
import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { getDuoFoldState, subscribeDuoFold, type DuoFoldState } from '../modules/duo-fold';

export type DuoFoldInfo = DuoFoldState & {
  /** Partially folded with a horizontal fold (top half raised, bottom half flat). */
  isTabletop: boolean;
  /** Partially folded with a vertical fold (left/right book pages). */
  isBookFold: boolean;
  /** Bottom Y coordinate of any active occlusion (Dynamic Island / status ring) in the vertical rail. */
  railOcclusionBottom: number;
};

/**
 * Live iPhone Duo fold, hinge, and reserved-region state backed by `modules/duo-fold`.
 * Safe no-op on non-foldable devices and prior to native rebuilds.
 */
export function useDuoFold(): DuoFoldInfo {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [state, setState] = useState<DuoFoldState>(() => getDuoFoldState());

  useEffect(() => {
    setState(getDuoFoldState());
    return subscribeDuoFold(setState);
  }, [width, height, insets.left, insets.right, insets.top, insets.bottom]);

  const div = state.division;
  const isTabletop = Boolean(div?.isActive && div.width > div.height);
  const isBookFold = Boolean(div?.isActive && div.height > div.width);

  const railOcclusionBottom = (state.occlusions ?? []).reduce((maxY, region) => {
    if (!region.isActive) return maxY;
    return Math.max(maxY, region.y + region.height);
  }, 0);

  return {
    ...state,
    isTabletop,
    isBookFold,
    railOcclusionBottom,
  };
}
