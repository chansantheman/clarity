import { Easing, ReduceMotion } from 'react-native-reanimated';

/**
 * Durations and spring configs, so motion across the app feels related.
 *
 * Reanimated caveat: don't drive a token color through a Reanimated style —
 * animate opacity or transform and let the color stay static.
 */
export const motion = {
  /** State feedback: a press, a toggle, a value ticking over. */
  fast: 150,
  /** Element enter/exit. */
  base: 250,
  /** Large surfaces: sheets, screen-level fades. */
  slow: 400,
  /** Gap between semantic groups in a first-load entrance. */
  stagger: 100,
  /** Small rise used by entering content; large enough to read, not travel. */
  enterOffset: 12,
  /** Strong ease-out for anything entering or leaving the interface. */
  easeOut: [0.23, 1, 0.32, 1] as const,
} as const;

/**
 * Springs. Each has one job, so two surfaces sliding at once look like one
 * gesture rather than two animations that happen to overlap.
 */
export const springs = {
  /** Onboarding pages and progress settle together without crossing an edge. */
  onboarding: { duration: 400, dampingRatio: 1, overshootClamping: true },
  /** Snappy and critically damped: a segmented-control thumb landing. */
  snap: { damping: 32, stiffness: 420, mass: 0.9 },
  /** Slightly under-damped, so a sliding pill gets a small settle at the end. */
  settle: { duration: 420, dampingRatio: 0.82 },
  /** No overshoot: chrome that minimizes or expands under a finger. */
  glide: { duration: 380, dampingRatio: 1 },
} as const;


// ---------------------------------------------------------------------------
// Speak the Bible motion vocabulary (docs/plan/06-design-philosophy.md)
// ---------------------------------------------------------------------------
/**
 * The motion vocabulary — one source of truth for how anything in this app
 * moves.
 *
 * These values are not invented here. Every one was **extracted from the app as
 * it already existed**, then given a name so the consistency stops being a
 * coincidence. `docs/plan/06-design-philosophy.md` §5 is the prose version of
 * this file; this file is the part the compiler can enforce.
 *
 * WHY IT EXISTS. The 900ms ring fill was written out three times — in
 * `weekly-progress.tsx`, in `daily-goal-card.tsx`, and again in the chapter
 * ring — and three copies of one decision drift. The same was true of the
 * springs. Principle 6 is "one vocabulary, everywhere"; a shared module is the
 * mechanical expression of it.
 *
 * PURE module — no React, no react-native. Reanimated's `Easing` and
 * `ReduceMotion` are values from `react-native-reanimated`, which is why this
 * file is under `constants/` rather than `lib/`.
 *
 * ---
 *
 * ## The four tiers
 *
 * | Tier       | Duration   | For                                          |
 * |------------|------------|----------------------------------------------|
 * | Response   | ≤ 150ms    | Press states, toggles, acknowledgement       |
 * | Transition | 200–350ms  | Things entering, leaving, changing state     |
 * | Entrance   | 400–600ms  | First paint of a screen; once per visit      |
 * | Ceremony   | 600–1200ms | Earned moments; rare by construction         |
 *
 * Kowalski's "keep animations under 300ms" applies to **Response and Transition
 * only**. Entrance and Ceremony are deliberately longer *because they are
 * rare* — his argument is about frequency, not duration. A 900ms gauge fill you
 * see once per chapter is not the same object as a 900ms button press.
 */


// --- Curves ------------------------------------------------------------------

/** The house curve. Entrances, rings, and most transitions. The fast start is
 * what reads as responsiveness. */
export const EASE = Easing.out(Easing.cubic);

/** Softer than `EASE`. The splash fade and fast feedback. */
export const EASE_SOFT = Easing.out(Easing.quad);

/** A stronger ease-out for screen swaps, where the content must be settled
 * before the eye catches up. From `fading-tab-slot.tsx`. */
export const EASE_SCREEN = Easing.bezier(0.23, 1, 0.32, 1);

/** For anything that must not accelerate — a countdown hairline, a marching
 * dash. A curve here would misreport the passage of time. */
export const LINEAR = Easing.linear;

// --- Springs -----------------------------------------------------------------

/**
 * `dampingRatio: 0.82` vs `1` is a real distinction and worth preserving.
 * Under-damping — a small overshoot, then a settle — says *this thing has
 * weight and you moved it*. Critical damping says *this is a system state
 * change*. Choose deliberately; do not average them.
 */

/** Snappy and settled. Segmented control thumb, and the press response. */
export const SPRING = { damping: 32, stiffness: 420, mass: 0.9 } as const;

/** A slight overshoot: for a control the user directly moved. Tab bar pill. */
export const SPRING_SETTLE = { duration: 420, dampingRatio: 0.82 } as const;

/** No overshoot: for a system state change the user did not grab. Tab bar
 * minimizing on scroll. */
export const SPRING_EXACT = { duration: 380, dampingRatio: 1 } as const;

// --- Durations ---------------------------------------------------------------

/** Response tier. Acknowledgement fast enough that the app never feels like it
 * missed the tap. */
export const RESPONSE_MS = 150;

/** Transition tier. State changes, verse advances, screen swaps. */
export const TRANSITION_MS = 260;

/** Screen swap, slightly quicker than a state change because the content
 * underneath is already correct. */
export const SCREEN_MS = 220;

/** Entrance tier. One `IntroReveal` slot. */
export const ENTRANCE_MS = 450;

/** Gap between successive entrance slots. Reused by every staggered list in the
 * app, so a lexicon chip cascade reads as the same object as the home screen's
 * first paint. */
export const STAGGER_MS = 80;

/** Head start so the splash fade is already underway before the first item
 * moves. The overlap is why the app feels like it is *arriving* rather than
 * *loading*. */
export const ENTRANCE_DELAY_MS = 120;

/** Ceremony tier. Every ring and meter in the app fills at exactly this speed —
 * the goal gauge, the week rings, the chapter ring, the completion gauge. */
export const CEREMONY_MS = 900;

/** The splash fade. */
export const SPLASH_FADE_MS = 600;

/**
 * The held beat before a celebration.
 *
 * This is the most important number in the file and the one most likely to look
 * like an accident. Instant celebration reads as *automated*; a held beat reads
 * as *the app noticed*. It is the cheapest feeling in the entire application —
 * a `setTimeout` and the confidence to leave the screen still.
 */
export const BEAT_MS = 250;

/** The longer hold before a book completion, which happens 66 times ever. */
export const BEAT_LONG_MS = 400;

// --- Scales ------------------------------------------------------------------

/**
 * Press feedback is scale, never opacity.
 *
 * Opacity says "disabled"; scale says "pressed". And opacity is the one
 * property this codebase already knows conflicts with glass — a `GlassView`
 * under an animated-opacity ancestor renders empty on iOS.
 */
export const PRESS_SCALE = 0.97;

/**
 * Never animate from `scale(0)`. Real objects do not come from nowhere; even a
 * deflated thing has a shape. Entrances start here.
 */
export const ENTER_SCALE = 0.94;

/** Vertical travel for an entrance. Small enough to read as settling rather
 * than flying in. */
export const ENTER_DY = 14;

// --- Accessibility -----------------------------------------------------------

/**
 * Pass this to EVERY `withTiming` / `withSpring` / `withDelay` in the app.
 *
 * Motion sensitivity is real and this app is full of motion — much of it aimed
 * at devotional and older users. Reanimated honours the system setting only
 * when it is told to; the default is to ignore it.
 */
export const REDUCE = ReduceMotion.System;

/** Timing config helpers, so a call site names its tier instead of a number. */
export const timing = {
  response: { duration: RESPONSE_MS, easing: EASE_SOFT, reduceMotion: REDUCE },
  transition: { duration: TRANSITION_MS, easing: EASE, reduceMotion: REDUCE },
  screen: { duration: SCREEN_MS, easing: EASE_SCREEN, reduceMotion: REDUCE },
  entrance: { duration: ENTRANCE_MS, easing: EASE, reduceMotion: REDUCE },
  ceremony: { duration: CEREMONY_MS, easing: EASE, reduceMotion: REDUCE },
  splash: { duration: SPLASH_FADE_MS, easing: EASE_SOFT, reduceMotion: REDUCE },
} as const;

/** Spring configs with Reduce Motion already attached. */
export const spring = {
  press: { ...SPRING, reduceMotion: REDUCE },
  snap: { ...SPRING, reduceMotion: REDUCE },
  settle: { ...SPRING_SETTLE, reduceMotion: REDUCE },
  exact: { ...SPRING_EXACT, reduceMotion: REDUCE },
} as const;

/** Delay of the `n`th item in a staggered entrance. */
export function staggerDelay(order: number): number {
  return ENTRANCE_DELAY_MS + Math.max(0, order) * STAGGER_MS;
}
