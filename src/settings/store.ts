import type { StorageManager } from "sploop.io-api";
import { createDefaultSettings } from "./defaults.js";
import { CONFIG_VERSION, migrateConfig } from "./migrations.js";
import { cloneSettings } from "./paths.js";
import { normalizeSettings } from "./sanitize.js";
import type { ThalorSettings } from "./types.js";

export const SETTINGS_KEY = "settings";

/** Turns any stored/imported config (any version) into valid current settings. */
export function settingsFromRaw(raw: unknown): ThalorSettings {
  return normalizeSettings(migrateConfig(raw).data);
}

/** Serializable form of settings, tagged with the config version. */
export function serializeSettings(settings: ThalorSettings): Record<string, unknown> {
  return { configVersion: CONFIG_VERSION, ...cloneSettings(settings) };
}

export function loadSettings(storage: StorageManager): ThalorSettings {
  const raw = storage.get<unknown>(SETTINGS_KEY, null);
  const settings = settingsFromRaw(raw);
  // Persist the migrated form right away so older builds' keys are not re-migrated every load.
  if (raw && typeof raw === "object") storage.set(SETTINGS_KEY, serializeSettings(settings));
  return settings;
}

export function saveSettings(storage: StorageManager, settings: ThalorSettings): void {
  storage.set(SETTINGS_KEY, serializeSettings(settings));
}

export function resetSettings(storage: StorageManager): ThalorSettings {
  storage.remove(SETTINGS_KEY);
  return createDefaultSettings();
}
