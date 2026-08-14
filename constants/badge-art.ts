/**
 * What a badge is made of.
 *
 * ## The face is borrowed, not invented
 *
 * A badge wears the gradient of the division it belongs to
 * (`constants/bible-art.ts:24-33`), so the Genesis seal is the same colour as
 * the "The Law" header the book sits under on the Bible tab. Nothing here
 * introduces a palette — a Territory badge's art is *resolved from its book*,
 * which is why `lib/badges/catalog.ts` stores a book id and not a colour.
 *
 * ## The iridescence contains zero new hexes
 *
 * `docs/plan/00-PHASES.md` §3 allows the whole plan exactly one new hex
 * (`#7B5CF0`, already spent on the Rare lexicon tier). A holographic sheen would
 * normally need a rainbow, so this one is built from three things the app
 * already has: white (a true colourless specular highlight, which is what light
 * on a curved surface actually is), `sessionColors.accent` blue, and
 * `sessionColors.warn` gold. Blue → white → gold across a moving band reads as
 * iridescent for the same reason a real hologram does — the hue shifts with the
 * viewing angle — and every value traces to `constants/session-theme.ts`.
 *
 * The alpha values ARE new, but an alpha is a material property, not a colour;
 * the app already carries dozens of them in its glass tints.
 */

import { BIBLE_DIVISIONS, divisionForBook, type BibleDivision } from './bible-art';
import { sessionColors } from './session-theme';
import type { Badge } from '@/lib/badges';

/** The gradient pair a badge's face is painted with. */
export function badgeArt(badge: Badge): BibleDivision['artwork'] {
  if (badge.book != null) return divisionForBook(badge.book).artwork;
  return (
    BIBLE_DIVISIONS.find((division) => division.id === badge.art) ?? BIBLE_DIVISIONS[0]
  ).artwork;
}

/** Rive's colour shape: every channel 0–255, alpha included
 * (`rive-react-native/src/utils.ts:63-69`). */
export type RiveRGBA = { r: number; g: number; b: number; a: number };

/** Parses the `rgba(r,g,b,a)` and `#RRGGBB` forms the division artwork uses.
 * Returns opaque black on anything unrecognized rather than throwing: a wrong
 * colour is a cosmetic bug, a thrown parse is a blank screen. */
function toRiveRGBA(color: string): RiveRGBA {
  const rgba = color.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)/);
  if (rgba) {
    return {
      r: Math.round(Number(rgba[1])),
      g: Math.round(Number(rgba[2])),
      b: Math.round(Number(rgba[3])),
      a: Math.round((rgba[4] === undefined ? 1 : Number(rgba[4])) * 255),
    };
  }
  const hex = color.replace('#', '');
  if (/^[0-9a-fA-F]{6}$/.test(hex)) {
    return {
      r: parseInt(hex.slice(0, 2), 16),
      g: parseInt(hex.slice(2, 4), 16),
      b: parseInt(hex.slice(4, 6), 16),
      a: 255,
    };
  }
  return { r: 0, g: 0, b: 0, a: 255 };
}

/**
 * The three colours the Rive pin is bound to.
 *
 * All three come from the badge's own division gradient, so a pin is the colour
 * of where it came from — and the metal takes the division's *highlight* rather
 * than a fixed gold, which is what keeps 66 Territory pins from looking like 66
 * copies of one pin. The alpha is dropped to fully opaque: the gradient values
 * carry 0.85–0.95 alphas designed for layering over a screen background, and a
 * translucent enamel would let the artboard show through the pin.
 */
export function badgeRiveColors(badge: Badge): {
  enamel: RiveRGBA;
  enamelDeep: RiveRGBA;
  metal: RiveRGBA;
} {
  const art = badgeArt(badge);
  const opaque = (color: string): RiveRGBA => ({ ...toRiveRGBA(color), a: 255 });
  return {
    enamel: opaque(art.base[0]),
    enamelDeep: opaque(art.base[1]),
    metal: opaque(art.blob[0]),
  };
}

/**
 * Blends two colours. Used to derive a metallic ramp from a division's own
 * colours instead of introducing a gold.
 *
 * A rim has to read as *polished metal*, which means a near-white specular edge,
 * a saturated mid, and a dark shadow edge. Stop alpha cannot do that — gradient
 * stops do not composite over the layer beneath, they just go translucent — so
 * the mixes have to be computed.
 */
export function mixColor(a: string, b: string, t: number): string {
  const first = toRiveRGBA(a);
  const second = toRiveRGBA(b);
  const k = Math.max(0, Math.min(1, t));
  const channel = (x: number, y: number) => Math.round(x + (y - x) * k);
  return `rgb(${channel(first.r, second.r)},${channel(first.g, second.g)},${channel(first.b, second.b)})`;
}

const WHITE = '#FFFFFF';
const BLACK = '#000000';

/**
 * The four-stop ramp that makes the rim look struck rather than printed.
 *
 * Derived from the badge's own division, so a Genesis pin's metal is warm and a
 * Joshua pin's is cool — 66 Territory pins that are recognizably different objects
 * rather than 66 recolours of one.
 */
export function rimRamp(badge: Badge): [string, string, string, string] {
  const art = badgeArt(badge);
  return [
    mixColor(art.blob[0], WHITE, 0.88),
    mixColor(art.blob[0], WHITE, 0.42),
    art.base[1],
    mixColor(art.base[1], BLACK, 0.55),
  ];
}

/** The bar colour: the division's highlight lifted toward white so the
 * voiceprint reads against its own field instead of sinking into it. */
export function barColor(badge: Badge): string {
  return mixColor(badgeArt(badge).blob[0], WHITE, 0.34);
}

/** `rgba()` from a hex token, so the sheen can be built out of existing colors
 * instead of new ones. Accepts the `#RRGGBB` form the palettes use. */
function alpha(hex: string, a: number): string {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${a})`;
}

const ACCENT = sessionColors.light.accent; // #3478F6
const WARN = sessionColors.light.warn; // #FF9F0A

/**
 * The iridescent band. Two of these ride the face at different angles and
 * different parallax rates; the difference between the rates is what sells the
 * surface as curved rather than flat.
 */
export const HOLO_BAND_A = `linear-gradient(96deg, transparent 0%, ${alpha(ACCENT, 0.34)} 16%, rgba(255,255,255,0.42) 34%, ${alpha(WARN, 0.34)} 54%, rgba(255,255,255,0.22) 72%, transparent 100%)`;

export const HOLO_BAND_B = `linear-gradient(84deg, transparent 0%, ${alpha(WARN, 0.22)} 22%, rgba(255,255,255,0.26) 46%, ${alpha(ACCENT, 0.24)} 68%, transparent 100%)`;

/** The specular sweep that crosses the face when a badge is struck. Narrow and
 * bright: a highlight, not a wash. */
export const HOLO_SWEEP =
  'linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.10) 34%, rgba(255,255,255,0.72) 50%, rgba(255,255,255,0.10) 66%, transparent 100%)';

/** Bottom-right falloff. Without it the face is a flat sticker; with it the seal
 * has a lit side and a shaded side, which is the whole difference between a
 * gradient and an object. */
export const SEAL_SHADE =
  'linear-gradient(158deg, transparent 38%, rgba(0,0,0,0.10) 62%, rgba(0,0,0,0.30) 100%)';

/** Rim: light along the top edge, dark along the bottom. Per-side border colors
 * are the closest React Native gets to a bevel, and they are enough. */
export const SEAL_RIM = {
  top: 'rgba(255,255,255,0.55)',
  side: 'rgba(255,255,255,0.22)',
  bottom: 'rgba(0,0,0,0.22)',
} as const;

/** The mark is stamped: a dark copy offset a hair below a light one. */
export const SEAL_ENGRAVE = {
  shadow: 'rgba(0,0,0,0.34)',
  ink: 'rgba(255,255,255,0.96)',
} as const;

/**
 * Corner radius as a fraction of the seal's size, with `borderCurve:
 * 'continuous'`.
 *
 * 0.3 is deliberately short of 0.5 (a circle). A circle reads as a progress ring
 * waiting to be filled, and this app's badges are not meters — they are objects
 * that were struck. A squircle reads as minted metal, and it is the same corner
 * language as every card in the app.
 */
export const SEAL_RADIUS_RATIO = 0.3;
