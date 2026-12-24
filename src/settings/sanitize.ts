import { createDefaultSettings, DEFAULT_SETTINGS } from "./defaults.js";
import { deepMerge, getByPath, setByPath } from "./paths.js";
import { SETTING_DEFS } from "./schema.js";
import type { HudPos, MenuRect, ThalorSettings } from "./types.js";

function clampNum(v: unknown, min: number, max: number, fallback: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function toPos(v: unknown): HudPos | null {
  if (!v || typeof v !== "object") return null;
  const { x, y } = v as Record<string, unknown>;
  return isFiniteNum(x) && isFiniteNum(y) ? { x: Math.round(x), y: Math.round(y) } : null;
}

function toRect(v: unknown): MenuRect | null {
  const p = toPos(v);
  if (!p) return null;
  const { w, h } = v as Record<string, unknown>;
  return isFiniteNum(w) && isFiniteNum(h) ? { ...p, w: Math.round(w), h: Math.round(h) } : null;
}

/** Resets any value whose type differs from the default (corrupted / hand-edited / imported JSON). */
function coerceToDefaults(target: Record<string, unknown>, defaults: Record<string, unknown>): void {
  for (const key of Object.keys(defaults)) {
    const d = defaults[key];
    const v = target[key];
    if (d === null) continue; // nullable fields are validated individually below
    if (Array.isArray(d)) {
      if (!Array.isArray(v)) target[key] = JSON.parse(JSON.stringify(d));
      else target[key] = v.map((x) => (typeof x === "string" ? x : ""));
    } else if (typeof d === "object") {
      if (!v || typeof v !== "object" || Array.isArray(v)) target[key] = JSON.parse(JSON.stringify(d));
      else coerceToDefaults(v as Record<string, unknown>, d as Record<string, unknown>);
    } else if (typeof v !== typeof d) {
      target[key] = d;
    }
  }
}

/**
 * Validates settings loaded from storage, profiles, or imported JSON so bad values can never crash
 * combat/overlay code: fixes wrong types, clamps numeric ranges and falls back on unknown enum values.
 * Ranges and enum values come from the schema.
 */
export function sanitizeSettings(settings: ThalorSettings): ThalorSettings {
  coerceToDefaults(settings as unknown as Record<string, unknown>, DEFAULT_SETTINGS as unknown as Record<string, unknown>);

  for (const def of SETTING_DEFS) {
    const value = getByPath(settings, def.path);
    if (def.kind === "slider") {
      setByPath(settings, def.path, clampNum(value, def.hardMin ?? def.min, def.hardMax ?? def.max, def.default));
    } else if (def.kind === "select") {
      if (!def.options.some((o) => o.value === value)) setByPath(settings, def.path, def.default);
    } else if (def.kind === "text" && typeof value === "string" && value.length > def.maxLength * 4) {
      setByPath(settings, def.path, value.slice(0, def.maxLength * 4));
    }
  }

  for (const id of ["status", "target", "arrayList", "keystrokes"] as const) {
    settings.hud[id].pos = toPos(settings.hud[id].pos);
  }
  settings.ui.window = toRect(settings.ui.window);
  settings.ui.favorites = [...new Set(settings.ui.favorites.filter((f) => f.length > 0))].slice(0, 64);
  for (const [k, v] of Object.entries(settings.keybinds)) {
    if (typeof v !== "string") settings.keybinds[k] = DEFAULT_SETTINGS.keybinds[k] ?? "";
  }
  return settings;
}

/** Merges any (already migrated) partial config onto fresh defaults and sanitizes it. */
export function normalizeSettings(raw: unknown): ThalorSettings {
  return sanitizeSettings(deepMerge(createDefaultSettings(), raw));
}
