/**
 * Badge marks that are glyphs rather than letters.
 *
 * Separate from `constants/badge-art.ts` for the same reason
 * `constants/skill-icons.tsx` is separate from `constants/metrics.ts`: these are
 * React components, and importing one drags in react-native-svg →
 * react-native, which breaks the bun-run test scripts. `lib/badges` therefore
 * stores a kebab-case key and this file is the only place it becomes a
 * component.
 *
 * Every name below was checked against
 * `node_modules/lucide-react-native/dist/types/icons` rather than guessed.
 */

import {
  BookMarked,
  Feather,
  Flame,
  Footprints,
  GitBranch,
  Moon,
  PenLine,
  RotateCw,
  Sunrise,
  type LucideIcon,
} from 'lucide-react-native';

import type { BadgeIconKey } from '@/lib/badges';

export const BADGE_ICON: Record<BadgeIconKey, LucideIcon> = {
  'pen-line': PenLine,
  feather: Feather,
  'git-branch': GitBranch,
  sunrise: Sunrise,
  moon: Moon,
  'rotate-cw': RotateCw,
  'book-marked': BookMarked,
  flame: Flame,
  footprints: Footprints,
};
