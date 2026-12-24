import type { StorageManager } from "sploop.io-api";

/** In-memory StorageManager stand-in (only the methods Thalor uses). */
export function memoryStorage(initial: Record<string, unknown> = {}): StorageManager & { data: Map<string, unknown> } {
  const data = new Map<string, unknown>(Object.entries(initial).map(([k, v]) => [k, JSON.parse(JSON.stringify(v))]));
  const s = {
    data,
    get<T>(key: string, fallback: T): T {
      return data.has(key) ? (JSON.parse(JSON.stringify(data.get(key))) as T) : fallback;
    },
    set<T>(key: string, value: T): void {
      data.set(key, JSON.parse(JSON.stringify(value)));
    },
    remove(key: string): void {
      data.delete(key);
    },
    keys: () => [...data.keys()],
  };
  return s as unknown as StorageManager & { data: Map<string, unknown> };
}
