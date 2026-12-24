/** Reads a dotted path ("combat.autoHeal") from a nested object. */
export function getByPath(obj: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>(
    (acc, part) => (acc && typeof acc === "object" ? (acc as Record<string, unknown>)[part] : undefined),
    obj,
  );
}

/** Writes a dotted path, creating intermediate objects when missing. */
export function setByPath(obj: unknown, path: string, value: unknown): void {
  const parts = path.split(".");
  const last = parts.pop()!;
  let target = obj as Record<string, unknown>;
  for (const part of parts) {
    const next = target[part];
    if (!next || typeof next !== "object" || Array.isArray(next)) target[part] = {};
    target = target[part] as Record<string, unknown>;
  }
  target[last] = value;
}

export function cloneSettings<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj)) as T;
}

/** Copies values from `source` onto keys that already exist in `target` (recursively). Unknown keys are ignored. */
export function deepMerge<T extends object>(target: T, source: unknown): T {
  if (!source || typeof source !== "object") return target;
  const src = source as Record<string, unknown>;
  const tgt = target as Record<string, unknown>;
  for (const key of Object.keys(tgt)) {
    if (!(key in src)) continue;
    const tv = tgt[key];
    const sv = src[key];
    if (tv && typeof tv === "object" && !Array.isArray(tv) && sv && typeof sv === "object" && !Array.isArray(sv)) {
      deepMerge(tv, sv);
    } else if (sv !== undefined) {
      tgt[key] = sv;
    }
  }
  return target;
}
