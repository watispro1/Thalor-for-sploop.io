import type { StorageManager } from "sploop.io-api";
import type { MultiboxRole } from "./multibox.js";

export type PlacementMode = "standard" | "double" | "enemy";
export type HealMode = "hybrid" | "lovey" | "safe" | "high_ping";
export type BullspamTrigger = "space" | "lmb" | "both";
export type AutoPlaceStyle = "dsync_plus" | "lovey_flank";
export type AutoBreakWeapon = "auto" | "primary" | "secondary";
export type TargetPriority = "nearest" | "lowest-hp" | "threat";
export type PresetName = "balanced" | "rage" | "legit";
export type UpgradePathName = "none" | "katana_musket" | "katana_hammer" | "naginata_musket" | "stick_shield";

export interface ThalorSettings {
  keybinds: Record<string, string>;
  combat: {
    autoHeal: boolean;
    healMode: HealMode;
    antiClownHeal: boolean;
    autoHealDelay: number;
    antiSync: boolean;
    autoBreakTrap: boolean;
    autoBreakSpike: boolean;
    trapAfterBreak: boolean;
    autoBreakWeapon: AutoBreakWeapon;
    antiTrapRing: boolean;
    autoPlacer: boolean;
    autoPlaceStyle: AutoPlaceStyle;
    autoReplacer: boolean;
    autoBreakMyObj: boolean;
    autoTurret: boolean;
    antiFireball: boolean;
    antiBoost: boolean;
    musketSync: boolean;
    doubleMusketSync: boolean;
    naginataSync: boolean;
    aimbot: boolean;
    predictiveAim: boolean;
    targetPriority: TargetPriority;
    autoMill: boolean;
    autoBed: boolean;
    autoScuba: boolean;
    autoImmunity: boolean;
    autoJungle: boolean;
    autoBoostChase: boolean;
    bullspam: boolean;
    bullspamTrigger: BullspamTrigger;
    equipLastHat: boolean;
    placementCps: number;
    placementMode: PlacementMode;
    legitMode: boolean;
    legitAutoHeal: boolean;
    placeAssist: boolean;
  };
  visuals: {
    theme: string;
    statusHud: boolean;
    arrayList: boolean;
    targetHud: boolean;
    keystrokesHud: boolean;
    coordsHud: boolean;
    damageVignette: boolean;
    smoothZoom: boolean;
    reverseZoom: boolean;
    radar: boolean;
    radarSize: number;
    radarRange: number;
    enemyTracers: boolean;
    teammateTracers: boolean;
    tracerInfo: boolean;
    enemyColor: string;
    teammateColor: string;
    rainbowTracers: boolean;
    visualAim: boolean;
    leadIndicator: boolean;
    customCrosshair: boolean;
    spinningSpikes: boolean;
    spikeSpinSpeed: number;
    nightMode: boolean;
    winterSnow: boolean;
    killEffect: boolean;
    cleanUi: boolean;
    menuTransparency: boolean;
    performanceMode: boolean;
    hudPos: { x: number; y: number };
    targetPos: { x: number | null; y: number | null };
  };
  multibox: {
    enabled: boolean;
    role: MultiboxRole;
    channel: string;
    followMaster: boolean;
    followDistance: number;
    syncMove: boolean;
    syncAttack: boolean;
    syncPlace: boolean;
    syncHats: boolean;
    syncChat: boolean;
  };
  debug: {
    showHitboxes: boolean;
    showRangeRings: boolean;
    showEntityLabels: boolean;
    showVelocityVectors: boolean;
    logPackets: boolean;
  };
  misc: {
    autoCheckUpdates: boolean;
    autoUpgradePath: UpgradePathName;
    killChat: boolean;
    killMessage: string;
    autoChat: boolean;
    autoChatMessages: string[];
    autoSpawn: boolean;
    autoSpawnDelay: number;
    autoAcceptClan: boolean;
    antiAfk: boolean;
    streamerMode: boolean;
    hideGameChat: boolean;
    ppsGuard: boolean;
    maxPps: number;
    notifications: boolean;
  };
}

export const DEFAULT_SETTINGS: ThalorSettings = {
  keybinds: {
    primary: "Digit1",
    secondary: "Digit2",
    heal: "KeyQ",
    wall: "KeyE",
    spike: "KeyV",
    windmill: "KeyN",
    trap: "KeyF",
    platform: "KeyH",
    turret: "KeyR",
    spawn: "KeyP",
    fastBreak: "KeyK",
    spikeInsta: "KeyO",
    spikeCircle: "KeyL",
    autoAttack: "",
    toggleMenu: "Escape",
    hatUnequip: "KeyX",
    hatBush: "",
    hatBerserker: "KeyB",
    hatJungle: "KeyJ",
    hatCrystal: "KeyC",
    hatSpike: "KeyT",
    hatImmunity: "KeyI",
    hatBoost: "ShiftLeft",
    hatApple: "",
    hatScuba: "KeyG",
    hatHood: "KeyU",
    hatDemolist: "KeyZ",
    hatPumpkin: "KeyY",
  },
  combat: {
    autoHeal: true,
    healMode: "hybrid",
    antiClownHeal: true,
    autoHealDelay: 145,
    antiSync: true,
    autoBreakTrap: false,
    autoBreakSpike: true,
    trapAfterBreak: true,
    autoBreakWeapon: "auto",
    antiTrapRing: true,
    autoPlacer: false,
    autoPlaceStyle: "dsync_plus",
    autoReplacer: false,
    autoBreakMyObj: false,
    autoTurret: false,
    antiFireball: false,
    antiBoost: false,
    musketSync: false,
    doubleMusketSync: false,
    naginataSync: false,
    aimbot: false,
    predictiveAim: true,
    targetPriority: "nearest",
    autoMill: false,
    autoBed: false,
    autoScuba: false,
    autoImmunity: false,
    autoJungle: false,
    autoBoostChase: false,
    bullspam: false,
    bullspamTrigger: "space",
    equipLastHat: true,
    placementCps: 25,
    placementMode: "standard",
    legitMode: false,
    legitAutoHeal: false,
    placeAssist: false,
  },
  visuals: {
    theme: "violet",
    statusHud: true,
    arrayList: true,
    targetHud: true,
    keystrokesHud: false,
    coordsHud: true,
    damageVignette: true,
    smoothZoom: false,
    reverseZoom: false,
    radar: true,
    radarSize: 132,
    radarRange: 1100,
    enemyTracers: false,
    teammateTracers: false,
    tracerInfo: true,
    enemyColor: "#ff4d6d",
    teammateColor: "#4ade80",
    rainbowTracers: false,
    visualAim: false,
    leadIndicator: true,
    customCrosshair: false,
    spinningSpikes: true,
    spikeSpinSpeed: 2,
    nightMode: false,
    winterSnow: false,
    killEffect: true,
    cleanUi: true,
    menuTransparency: false,
    performanceMode: false,
    hudPos: { x: 14, y: 14 },
    targetPos: { x: null, y: null },
  },
  multibox: {
    enabled: false,
    role: "master",
    channel: "default",
    followMaster: true,
    followDistance: 120,
    syncMove: true,
    syncAttack: true,
    syncPlace: true,
    syncHats: true,
    syncChat: false,
  },
  debug: {
    showHitboxes: false,
    showRangeRings: false,
    showEntityLabels: false,
    showVelocityVectors: false,
    logPackets: true,
  },
  misc: {
    autoCheckUpdates: true,
    autoUpgradePath: "none",
    killChat: false,
    killMessage: "{KILL} down! GG {NAME}",
    autoChat: false,
    autoChatMessages: ["Thalor Client", "GG", "", ""],
    autoSpawn: false,
    autoSpawnDelay: 350,
    autoAcceptClan: false,
    antiAfk: false,
    streamerMode: false,
    hideGameChat: false,
    ppsGuard: true,
    maxPps: 500,
    notifications: true,
  },
};

export function cloneSettings<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj)) as T;
}

export function deepMerge<T extends Record<string, unknown>>(target: T, source: unknown): T {
  if (!source || typeof source !== "object") return target;
  const src = source as Record<string, unknown>;
  for (const key of Object.keys(target)) {
    if (!(key in src)) continue;
    const tv = target[key];
    const sv = src[key];
    if (
      tv &&
      typeof tv === "object" &&
      !Array.isArray(tv) &&
      sv &&
      typeof sv === "object" &&
      !Array.isArray(sv)
    ) {
      deepMerge(tv as Record<string, unknown>, sv);
    } else if (sv !== undefined) {
      (target as Record<string, unknown>)[key] = sv;
    }
  }
  return target;
}

export function loadSettings(storage: StorageManager): ThalorSettings {
  const saved = storage.get<Partial<ThalorSettings>>("settings", {});
  return sanitizeSettings(
    deepMerge(cloneSettings(DEFAULT_SETTINGS) as unknown as Record<string, unknown>, saved) as unknown as ThalorSettings,
  );
}

function clampNum(v: unknown, min: number, max: number, fallback: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function pickEnum<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
  return typeof v === "string" && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
}

/** Resets any value whose type differs from the default (corrupted / hand-edited / imported JSON). */
function coerceToDefaults(target: Record<string, unknown>, defaults: Record<string, unknown>): void {
  for (const key of Object.keys(defaults)) {
    const d = defaults[key];
    const v = target[key];
    if (d === null) continue; // nullable fields (e.g. HUD positions) accept number | null
    if (Array.isArray(d)) {
      if (!Array.isArray(v)) target[key] = JSON.parse(JSON.stringify(d));
      else if (d.every((x) => typeof x === "string")) target[key] = v.map((x) => (typeof x === "string" ? x : ""));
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
 * combat/overlay code: fixes wrong types, clamps numeric ranges, and falls back on unknown enums.
 */
export function sanitizeSettings(settings: ThalorSettings): ThalorSettings {
  coerceToDefaults(
    settings as unknown as Record<string, unknown>,
    DEFAULT_SETTINGS as unknown as Record<string, unknown>,
  );
  const c = settings.combat;
  const d = DEFAULT_SETTINGS.combat;
  c.placementCps = clampNum(c.placementCps, 1, 60, d.placementCps);
  c.autoHealDelay = clampNum(c.autoHealDelay, 95, 260, d.autoHealDelay);
  c.healMode = pickEnum(c.healMode, ["hybrid", "lovey", "safe", "high_ping"] as const, "hybrid");
  c.bullspamTrigger = pickEnum(c.bullspamTrigger, ["space", "lmb", "both"] as const, "space");
  c.autoPlaceStyle = pickEnum(c.autoPlaceStyle, ["dsync_plus", "lovey_flank"] as const, "dsync_plus");
  c.autoBreakWeapon = pickEnum(c.autoBreakWeapon, ["auto", "primary", "secondary"] as const, "auto");
  c.placementMode = pickEnum(c.placementMode, ["standard", "double", "enemy"] as const, "standard");
  c.targetPriority = pickEnum(c.targetPriority, ["nearest", "lowest-hp", "threat"] as const, "nearest");

  const v = settings.visuals;
  v.radarSize = clampNum(v.radarSize, 96, 200, DEFAULT_SETTINGS.visuals.radarSize);
  v.radarRange = clampNum(v.radarRange, 500, 2500, DEFAULT_SETTINGS.visuals.radarRange);
  v.spikeSpinSpeed = clampNum(v.spikeSpinSpeed, 0, 12, DEFAULT_SETTINGS.visuals.spikeSpinSpeed);

  const m = settings.misc;
  m.maxPps = clampNum(m.maxPps, 60, 1000, DEFAULT_SETTINGS.misc.maxPps);
  m.autoSpawnDelay = clampNum(m.autoSpawnDelay, 100, 2000, DEFAULT_SETTINGS.misc.autoSpawnDelay);
  m.autoUpgradePath = pickEnum(
    m.autoUpgradePath,
    ["none", "katana_musket", "katana_hammer", "naginata_musket", "stick_shield"] as const,
    "none",
  );

  settings.multibox.followDistance = clampNum(
    settings.multibox.followDistance,
    40,
    800,
    DEFAULT_SETTINGS.multibox.followDistance,
  );
  return settings;
}

export function saveSettings(storage: StorageManager, settings: ThalorSettings): void {
  storage.set("settings", settings);
}

export function resetSettings(storage: StorageManager): ThalorSettings {
  storage.remove("settings");
  return cloneSettings(DEFAULT_SETTINGS);
}

export function saveProfile(storage: StorageManager, slot: 1 | 2 | 3, settings: ThalorSettings): void {
  storage.set(`profile_${slot}`, cloneSettings(settings));
}

export function loadProfile(storage: StorageManager, slot: 1 | 2 | 3): ThalorSettings | null {
  const saved = storage.get<Partial<ThalorSettings> | null>(`profile_${slot}`, null);
  if (!saved || typeof saved !== "object") return null;
  return sanitizeSettings(
    deepMerge(cloneSettings(DEFAULT_SETTINGS) as unknown as Record<string, unknown>, saved) as unknown as ThalorSettings,
  );
}

export function applyPreset(settings: ThalorSettings, preset: PresetName): void {
  if (preset === "balanced") {
    Object.assign(settings.combat, {
      legitMode: false,
      autoHeal: true,
      healMode: "hybrid" as HealMode,
      antiSync: true,
      autoBreakTrap: true,
      antiTrapRing: true,
      autoPlacer: false,
      autoReplacer: false,
      autoTurret: false,
      musketSync: false,
      doubleMusketSync: false,
      naginataSync: false,
      aimbot: false,
      autoScuba: true,
      autoJungle: true,
      equipLastHat: true,
      placementCps: 25,
      placementMode: "standard" as PlacementMode,
    });
  } else if (preset === "rage") {
    Object.assign(settings.combat, {
      legitMode: false,
      autoHeal: true,
      healMode: "hybrid" as HealMode,
      antiSync: true,
      autoBreakTrap: true,
      antiTrapRing: true,
      autoPlacer: true,
      autoReplacer: true,
      autoTurret: true,
      antiFireball: true,
      antiBoost: true,
      musketSync: true,
      doubleMusketSync: false,
      naginataSync: true,
      aimbot: false,
      predictiveAim: true,
      autoScuba: true,
      autoImmunity: true,
      autoJungle: true,
      autoBoostChase: true,
      bullspam: true,
      equipLastHat: true,
      placementCps: 45,
      placementMode: "enemy" as PlacementMode,
    });
  } else if (preset === "legit") {
    Object.assign(settings.combat, {
      legitMode: true,
      legitAutoHeal: true,
      healMode: "safe" as HealMode,
      placeAssist: true,
      autoHeal: false,
      antiSync: false,
      autoBreakTrap: false,
      autoPlacer: false,
      autoReplacer: false,
      autoTurret: false,
      antiFireball: false,
      antiBoost: false,
      musketSync: false,
      doubleMusketSync: false,
      naginataSync: false,
      aimbot: false,
      autoImmunity: false,
      autoBoostChase: false,
      bullspam: false,
    });
  }
}

export function formatKey(code: string): string {
  if (!code) return "NONE";
  if (code.startsWith("Mouse")) {
    const idx = code.slice(5);
    const map: Record<string, string> = { "0": "LMB", "1": "MMB", "2": "RMB", "3": "MB4", "4": "MB5" };
    return map[idx] || `M${idx}`;
  }
  return code
    .replace(/^Key/, "")
    .replace(/^Digit/, "")
    .replace(/^Numpad/, "NUM ")
    .replace(/^Arrow/, "ARR ")
    .replace("ShiftLeft", "L-SHIFT")
    .replace("ShiftRight", "R-SHIFT")
    .replace("ControlLeft", "L-CTRL")
    .replace("ControlRight", "R-CTRL")
    .replace("AltLeft", "L-ALT")
    .replace("AltRight", "R-ALT")
    .replace("Escape", "ESC")
    .toUpperCase();
}
