/**
 * Whether the account backend (Clerk sign-in + Convex sync) is configured.
 *
 * Both keys must be present. With either missing the app runs local-first: no
 * sign-in, no onboarding-gated-by-account, no sync. Set both in `.env.local`
 * (see `.env.example`) and everything upstream ships turns back on. Read once at
 * module load, so it is stable for the life of the process and the hook shims in
 * `hooks/use-account.ts` can pick an implementation without breaking hook order.
 *
 * PURE module: no React, no imports from `services/`.
 */
export const CLERK_PUBLISHABLE_KEY = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY ?? '';
export const CONVEX_URL = process.env.EXPO_PUBLIC_CONVEX_URL ?? '';

export const BACKEND_ENABLED = CLERK_PUBLISHABLE_KEY !== '' && CONVEX_URL !== '';
