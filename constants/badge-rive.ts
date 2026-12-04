/**
 * The contract between `assets/rive/badge-pin.riv` and this app.
 *
 * Every name below exists in TWO places: in the Rive document (authored in the
 * editor) and here. A rename in one without the other produces a pin that renders
 * but never updates — the worst kind of failure, because it looks like it works.
 * So the names live in one module, they are referenced nowhere else as literals,
 * and `components/badges/badge-pin.tsx` reports through `onError` rather than
 * failing quietly.
 *
 * ## The design being driven
 *
 * One artboard serves all 81 badges. The pin's *geometry* — the metal ridge, the
 * enamel dome, the gloss, the bar field — is authored once in Rive; everything
 * that differs per badge arrives through data binding:
 *
 *   - `mark` — what is engraved: `GEN`, `1,189`, or an icon-substitute glyph.
 *   - `bar0`…`bar15` — the voiceprint (`lib/badges/voiceprint.ts`), 0–100.
 *   - `enamel` / `enamelDeep` / `metal` — the division's colours.
 *   - `lit` — 0 for an unearned ghost, 100 for a struck pin.
 *
 * ## Why data binding and not 81 artboards
 *
 * 81 artboards would be 81 things to keep consistent, an enormous `.riv`, and a
 * new export every time a badge is added. One artboard plus a view model is a
 * single object whose appearance is a function of its inputs — the same reason
 * the rest of this feature derives instead of storing.
 */

/**
 * Where the document lives once exported from the Rive editor.
 *
 * Deliberately a PATH CONSTANT and not a `require`. Metro resolves requires
 * statically, so a `require` of a file that does not exist yet fails the whole
 * bundle — not just this screen — and no try/catch can save it. The require lives
 * in `components/badges/badge-pin.tsx` and is added in the same commit as the
 * asset, so the repo never contains a reference to a file it does not have.
 */
export const BADGE_RIVE_PATH = 'assets/rive/badge-pin.riv';

/** Artboard and state machine names, as authored. */
export const RIVE_ARTBOARD = 'Pin';
export const RIVE_STATE_MACHINE = 'Pin';

/**
 * View-model property paths.
 *
 * `bar(n)` is a function rather than an array so the count comes from
 * `VOICEPRINT_BARS` at the call site and the two cannot drift.
 */
export const RIVE_PROP = {
  mark: 'mark',
  lit: 'lit',
  enamel: 'enamel',
  enamelDeep: 'enamelDeep',
  metal: 'metal',
  bar: (index: number) => `bar${index}`,
} as const;

/**
 * State machine inputs.
 *
 * `earn` is a trigger, fired once by the ceremony; the state machine owns the
 * stagger and the settle, so the timing of the reveal is authored art rather than
 * a number duplicated in JS. `tiltX`/`tiltY` are numbers the gloss and the shadow
 * read, driven from the same tilt the rest of the component uses.
 */
export const RIVE_INPUT = {
  earn: 'earn',
  tiltX: 'tiltX',
  tiltY: 'tiltY',
} as const;

/** Rive numbers are authored 0–100 (the units the editor shows), while everything
 * in this app is 0–1. One conversion, in one place. */
export function toRiveUnit(value: number): number {
  return Math.max(0, Math.min(1, value)) * 100;
}
