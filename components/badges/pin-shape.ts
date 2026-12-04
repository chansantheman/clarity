/**
 * The pin's silhouette.
 *
 * A **sound bloom**: a circle with shallow lobes around its edge, like the shape
 * a note makes radiating out. It is the one part of the badge that has to read at
 * 100pt in a grid *and* at 220pt in a ceremony, and it has to be recognizable as
 * an object rather than a tile — a plain square is a card, a plain circle is a
 * progress meter waiting to be filled.
 *
 * Rendered as a polygon rather than beziers: at 12 lobes and 10 samples per lobe
 * the facets are well under a pixel at every size this app draws, and a polygon
 * has no control-point maths to get subtly wrong.
 */

/** Lobes around the edge. Twelve reads as "radiating" without turning into a
 * gear; below eight it looks like a mistake and above sixteen it turns to mush at
 * grid size. */
export const PIN_LOBES = 12;

/** Lobe depth, as a fraction of the radius. Deliberately shallow — the shape
 * should be felt more than counted. */
const PIN_AMPLITUDE = 0.055;

/**
 * An SVG path for the bloom.
 *
 * `inset` shrinks it toward the centre (the enamel field is the same silhouette
 * inset by the rim's width), and `flatten` reduces the lobes as it goes inward so
 * the inner edge is calmer than the outer one — which is how a real struck rim
 * behaves, the relief softening as it drops away from the edge.
 */
export function bloomPath(size: number, inset = 0, flatten = 1): string {
  const centre = size / 2;
  const amplitude = PIN_AMPLITUDE * flatten;
  // Normalized so the lobe PEAKS land exactly on `size / 2 - inset` rather than
  // overshooting it. Without this the outer lobes are clipped by the view's own
  // bounds, and `inscribedRadius` below would be lying.
  const radius = Math.max(0, (size / 2 - inset) / (1 + amplitude));
  const steps = PIN_LOBES * 10;
  const parts: string[] = [];

  for (let step = 0; step < steps; step += 1) {
    // Start at 12 o'clock so a lobe peak sits at the top, where the eye lands.
    const angle = -Math.PI / 2 + (Math.PI * 2 * step) / steps;
    const r = radius * (1 + amplitude * Math.cos(PIN_LOBES * (angle + Math.PI / 2)));
    const x = centre + r * Math.cos(angle);
    const y = centre + r * Math.sin(angle);
    parts.push(`${step === 0 ? 'M' : 'L'}${x.toFixed(2)} ${y.toFixed(2)}`);
  }

  return `${parts.join(' ')} Z`;
}

/**
 * The largest circle that fits entirely inside a bloom — its valley radius.
 *
 * The moving layers (gloss, specular sweep, dim) are plain React Native views, and
 * a view cannot be clipped to an SVG path. Clipping them to this circle instead
 * keeps them off the rim, which is also where they belong physically: gloss sits
 * on the enamel dome, not on the metal.
 */
export function inscribedRadius(size: number, inset = 0, flatten = 1): number {
  const amplitude = PIN_AMPLITUDE * flatten;
  return Math.max(0, ((size / 2 - inset) / (1 + amplitude)) * (1 - amplitude));
}
