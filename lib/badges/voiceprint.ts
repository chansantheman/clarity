/**
 * A badge's voiceprint — the bar field its face is made of.
 *
 * PURE module; runs under bun in `scripts/test-badges.ts`.
 *
 * ## Why a badge is made of bars
 *
 * This app's one uncopyable property is that a chapter is only banked when the
 * recognizer hears you *say it*. So the reward should be made of the thing you
 * did: the badge's face carries a voiceprint, drawn in the same bar vocabulary as
 * the speech ribbon (`components/session/speech-ribbon.tsx`) that watched you
 * read. Earning it plays those bars rising into place, left to right, on the
 * app's standard {@link STAGGER_MS} beat — the object assembles out of your voice.
 *
 * That is motion explaining where something came from, which is the bar
 * `docs/plan/06-design-philosophy.md` §4 principle 5 sets: *"Motion explains, or
 * it doesn't happen."* A decorative shine would not have cleared it.
 *
 * ## Why it is derived from the id and not recorded
 *
 * The honest alternative — storing the actual amplitude envelope of the session
 * that earned the badge — is tempting and wrong. It would mean persisting a
 * derived artifact of a session (a thing `types/history.ts:37-40` forbids),
 * carrying audio-shaped data no other feature needs, and leaving every badge
 * earned before the feature existed with no face at all.
 *
 * So the voiceprint is a *deterministic function of the badge id*. Consequences,
 * all of them good:
 *
 *   - All 81 badges look distinct with zero additional art.
 *   - Genesis's voiceprint is always Genesis's voiceprint, on every device, in
 *     every build, forever. It is an identity, not a souvenir.
 *   - Nothing is stored, so nothing can be migrated, corrupted, or lost.
 *
 * The bars are not claimed to be a recording anywhere in the UI. They are the
 * badge's signature, in the visual language of speech.
 */

/**
 * Bars per face.
 *
 * Measured, not guessed: at 16 bars the field is ~2pt wide per bar inside a 100pt
 * grid tile, and it renders as a **barcode** — the individual bars stop being
 * legible and the shape stops reading as a voice. Twelve gives each bar enough
 * body to have a rounded cap and a visible gap, which is what makes it read as a
 * waveform. The ribbon uses 48 across a whole screen; this is a sixth of that
 * width.
 */
export const VOICEPRINT_BARS = 12;

/** Floor as a fraction of full height. Never zero: a bar of no height is a gap,
 * and a gap in the middle of a waveform reads as damage rather than as quiet. */
const MIN_LEVEL = 0.22;

/**
 * A 32-bit FNV-1a hash of the id.
 *
 * Chosen because it is four lines, has no dependency, and — the property that
 * matters here — avalanches well on short ASCII keys, so `territory:11` and
 * `territory:12` produce unrelated voiceprints instead of adjacent ones. A
 * cheaper sum-of-char-codes would make consecutive books look like siblings,
 * which is the one failure mode that would give the whole system away.
 */
function hash(id: string): number {
  let value = 0x811c9dc5;
  for (let index = 0; index < id.length; index += 1) {
    value ^= id.charCodeAt(index);
    // FNV prime, via shifts so the arithmetic stays in 32 bits.
    value = (value + (value << 1) + (value << 4) + (value << 7) + (value << 8) + (value << 24)) >>> 0;
  }
  return value >>> 0;
}

/** One step of a 32-bit xorshift, to walk the hash into a stream of values. */
function next(state: number): number {
  let value = state >>> 0;
  value ^= value << 13;
  value >>>= 0;
  value ^= value >>> 17;
  value ^= value << 5;
  return value >>> 0;
}

/**
 * Bar heights for a badge, each 0..1, left to right.
 *
 * The raw stream is shaped twice, and both passes are the difference between
 * "a waveform" and "a bar chart":
 *
 *   1. **A window taper.** Bars near the ends are scaled down, so the field has
 *      a beginning and an end like an utterance does. The ribbon does the same
 *      thing and calls it an envelope taper.
 *   2. **Neighbour smoothing.** Each bar is averaged with its neighbours, because
 *      a voice moves continuously — untouched noise looks like a barcode.
 *
 * Then the peak is normalized to 1, so every badge is equally loud. Without that
 * step roughly a third of the catalog would render visibly flat, and the
 * flatness would read as *this badge is lesser*, which is not a thing any badge
 * is.
 */
export function voiceprint(id: string, bars = VOICEPRINT_BARS): number[] {
  const count = Math.max(1, Math.floor(bars));
  let state = hash(id) || 1;

  const raw: number[] = [];
  for (let index = 0; index < count; index += 1) {
    state = next(state);
    raw.push((state >>> 8) / 0xffffff);
  }

  const shaped: number[] = [];
  for (let index = 0; index < count; index += 1) {
    const previous = raw[index === 0 ? count - 1 : index - 1];
    const current = raw[index];
    const following = raw[index === count - 1 ? 0 : index + 1];
    const smooth = (previous + current * 2 + following) / 4;

    // Taper: a half-sine across the field, floored so the outermost bars are
    // short rather than absent.
    const position = count === 1 ? 0.5 : index / (count - 1);
    const taper = 0.45 + 0.55 * Math.sin(Math.PI * position);

    shaped.push(smooth * taper);
  }

  const peak = Math.max(...shaped);
  return shaped.map((value) =>
    peak <= 0 ? MIN_LEVEL : MIN_LEVEL + (1 - MIN_LEVEL) * (value / peak),
  );
}
