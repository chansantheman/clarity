/**
 * Which lexicon entries the user has found, and where.
 *
 * PURE module — the store is a factory over a `KvBackend`, so `scripts/test-lexicon.ts`
 * exercises it under bun against `createMemoryKv()`. `services/lexicon.ts` binds
 * the real MMKV.
 *
 * Carries the same three invariants as `lib/bible/progress-store.ts`, for the
 * same reasons:
 *
 *   - **Parsing is total.** Every stored payload yields a discovery or a stated
 *     reason. A payload written by a NEWER schema is kept read-only and never
 *     rewritten — a discovery is not something an old build may quietly destroy.
 *   - **Write-then-verify.** Set, read back, compare; on mismatch the previous
 *     value is restored and the discovery is not added to the in-memory map.
 *   - **Store only what cannot be derived.** A discovery holds when and where it
 *     happened. The word, its suit, its rarity and its occurrence count all come
 *     from the generated table and are never copied here.
 */

import { KEY } from '../history-schema';
import type { KvBackend } from '../history-store';

/** Bumped only when a field changes MEANING. Adding one does not bump it. */
export const DISCOVERY_SCHEMA_VERSION = 1;

export type Discovery = {
  /** Schema version of this record. */
  v: number;
  /** Discovered at (epoch ms). */
  t: number;
  /** Where: book, chapter, verse. */
  b: number;
  c: number;
  s: number;
};

export function discoveryKey(norm: string): string {
  return `${KEY.lexicon}${norm}`;
}

export function parseDiscoveryKey(key: string): string | null {
  if (!key.startsWith(KEY.lexicon)) return null;
  const norm = key.slice(KEY.lexicon.length);
  // The key IS the normalized word, so it must look like one — anything else is
  // a foreign key in our namespace and must not become a phantom discovery.
  return /^[a-z0-9']+$/.test(norm) ? norm : null;
}

export type DiscoveryParse =
  | { ok: true; value: Discovery; readOnly: boolean }
  | { ok: false; reason: 'not-an-object' | 'bad-version' | 'bad-time' | 'bad-ref' };

export function parseDiscovery(json: unknown): DiscoveryParse {
  if (typeof json !== 'object' || json === null || Array.isArray(json)) {
    return { ok: false, reason: 'not-an-object' };
  }
  const record = json as Record<string, unknown>;

  // The version check comes FIRST, before any field validation. This is the fix
  // for the latent bug documented in docs/plan/00-PHASES.md §1: validating a
  // field before the version means a record from a newer build fails a check it
  // was never subject to, and gets quarantined — which deletes it.
  const version = record.v;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    return { ok: false, reason: 'bad-version' };
  }
  if (version > DISCOVERY_SCHEMA_VERSION) {
    const at = typeof record.t === 'number' ? record.t : 0;
    return {
      ok: true,
      readOnly: true,
      value: {
        v: version,
        t: at,
        b: typeof record.b === 'number' ? record.b : 0,
        c: typeof record.c === 'number' ? record.c : 0,
        s: typeof record.s === 'number' ? record.s : 0,
      },
    };
  }

  const { t, b, c, s } = record;
  if (typeof t !== 'number' || !Number.isFinite(t) || t < 0) return { ok: false, reason: 'bad-time' };
  if (
    typeof b !== 'number' || !Number.isInteger(b) || b < 1 || b > 66
    || typeof c !== 'number' || !Number.isInteger(c) || c < 1
    || typeof s !== 'number' || !Number.isInteger(s) || s < 1
  ) {
    return { ok: false, reason: 'bad-ref' };
  }

  return { ok: true, readOnly: false, value: { v: version, t, b, c, s } };
}

export type DiscoveryStoreDeps = {
  kv: KvBackend;
  now?: () => number;
  onWarn?: (message: string, detail?: unknown) => void;
};

export type DiscoveryRef = { book: number; chapter: number; verse: number };

export function createDiscoveryStore(deps: DiscoveryStoreDeps) {
  const { kv } = deps;
  const now = deps.now ?? (() => Date.now());
  const warn = deps.onWarn ?? (() => {});

  let map: ReadonlyMap<string, Discovery> | null = null;
  const readOnlyKeys = new Set<string>();
  const listeners = new Set<() => void>();

  function notify() {
    for (const listener of listeners) listener();
  }

  function hydrate(): ReadonlyMap<string, Discovery> {
    if (map) return map;
    const next = new Map<string, Discovery>();

    for (const key of kv.getAllKeys()) {
      const norm = parseDiscoveryKey(key);
      if (!norm) continue;
      const raw = kv.getString(key);
      if (raw == null) continue;

      let json: unknown;
      try {
        json = JSON.parse(raw);
      } catch {
        // Left in place, not quarantined: an unreadable discovery costs the user
        // one entry, and deleting it costs them the same entry permanently.
        warn(`[lexicon] unreadable discovery at ${key}`);
        continue;
      }

      const parsed = parseDiscovery(json);
      if (!parsed.ok) {
        warn(`[lexicon] ignoring ${key}: ${parsed.reason}`);
        continue;
      }
      next.set(norm, parsed.value);
      if (parsed.readOnly) readOnlyKeys.add(key);
    }

    map = next;
    return map;
  }

  return {
    getAll(): ReadonlyMap<string, Discovery> {
      return hydrate();
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    has(norm: string): boolean {
      return hydrate().has(norm);
    },
    get(norm: string): Discovery | undefined {
      return hydrate().get(norm);
    },
    /**
     * Records a find. Returns false when it was already found (the common case
     * on a re-read — this is what makes re-reading fire no duplicate chips) or
     * when the write could not be verified.
     */
    discover(norm: string, ref: DiscoveryRef): boolean {
      const current = hydrate();
      if (current.has(norm)) return false;

      const key = discoveryKey(norm);
      if (parseDiscoveryKey(key) !== norm) return false;

      const value: Discovery = {
        v: DISCOVERY_SCHEMA_VERSION,
        t: now(),
        b: ref.book,
        c: ref.chapter,
        s: ref.verse,
      };
      const json = JSON.stringify(value);
      const previous = kv.getString(key);

      try {
        kv.set(key, json);
        if (kv.getString(key) !== json) throw new Error('verify mismatch');
      } catch (error) {
        warn(`[lexicon] failed to persist ${key}`, error);
        try {
          if (previous === undefined) kv.remove(key);
          else kv.set(key, previous);
        } catch (restoreError) {
          warn(`[lexicon] failed to restore ${key}`, restoreError);
        }
        return false;
      }

      const next = new Map(current);
      next.set(norm, value);
      map = next;
      notify();
      return true;
    },
    clearAll(): void {
      let changed = false;
      for (const key of kv.getAllKeys()) {
        if (parseDiscoveryKey(key) == null) continue;
        try {
          kv.remove(key);
          changed = true;
        } catch (error) {
          warn(`[lexicon] failed to remove ${key}`, error);
        }
      }
      if (changed) {
        map = null;
        readOnlyKeys.clear();
        notify();
      }
    },
    getStats() {
      return { discovered: hydrate().size, readOnly: readOnlyKeys.size };
    },
  };
}

export type DiscoveryStore = ReturnType<typeof createDiscoveryStore>;
