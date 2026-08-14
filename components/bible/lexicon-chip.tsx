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
 * warn orange, so the four tiers read as a ramp rather than four unrelated hues.
 * It is a COLLECTION colour — it appears on dots and chips, never in scripture. */
export const RARE_VIOLET = '#7B5CF0';

/**
 * What a marked word turns in the text, and what it flashes through on the way.
 *
 * Deliberately ONE colour for every marked word rather than the four-tier ramp.
 * While reading, the only thing worth saying is *this word is worth something*;
 * which tier it is belongs on the chip and in the collection, where there is
 * room to care. A page that colour-codes rarity mid-verse is a page arguing with
 * the verse.
 *
 * `ink` is the existing warn gold — treasure, not warning; it is the same token
 * the Singular tier already uses. `hot` is the plan's second new hex: a deeper,
 * more saturated orange, chosen because it has to read as MORE intense than the
 * gold on a white page as well as a black one, and going lighter only works on
 * one of them.
 */
export const LEXICON_INK = { light: '#FF9F0A', dark: '#FF9F0A' } as const;
export const LEXICON_HOT = '#FF6A00';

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
