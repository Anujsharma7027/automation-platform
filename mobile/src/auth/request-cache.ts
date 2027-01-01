/**
 * Small in-memory cache for read-only API lookups (connected accounts, option lists).
 *
 * - Fresh results are served instantly without a request.
 * - Concurrent callers for the same key share one in-flight request.
 * - Failures are never cached, so a retry always hits the network.
 * - Everything is cleared on sign-out so one user's data never shows for another.
 */
type Entry<T> = { value?: T; storedAt: number; pending?: Promise<T> };

const entries = new Map<string, Entry<unknown>>();
const MAX_ENTRIES = 200;

export const FIVE_MINUTES = 5 * 60 * 1000;

/** Returns a fresh cached value without fetching, or undefined. */
export function peekCached<T>(key: string, ttlMs = FIVE_MINUTES): T | undefined {
  const entry = entries.get(key) as Entry<T> | undefined;
  if (!entry || entry.value === undefined) return undefined;
  return Date.now() - entry.storedAt <= ttlMs ? entry.value : undefined;
}

/** Fresh cached value, the shared in-flight request, or a new request. `force` skips the cache. */
export function cached<T>(key: string, fetcher: () => Promise<T>, { ttlMs = FIVE_MINUTES, force = false } = {}): Promise<T> {
  const entry = entries.get(key) as Entry<T> | undefined;
  if (entry?.pending && !force) return entry.pending;
  if (!force) {
    const fresh = peekCached<T>(key, ttlMs);
    if (fresh !== undefined) return Promise.resolve(fresh);
  }
  const pending = fetcher().then(
    (value) => {
      entries.set(key, { value, storedAt: Date.now() });
      trim();
      return value;
    },
    (error: unknown) => {
      // Keep any older value, drop the failed request.
      const current = entries.get(key) as Entry<T> | undefined;
      if (current?.pending === pending) {
        if (current.value === undefined) entries.delete(key);
        else entries.set(key, { value: current.value, storedAt: current.storedAt });
      }
      throw error;
    },
  );
  entries.set(key, { ...(entry ?? { storedAt: 0 }), pending });
  return pending;
}

/** Drops every entry whose key starts with `prefix` (e.g. after connecting an account). */
export function invalidateCached(prefix: string) {
  for (const key of [...entries.keys()]) if (key.startsWith(prefix)) entries.delete(key);
}

export function clearCache() {
  entries.clear();
}

function trim() {
  while (entries.size > MAX_ENTRIES) {
    const oldest = entries.keys().next().value;
    if (oldest === undefined) break;
    entries.delete(oldest);
  }
}
