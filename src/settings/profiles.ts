import type { StorageManager } from "sploop.io-api";
import { CONFIG_VERSION } from "./migrations.js";
import { cloneSettings } from "./paths.js";
import { serializeSettings, settingsFromRaw } from "./store.js";
import type { ThalorSettings } from "./types.js";

export const PROFILES_KEY = "profiles";
const LEGACY_SLOT_KEYS = ["profile_1", "profile_2", "profile_3"] as const;
export const MAX_PROFILES = 24;
export const MAX_PROFILE_NAME = 32;

export interface ProfileMeta {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
}

interface StoredProfile extends ProfileMeta {
  data: Record<string, unknown>;
}

interface StoredProfiles {
  configVersion: number;
  activeId: string | null;
  list: StoredProfile[];
}

/** Portable single-profile export format. Raw settings objects (v2 exports) are accepted on import too. */
export interface ProfileExport {
  thalor: "profile";
  configVersion: number;
  name: string;
  settings: Record<string, unknown>;
}

export class ProfileError extends Error {}

export function cleanProfileName(name: string): string {
  return name.replace(/\s+/g, " ").trim().slice(0, MAX_PROFILE_NAME);
}

/** Interface preferences stay with the user, not with a profile (window position, scale, favorites…). */
function withoutUiPrefs(settings: ThalorSettings): Record<string, unknown> {
  const data = serializeSettings(settings);
  delete data.ui;
  return data;
}

/**
 * Named settings profiles: create, rename, duplicate, delete, load, export/import.
 * On first use it adopts the three legacy v2 slots (profile_1..3) as "Slot 1..3".
 */
export class ProfileStore {
  private state: StoredProfiles;
  private seq = 0;

  constructor(
    private readonly storage: StorageManager,
    private readonly now: () => number = () => Date.now(),
  ) {
    this.state = this.read();
  }

  private newId(): string {
    this.seq++;
    return `p${this.now().toString(36)}${this.seq.toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
  }

  private read(): StoredProfiles {
    const raw = this.storage.get<unknown>(PROFILES_KEY, null);
    if (raw && typeof raw === "object" && Array.isArray((raw as StoredProfiles).list)) {
      const r = raw as StoredProfiles;
      const list = r.list.filter(
        (p): p is StoredProfile =>
          !!p && typeof p === "object" && typeof p.id === "string" && typeof p.name === "string" && !!p.data && typeof p.data === "object",
      );
      return {
        configVersion: CONFIG_VERSION,
        activeId: list.some((p) => p.id === r.activeId) ? r.activeId : null,
        list,
      };
    }
    // First run on v3: adopt legacy slots.
    const state: StoredProfiles = { configVersion: CONFIG_VERSION, activeId: null, list: [] };
    LEGACY_SLOT_KEYS.forEach((key, i) => {
      const legacy = this.storage.get<unknown>(key, null);
      if (!legacy || typeof legacy !== "object") return;
      const t = this.now();
      state.list.push({
        id: this.newId(),
        name: `Slot ${i + 1}`,
        createdAt: t,
        updatedAt: t,
        data: serializeSettings(settingsFromRaw(legacy)),
      });
    });
    this.state = state;
    this.write();
    return state;
  }

  private write(): void {
    this.storage.set(PROFILES_KEY, this.state);
  }

  private get(id: string): StoredProfile {
    const p = this.state.list.find((x) => x.id === id);
    if (!p) throw new ProfileError("Profile not found");
    return p;
  }

  private uniqueName(base: string, ignoreId?: string): string {
    const clean = cleanProfileName(base) || "Profile";
    const taken = new Set(this.state.list.filter((p) => p.id !== ignoreId).map((p) => p.name.toLowerCase()));
    if (!taken.has(clean.toLowerCase())) return clean;
    for (let i = 2; i < 1000; i++) {
      const candidate = `${clean.slice(0, MAX_PROFILE_NAME - 4)} (${i})`;
      if (!taken.has(candidate.toLowerCase())) return candidate;
    }
    return `${clean.slice(0, 20)} ${this.now()}`;
  }

  list(): ProfileMeta[] {
    return this.state.list.map(({ id, name, createdAt, updatedAt }) => ({ id, name, createdAt, updatedAt }));
  }

  get activeId(): string | null {
    return this.state.activeId;
  }

  findByName(name: string): ProfileMeta | undefined {
    const q = name.trim().toLowerCase();
    return this.list().find((p) => p.name.toLowerCase() === q);
  }

  create(name: string, settings: ThalorSettings): ProfileMeta {
    if (this.state.list.length >= MAX_PROFILES) throw new ProfileError(`Profile limit reached (${MAX_PROFILES})`);
    const t = this.now();
    const p: StoredProfile = { id: this.newId(), name: this.uniqueName(name), createdAt: t, updatedAt: t, data: withoutUiPrefs(settings) };
    this.state.list.push(p);
    this.state.activeId = p.id;
    this.write();
    return { id: p.id, name: p.name, createdAt: t, updatedAt: t };
  }

  /** Overwrites a profile with the given settings. */
  save(id: string, settings: ThalorSettings): void {
    const p = this.get(id);
    p.data = withoutUiPrefs(settings);
    p.updatedAt = this.now();
    this.state.activeId = id;
    this.write();
  }

  rename(id: string, name: string): string {
    const p = this.get(id);
    if (!cleanProfileName(name)) throw new ProfileError("Name cannot be empty");
    p.name = this.uniqueName(name, id);
    p.updatedAt = this.now();
    this.write();
    return p.name;
  }

  duplicate(id: string): ProfileMeta {
    if (this.state.list.length >= MAX_PROFILES) throw new ProfileError(`Profile limit reached (${MAX_PROFILES})`);
    const src = this.get(id);
    const t = this.now();
    const p: StoredProfile = { id: this.newId(), name: this.uniqueName(`${src.name} copy`), createdAt: t, updatedAt: t, data: cloneSettings(src.data) };
    this.state.list.splice(this.state.list.indexOf(src) + 1, 0, p);
    this.write();
    return { id: p.id, name: p.name, createdAt: t, updatedAt: t };
  }

  delete(id: string): void {
    const p = this.get(id);
    this.state.list = this.state.list.filter((x) => x !== p);
    if (this.state.activeId === id) this.state.activeId = null;
    this.write();
  }

  /**
   * Returns the profile's settings merged with the caller's current interface prefs.
   * Marks the profile active.
   */
  load(id: string, current: ThalorSettings): ThalorSettings {
    const p = this.get(id);
    const next = settingsFromRaw(p.data);
    next.ui = cloneSettings(current.ui);
    this.state.activeId = id;
    this.write();
    return next;
  }

  exportProfile(id: string): ProfileExport {
    const p = this.get(id);
    return { thalor: "profile", configVersion: CONFIG_VERSION, name: p.name, settings: cloneSettings(p.data) };
  }

  /** Imports a ProfileExport or a raw settings JSON (any config version) as a new profile. */
  importProfile(json: unknown, fallbackName = "Imported"): ProfileMeta {
    const { name, settings } = parseSettingsImport(json, fallbackName);
    return this.create(name, settings);
  }
}

/** Parses an imported file: a ProfileExport, or a raw/legacy settings object. Throws on garbage. */
export function parseSettingsImport(json: unknown, fallbackName = "Imported"): { name: string; settings: ThalorSettings } {
  if (!json || typeof json !== "object" || Array.isArray(json)) throw new ProfileError("Not a Thalor settings file");
  const o = json as Record<string, unknown>;
  if (o.thalor === "profile" && o.settings && typeof o.settings === "object") {
    const name = typeof o.name === "string" && cleanProfileName(o.name) ? o.name : fallbackName;
    const raw = { configVersion: o.configVersion, ...(o.settings as Record<string, unknown>) };
    return { name: cleanProfileName(name), settings: settingsFromRaw(raw) };
  }
  const known = ["combat", "visuals", "keybinds", "misc", "multibox", "debug", "hud"];
  if (!known.some((k) => k in o)) throw new ProfileError("Not a Thalor settings file");
  return { name: cleanProfileName(fallbackName), settings: settingsFromRaw(o) };
}
