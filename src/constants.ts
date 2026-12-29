export {
  Hats,
  HAT_COOLDOWN_MS,
  ItemSlot as ItemType,
  PRIMARY_WEAPON_IDS,
  RawEntityType,
  SECONDARY_WEAPON_IDS,
  UPGRADE_PATHS,
} from "sploop.io-api";

export const VERSION = "3.4.2";
export const STORAGE_NAMESPACE = "thalor_sploop_v2";

export interface ChangelogEntry {
  version: string;
  date: string;
  changes: string[];
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    version: "3.4.2",
    date: "2026-12-29",
    changes: [
      "Fixed duplicate heal loops after dying/respawning and fixed High-Ping mode pacing on the first heal",
      "Fixed Anti-Sync dropping heals in Hybrid/Safe modes when Anti-Clown is on",
      "Cleared tracked hat ownership on death, spawn, and disconnect so hats buy and equip reliably on the next life",
      "Synced manual hat-shop clicks with the cooldown and hat lock, and stopped finishers/placers from overriding Scuba, Immunity, or manual hats",
      "Limited Musket Sync and Double Musket Sync to ranged secondaries (Musket, Bow, Crossbow) and stopped food/building placements from triggering fake reload lockouts",
      "Fixed Fast Break and trap weapon restore to follow your Auto Break Weapon setting, and stopped Bullspam from cutting a held left click",
      "Fixed Multibox slaves spamming stop packets when idle or chasing a dead Master, and fixed multi-word names in //profile",
      "Fixed spinning spikes sprite cropping, live Clean UI toggling, hidden-tab UI polling, and stale PPS/CPS stats",
    ],
  },
  {
    version: "3.3.0",
    date: "2026-12-25",
    changes: [
      "Combat ticks now reject dead, despawned, and malformed targets before aim, finisher, or placement automation can use them",
      "Anti-Fireball now ignores projectiles travelling away from you, reducing wasted defensive platform placements",
      "Combat death/reset clears outstanding defense and finisher cooldowns immediately instead of letting delayed callbacks leak into the next life",
    ],
  },
  {
    version: "3.2.0",
    date: "2026-12-25",
    changes: [
      "Hardened Multibox message handling: malformed cross-tab messages are now ignored before they can reach game actions",
      "Made the updater SemVer 2.0 compliant, including correct prerelease ordering and build metadata support",
      "Added an 8-second updater timeout so a stalled network request cannot leave the update check hanging",
    ],
  },
  {
    version: "3.1.0",
    date: "2026-12-25",
    changes: [
      "Split all combat code into separate files under src/combat/ and moved Auto Replacer out of protocol.ts",
      "Upgraded to sploop.io-api v3 (shared wire constants, angle/biome/socket helpers, and built-in self-test)",
      "Added weapon reload tracking and enemy swing detection so finishers don't fire mid-reload",
      "Double Musket Sync now does an actual Primary + Berserker + Musket combo in melee range",
      "Auto Immunity now swaps in before a nearby heavy or Berserker swing lands",
      "Trap-kill spikes now target spots right around the trapped enemy instead of fixed player offsets, and trap intercept skips spots already covered by your traps",
      "Auto Heal now adjusts slightly for ping in Hybrid/Lovey modes and speeds up when trapped next to a hostile spike",
      "Trap escape now matches your weapon's break speed, and dying immediately clears trap flags and stops active macros",
    ],
  },
  {
    version: "3.0.0",
    date: "2026-12-24",
    changes: [
      "Rebuilt the menu: draggable/resizable window with saved size, sidebar tabs, grouped cards, search jump, and favorites",
      "Added an Interface tab with menu scale, compact mode, tooltips, animations toggle, and shortcut list",
      "Full keyboard navigation in the menu and conflict warnings on keybinds",
      "Reworked Status HUD, Target HUD, ArrayList, and Keystrokes with drag-and-snap layout editing",
      "Replaced the 3 fixed profile slots with unlimited named profiles and per-profile import/export",
      "Added schema-based settings with automatic upgrades from v2 configs",
      "Cleaned up the Multibox panel and matched radar/trap indicator colors to the active theme",
    ],
  },
  {
    version: "2.12.1",
    date: "2026-12-24",
    changes: [
      "Fixed WebSocket detection so unrelated page sockets can't hijack the game connection",
      "Blocked Thalor chat commands (// and !) from leaking into public game chat",
      "Switched sploop.io-api to npm and updated dev dependencies",
    ],
  },
  {
    version: "2.12.0",
    date: "2026-12-24",
    changes: [
      "Holding left click no longer pauses Aimbot, finishers, Auto Placer, or Auto Turret",
      "Heals, placements, and finishers now resume your held left click after firing",
      "Aimbot now tracks your actual sent angle and stays active during Bullspam",
      "Stopped Berserker/Crystal swaps from fighting Bullspam, manual hat keys, or Scuba/Immunity",
    ],
  },
  {
    version: "2.11.0",
    date: "2026-12-24",
    changes: [
      "Fixed Left-Click Bullspam triggering when clicking game or menu UI buttons",
      "Tracked Space and LMB Bullspam holds separately so releasing one doesn't cut the other",
      "Restored your real main weapon (Musket/Bow) after stopping Bullspam or alt-tabbing",
      "Added settings validation so bad saved configs or imports can't crash combat",
      "Cut Aimbot packet rate by only resending when aim moves ~2 degrees or every 400ms",
    ],
  },
  {
    version: "2.10.1",
    date: "2026-12-24",
    changes: [
      "Fixed Live Chat Log missing binary chat packets and outgoing messages",
    ],
  },
  {
    version: "2.10.0",
    date: "2026-12-24",
    changes: [
      "Added Auto Place Style selector (Dsync+ vs Lovey Flank)",
      "Added Auto Break Spike First, Trap After Break, and Auto Break Weapon options",
      "Bumped Anti-Trap Ring cap to 3 flanking traps with clearance checks",
      "Auto Replacer places spikes when a trapped enemy breaks a building with Naginata Sync on",
      "Anti-Sync equips Crystal Gear when off cooldown",
    ],
  },
  {
    version: "2.9.0",
    date: "2026-12-24",
    changes: [
      "Added Aimbot, Double Musket Sync, High-Ping AutoHeal mode, and Pumpkin Hat keybind",
      "Added flanking fallbacks to Anti-Trap when the front angle is blocked",
      "Added Winter Snow, kill border glow, low-HP vignette, and Target HUD Tie status",
    ],
  },
  {
    version: "2.8.0",
    date: "2026-12-24",
    changes: [
      "Added Bullspam / Hitspam (Space, LMB, or Both) without hat swapping",
      "Added Auto Immunity for close-range Berserker/Spike fights and hit-spam",
    ],
  },
  {
    version: "2.7.2",
    date: "2026-12-24",
    changes: [
      "Fixed getting stuck holding a trap or spike after placing during a fight",
    ],
  },
  {
    version: "2.7.1",
    date: "2026-12-24",
    changes: [
      "Fixed same-tick healing causing shame/Clown Hat",
      "Added lead prediction to Auto Turret and blocked Spike Insta/Circle while trapped",
    ],
  },
  {
    version: "2.7.0",
    date: "2026-12-24",
    changes: [
      "Faster Anti-Trap response with spike fallback when the trap arc is blocked",
      "Added big-hit burst heal and cleaner heal state resets on death",
    ],
  },
  {
    version: "2.6.1",
    date: "2026-12-24",
    changes: [
      "Added Live Chat Log in Misc -> Chat and Katana + Hammer auto-upgrade path",
    ],
  },
  {
    version: "2.6.0",
    date: "2026-12-24",
    changes: [
      "Added Heal Mode selector (Hybrid, Lovey Fast, Safe) and 2-tier Anti-Sync healing",
      "Upgraded Auto Place to stagger up to 3 spikes around trapped enemies",
    ],
  },
  {
    version: "2.5.1",
    date: "2026-12-24",
    changes: [
      "Fixed dying to hit-spam by tracking recent hits and speeding up emergency heals",
    ],
  },
  {
    version: "2.5.0",
    date: "2026-12-24",
    changes: [
      "Added 3-slot config profiles, //profile, and //status commands",
      "Added Berserker swap on trapped kills, trap warning rings, and stale entity cleanup",
    ],
  },
  {
    version: "2.4.5",
    date: "2026-12-24",
    changes: [
      "Stopped re-sending hat packets for hats you already wear and tracked owned hats for faster swaps",
      "Allowed trap Demolist to override manual hat lock",
    ],
  },
  {
    version: "2.4.0",
    date: "2026-12-24",
    changes: [
      "Added Anti-Boost Trap, improved Auto Replace type matching, and fixed break weapon selection",
    ],
  },
  {
    version: "2.3.0",
    date: "2026-12-24",
    changes: [
      "Fixed WebSocket capture, insta-placing across all presets, and hotbar sync",
      "Added Anti-Clown Heal Guard, hat priority handling, and sticky trap breaking",
    ],
  },
  {
    version: "2.2.0",
    date: "2026-12-24",
    changes: [
      "Upgraded to sploop.io-api v2, added StatsTracker, and cut HUD/overlay CPU usage",
    ],
  },
  {
    version: "2.1.0",
    date: "2026-12-24",
    changes: [
      "Added Auto Updater, Multibox (BETA), Auto Jungle/Boost/Turret, Anti-Fireball, Keystrokes HUD, and smooth zoom",
    ],
  },
  {
    version: "2.0.0",
    date: "2026-12-23",
    changes: [
      "Rebuilt Thalor in modular TypeScript with Packet Inspector, debug overlays, and Vitest tests",
    ],
  },
  {
    version: "1.0.0",
    date: "2026-12-23",
    changes: [
      "Initial release of Thalor for Sploop.io",
    ],
  },
];

export interface ThemePreset {
  name: string;
  accent: string;
  hi: string;
  border: string;
}

export const THEMES: Record<string, ThemePreset> = {
  violet: { name: "Obsidian Violet", accent: "#8b5cf6", hi: "#c4b5fd", border: "rgba(167, 139, 250, 0.30)" },
  crimson: { name: "Crimson Blood", accent: "#ef4444", hi: "#fca5a5", border: "rgba(248, 113, 113, 0.30)" },
  cyan: { name: "Cyber Cyan", accent: "#06b6d4", hi: "#67e8f9", border: "rgba(34, 211, 238, 0.30)" },
  emerald: { name: "Emerald Matrix", accent: "#10b981", hi: "#6ee7b7", border: "rgba(52, 211, 153, 0.30)" },
  gold: { name: "Solar Gold", accent: "#f59e0b", hi: "#fcd34d", border: "rgba(251, 191, 36, 0.30)" },
  sakura: { name: "Midnight Sakura", accent: "#ec4899", hi: "#f9a8d4", border: "rgba(244, 114, 182, 0.30)" },
  frost: { name: "Arctic Frost", accent: "#38bdf8", hi: "#bae6fd", border: "rgba(125, 211, 252, 0.30)" },
};

export const ServerPacket = {
  LEADERBOARD: 3,
  DAMAGE: 6,
  PLAYER_STATS: 8,
  CONNECT: 12,
  UPGRADE: 14,
  PING: 15,
  UPDATE_CLAN: 16,
  REQUEST_RECEIVED: 17,
  DIED: 19,
  MOVE_UPDATE: 20,
  KILL_UPDATE: 22,
  JOIN_CREATE_CLAN: 24,
  DELETE_CLAN: 27,
  KILLED: 28,
  ATTACK_ANIMATION: 29,
  ENTITY_CHAT: 30,
  PLAYER_SPAWNED: 32,
  DEFAULT: 33,
  SPAWN: 35,
} as const;

export const ClientPacket = {
  SELECT_ITEM: 0,
  MOVE_ANGLE: 1,
  SELECT_BY_ID: 2,
  HAT: 5,
  MOVE: 6,
  CHAT: 7,
  LOGIN: 10,
  ANGLE: 13,
  UPGRADE: 14,
  ACCEPT_DECLINE: 17,
  STOP_ATTACK: 18,
  ATTACK: 19,
  SCYTHE: 20,
  JOIN_CLAN: 21,
  CREATE_CLAN: 22,
  AUTO_ATTACK: 23,
  LEAVE_CLAN: 24,
  KICK: 25,
} as const;

export const SERVER_PACKET_NAMES: Record<number, string> = Object.fromEntries(
  Object.entries(ServerPacket).map(([k, v]) => [v, k]),
);

export const CLIENT_PACKET_NAMES: Record<number, string> = Object.fromEntries(
  Object.entries(ClientPacket).map(([k, v]) => [v, k]),
);

export const HAT_NAMES: Record<number, string> = {
  0: "None",
  1: "Bush Hat",
  2: "Berserker",
  3: "Jungle Gear",
  4: "Crystal Gear",
  5: "Spike Gear",
  6: "Immunity",
  7: "Boost Hat",
  8: "Apple Hat",
  9: "Scuba Gear",
  10: "Hood",
  11: "Demolist",
  12: "Pumpkin Hat",
};

export const WEAPON_NAMES: Record<number, string> = {
  0: "Tool Hammer",
  1: "Stone Sword",
  2: "Stone Spear",
  3: "Stone Axe",
  4: "Musket",
  11: "Shield",
  13: "Stick",
  15: "Hammer",
  17: "Katana",
  26: "Bow",
  27: "Crossbow",
  28: "Naginata",
  30: "Great Axe",
  31: "Bat",
  50: "Pearl",
  57: "Scythe",
};
