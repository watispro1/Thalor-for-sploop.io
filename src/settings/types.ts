import type { MultiboxRole } from "../multibox.js";

export type PlacementMode = "standard" | "double" | "enemy";
export type HealMode = "hybrid" | "lovey" | "safe" | "high_ping";
export type BullspamTrigger = "space" | "lmb" | "both";
export type AutoPlaceStyle = "dsync_plus" | "lovey_flank";
export type AutoBreakWeapon = "auto" | "primary" | "secondary";
export type TargetPriority = "nearest" | "lowest-hp" | "threat";
export type PresetName = "balanced" | "rage" | "legit";
export type UpgradePathName = "none" | "katana_musket" | "katana_hammer" | "naginata_musket" | "stick_shield";

/** Top-left position of a HUD element in viewport pixels. */
export interface HudPos {
  x: number;
  y: number;
}

/** Per-element HUD preferences. `pos: null` means "use the element's default placement". */
export interface HudElementPrefs {
  scale: number;
  pos: HudPos | null;
}

export type HudElementId = "status" | "target" | "arrayList" | "keystrokes";

/** Saved menu window rectangle (unscaled CSS pixels). */
export interface MenuRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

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
    aimbotRange: number;
    predictiveAim: boolean;
    targetPriority: TargetPriority;
    targetMaxRange: number;
    minFinisherHealth: number;
    musketSyncHealth: number;
    doubleMusketSyncHealth: number;
    naginataSyncHealth: number;
    antiFireballRange: number;
    antiBoostRange: number;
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
  };
  hud: {
    snapToEdges: boolean;
    status: HudElementPrefs;
    target: HudElementPrefs;
    arrayList: HudElementPrefs;
    keystrokes: HudElementPrefs;
  };
  ui: {
    scale: number;
    compact: boolean;
    animations: boolean;
    showDescriptions: boolean;
    favorites: string[];
    window: MenuRect | null;
    lastTab: string;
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

type Primitive = string | number | boolean | null | undefined;

/** Every dotted leaf path of T, treating arrays, nullable objects and primitives as leaves. */
export type LeafPaths<T> = {
  [K in keyof T & string]: T[K] extends Primitive | readonly unknown[]
    ? K
    : T[K] extends object
      ? null extends T[K]
        ? K
        : `${K}.${LeafPaths<T[K]>}`
      : K;
}[keyof T & string];

/** The value type stored at a dotted path. */
export type PathValue<T, P extends string> = P extends `${infer K}.${infer R}`
  ? K extends keyof T
    ? PathValue<T[K], R>
    : never
  : P extends keyof T
    ? T[P]
    : never;

/** Every schema-managed setting path (keybinds are described separately by KEYBIND_DEFS). */
export type SettingPath = LeafPaths<Omit<ThalorSettings, "keybinds">>;

export type PathsWhere<V> = {
  [P in SettingPath]: [PathValue<ThalorSettings, P>] extends [V] ? P : never;
}[SettingPath];
