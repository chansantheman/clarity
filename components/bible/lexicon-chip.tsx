import { Feather, Gem, MapPinned, UsersRound, type LucideIcon } from 'lucide-react-native';
import { StyleSheet, Text, useColorScheme, View } from 'react-native';

import { palette } from '@/constants/colors';
import { fonts } from '@/constants/fonts';
import { metricColors } from '@/constants/metrics';
import { sessionColors } from '@/constants/session-theme';
import { rarityOf, type LexiconEntry, type Rarity, type SuitId } from '@/lib/lexicon';

/**
 * A found lexicon entry, at rest — on the completion sheet, the Home card, or
 * anywhere a haul is listed.
 *
 * Deliberately NOT a `GlassView`. This chip appears in groups, often over an
 * already-glass or opaque surface, and both of those are cases where glass
 * either nests (and does not render on iOS 26) or has nothing to refract. The
 * in-session `DiscoveryChip` is the glass one, because it sits over the
 * teleprompter where glass actually has something to do.
 */

/** The one new colour in the plan: a violet between the accent blue and the
 * warn orange, so the four tiers read as a ramp rather than four unrelated hues. */
export const RARE_VIOLET = '#7B5CF0';

export const SUIT_ICON: Record<SuitId, LucideIcon> = {
  name: UsersRound,
  place: MapPinned,
  word: Feather,
  relic: Gem,
};

export function rarityColor(rarity: Rarity, scheme: 'light' | 'dark'): string {
  switch (rarity) {
    case 'singular': return sessionColors[scheme].warn;
    case 'rare': return RARE_VIOLET;
    case 'uncommon': return sessionColors[scheme].accent;
    default: return metricColors[scheme].unit;
  }
}

export function LexiconChip({ entry, showIcon = true }: { entry: LexiconEntry; showIcon?: boolean }) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const theme = metricColors[scheme];
  const rarity = rarityOf(entry.occurrences);
  const Icon = SUIT_ICON[entry.suit];

  return (
    <View style={[styles.chip, { backgroundColor: theme.iconTile }]}>
      {showIcon ? <Icon size={13} color={rarityColor(rarity, scheme)} strokeWidth={2} /> : null}
      <Text style={[styles.word, { color: palette[scheme].foreground }]} numberOfLines={1}>
        {entry.word}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 30,
    paddingHorizontal: 11,
    borderRadius: 15,
    borderCurve: 'continuous',
  },
  word: { fontSize: 13, fontFamily: fonts.semibold },
});
