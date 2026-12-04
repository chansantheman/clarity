import { AudioLines, BookOpen, ChartColumn, House } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { Tabs, TabList, TabSlot, TabTrigger } from 'expo-router/ui';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SideInsetFrame } from '@/components/side-inset-frame';
import { useIntroRevealStyle } from '@/components/splash';
import { useTheme } from '@/hooks/use-theme';
import { useVerticalBarEdge } from '@/hooks/use-vertical-bar';

import {
  GlassTabBar,
  GlassTabButton,
  ProgressiveBlur,
  TabBarMinimizeProvider,
  renderFadingTabScreen,
  type GlassTabItem,
} from '@/components/glass-tabs';

const ITEMS: (GlassTabItem & { href: string })[] = [
  { name: 'index', href: '/', label: 'Home', icon: House },
  { name: 'practice', href: '/practice', label: 'Practice', icon: AudioLines },
  { name: 'analytics', href: '/analytics', label: 'Analytics', icon: ChartColumn },
  { name: 'bible', href: '/bible', label: 'Bible', icon: BookOpen },
];

/** Progressive blur over the top status bar when the status bar sits at the
 * top edge. On iPhone Duo poses with a vertical rail the status bar moves into
 * the rail, so no top blur strip is painted over scrolling content. */
function StatusBarBlur() {
  const insets = useSafeAreaInsets();
  const { scheme } = useTheme();
  const railEdge = useVerticalBarEdge();
  if (railEdge !== 'none' || insets.top <= 0) return null;
  return (
    <ProgressiveBlur
      direction="top"
      tint={scheme}
      style={{ position: 'absolute', top: 0, left: 0, right: 0, height: insets.top }}
    />
  );
}

export default function TabsLayout() {
  const router = useRouter();
  // Transform-only (fade: false): the liquid-glass pill breaks under animated
  // opacity, so the bar slides up from fully below the screen instead.
  const entranceStyle = useIntroRevealStyle(0, 130, false);
  return (
    <TabBarMinimizeProvider>
      <Tabs>
        {/* Content slot only: the rail capsule lives in the side inset. */}
        <SideInsetFrame>
          <TabSlot style={{ height: '100%' }} renderFn={renderFadingTabScreen} />
        </SideInsetFrame>
        <StatusBarBlur />
        {/* TabList must stay a direct child of Tabs (the trigger parser skips
            wrapper components), so the intro entrance is passed in as a style:
            the bar rises in at slot 0 with the home header. */}
        <TabList asChild>
          <GlassTabBar
            entranceStyle={entranceStyle}
            onIndexSelected={(i) => router.navigate(ITEMS[i].href as never)}>
            {ITEMS.map(({ href, ...item }, index) => (
              <TabTrigger key={item.name} name={item.name} href={href as never} asChild>
                <GlassTabButton item={item} index={index} />
              </TabTrigger>
            ))}
          </GlassTabBar>
        </TabList>
      </Tabs>
    </TabBarMinimizeProvider>
  );
}
