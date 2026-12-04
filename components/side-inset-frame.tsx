import type { ReactNode } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useTheme } from '@/hooks/use-theme';

/**
 * Pads left/right by the side safe area natively (iPhone Duo's vertical rail,
 * landscape notch). Native padding lands in the same frame as a window resize;
 * `useSafeAreaInsets` reaches JS ~250ms later and made every box reposition
 * twice on rotate/unfold. Screens inside report `left`/`right` of 0 from
 * `useScreenInsets`, so they must not pad for the sides themselves.
 */
export function SideInsetFrame({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <SafeAreaView edges={['left', 'right']} style={{ flex: 1, backgroundColor: colors.background }}>
      {children}
    </SafeAreaView>
  );
}
