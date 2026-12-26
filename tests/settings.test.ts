import { describe, expect, it } from "vitest";
import v2Defaults from "./fixtures/v2-defaults.json";
import { memoryStorage } from "./helpers.js";
import {
  ALL_DEFS,
  applyPreset,
  buildDefaults,
  cloneSettings,
  CONFIG_VERSION,
  DEFAULT_SETTINGS,
  findDef,
  getByPath,
  getConfigVersion,
  INTERNAL_DEFS,
  KEYBIND_DEFS,
  loadSettings,
  MAX_PROFILES,
  migrateConfig,
  parseSettingsImport,
  ProfileError,
  ProfileStore,
  sanitizeSettings,
  saveSettings,
  serializeSettings,
  SETTING_DEFS,
  settingsFromRaw,
  setByPath,
  type ThalorSettings,
} from "../src/settings/index.js";

function leafPaths(obj: unknown, prefix = ""): string[] {
  if (obj === null || typeof obj !== "object" || Array.isArray(obj)) return [prefix];
  const o = obj as Record<string, unknown>;
  if (prefix.endsWith(".pos") || prefix === "ui.window") return [prefix];
  return Object.keys(o).flatMap((k) => leafPaths(o[k], prefix ? `${prefix}.${k}` : k));
}

const fresh = (): ThalorSettings => cloneSettings(DEFAULT_SETTINGS) as ThalorSettings;

describe("settings schema", () => {
  it("derives defaults identical to v2.12 for every pre-existing setting (same settings, same defaults)", () => {
    const v2 = cloneSettings(v2Defaults) as Record<string, Record<string, unknown>>;
    delete v2.visuals!.hudPos;
    delete v2.visuals!.targetPos;
    const current = cloneSettings(DEFAULT_SETTINGS) as unknown as Record<string, Record<string, unknown>>;
    for (const key of ["aimbotRange", "antiBoostRange", "antiFireballRange", "doubleMusketSyncHealth", "minFinisherHealth", "musketSyncHealth", "naginataSyncHealth", "targetMaxRange"]) {
      delete current.combat![key];
    }
    for (const section of ["keybinds", "combat", "visuals", "multibox", "debug", "misc"] as const) {
      expect(current[section], section).toEqual(v2[section]);
    }
  });

  it("covers every leaf of the settings object exactly once", () => {
    const leaves = leafPaths({ ...DEFAULT_SETTINGS, keybinds: undefined }).filter((p) => !p.startsWith("keybinds"));
    const defPaths = ALL_DEFS.map((d) => d.path);
    expect(new Set(defPaths).size).toBe(defPaths.length);
    expect([...defPaths].sort()).toEqual([...leaves].sort());
    expect(KEYBIND_DEFS.map((k) => k.id).sort()).toEqual(Object.keys(DEFAULT_SETTINGS.keybinds).sort());
  });

  it("buildDefaults returns a fresh, mutable object each time", () => {
    const a = buildDefaults();
    const b = buildDefaults();
    a.combat.autoHeal = false;
    a.ui.favorites.push("x");
    expect(b.combat.autoHeal).toBe(true);
    expect(b.ui.favorites).toEqual([]);
  });

  it("has a valid definition for every visible setting", () => {
    const tabs = new Set(["combat", "visuals", "hud", "multibox", "misc", "debug", "interface"]);
    for (const def of SETTING_DEFS) {
      expect(def.label.trim(), def.path).not.toBe("");
      expect(def.description.trim().length, def.path).toBeGreaterThan(5);
      expect(tabs.has(def.tab), def.path).toBe(true);
      expect(def.group.trim(), def.path).not.toBe("");
      expect(getByPath(DEFAULT_SETTINGS, def.path), def.path).toEqual(def.default);
      if (def.kind === "slider") {
        expect(def.step).toBeGreaterThan(0);
        expect(def.min).toBeLessThan(def.max);
        expect(def.default).toBeGreaterThanOrEqual(def.hardMin ?? def.min);
        expect(def.default).toBeLessThanOrEqual(def.hardMax ?? def.max);
      }
      if (def.kind === "select") {
        expect(def.options.some((o) => o.value === def.default), def.path).toBe(true);
        expect(new Set(def.options.map((o) => o.value)).size).toBe(def.options.length);
      }
      if (def.requires) {
        expect(findDef(def.requires)?.kind, `${def.path} requires ${def.requires}`).toBe("toggle");
      }
    }
    expect(INTERNAL_DEFS.every((d) => d.kind === "internal")).toBe(true);
  });

  it("keeps every v2 menu setting reachable in the menu (maxPps stays internal like v2)", () => {
    const visible = new Set<string>(SETTING_DEFS.filter((d) => !d.hidden).map((d) => d.path));
    const v2 = v2Defaults as Record<string, Record<string, unknown>>;
    for (const section of ["combat", "visuals", "multibox", "debug", "misc"]) {
      for (const key of Object.keys(v2[section]!)) {
        const path = `${section}.${key}`;
        if (["visuals.hudPos", "visuals.targetPos", "misc.maxPps"].includes(path)) continue;
        expect(visible.has(path), path).toBe(true);
      }
    }
  });

  it("applyPreset values are unchanged", () => {
    const s = fresh();
    applyPreset(s, "rage");
    expect(s.combat).toMatchObject({ autoPlacer: true, placementCps: 45, placementMode: "enemy", aimbot: false, bullspam: true });
    applyPreset(s, "legit");
    expect(s.combat).toMatchObject({ legitMode: true, healMode: "safe", autoHeal: false, bullspam: false });
    applyPreset(s, "balanced");
    expect(s.combat).toMatchObject({ legitMode: false, autoHeal: true, placementCps: 25, placementMode: "standard" });
  });

  it("getByPath / setByPath create and read nested values", () => {
    const o: Record<string, unknown> = {};
    setByPath(o, "a.b.c", 3);
    expect(getByPath(o, "a.b.c")).toBe(3);
    expect(getByPath(o, "a.x.y")).toBeUndefined();
  });
});

describe("sanitizeSettings (schema-driven)", () => {
  it("clamps sliders to their hard bounds and keeps wider legacy values valid", () => {
    const s = fresh();
    s.visuals.radarRange = 2450; // above slider max (2400) but within v2 sanitize bound (2500)
    s.multibox.followDistance = 600; // above slider max (350), within v2 bound (800)
    s.visuals.spikeSpinSpeed = 99;
    s.ui.scale = 5;
    s.hud.target.scale = 0;
    const out = sanitizeSettings(s);
    expect(out.visuals.radarRange).toBe(2450);
    expect(out.multibox.followDistance).toBe(600);
    expect(out.visuals.spikeSpinSpeed).toBe(12);
    expect(out.ui.scale).toBe(1.4);
    expect(out.hud.target.scale).toBe(0.6);
  });

  it("falls back on unknown enums (incl. theme), bad positions and duplicate favorites", () => {
    const s = fresh() as unknown as Record<string, Record<string, unknown>>;
    s.visuals!.theme = "nope";
    s.combat!.targetPriority = "random";
    s.misc!.autoUpgradePath = 4;
    (s.hud!.status as Record<string, unknown>).pos = { x: "10", y: 2 };
    (s.hud!.arrayList as Record<string, unknown>).pos = { x: 10.4, y: 20.6 };
    s.ui!.window = { x: 1, y: 2, w: "big", h: 3 };
    s.ui!.favorites = ["combat.autoHeal", "combat.autoHeal", "", 5];
    s.keybinds!.spike = 42;
    const out = sanitizeSettings(s as unknown as ThalorSettings);
    expect(out.visuals.theme).toBe("violet");
    expect(out.combat.targetPriority).toBe("nearest");
    expect(out.misc.autoUpgradePath).toBe("none");
    expect(out.hud.status.pos).toBeNull();
    expect(out.hud.arrayList.pos).toEqual({ x: 10, y: 21 });
    expect(out.ui.window).toBeNull();
    expect(out.ui.favorites).toEqual(["combat.autoHeal"]);
    expect(out.keybinds.spike).toBe("KeyV");
  });

  it("leaves valid settings untouched", () => {
    expect(sanitizeSettings(fresh())).toEqual(DEFAULT_SETTINGS);
  });
});

describe("config migrations", () => {
  const v2Saved = () => {
    const raw = cloneSettings(v2Defaults) as Record<string, Record<string, unknown>>;
    raw.combat!.autoPlacer = true;
    raw.combat!.placementCps = 33;
    raw.visuals!.theme = "emerald";
    raw.visuals!.hudPos = { x: 300, y: 120 };
    raw.visuals!.targetPos = { x: 640, y: 40 };
    raw.keybinds!.spike = "KeyM";
    return raw;
  };

  it("treats untagged data as v2 and upgrades it to the current version", () => {
    expect(getConfigVersion({})).toBe(2);
    expect(getConfigVersion({ configVersion: 3 })).toBe(3);
    const res = migrateConfig(v2Saved());
    expect(res.fromVersion).toBe(2);
    expect(res.applied).toHaveLength(1);
    expect(res.data.hud).toEqual({ status: { pos: { x: 300, y: 120 } }, target: { pos: { x: 640, y: 40 } } });
    expect((res.data.visuals as Record<string, unknown>).hudPos).toBeUndefined();
  });

  it("maps the old default HUD position to the new automatic layout", () => {
    const raw = v2Saved();
    raw.visuals!.hudPos = { x: 14, y: 14 };
    raw.visuals!.targetPos = { x: null, y: null };
    const s = settingsFromRaw(raw);
    expect(s.hud.status.pos).toBeNull();
    expect(s.hud.target.pos).toBeNull();
  });

  it("carries every old value over through the full pipeline", () => {
    const s = settingsFromRaw(v2Saved());
    expect(s.combat.autoPlacer).toBe(true);
    expect(s.combat.placementCps).toBe(33);
    expect(s.visuals.theme).toBe("emerald");
    expect(s.keybinds.spike).toBe("KeyM");
    expect(s.hud.status.pos).toEqual({ x: 300, y: 120 });
    expect(s.hud.status.scale).toBe(1);
    expect(s.ui).toEqual(DEFAULT_SETTINGS.ui);
  });

  it("does not mutate its input, is idempotent for current configs and passes newer ones through", () => {
    const raw = v2Saved();
    const before = JSON.stringify(raw);
    migrateConfig(raw);
    expect(JSON.stringify(raw)).toBe(before);
    const current = serializeSettings(fresh());
    expect(current.configVersion).toBe(CONFIG_VERSION);
    expect(migrateConfig(current).applied).toEqual([]);
    const future = { configVersion: CONFIG_VERSION + 5, combat: { autoHeal: false }, futureThing: 1 };
    const s = settingsFromRaw(future);
    expect(s.combat.autoHeal).toBe(false);
    expect((s as unknown as Record<string, unknown>).futureThing).toBeUndefined();
  });

  it("handles garbage input", () => {
    expect(settingsFromRaw(null)).toEqual(DEFAULT_SETTINGS);
    expect(settingsFromRaw("x")).toEqual(DEFAULT_SETTINGS);
    expect(settingsFromRaw([1, 2])).toEqual(DEFAULT_SETTINGS);
  });

  it("loadSettings migrates stored v2 settings and re-saves them tagged", () => {
    const storage = memoryStorage({ settings: v2Saved() });
    const s = loadSettings(storage);
    expect(s.combat.placementCps).toBe(33);
    const stored = storage.data.get("settings") as Record<string, unknown>;
    expect(stored.configVersion).toBe(CONFIG_VERSION);
    expect((stored.visuals as Record<string, unknown>).hudPos).toBeUndefined();
    s.combat.placementCps = 40;
    saveSettings(storage, s);
    expect(loadSettings(storage).combat.placementCps).toBe(40);
  });

  it("loadSettings with nothing stored returns defaults without writing", () => {
    const storage = memoryStorage();
    expect(loadSettings(storage)).toEqual(DEFAULT_SETTINGS);
    expect(storage.data.has("settings")).toBe(false);
  });
});

describe("ProfileStore", () => {
  it("adopts legacy v2 slots as named profiles once", () => {
    const slot1 = cloneSettings(v2Defaults) as Record<string, Record<string, unknown>>;
    slot1.combat!.aimbot = true;
    const slot3 = cloneSettings(v2Defaults) as Record<string, Record<string, unknown>>;
    slot3.visuals!.theme = "gold";
    const storage = memoryStorage({ profile_1: slot1, profile_3: slot3 });
    const store = new ProfileStore(storage);
    expect(store.list().map((p) => p.name)).toEqual(["Slot 1", "Slot 3"]);
    const loaded = store.load(store.list()[0]!.id, fresh());
    expect(loaded.combat.aimbot).toBe(true);
    // A second store reads the saved list, not the legacy keys again
    expect(new ProfileStore(storage).list()).toHaveLength(2);
  });

  it("creates, renames (unique), duplicates, saves and deletes", () => {
    let t = 1000;
    const store = new ProfileStore(memoryStorage(), () => t++);
    const s = fresh();
    const a = store.create("  Ranked   PvP ", s);
    expect(a.name).toBe("Ranked PvP");
    expect(store.activeId).toBe(a.id);
    const b = store.create("ranked pvp", s);
    expect(b.name).toBe("ranked pvp (2)");
    expect(store.rename(b.id, "Chill")).toBe("Chill");
    expect(() => store.rename(b.id, "   ")).toThrow(ProfileError);
    const c = store.duplicate(a.id);
    expect(c.name).toBe("Ranked PvP copy");
    expect(store.list().map((p) => p.name)).toEqual(["Ranked PvP", "Ranked PvP copy", "Chill"]);
    s.combat.placementCps = 12;
    store.save(c.id, s);
    expect(store.load(c.id, fresh()).combat.placementCps).toBe(12);
    store.delete(c.id);
    expect(store.activeId).toBeNull();
    expect(store.list()).toHaveLength(2);
    expect(() => store.load("missing", fresh())).toThrow(ProfileError);
    expect(store.findByName("CHILL")?.id).toBe(b.id);
  });

  it("keeps the user's interface prefs when loading a profile", () => {
    const store = new ProfileStore(memoryStorage());
    const saved = fresh();
    saved.ui.scale = 0.8;
    const p = store.create("A", saved);
    const current = fresh();
    current.ui.compact = true;
    current.ui.favorites = ["combat.autoHeal"];
    const next = store.load(p.id, current);
    expect(next.ui.compact).toBe(true);
    expect(next.ui.scale).toBe(1);
    expect(next.ui.favorites).toEqual(["combat.autoHeal"]);
  });

  it("exports and re-imports profiles, and imports raw v2 settings files", () => {
    const store = new ProfileStore(memoryStorage());
    const s = fresh();
    s.combat.healMode = "safe";
    const p = store.create("Export me", s);
    const exported = store.exportProfile(p.id);
    expect(exported).toMatchObject({ thalor: "profile", configVersion: CONFIG_VERSION, name: "Export me" });
    const imported = store.importProfile(JSON.parse(JSON.stringify(exported)));
    expect(imported.name).toBe("Export me (2)");
    expect(store.load(imported.id, fresh()).combat.healMode).toBe("safe");

    const legacy = cloneSettings(v2Defaults) as Record<string, Record<string, unknown>>;
    legacy.visuals!.hudPos = { x: 99, y: 88 };
    const parsed = parseSettingsImport(legacy, "old-file");
    expect(parsed.name).toBe("old-file");
    expect(parsed.settings.hud.status.pos).toEqual({ x: 99, y: 88 });
    expect(() => parseSettingsImport({ hello: 1 })).toThrow(ProfileError);
    expect(() => parseSettingsImport(null)).toThrow(ProfileError);
  });

  it("enforces the profile limit", () => {
    const store = new ProfileStore(memoryStorage());
    for (let i = 0; i < MAX_PROFILES; i++) store.create(`P${i}`, fresh());
    expect(() => store.create("one more", fresh())).toThrow(ProfileError);
  });
});
