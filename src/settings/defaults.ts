import { cloneSettings, setByPath } from "./paths.js";
import { ALL_DEFS, KEYBIND_DEFS } from "./schema.js";
import type { ThalorSettings } from "./types.js";

/** Builds the default settings object purely from the schema. */
export function buildDefaults(): ThalorSettings {
  const out: Record<string, unknown> = { keybinds: {} };
  for (const k of KEYBIND_DEFS) (out.keybinds as Record<string, string>)[k.id] = k.default;
  for (const def of ALL_DEFS) setByPath(out, def.path, cloneSettings(def.default));
  return out as unknown as ThalorSettings;
}

export const DEFAULT_SETTINGS: Readonly<ThalorSettings> = Object.freeze(buildDefaults());

export function createDefaultSettings(): ThalorSettings {
  return cloneSettings(DEFAULT_SETTINGS) as ThalorSettings;
}
