import type { StorageManager } from "sploop.io-api";

export type PlacementMode = "standard" | "double" | "enemy";
export type TargetPriority = "nearest" | "lowest-hp" | "threat";
export type PresetName = "balanced" | "rage" | "legit";

export interface ThalorSettings {
  keybinds: Record<string, string>;
  combat: {
    autoHeal: boolean;
    antiSync: boolean;
    autoBreakTrap: boolean;
    antiTrapRing: boolean;
    autoPlacer: boolean;
    autoReplacer: boolean;
    autoBreakMyObj: boolean;
    musketSync: boolean;
    naginataSync: boolean;
    predictiveAim: boolean;
    targetPriority: TargetPriority;
    autoMill: boolean;
    autoBed: boolean;
    autoScuba: boolean;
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
    radar: boolean;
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
    cleanUi: boolean;
    menuTransparency: boolean;
    hudPos: { x: number; y: number };
    targetPos: { x: number | null; y: number | null };
  };
  debug: {
    showHitboxes: boolean;
    showRangeRings: boolean;
    showEntityLabels: boolean;
    showVelocityVectors: boolean;
    logPackets: boolean;
  };
  misc: {
    killChat: boolean;
    killMessage: string;
    autoChat: boolean;
    autoChatMessages: string[];
    autoSpawn: boolean;
    autoAcceptClan: boolean;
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
  },
  combat: {
    autoHeal: true,
    antiSync: true,
    autoBreakTrap: false,
    antiTrapRing: true,
    autoPlacer: false,
    autoReplacer: false,
    autoBreakMyObj: false,
    musketSync: false,
    naginataSync: false,
    predictiveAim: true,
    targetPriority: "nearest",
    autoMill: false,
    autoBed: false,
    autoScuba: false,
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
    radar: true,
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
    cleanUi: true,
    menuTransparency: false,
    hudPos: { x: 14, y: 14 },
    targetPos: { x: null, y: null },
  },
  debug: {
    showHitboxes: false,
    showRangeRings: false,
    showEntityLabels: false,
    showVelocityVectors: false,
    logPackets: true,
  },
  misc: {
    killChat: false,
    killMessage: "{KILL} down! GG {NAME}",
    autoChat: false,
    autoChatMessages: ["Thalor Client", "GG", "", ""],
    autoSpawn: false,
    autoAcceptClan: false,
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
  return deepMerge(cloneSettings(DEFAULT_SETTINGS) as unknown as Record<string, unknown>, saved) as unknown as ThalorSettings;
}

export function saveSettings(storage: StorageManager, settings: ThalorSettings): void {
  storage.set("settings", settings);
}

export function resetSettings(storage: StorageManager): ThalorSettings {
  storage.remove("settings");
  return cloneSettings(DEFAULT_SETTINGS);
}

export function applyPreset(settings: ThalorSettings, preset: PresetName): void {
  if (preset === "balanced") {
    Object.assign(settings.combat, {
      legitMode: false,
      autoHeal: true,
      antiSync: true,
      autoBreakTrap: true,
      antiTrapRing: true,
      autoPlacer: false,
      autoReplacer: false,
      musketSync: false,
      naginataSync: false,
      autoScuba: true,
      equipLastHat: true,
      placementCps: 25,
      placementMode: "standard" as PlacementMode,
    });
  } else if (preset === "rage") {
    Object.assign(settings.combat, {
      legitMode: false,
      autoHeal: true,
      antiSync: true,
      autoBreakTrap: true,
      antiTrapRing: true,
      autoPlacer: true,
      autoReplacer: true,
      musketSync: true,
      naginataSync: true,
      predictiveAim: true,
      autoScuba: true,
      equipLastHat: true,
      placementCps: 45,
      placementMode: "enemy" as PlacementMode,
    });
  } else if (preset === "legit") {
    Object.assign(settings.combat, {
      legitMode: true,
      legitAutoHeal: true,
      placeAssist: true,
      autoHeal: false,
      antiSync: false,
      autoBreakTrap: false,
      autoPlacer: false,
      autoReplacer: false,
      musketSync: false,
      naginataSync: false,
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
