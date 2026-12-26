import { THEMES } from "../constants.js";
import type { PathsWhere, PathValue, SettingPath, ThalorSettings } from "./types.js";

/**
 * Single source of truth for every Thalor setting: label, description, default, range/options,
 * which tab and group it lives in. DEFAULT_SETTINGS, sanitizing and the in-game menu are all
 * derived from these definitions.
 */

export type SettingTab = "combat" | "visuals" | "hud" | "multibox" | "misc" | "debug" | "interface";

export interface SettingMeta {
  label: string;
  description: string;
  tab: SettingTab;
  group: string;
  /** Extra search terms. */
  keywords?: string[];
  badge?: "beta" | "new";
  /** Dims the row while this boolean setting is off (purely visual; the setting stays editable). */
  requires?: PathsWhere<boolean>;
  /** Not rendered in the menu (still defaulted, sanitized and migrated). */
  hidden?: boolean;
}

export interface SelectOption<V extends string = string> {
  value: V;
  label: string;
}

export type ToggleDef = SettingMeta & { kind: "toggle"; path: PathsWhere<boolean>; default: boolean };
export type SliderDef = SettingMeta & {
  kind: "slider";
  path: PathsWhere<number>;
  default: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  /** Sanitize bounds when they are wider than the slider (keeps older saved values valid). */
  hardMin?: number;
  hardMax?: number;
};
export type SelectDef = SettingMeta & {
  kind: "select";
  path: PathsWhere<string>;
  default: string;
  options: SelectOption[];
};
export type ColorDef = SettingMeta & { kind: "color"; path: PathsWhere<string>; default: string };
export type TextDef = SettingMeta & { kind: "text"; path: PathsWhere<string>; default: string; maxLength: number };
export type TextListDef = SettingMeta & {
  kind: "textList";
  path: PathsWhere<string[]>;
  default: string[];
  maxLength: number;
};
export type InternalDef = {
  kind: "internal";
  path: SettingPath;
  default: unknown;
  label: string;
  description: string;
};

export type SettingDef = ToggleDef | SliderDef | SelectDef | ColorDef | TextDef | TextListDef;
export type AnySettingDef = SettingDef | InternalDef;

type Meta = Omit<SettingMeta, "tab" | "group">;

const toggle = (path: ToggleDef["path"], dflt: boolean, label: string, description: string, extra: Partial<Meta> = {}) =>
  ({ kind: "toggle", path, default: dflt, label, description, ...extra }) as const;

const slider = (
  path: SliderDef["path"],
  dflt: number,
  range: { min: number; max: number; step: number; unit?: string; hardMin?: number; hardMax?: number },
  label: string,
  description: string,
  extra: Partial<Meta> = {},
) => ({ kind: "slider", path, default: dflt, ...range, label, description, ...extra }) as const;

function select<P extends SelectDef["path"]>(
  path: P,
  dflt: PathValue<ThalorSettings, P>,
  options: Array<SelectOption<PathValue<ThalorSettings, P> & string>>,
  label: string,
  description: string,
  extra: Partial<Meta> = {},
) {
  return { kind: "select", path, default: dflt as string, options: options as SelectOption[], label, description, ...extra } as const;
}

const color = (path: ColorDef["path"], dflt: string, label: string, description: string, extra: Partial<Meta> = {}) =>
  ({ kind: "color", path, default: dflt, label, description, ...extra }) as const;

const text = (path: TextDef["path"], dflt: string, maxLength: number, label: string, description: string, extra: Partial<Meta> = {}) =>
  ({ kind: "text", path, default: dflt, maxLength, label, description, ...extra }) as const;

function internal<P extends SettingPath>(path: P, dflt: PathValue<ThalorSettings, P>, label: string): InternalDef {
  return { kind: "internal", path, default: dflt, label, description: "" };
}

type Draft = Omit<SettingDef, "tab" | "group"> | Omit<TextListDef, "tab" | "group">;

/** Attaches tab + group to a list of definitions. */
function group(tab: SettingTab, name: string, defs: Draft[]): SettingDef[] {
  return defs.map((d) => ({ ...d, tab, group: name }) as SettingDef);
}

const HUD_SCALE = { min: 0.6, max: 1.6, step: 0.05, unit: "×" } as const;

export const SETTING_DEFS: readonly SettingDef[] = [
  // ───────────────────────── Combat ─────────────────────────
  ...group("combat", "Healing", [
    toggle("combat.autoHeal", true, "Auto Heal", "Eats food automatically when you take damage."),
    select("combat.healMode", "hybrid", [
      { value: "hybrid", label: "Hybrid (Lovey + Anti-Clown)" },
      { value: "lovey", label: "Lovey Fast (Max Speed)" },
      { value: "high_ping", label: "High-Ping (200ms @ >=80ms)" },
      { value: "safe", label: "Safe (Strict Anti-Shame)" },
    ], "Heal Mode", "How Auto Heal paces food: fastest, safest, or tuned for high ping.", { requires: "combat.autoHeal", keywords: ["lovey", "shame"] }),
    toggle("combat.antiClownHeal", true, "Anti-Clown Heal Guard", "Avoids heal timings that would trigger the clown (shame) penalty.", { requires: "combat.autoHeal" }),
    slider("combat.autoHealDelay", 145, { min: 95, max: 260, step: 5, unit: "ms" }, "Auto Heal Delay", "Delay before Auto Heal reacts to damage. Lower is faster, higher is safer.", { requires: "combat.autoHeal", keywords: ["clown", "speed"] }),
    toggle("combat.antiSync", true, "Anti-Sync / Anti-Insta", "Reacts to burst/insta-kill attempts with emergency heals and Crystal Gear.", { keywords: ["insta"] }),
  ]),
  ...group("combat", "Traps & Breaking", [
    toggle("combat.autoBreakTrap", false, "Auto Break Trap", "Breaks out of an enemy trap automatically when you get caught."),
    toggle("combat.autoBreakSpike", true, "Auto Break Spike First", "While trapped, breaks a nearby enemy spike before the trap.", { requires: "combat.autoBreakTrap" }),
    toggle("combat.trapAfterBreak", true, "Trap After Break", "Places a trap or spike on the spot you just escaped from.", { requires: "combat.autoBreakTrap" }),
    select("combat.autoBreakWeapon", "auto", [
      { value: "auto", label: "Auto (Hammer or Primary)" },
      { value: "primary", label: "Primary Only" },
      { value: "secondary", label: "Secondary" },
    ], "Auto Break Weapon", "Which weapon is used to break traps.", { requires: "combat.autoBreakTrap", keywords: ["hammer"] }),
    toggle("combat.antiTrapRing", true, "Anti-Trap Defense Ring", "Places flanking traps around you while you are trapped."),
    toggle("combat.antiBoost", false, "Anti-Boost Trap", "Places a trap in the path of an enemy rushing at you."),
    slider("combat.antiBoostRange", 340, { min: 180, max: 500, step: 10, unit: "px" }, "Anti-Boost Range", "Maximum distance at which a boost rush can trigger a defensive trap.", { requires: "combat.antiBoost", keywords: ["rush", "distance"] }),
    toggle("combat.antiFireball", false, "Anti-Fireball Platform", "Places a platform toward a nearby fireball."),
    slider("combat.antiFireballRange", 170, { min: 100, max: 260, step: 5, unit: "px" }, "Fireball Block Range", "How close an incoming fireball must be before placing a platform.", { requires: "combat.antiFireball", keywords: ["distance", "platform"] }),
  ]),
  ...group("combat", "Placement", [
    toggle("combat.autoPlacer", false, "Auto Placer", "Places spikes/traps around nearby enemies automatically."),
    select("combat.autoPlaceStyle", "dsync_plus", [
      { value: "dsync_plus", label: "Dsync+ (3-Spike Kill + Lead)" },
      { value: "lovey_flank", label: "Lovey v0.4 (±1.5 Spike / ±0.45 Trap)" },
    ], "Auto Place Style", "The placement pattern Auto Placer uses.", { requires: "combat.autoPlacer", keywords: ["dsync", "lovey", "flank"] }),
    toggle("combat.autoReplacer", false, "Auto Replacer", "Replaces your broken traps/spikes with the same type near a fight."),
    toggle("combat.autoBreakMyObj", false, "Auto Break My Obj", "Out of combat, breaks your own nearby traps and spikes."),
    toggle("combat.autoTurret", false, "Auto Turret", "Places a turret toward a nearby enemy when you are healthy."),
    toggle("combat.autoMill", false, "Auto Mill", "Out of combat, drops windmills behind you as you walk."),
    toggle("combat.autoBed", false, "Auto Bed on Spawn", "Places a Cosy Bed after spawning."),
    slider("combat.placementCps", 25, { min: 1, max: 60, step: 1, unit: "cps" }, "Placement Speed", "How fast held placement keys repeat.", { keywords: ["cps"] }),
    select("combat.placementMode", "standard", [
      { value: "standard", label: "Standard (Cursor)" },
      { value: "double", label: "Triple Spread (Fan)" },
      { value: "enemy", label: "Smart Enemy-Aimed" },
    ], "Placement Mode", "Where held placement keys put items."),
  ]),
  ...group("combat", "Syncs & Aim", [
    toggle("combat.musketSync", false, "Musket Sync", "Musket finisher timing on a weakened target."),
    slider("combat.musketSyncHealth", 49, { min: 20, max: 90, step: 1, unit: "HP" }, "Musket Sync Target HP", "Fire Musket Sync when the target is at or below this health.", { requires: "combat.musketSync", keywords: ["threshold", "finisher"] }),
    toggle("combat.doubleMusketSync", false, "Double Musket Sync", "Primary + Berserker + Musket finisher at close range."),
    slider("combat.doubleMusketSyncHealth", 70, { min: 30, max: 100, step: 1, unit: "HP" }, "Double Musket Target HP", "Fire Double Musket Sync when the target is at or below this health.", { requires: "combat.doubleMusketSync", keywords: ["threshold", "insta"] }),
    toggle("combat.naginataSync", false, "Naginata Sync", "Naginata finisher timing on a weakened target."),
    slider("combat.naginataSyncHealth", 65, { min: 20, max: 100, step: 1, unit: "HP" }, "Naginata Target HP", "Fire Naginata Sync when the target is at or below this health.", { requires: "combat.naginataSync", keywords: ["threshold", "finisher"] }),
    slider("combat.minFinisherHealth", 55, { min: 20, max: 100, step: 1, unit: "HP" }, "Minimum Own HP for Sync", "Never start a finisher below this health; survival remains priority.", { keywords: ["safety", "threshold"] }),
    toggle("combat.aimbot", false, "Aimbot (Auto Aim)", "Turns your aim toward the selected target."),
    slider("combat.aimbotRange", 800, { min: 200, max: 1400, step: 25, unit: "px" }, "Aimbot Range", "Maximum target distance for automatic aiming.", { requires: "combat.aimbot", keywords: ["distance"] }),
    toggle("combat.predictiveAim", true, "Predictive Velocity Aim", "Leads moving targets based on their velocity."),
    select("combat.targetPriority", "nearest", [
      { value: "nearest", label: "Nearest Enemy" },
      { value: "lowest-hp", label: "Lowest HP" },
      { value: "threat", label: "Highest Threat (Berserker)" },
    ], "Target Priority", "Which enemy is treated as the current target."),
    slider("combat.targetMaxRange", 1200, { min: 300, max: 2400, step: 50, unit: "px" }, "Target Max Range", "Ignore enemies beyond this distance when selecting an automated combat target.", { keywords: ["focus", "distance"] }),
  ]),
  ...group("combat", "Hats & Movement", [
    toggle("combat.autoScuba", false, "Auto Scuba (River)", "Wears Scuba Gear while you are in the river."),
    toggle("combat.autoImmunity", false, "Auto Immunity (PvP)", "Wears Immunity Gear against Berserker/Spike Gear enemies up close."),
    toggle("combat.autoJungle", false, "Auto Jungle (Low HP)", "Wears Jungle Gear at low HP when no enemy is in melee range."),
    toggle("combat.autoBoostChase", false, "Auto Boost Chase", "Wears the Boost Hat when an enemy is at mid range."),
    toggle("combat.equipLastHat", true, "Equip Last Hat on Spawn", "Re-equips the hat you wore before dying."),
  ]),
  ...group("combat", "Bullspam", [
    toggle("combat.bullspam", false, "Bullspam / Hitspam (No Hat Swap)", "Fast melee hit-spam while the trigger is held. Never swaps hats.", { keywords: ["hitspam"] }),
    select("combat.bullspamTrigger", "space", [
      { value: "space", label: "Hold Space" },
      { value: "lmb", label: "Hold Left Click" },
      { value: "both", label: "Both (Space + LMB)" },
    ], "Bullspam Trigger", "Which input holds bullspam.", { requires: "combat.bullspam", keywords: ["left click"] }),
  ]),
  ...group("combat", "Legit Mode", [
    toggle("combat.legitMode", false, "Enable Legit Mode", "Switches to humanized assists only and hides the ArrayList."),
    toggle("combat.legitAutoHeal", false, "Legit Auto Heal", "Slower, human-like healing used in Legit Mode.", { requires: "combat.legitMode" }),
    toggle("combat.placeAssist", false, "Place Assist (Humanized)", "Humanized placement help used in Legit Mode.", { requires: "combat.legitMode" }),
  ]),

  // ───────────────────────── Visuals ─────────────────────────
  ...group("visuals", "Theme & Performance", [
    select("visuals.theme", "violet", Object.entries(THEMES).map(([value, t]) => ({ value, label: t.name })), "Accent Theme", "Accent colour shared by the menu, HUD and overlays.", { keywords: ["color", "colour"] }),
    toggle("visuals.performanceMode", false, "Performance Mode (Low CPU)", "Halves overlay frame rate and disables blur, snow and stars.", { keywords: ["fps", "lag"] }),
    toggle("visuals.menuTransparency", false, "Menu Transparency", "Frosted-glass menu background."),
    toggle("visuals.cleanUi", true, "Clean UI / Hide Ads", "Hides ad slots and promo clutter on the Sploop.io page."),
  ]),
  ...group("visuals", "Overlays", [
    toggle("visuals.damageVignette", true, "Damage Vignette Flash", "Red screen-edge flash on hits and at low HP."),
    toggle("visuals.visualAim", false, "Visual Aim Line", "Draws a line in the direction you are aiming."),
    toggle("visuals.leadIndicator", true, "Predictive Lead Dot", "Shows where the nearest enemy is heading."),
    toggle("visuals.customCrosshair", false, "Custom Crosshair", "Themed crosshair at your cursor."),
  ]),
  ...group("visuals", "Camera & Radar", [
    toggle("visuals.smoothZoom", false, "Smooth Wheel Zoom", "Zoom the camera with the mouse wheel."),
    toggle("visuals.reverseZoom", false, "Reverse Zoom Direction", "Flips the mouse-wheel zoom direction.", { requires: "visuals.smoothZoom" }),
    toggle("visuals.radar", true, "Corner Radar / Minimap", "Radar in the bottom-right corner showing players, traps and spikes.", { keywords: ["minimap"] }),
    slider("visuals.radarSize", 132, { min: 96, max: 200, step: 4, unit: "px" }, "Radar Size", "Diameter of the radar.", { requires: "visuals.radar" }),
    slider("visuals.radarRange", 1100, { min: 500, max: 2400, step: 100, hardMax: 2500 }, "Radar Range", "World distance covered by the radar.", { requires: "visuals.radar" }),
  ]),
  ...group("visuals", "Tracers", [
    toggle("visuals.enemyTracers", false, "Enemy Tracers", "Lines from you to every visible enemy."),
    color("visuals.enemyColor", "#ff4d6d", "Enemy Color", "Colour of enemy tracers.", { requires: "visuals.enemyTracers" }),
    toggle("visuals.teammateTracers", false, "Teammate Tracers", "Dashed lines to your clan mates."),
    color("visuals.teammateColor", "#4ade80", "Teammate Color", "Colour of teammate tracers.", { requires: "visuals.teammateTracers" }),
    toggle("visuals.tracerInfo", true, "Tracer Dist & HP Badges", "Distance and HP labels on enemy tracers.", { requires: "visuals.enemyTracers" }),
    toggle("visuals.rainbowTracers", false, "Rainbow Mode", "Cycles tracer and crosshair colours."),
  ]),
  ...group("visuals", "World & Atmosphere", [
    toggle("visuals.spinningSpikes", true, "Spinning Spikes", "Spikes slowly rotate (cosmetic)."),
    slider("visuals.spikeSpinSpeed", 2, { min: 0.5, max: 8, step: 0.5, hardMin: 0, hardMax: 12 }, "Spin Speed", "Rotation speed of spinning spikes.", { requires: "visuals.spinningSpikes" }),
    toggle("visuals.nightMode", false, "Night Mode + Stars", "Darkens the page with falling stars."),
    toggle("visuals.winterSnow", false, "Winter Snow (Canvas)", "Lightweight snowfall overlay."),
    toggle("visuals.killEffect", true, "Kill Border Effect", "Short screen glow when you get a kill."),
  ]),

  // ───────────────────────── HUD ─────────────────────────
  ...group("hud", "Elements", [
    toggle("visuals.statusHud", true, "Status HUD", "FPS, ping, CPS/PPS, kills, hat and hat cooldown."),
    toggle("visuals.coordsHud", true, "Coordinates & Biome", "Position and biome line inside the Status HUD.", { requires: "visuals.statusHud" }),
    toggle("visuals.arrayList", true, "Active Module ArrayList", "List of enabled modules (hidden in Legit Mode)."),
    toggle("visuals.targetHud", true, "Target HUD", "Nearest enemy's name, HP and fight status."),
    toggle("visuals.keystrokesHud", false, "Keystrokes HUD (WASD)", "Shows WASD and mouse buttons as you press them."),
  ]),
  ...group("hud", "Layout", [
    toggle("hud.snapToEdges", true, "Snap to Edges", "While dragging (menu open), HUD panels snap to screen edges, the centre line and each other.", { badge: "new" }),
    slider("hud.status.scale", 1, HUD_SCALE, "Status HUD Scale", "Size of the Status HUD.", { requires: "visuals.statusHud", badge: "new" }),
    slider("hud.arrayList.scale", 1, HUD_SCALE, "ArrayList Scale", "Size of the ArrayList.", { requires: "visuals.arrayList", badge: "new" }),
    slider("hud.target.scale", 1, HUD_SCALE, "Target HUD Scale", "Size of the Target HUD.", { requires: "visuals.targetHud", badge: "new" }),
    slider("hud.keystrokes.scale", 1, HUD_SCALE, "Keystrokes Scale", "Size of the Keystrokes HUD.", { requires: "visuals.keystrokesHud", badge: "new" }),
  ]),

  // ───────────────────────── Multibox ─────────────────────────
  ...group("multibox", "Connection", [
    toggle("multibox.enabled", false, "Enable Multibox", "Links this tab with other Thalor tabs in the same browser.", { badge: "beta" }),
    select("multibox.role", "master", [
      { value: "master", label: "Master (Controller)" },
      { value: "slave", label: "Slave (Follower)" },
    ], "Tab Role", "The master tab leads; follower tabs mirror it.", { keywords: ["follower", "controller"] }),
    text("multibox.channel", "default", 24, "Channel Name", "Tabs only link up when they use the same channel name."),
  ]),
  ...group("multibox", "Follower Behaviour", [
    toggle("multibox.followMaster", true, "Follow Master Position", "Follower tabs walk toward the master."),
    slider("multibox.followDistance", 120, { min: 40, max: 350, step: 10, unit: "px", hardMax: 800 }, "Follow Distance", "How close followers stay to the master.", { requires: "multibox.followMaster" }),
    toggle("multibox.syncMove", true, "Sync Raw Movement", "Mirror the master's movement keys."),
    toggle("multibox.syncAttack", true, "Sync Aim & Attack", "Mirror the master's aim and attacks."),
    toggle("multibox.syncPlace", true, "Sync Place & Heal", "Mirror the master's placements and heals."),
    toggle("multibox.syncHats", true, "Sync Hats", "Mirror the master's hat changes."),
    toggle("multibox.syncChat", false, "Sync Chat", "Mirror the master's chat messages."),
  ]),

  // ───────────────────────── Misc ─────────────────────────
  ...group("misc", "Updates", [
    toggle("misc.autoCheckUpdates", true, "Auto Check Updates on Start", "Checks GitHub for a newer Thalor release when the game loads."),
  ]),
  ...group("misc", "Automation", [
    select("misc.autoUpgradePath", "none", [
      { value: "none", label: "Disabled" },
      { value: "katana_musket", label: "Katana + Musket" },
      { value: "katana_hammer", label: "Katana + Hammer" },
      { value: "naginata_musket", label: "Naginata + Musket" },
      { value: "stick_shield", label: "Stick + Shield" },
    ], "Auto Upgrade Path", "Picks age-up upgrades along the chosen weapon path."),
    toggle("misc.autoSpawn", false, "Auto Spawn", "Respawns automatically after death."),
    slider("misc.autoSpawnDelay", 350, { min: 100, max: 2000, step: 50, unit: "ms" }, "Auto Spawn Delay", "Wait before respawning.", { requires: "misc.autoSpawn" }),
    toggle("misc.autoAcceptClan", false, "Auto Accept Clan Requests", "Accepts incoming clan join requests."),
    toggle("misc.antiAfk", false, "Anti-AFK Nudge", "Small look nudge after 25 s without input."),
    toggle("misc.ppsGuard", true, "PPS Kick Protection", "Holds back outgoing packets near the server's rate limit.", { keywords: ["kick", "packets"] }),
    slider("misc.maxPps", 500, { min: 60, max: 1000, step: 10 }, "Max PPS", "Packet-per-second ceiling for PPS Kick Protection.", { hidden: true }),
  ]),
  ...group("misc", "Privacy & Notifications", [
    toggle("misc.streamerMode", false, "Streamer / Privacy Mode", "Hides coordinates and enemy names in the HUD."),
    toggle("misc.hideGameChat", false, "Hide Game Chat Box", "Hides Sploop.io's chat box."),
    toggle("misc.notifications", true, "Toast Notifications", "Small pop-up notifications from Thalor."),
  ]),
  ...group("misc", "Chat", [
    toggle("misc.killChat", false, "Kill Chat", "Sends a message after each kill. {KILL} = kill count, {NAME} = victim."),
    text("misc.killMessage", "{KILL} down! GG {NAME}", 35, "Kill Message", "Template for Kill Chat.", { requires: "misc.killChat" }),
    toggle("misc.autoChat", false, "Auto Chat (Rotating)", "Cycles through the messages below."),
    { kind: "textList", path: "misc.autoChatMessages", default: ["Thalor Client", "GG", "", ""], maxLength: 35, label: "Auto Chat Messages", description: "Up to four rotating messages; empty lines are skipped.", requires: "misc.autoChat" },
  ]),

  // ───────────────────────── Debug ─────────────────────────
  ...group("debug", "Debug Canvas Overlays", [
    toggle("debug.showHitboxes", false, "Enemy Hitboxes & HP Bars", "Draws hitboxes and HP bars on enemies."),
    toggle("debug.showRangeRings", false, "Range Rings (65 / 165 / 200)", "Reference rings around your player."),
    toggle("debug.showEntityLabels", false, "Entity ID & Velocity Labels", "Entity ids and velocities under enemies."),
    toggle("debug.showVelocityVectors", false, "Enemy Velocity Vectors", "Arrows showing enemy movement."),
    toggle("debug.logPackets", true, "Capture Packet Log", "Records WebSocket packets for the logger below."),
  ]),

  // ───────────────────────── Interface ─────────────────────────
  ...group("interface", "Menu", [
    slider("ui.scale", 1, { min: 0.6, max: 1.4, step: 0.05, unit: "×" }, "Menu Scale", "Shrink the menu for small screens or enlarge it for big ones.", { badge: "new", keywords: ["zoom", "size"] }),
    toggle("ui.compact", false, "Compact Mode", "Denser layout; descriptions move into tooltips.", { badge: "new", keywords: ["dense"] }),
    toggle("ui.showDescriptions", true, "Show Descriptions", "Show a one-line explanation under each setting.", { badge: "new" }),
    toggle("ui.animations", true, "Animations", "Open/close and tab transitions.", { badge: "new", keywords: ["motion"] }),
  ]),
];

export const INTERNAL_DEFS: readonly InternalDef[] = [
  internal("hud.status.pos", null, "Status HUD position"),
  internal("hud.target.pos", null, "Target HUD position"),
  internal("hud.arrayList.pos", null, "ArrayList position"),
  internal("hud.keystrokes.pos", null, "Keystrokes position"),
  internal("ui.favorites", [], "Pinned settings"),
  internal("ui.window", null, "Menu window rectangle"),
  internal("ui.lastTab", "combat", "Last open tab"),
];

export const ALL_DEFS: readonly AnySettingDef[] = [...SETTING_DEFS, ...INTERNAL_DEFS];

export function findDef(path: string): SettingDef | undefined {
  return SETTING_DEFS.find((d) => d.path === path);
}

// ───────────────────────── Keybinds ─────────────────────────

export interface KeybindDef {
  id: string;
  label: string;
  description: string;
  group: string;
  default: string;
}

const kb = (id: string, dflt: string, label: string, description: string, groupName: string): KeybindDef => ({
  id,
  default: dflt,
  label,
  description,
  group: groupName,
});

export const KEYBIND_DEFS: readonly KeybindDef[] = [
  kb("primary", "Digit1", "Primary Weapon", "Switch to your primary weapon.", "Items & Weapons"),
  kb("secondary", "Digit2", "Secondary Weapon", "Switch to your secondary weapon.", "Items & Weapons"),
  kb("heal", "KeyQ", "Heal (Food)", "Hold to eat food.", "Items & Weapons"),
  kb("wall", "KeyE", "Wall", "Hold to place walls.", "Items & Weapons"),
  kb("spike", "KeyV", "Spike", "Hold to place spikes.", "Items & Weapons"),
  kb("windmill", "KeyN", "Windmill", "Hold to place windmills.", "Items & Weapons"),
  kb("trap", "KeyF", "Trap / Boost", "Hold to place traps or boost pads.", "Items & Weapons"),
  kb("platform", "KeyH", "Platform", "Hold to place platforms.", "Items & Weapons"),
  kb("turret", "KeyR", "Turret", "Hold to place turrets.", "Items & Weapons"),
  kb("spawn", "KeyP", "Cosy Bed", "Place a Cosy Bed.", "Items & Weapons"),
  kb("fastBreak", "KeyK", "Fast Break (Hold)", "Hold to break structures with Demolist.", "Combat & Menu"),
  kb("spikeInsta", "KeyO", "Spike Insta", "Run the spike insta combo.", "Combat & Menu"),
  kb("spikeCircle", "KeyL", "Spike Circle (360°)", "Place spikes all around you.", "Combat & Menu"),
  kb("autoAttack", "", "Toggle Auto Attack", "Toggle the game's auto attack.", "Combat & Menu"),
  kb("toggleMenu", "Escape", "Toggle Thalor Menu", "Open or close this menu.", "Combat & Menu"),
  kb("hatUnequip", "KeyX", "Unequip Hat", "Take off your hat.", "Hats"),
  kb("hatBush", "", "Bush Hat", "Equip the Bush Hat.", "Hats"),
  kb("hatBerserker", "KeyB", "Berserker Gear", "Equip Berserker Gear.", "Hats"),
  kb("hatJungle", "KeyJ", "Jungle Gear", "Equip Jungle Gear.", "Hats"),
  kb("hatCrystal", "KeyC", "Crystal Gear", "Equip Crystal Gear.", "Hats"),
  kb("hatSpike", "KeyT", "Spike Gear", "Equip Spike Gear.", "Hats"),
  kb("hatImmunity", "KeyI", "Immunity Gear", "Equip Immunity Gear.", "Hats"),
  kb("hatBoost", "ShiftLeft", "Boost Hat", "Equip the Boost Hat.", "Hats"),
  kb("hatApple", "", "Apple Hat", "Equip the Apple Hat.", "Hats"),
  kb("hatScuba", "KeyG", "Scuba Gear", "Equip Scuba Gear.", "Hats"),
  kb("hatHood", "KeyU", "Hood", "Equip the Hood.", "Hats"),
  kb("hatDemolist", "KeyZ", "Demolist", "Equip Demolist.", "Hats"),
  kb("hatPumpkin", "KeyY", "Pumpkin Hat", "Equip the Pumpkin Hat.", "Hats"),
];

/** Favorites store keybinds as `keybinds.<id>` so they share one list with settings. */
export const keybindPath = (id: string): string => `keybinds.${id}`;
