export const VERSION = "2.0.0";
export const STORAGE_NAMESPACE = "thalor_sploop_v2";
export const HAT_COOLDOWN_MS = 1500;

export interface ChangelogEntry {
  version: string;
  date: string;
  changes: string[];
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    version: "2.0.0",
    date: "2026-12-23",
    changes: [
      "Rebuilt Thalor on top of watispro1/sploop.io-api (modular TypeScript + tsup bundle into a single zero-dependency thalor.user.js)",
      "Added Modder Debug Tab: live incoming/outgoing Packet Inspector (hex preview, opcode, filter, pause/clear), live Entity & Weapon-Bar Inspector, and one-click Browser Self-Test",
      "Added Modder Debug Overlays via OverlayRenderer: Enemy Hitboxes, Range Rings (Melee 165px / Placer 200px / Trap 65px), Entity ID + Velocity labels, and Velocity Vectors",
      "Added Target Priority Selector (Nearest, Lowest HP, Closest Threat) powered by sploop.io-api TargetSelector & GameMath.predictPosition",
      "Added Chat Commands via CommandRouter (!preset, !theme, !debug, !help) and exposed window.Thalor DevTools API for live modder testing",
      "Added Vitest automated test suite covering binary protocol encoding/decoding, weapon-bar tracking, PPS guard, predictive aim, and settings presets",
      "Upgraded Legit Mode with reaction jitter and subtle aim variance",
    ],
  },
  {
    version: "1.2.0",
    date: "2026-12-23",
    changes: [
      "Fixed weapon selection & upgrade desync by tracking real itemBar weapon IDs from SPAWN and outgoing UPGRADE/SELECT packets",
      "Isolated entire Thalor UI inside a Shadow DOM so Sploop.io's global CSS can never distort the menu or HUDs",
      "Repositioned Target HUD (top-center) and Radar (bottom-right) and added error boundaries",
    ],
  },
  {
    version: "1.1.0",
    date: "2026-12-23",
    changes: [
      "Added velocity tracking & predictive aim lead, 1.5s Hat Cooldown Bar, Auto Scuba, Equip Last Hat, Auto Bed, Auto Accept Clan",
      "Added Placement Modes, Corner Radar, Mouse Button Keybinds, Draggable HUDs, FPS Counter, 5 Themes, Search, Presets, and Changelog tab",
    ],
  },
  {
    version: "1.0.0",
    date: "2026-12-23",
    changes: [
      "Initial release of Thalor [Sploop.io] combining Dsync Client & Lovey Mod concepts",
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
};

// Sploop.io binary WebSocket packet opcodes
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

export const Hats = {
  UNEQUIP: 0,
  BUSH: 1,
  BERSERKER: 2,
  JUNGLE: 3,
  CRYSTAL: 4,
  SPIKE_GEAR: 5,
  IMMUNITY: 6,
  BOOST: 7,
  APPLE: 8,
  SCUBA: 9,
  HOOD: 10,
  DEMOLIST: 11,
} as const;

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
};

export const ItemType = {
  PRIMARY: 0,
  SECONDARY: 1,
  FOOD: 2,
  WALL: 3,
  SPIKE: 4,
  WINDMILL: 5,
  FARM: 6,
  TRAP: 7,
  PLATFORM: 8,
  SPAWN: 9,
  TURRET: 10,
} as const;

export const PRIMARY_WEAPON_IDS = new Set<number>([0, 1, 2, 3, 13, 17, 28, 30, 31, 57]);
export const SECONDARY_WEAPON_IDS = new Set<number>([4, 11, 15, 26, 27, 50]);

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

export const RawEntityType = {
  PLAYER: 0,
  SPIKE: 2,
  TRAP: 6,
  HARD_SPIKE: 7,
  WOOD_SPIKE: 17,
} as const;
