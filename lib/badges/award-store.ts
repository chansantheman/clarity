/**
 * Which badges the user has already been *shown*.
 *
 * PURE module — a factory over `KvBackend`, so `scripts/test-badges.ts`
 * exercises it under bun against `createMemoryKv()`. `services/badges.ts` binds
 * the real MMKV. Same shape as `lib/lexicon/discovery-store.ts`, deliberately.
 *
 * ## Why anything is stored at all
 *
 * Whether a badge is *earned* is derived from the session records and verse
 * bitmaps on every render (`derive.ts`), and must never be persisted — that is
 * the no-persisted-scores invariant. What cannot be derived is whether the
 * ceremony has already played. Without it, finishing Genesis would replay the
 * Genesis ceremony on every launch, and the first launch after this feature
 * ships would fire eighty ceremonies at a user who earned them months ago.
 *
 * So one flag per badge, and the flag's meaning is "acknowledged", not "earned".
 * `t` is when we first noticed, which is honest — the exact moment a book became
 * complete is NOT recoverable, because the verse bitmap carries coverage without
 * timestamps. Nothing in the UI claims otherwise.
 *
 * ## The three invariants it inherits
 *
 *  - **Parsing is total.** Every payload yields an award or a stated reason, and
 *    the version check runs FIRST so a record from a newer build is kept
 *    read-only instead of being destroyed by a check it was never subject to.
 *  - **Write-then-verify.** Set, read back, compare; on mismatch the previous
 *    value is restored and the award is not added to the snapshot.
 *  - **Earned state is never destroyed silently.** `clearAll` exists for the
 *    developer tools only. Clearing practice history does not touch this
 *    namespace, for the same reason it does not touch lexicon discoveries.
 */

import { KEY } from '../history-schema';
import type { KvBackend } from '../history-store';

/** Bumped only when a field changes MEANING. Adding one does not bump it. */
export const AWARD_SCHEMA_VERSION = 1;

export type Award = {
  v: number;
  /** When the app first observed the badge as earned (epoch ms). */
  t: number;
};

export function awardKey(id: string): string {
  return `${KEY.badge}${id}`;
}

/** Badge ids are `family:suffix` — `territory:1`, `feat:round-trip`. Anything
 * else in this namespace is a foreign key and must not become a phantom award. */
export function parseAwardKey(key: string): string | null {
  if (!key.startsWith(KEY.badge)) return null;
  const id = key.slice(KEY.badge.length);
  return /^[a-z]+:[a-z0-9-]+$/.test(id) ? id : null;
}

export type AwardParse =
  | { ok: true; value: Award; readOnly: boolean }
  | { ok: false; reason: 'not-an-object' | 'bad-version' | 'bad-time' };

export function parseAward(json: unknown): AwardParse {
  if (typeof json !== 'object' || json === null || Array.isArray(json)) {
    return { ok: false, reason: 'not-an-object' };
  }
  const record = json as Record<string, unknown>;

  const version = record.v;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    return { ok: false, reason: 'bad-version' };
  }
  if (version > AWARD_SCHEMA_VERSION) {
    return {
      ok: true,
      readOnly: true,
      value: { v: version, t: typeof record.t === 'number' ? record.t : 0 },
    };
  }

  const { t } = record;
  if (typeof t !== 'number' || !Number.isFinite(t) || t < 0) {
    return { ok: false, reason: 'bad-time' };
  }
  return { ok: true, readOnly: false, value: { v: version, t } };
}

export type AwardStoreDeps = {
  kv: KvBackend;
  now?: () => number;
  onWarn?: (message: string, detail?: unknown) => void;
};

export function createAwardStore(deps: AwardStoreDeps) {
  const { kv } = deps;
  const now = deps.now ?? (() => Date.now());
  const warn = deps.onWarn ?? (() => {});

  let map: ReadonlyMap<string, Award> | null = null;
  const readOnlyKeys = new Set<string>();
  const listeners = new Set<() => void>();

  function notify() {
    for (const listener of listeners) listener();
  }

  function hydrate(): ReadonlyMap<string, Award> {
    if (map) return map;
    const next = new Map<string, Award>();

    for (const key of kv.getAllKeys()) {
      const id = parseAwardKey(key);
      if (!id) continue;
      const raw = kv.getString(key);
      if (raw == null) continue;

      let json: unknown;
      try {
        json = JSON.parse(raw);
      } catch {
        // Left in place, never quarantined. An unreadable award costs the user
        // one replayed ceremony; deleting it costs them the same thing and the
        // record of when they earned it.
        warn(`[badges] unreadable award at ${key}`);
        continue;
      }

      const parsed = parseAward(json);
      if (!parsed.ok) {
        warn(`[badges] ignoring ${key}: ${parsed.reason}`);
        continue;
      }
      next.set(id, parsed.value);
      if (parsed.readOnly) readOnlyKeys.add(key);
    }

    map = next;
    return map;
  }

  /**
   * Marks a badge acknowledged. Returns false when it already was — which is the
   * common case and the thing that stops a ceremony replaying — or when the
   * write could not be verified.
   *
   * A standalone function rather than a method, so `acknowledgeAll` does not
   * depend on `this` and a destructured `const { acknowledgeAll } = store` keeps
   * working.
   */
  function award(id: string): boolean {
    const current = hydrate();
    if (current.has(id)) return false;

    const key = awardKey(id);
    if (parseAwardKey(key) !== id) return false;

    const value: Award = { v: AWARD_SCHEMA_VERSION, t: now() };
    const json = JSON.stringify(value);
    const previous = kv.getString(key);

    try {
      kv.set(key, json);
      if (kv.getString(key) !== json) throw new Error('verify mismatch');
    } catch (error) {
      warn(`[badges] failed to persist ${key}`, error);
      try {
        if (previous === undefined) kv.remove(key);
        else kv.set(key, previous);
      } catch (restoreError) {
        warn(`[badges] failed to restore ${key}`, restoreError);
      }
      return false;
    }

    const next = new Map(current);
    next.set(id, value);
    map = next;
    notify();
    return true;
  }

  return {
    getAll(): ReadonlyMap<string, Award> {
      return hydrate();
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    has(id: string): boolean {
      return hydrate().has(id);
    },
    get(id: string): Award | undefined {
      return hydrate().get(id);
    },
    award,
    /**
     * Acknowledges a whole set at once WITHOUT a ceremony, and reports which ids
     * were newly written.
     *
     * This is the backfill path, and it is why upgrading users do not get
     * eighty ceremonies on first launch: the very first evaluation after this
     * feature ships marks everything already earned as seen, silently.
     */
    acknowledgeAll(ids: readonly string[]): string[] {
      const written: string[] = [];
      for (const id of ids) {
        if (award(id)) written.push(id);
      }
      return written;
    },
    clearAll(): void {
      let changed = false;
      for (const key of kv.getAllKeys()) {
        if (parseAwardKey(key) == null) continue;
        try {
          kv.remove(key);
          changed = true;
        } catch (error) {
          warn(`[badges] failed to remove ${key}`, error);
        }
      }
      if (changed) {
        map = null;
        readOnlyKeys.clear();
        notify();
      }
    },
    getStats() {
      return { awarded: hydrate().size, readOnly: readOnlyKeys.size };
    },
  };
}

export type AwardStore = ReturnType<typeof createAwardStore>;
