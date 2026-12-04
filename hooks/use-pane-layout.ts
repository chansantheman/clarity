import { useWindowDimensions } from 'react-native';

import { useScreenInsets } from '@/hooks/use-screen-insets';

export const DEFAULT_CONTENT_PADDING = 20;

/**
 * Layout metrics for the Bible screens, built on upstream's `useScreenInsets`
 * (which already accounts for the iPhone Duo vertical rail). The only layout
 * decision made here is "is the window wide enough for two panes" — an iPad or
 * landscape-unfolded concern, independent of any Duo-specific native module.
 */
export function usePaneLayout(gutter = DEFAULT_CONTENT_PADDING) {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const s = useScreenInsets();
  const insets = { top: s.top, bottom: s.bottom, left: s.left, right: s.right };

  const safeWidth = Math.max(0, windowWidth - insets.left - insets.right);
  // Always single-column. A two-pane layout that appears when the window crosses
  // a width threshold swaps the whole tree while rotating or unfolding, which
  // reads as jank, and upstream does not have one.
  const isWide = false;
  const singleColumnStyle =
    !isWide && safeWidth > 580 ? ({ width: '100%', maxWidth: 560, alignSelf: 'center' } as const) : undefined;
  const firstPaneWidth = Math.max(0, Math.floor(windowWidth / 2) - insets.left);

  return {
    windowWidth,
    windowHeight,
    insets,
    safeWidth,
    paddingLeft: insets.left + gutter,
    paddingRight: insets.right + gutter,
    isWide,
    railEdge: s.railEdge,
    paddingBottom: s.tabBarBottomInset,
    singleColumnStyle,
    firstPaneWidth,
    secondPaneWidth: Math.max(0, safeWidth - firstPaneWidth),
  };
}
