/**
 * Resolves keys in batches: `request(key)` queues it once; every `intervalMs`
 * up to `batchSize` queued keys are fetched together and the results stored.
 * Used for per-user lookups in chat (7TV cosmetics), so a busy
 * chat costs a request a second, not one per message.
 */
export interface BatchResolver<V> {
  request(key: string): void;
  get(key: string): V | null | undefined;
  /** Called after each batch with the keys it resolved. */
  subscribe(listener: (keys: string[]) => void): () => void;
  /** Key-indexed subscription: fires only when `key` resolves (O(batchSize) instead of O(rows × batchSize)). */
  subscribeKey(key: string, listener: () => void): () => void;
}

export function createBatchResolver<V>(
  fetchBatch: (keys: string[]) => Promise<Map<string, V | null>>,
  { batchSize = 25, intervalMs = 1_000, maxQueue = 200, maxResults = 5_000 } = {},
): BatchResolver<V> {
  const results = new Map<string, V | null>();
  const requested = new Set<string>();
  const queue: string[] = [];
  const listeners = new Set<(keys: string[]) => void>();
  const keyListeners = new Map<string, Set<() => void>>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const run = async () => {
    timer = undefined;
    const keys = queue.splice(0, batchSize);
    if (keys.length === 0) return;
    const fetched = await fetchBatch(keys).catch(() => null);
    for (const key of keys) {
      if (fetched) {
        if (results.size >= maxResults && !results.has(key)) {
          const oldest = results.keys().next().value;
          if (oldest !== undefined) {
            results.delete(oldest);
            requested.delete(oldest);
          }
        }
        results.set(key, fetched.get(key) ?? null);
      } else {
        requested.delete(key); // Failed: allow a later retry.
      }
    }
    if (fetched) {
      for (const listener of listeners) listener(keys);
      for (const key of keys) {
        const set = keyListeners.get(key);
        if (set) for (const fn of set) fn();
      }
    }
    if (queue.length) timer = setTimeout(() => void run(), intervalMs);
  };

  return {
    request(key) {
      if (requested.has(key)) return;
      requested.add(key);
      // A chat flood shouldn't grow the queue without bound; newest win.
      if (queue.length >= maxQueue) requested.delete(queue.shift() as string);
      queue.push(key);
      timer ??= setTimeout(() => void run(), queue.length >= batchSize ? 0 : intervalMs);
    },
    get: (key) => results.get(key),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    subscribeKey(key, listener) {
      let set = keyListeners.get(key);
      if (!set) {
        set = new Set();
        keyListeners.set(key, set);
      }
      set.add(listener);
      return () => {
        set.delete(listener);
        if (set.size === 0) keyListeners.delete(key);
      };
    },
  };
}
