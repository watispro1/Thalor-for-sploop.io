export const VERSION = "3.0.0";
export const STORAGE_NAMESPACE = "thalor_sploop_v2";
export const HAT_COOLDOWN_MS = 1500;

export interface ChangelogEntry {
  version: string;
  date: string;
  changes: string[];
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    version: "3.0.0",
    date: "2026-12-24",
    changes: [
      "Brand-new menu: draggable, resizable window that remembers its position and size, sidebar tabs with icons, grouped setting cards, smooth open/close and tab animations",
      "Every setting now has a short description (inline, or as a tooltip in Compact Mode) and a reset-to-default button when changed",
      "Search jumps straight to a setting: matches are highlighted, results show the tab and current value, and Enter scrolls to and flashes the setting",
      "Favorites: pin any setting or keybind with the star (or P) and find them all on the Favorites tab",
      "New Interface tab: Menu Scale for small or large screens, Compact Mode, descriptions and animations toggles, plus a keyboard-shortcut cheat sheet",
      "Full keyboard navigation: / or Ctrl+F to search, arrows to move and adjust, Enter/Space to toggle, PgUp/PgDn or Alt+1-9 to switch tabs; Esc clears the search before closing",
      "Keybinds show conflicts, have an unbind button, and LMB no longer gets bound by accident (click the binding again to cancel)",
      "HUD rework: cleaner Status HUD, Target HUD with HP-coloured bar and info chips, a standalone ArrayList that auto right-aligns, and themed Keystrokes",
      "HUD layout editor: drag panels while the menu is open with snap-to-edges/centre/each-other guides, double-click to reset, per-element show/hide and scale",
      "Profiles: unlimited named profiles with create, rename, duplicate, overwrite, delete, per-profile export and import; your old Slot 1-3 profiles are carried over automatically",
      "Settings are now schema-driven with versioned migrations, so configs, profiles and exported files from older versions upgrade automatically",
      "Multibox panel redesigned with a clear connection status, linked-tab list and setup steps (UI only, no behaviour changes)",
      "Radar and trap indicator restyled to match the menu theme",
      "Fixed CI: package-lock now resolves sploop.io-api from npm instead of a local folder",
    ],
  },
  {
    version: "2.12.1",
    date: "2026-12-24",
    changes: [
      "Fixed WebSocket detection: replaced overly broad /sploop\.io|ws|wss/i regex with strict game hostname validation (sploop.io / *.sploop.io over ws/wss) so unrelated page sockets can never hijack gameWs",
      "Blocked outgoing Thalor chat commands (//preset, //theme, //profile, //bug, !help, etc.) before they reach the server so other players never see them in public chat",
      "Switched sploop.io-api dependency from local file:../sploop.io-api to npm ^2.0.0 for portable builds",
      "Upgraded vitest (^4) and happy-dom (^21.0.4), clearing all critical and high npm audit vulnerabilities",
      "Added GitHub Actions CI workflow (.github/workflows/ci.yml) running typecheck, tests, build, and syntax check",
    ],
  },
  {
    version: "2.12.0",
    date: "2026-12-24",
    changes: [
      "Combat flow fix: holding Left Click (your normal attack) no longer switches combat automation off. Finishers (Naginata/Musket Sync), Auto Placer, Auto Turret and Aimbot now keep working while you're swinging — before, they only ran when you were NOT attacking, i.e. almost never in a real fight",
      "Heals, placements and finishers no longer cancel your swing: every place()/hit() ends with STOP_ATTACK, which silently dropped a held left-click. Thalor now puts the held attack back right after each automated action",
      "Aimbot now also runs while bullspamming / swinging, and compares against the angle actually on the wire (including your own mouse packets and cursor re-syncs) so it can't get stuck 400ms off-target after a placement",
      "Bullspam is now respected by hat logic: Naginata finisher and trapped-enemy Auto Place no longer swap to Berserker while you bullspam, so the 1.5s hat cooldown isn't wasted",
      "Anti-Sync's Crystal swap no longer fights the Naginata finisher window (HP >= 55 with enemy <= 65), your manual hat lock, or an active Scuba/Immunity hat",
    ],
  },
  {
    version: "2.11.0",
    date: "2026-12-24",
    changes: [
      "Fixed Left-Click Bullspam firing from clicks on Sploop.io's own UI (hat shop, clan menu, settings, buttons, chat) and Thalor's menu: it now only starts from clicks on the game canvas",
      "Fixed the UI-scroll/click guard checking the wrong host id (thalor-ui-host) — Thalor's real shadow host is thalor-shadow-host; all UI detection now shares one helper (dom-utils)",
      "Fixed Bullspam stopping when you released the OTHER trigger (e.g. tapping LMB while holding Space cut the spam): Space and LMB are now tracked separately and it only stops when both are released",
      "Fixed Bullspam leaving you stuck on Primary after you stop: it now hands the hotbar back to your real main weapon (Musket/Bow users), including on alt-tab / blur",
      "Added settings sanitizing: corrupted storage, bad profile slots or hand-edited/imported JSON can no longer crash combat code — wrong types reset to defaults, numbers are clamped to safe ranges, unknown enum values fall back",
      "Reduced packet spam: Aimbot now only re-sends your aim angle when it moved ~2° or every 400ms instead of on every update tick",
    ],
  },
  {
    version: "2.10.1",
    date: "2026-12-24",
    changes: [
      "Fixed Live Chat Log showing nothing: now decodes binary ENTITY_CHAT packets (Uint8Array) in addition to JSON formats, captures outgoing ClientPacket.CHAT messages (both manual and auto chat), and deduplicates server echoes within 600ms",
    ],
  },
  {
    version: "2.10.0",
    date: "2026-12-24",
    changes: [
      "Added Lovey v0.4 AutoPlace Style selector: Dsync+ (3-Spike Kill + Lead) or Lovey v0.4 Flank (±1.5 rad Spike on trapped enemy / ±0.45 rad Trap with clearance checks)",
      "Added Lovey v0.4 Auto Break controls: Auto Break Spike First toggle, Trap After Break toggle (places Trap or Spike on exit), and Auto Break Weapon selector (Auto Hammer/Primary, Primary Only, Secondary)",
      "Expanded Anti-Trap Defense Ring to up to 3 flanking/behind traps per trap session with full clearance checks",
      "Upgraded AutoReplacer: when Naginata Sync is enabled and the enemy is trapped in an ally trap, replaces broken buildings with a SPIKE",
      "Upgraded Anti-Sync: automatically equips Crystal Gear (when hat cooldown is ready) to cut incoming burst damage",
    ],
  },
  {
    version: "2.9.0",
    date: "2026-12-24",
    changes: [
      "Ported & upgraded Lovey Mod v0.4 Final Edition features: Aimbot (auto-tracks nearest enemy <= 800px with predictive lead; pauses while trapped), Double Musket Sync (<= 70 HP), High-Ping AutoHeal mode (200ms steady cadence when ping >= 80ms), and Pumpkin Hat (id=12, KeyY)",
      "Upgraded Anti-Trap with Lovey v0.4 degree+radius flanking fallback (trapAngle ± 90° and + 180°) with free-spot clearance checking",
      "Added lightweight canvas Winter Snow, Kill Border Effect (1.8s glow on kill), dynamic Low-HP Damage Vignette (< 60 HP), and Target HUD 'Tie' status",
    ],
  },
  {
    version: "2.8.0",
    date: "2026-12-24",
    changes: [
      "Added Bullspam / Hitspam (No Hat Swap): hold Space, Left Click, or Both (configurable trigger in Combat tab) for fast 80ms melee hit-spam with predictive aim — never equips Berserker or burns your 1.5s hat cooldown, and yields automatically while trapped",
      "Added Auto Immunity (PvP) to the unified Hat Priority Arbiter: automatically equips Immunity when a close enemy (<= 260px) wears Berserker/Spike Gear, when HP <= 70 in melee, or under hit-spam (without overwriting your saved hat)",
    ],
  },
  {
    version: "2.7.2",
    date: "2026-12-24",
    changes: [
      "Root-cause fix for trap/spike staying in your hand during fights: selectSlot() now matches Dsync Client and sends BOTH SELECT_BY_ID ([2, itemId]) AND SELECT_ITEM ([0, slotIndex]) when restoring primary or secondary weapons",
      "Removed redundant extra SELECT_ITEM send from Trap Escape since selectSlot() now guarantees both packets",
    ],
  },
  {
    version: "2.7.1",
    date: "2026-12-24",
    changes: [
      "Fixed same-tick healing shame: added hard 1-tick anti-shame floor (TICK_SHAME_MS = 115ms) across Hybrid and Safe modes; big-hit burst heal now schedules after >1 server tick instead of 0ms inside tick()",
      "Added velocity-predicted aim to Auto Turret placement so turrets lead moving enemies",
      "Guarded Spike Insta and Spike Circle hotkeys so they never fire while trapped in an enemy trap",
    ],
  },
  {
    version: "2.7.0",
    date: "2026-12-24",
    changes: [
      "Heavily upgraded Anti-Trap (Dsync+): responds at 100ms instead of 260ms, widens trap search arc to ±1.35 rad, falls back to a defensive SPIKE if trapped within 165px and trap arc is blocked, and drops a Dsync-style escape trap when breaking free with a close enemy",
      "Heavily upgraded Healing (Lovey Mod+): added immediate big-hit burst heal (>= 30 dmg in one tick), Crystal Gear Anti-Sync check, try/catch heal-loop resilience so it never freezes, and HP <= 30 shame-gap override even in Safe mode",
      "Reset healLoopActive and lastTickHp cleanly on death/respawn",
    ],
  },
  {
    version: "2.6.1",
    date: "2026-12-24",
    changes: [
      "Added live in-game Chat Log in Misc -> Chat (records up to 100 messages with timestamps, sender names, Copy Log, and Clear buttons)",
      "Added Katana + Hammer Auto Upgrade Path (selects Katana 17 + Hammer 15)",
    ],
  },
  {
    version: "2.6.0",
    date: "2026-12-24",
    changes: [
      "Added Heal Mode selector in Combat: Hybrid (Lovey damage-scaled speed + Anti-Clown guard, new default), Lovey Fast (exact Lovey Mod damage-scaled speed & instant Anti-Sync), and Safe (strict anti-shame)",
      "Upgraded Anti-Sync to Lovey-style 2-tier emergency healing (HP <= 65 single fast heal, HP <= 50 double emergency burst)",
      "Upgraded AutoPlace to Dsync+: staggers up to 3 NON-overlapping free spikes around trapped enemies (with Berserker swap if ready) and adds velocity-predicted dual-trap intercept in non-standard placement modes",
    ],
  },
  {
    version: "2.5.1",
    date: "2026-12-24",
    changes: [
      "Fixed dying to hit-spamming: tracks recent hits (rolling 900ms window) and waives the 140ms shame gap when HP <= 52 or under sustained hit-spam (2+ hits in 900ms at HP <= 68) while shame budget allows, so rapid hits can never starve AutoHeal",
      "Added urgent initial heal response (25-50ms) when HP <= 42 during hit-spam while keeping the max 4 eats per ~1.05s cap intact",
    ],
  },
  {
    version: "2.5.0",
    date: "2026-12-24",
    changes: [
      "Added 3-slot Config Profiles (Save/Load Slot 1-3) in Misc tab plus //profile 1|2|3 chat command",
      "Added //status chat command showing version, mode, FPS, Ping, and PPS",
      "Smart Trap Kill in Auto Placer: equips Berserker (when hat cooldown is ready) before spiking an enemy stuck in an ally trap",
      "Danger-aware AutoHeal: uses tighter safe timing when HP <= 35 and trapped or in melee range",
      "Smart Auto Break My Obj: never breaks your own trap while an enemy is within 220px of it",
      "Trap warning rings on overlay: dashed amber ring around nearby enemy traps (<= 220px) and solid green ring around ally traps catching an enemy",
      "Upgraded Target HUD: displays enemy weapon name and switches status badge to TRAPPED when caught in an ally trap",
      "Added automatic stale-entity pruning (>400 entries, >1800px away) to prevent memory creep in long sessions",
    ],
  },
  {
    version: "2.4.5",
    date: "2026-12-24",
    changes: [
      "Fixed slow hat swaps in PvP: equipHat() no longer resends packets or resets the 1.5s cooldown for a hat you are already wearing",
      "Added ownedHats tracking from MOVE_UPDATE: already-owned hats now send a single [5, id] packet instead of double-sending",
      "Tightened manual hat lock from 2.5s to 1.6s, and allowed trap Demolist to override it so you never get stuck without Demolist inside a trap",
      "Smarter cooldown conservation: Auto Boost Chase only swaps outside 290px (HP >= 80) and Auto Jungle only swaps when nearDist > 165px so low-value hats don't lock out Demolist/Berserker in melee fights",
    ],
  },
  {
    version: "2.4.4",
    date: "2026-12-24",
    changes: [
      "Fixed Anti-Trap Defense Ring double-swapping weapons in a single tick: it now returns cleanly after placing a defensive trap so the next tick resumes breaking without packet clashes",
      "Anti-Trap Ring now skips placing if an ally trap already covers the enemy direction (within 135px / ±0.7 rad), widens free-spot search to ±1.15 rad, and enforces a 500ms global antiTrapRingCooldown",
    ],
  },
  {
    version: "2.4.3",
    date: "2026-12-24",
    changes: [
      "Fixed getting stuck holding a trap or spike inside an enemy trap: selecting any non-weapon slot (food/wall/spike/trap) now clears the cached weapon ID so Thalor immediately knows to switch back to primary/Hammer",
      "Trap Escape now pulls you off a trap/spike onto your break weapon even while holding LMB, and sends both SELECT_BY_ID and SELECT_ITEM when starting/recovering so native slot state stays synced",
      "Placement macros (spike, trap, wall, windmill, platform, turret, spawn) automatically pause while trapped so holding V/F never interrupts breaking out (heal macro Q still works)",
      "Anti-Trap Ring now waits 260ms after entering a trap and skips completely when a lethal enemy spike is nearby so breaking out always comes first",
    ],
  },
  {
    version: "2.4.2",
    date: "2026-12-24",
    changes: [
      "Added in-game Bug Report tab (and //bug chat command): submit a pre-filled GitHub issue or copy formatted Markdown with optional diagnostics (version, weapons, active flags, stats, last 15 packet headers)",
      "Added a subtle 'BREAKING TRAP' status pill overlay above the player while Trap Escape owns control",
      "Added ui.openTab(tabName) helper for direct menu tab navigation",
    ],
  },
  {
    version: "2.4.1",
    date: "2026-12-24",
    changes: [
      "Fixed random arrow shots while breaking a trap: restoreWeapon() now stays on primary/Hammer whenever breakingTrap is active (instead of restoring back to Bow/Musket after eating food or placing a trap), selectSlot() updates player.weapon optimistically, and trap escape forces break-slot selection once after any interruption",
      "Fixed smooth zoom firing while scrolling inside Sploop.io's hat shop or other scrollable UI panels (hat-menu, clan-menu, shop, pop-ui, chat, Thalor UI)",
    ],
  },
  {
    version: "2.4.0",
    date: "2026-12-24",
    changes: [
      "Added Anti-Boost Trap (Combat toggle, enabled in Rage preset): detects high-speed rushing enemies (closing velocity or Boost Hat) and drops a trap along their predicted path at a free angle",
      "Upgraded AutoReplace: matches the destroyed ally building type (Spike -> Spike, Trap -> Trap), skips non-buildings, and pauses while trapped",
      "Upgraded Smart Autoplace: velocity-predicted trap intercepts for moving enemies and cleanest free spike placement around trapped enemies",
      "Fixed Auto Break My Obj to strictly use primary weapon when secondary is Bow/Crossbow/Musket/Pearl (only Hammer secondary is used for breaking)",
    ],
  },
  {
    version: "2.3.6",
    date: "2026-12-24",
    changes: [
      "Fixed shortcut 1 / 2 stopping working after placing (e.g. pressing V): Thalor no longer swallows Digit1/Digit2 events so Sploop.io's native hotbar stays in sync with the server",
      "Auto-restores your primary/secondary weapon and re-syncs your cursor angle when releasing any placement key (V, F, E, N, H, R, P, Q) so you don't have to wiggle the mouse",
      "place() now re-sends your cursor angle whenever an auto-place used a different angle",
      "Improved Fast Break: uses Hammer (15) only when owned instead of swapping to Musket/Bow, passes remember=false for Demolist, and restores your saved hat cleanly",
      "Added window blur and hidden-tab cleanup for Fast Break so alt-tabbing never leaves you stuck swinging with Demolist",
      "Added placement clearance checks to Auto Mill and Spike Circle (360° Cage) so blocked spots are skipped",
      "Fixed equipHat() not starting cooldown when disconnected/PPS-blocked, and cleared stale enemy/trap/damage state on death",
    ],
  },
  {
    version: "2.3.5",
    date: "2026-12-24",
    changes: [
      "Fixed getting stuck in traps with zero progress: Trap Escape now runs even during heal locks, swings immediately with held attack (full weapon speed), and automatically resumes after eating",
      "Added placement clearance checking (isPlacementFree / findFreePlacementAngle) to Anti-Trap Ring, Anti-Fireball, Auto Placer, and Auto Turret — stops spamming placements when there is no room",
      "Anti-Trap Ring now skips permanently for the current trap if the front arc is blocked, and only tries when HP >= 45",
      "Added shame-safe healing gap (SHAME_GAP_MS = 140ms after last damage) with dynamic retry timing and shame budget tracking to stop shaming/clowning while trapped",
      "Enemy trap detection always runs even if Auto Break Trap is off, so auto-placers never spam while trapped",
    ],
  },
  {
    version: "2.3.4",
    date: "2026-12-24",
    changes: [
      "Fixed the mod panicking in traps: your own (and clan) traps are no longer detected as enemy traps, which used to trigger an endless Auto Break / Anti-Trap loop",
      "Rewrote Auto Break Trap: sticky trap tracking with hysteresis (no flickering in/out), holds the break weapon instead of swapping every swing, steady 260ms swing cadence, Hammer used automatically if owned",
      "Anti-Trap Defense Ring now places at most 2 traps per trapped session (was spamming every 360ms)",
      "Fixed hat spam: Demolist/Scuba/Jungle/Boost equips now respect the real 1.5s hat cooldown instead of resending every tick",
      "Fixed hats getting stuck after a trap, Naginata Sync or Spike Insta: restore now retries until the server confirms it (gives up after 6s if the hat is unavailable)",
      "Fixed Berserker/Boost being saved as your main hat after syncs and boost chase",
      "Auto Break lets you aim manually while you hold LMB (Demolist and heals keep running)",
    ],
  },
  {
    version: "2.3.3",
    date: "2026-12-24",
    changes: [
      "Fixed AutoHeal clowning easily: added Anti-Clown Heal Guard (on by default) with humanized reaction delay (never 0ms), jittered spacing (±20ms), and a rolling cap of max 4 heals per ~1.05s",
      "Fixed Anti-Sync instant double-eat clowning by spacing emergency heals safely (90-115ms then 145-175ms)",
      "Added AutoHeal Delay (ms) slider (95-260ms, default 145ms) and Anti-Clown Heal Guard toggle in Combat",
    ],
  },
  {
    version: "2.3.2",
    date: "2026-12-24",
    changes: [
      "Added Combat Priority Arbiter & Action Mutex: at most ONE combat action executes per tick with strict priority (Survival > Anti-Fireball > Auto Break Trap > Finishers > Offensive Placement > Passive), eliminating conflicting weapon/item swaps",
      "Added Unified Hat Priority Arbiter: Trap-Break Demolist > Auto Scuba > Auto Jungle > Auto Boost Chase > Restore, plus a 2.5s manual-hat lock so AutoHats never overwrite hats you equip manually",
      "Yielded passive & offensive automations (Auto Placer, Auto Turret, Auto Mill, Syncs) while holding LMB, Fast Break, or any manual placement macro",
      "Scoped Auto Mill & Auto Break My Obj strictly to out-of-combat safe state (no enemy within 360px & HP >= 85)",
    ],
  },
  {
    version: "2.3.1",
    date: "2026-12-24",
    changes: [
      "Fixed AutoHeal: switched to a dedicated Dsync-style heal loop (45ms/60ms/110ms/160ms) with clean FOOD placement ([0, 2] -> ATTACK -> STOP_ATTACK -> weapon restore)",
      "Fixed AutoHats & Hat Hotkeys: equipHat now sends buy+equip ([5, id] x2) when not yet wearing the hat and tracks actual server-confirmed hat state so Auto Scuba, Auto Jungle, Auto Boost, and Auto Break Demolist always equip reliably",
      "Fixed AutoUpgrade: added full age-by-age upgrade paths (Food, Spike, Trap/Boost, Powermill, Platform, Bed/Turret + Weapons) plus single-choice auto-skip so it upgrades smoothly all the way to max age",
      "Fixed Keybinds: attached keydown/keyup in capture phase so Sploop.io's native handlers never fight or drop Thalor's macros, hats, or combat keys",
    ],
  },
  {
    version: "2.3.0",
    date: "2026-12-24",
    changes: [
      "Fixed critical WebSocket capture bug: hooked WebSocket.prototype.send directly so closing auxiliary/ping sockets never disconnects Thalor from the live Sploop.io game socket",
      "Fixed insta-placing objects (V Spike, F Trap, E Wall, N Windmill, Q Heal, H Platform, R Turret, P Bed) across ALL presets (Balanced, Rage, and Legit)",
      "Fixed placement packet sequence to match Sploop.io exactly (weapon -> SELECT_ITEM -> ATTACK -> STOP_ATTACK -> force weapon restore) so your weapon never gets stuck on a placed item",
      "Fixed isTyping() false-positives that could block hotkeys when chat was closed",
      "Removed the Sound / SFX system completely as requested",
      "Added live WebSocket connection badge (CONNECTED / WAITING) in the menu header",
    ],
  },
  {
    version: "2.2.0",
    date: "2026-12-24",
    changes: [
      "Upgraded to sploop.io-api v2.0.0: integrated ModBuilder (api.createMod), StatsTracker (live K/D, killstreaks & all-time bests), SoundManager (Web Audio synth SFX), PacketDebugger (JSON dump export), and ThemeManager",
      "Redesigned the Thalor menu UI: modern tactical glass aesthetic, SVG icon sidebar with quick Rage/Legit & Sound toggles, session stats bar, global cross-tab search, and smooth open/close animations",
      "Major performance overhaul: cached Shadow DOM HUD element refs, dirty-checked HUD/ArrayList/PacketLog rendering (zero innerHTML thrashing), lazy hex formatting, cached canvas refs, Night Mode star cap & visibility pause, and a new Performance Mode toggle",
      "Added Sound Alerts (Kill chime, Low HP warning, Menu click) with volume slider and mute toggle",
    ],
  },
  {
    version: "2.1.0",
    date: "2026-12-24",
    changes: [
      "Added Auto Updater: checks GitHub on startup + manual Check button + in-menu Update Available banner with 1-click install",
      "Added Multibox (BETA): zero-server BroadcastChannel sync across Sploop.io tabs with Master/Slave roles, Follow Master Position, Movement/Aim/Attack/Placement/Hat/Chat sync, live peer counter, and Test Sync Ping",
      "Added Combat features: Auto Jungle on Low HP, Auto Boost Chase, Auto Turret, Anti-Fireball, and Spike Circle (360° Cage) hotkey",
      "Added Visuals features: Keystrokes HUD (WASD + LMB/RMB), accurate Sploop.io Coordinates & Biome HUD (snow/plains/river/desert), color-coded FPS & Ping, Damage Vignette flash, Smooth Camera Zoom (+ Reverse Zoom), Radar Size & Range sliders, Reset HUD Positions button, and 2 new themes (Midnight Sakura, Arctic Frost)",
      "Added Misc features: Auto Upgrade Path (Katana+Musket, Naginata+Musket, Stick+Shield), Auto Spawn Delay slider, Anti-AFK, Streamer/Privacy Mode, Hide Game Chat, exact KILL_UPDATE/KILLED name parsing, and lowercase // & ! chat commands (//multibox, //update, //coords, //zoom, //preset, //theme, //debug, //help)",
    ],
  },
  {
    version: "2.0.0",
    date: "2026-12-23",
    changes: [
      "Rebuilt Thalor on top of watispro1/sploop.io-api (modular TypeScript + tsup bundle into a single zero-dependency thalor.user.js)",
      "Added Modder Debug Tab: live incoming/outgoing Packet Inspector, live Entity & Weapon-Bar Inspector, and one-click Browser Self-Test",
      "Added Modder Debug Overlays via OverlayRenderer: Enemy Hitboxes, Range Rings, Entity ID + Velocity labels, and Velocity Vectors",
      "Added Target Priority Selector, Chat Commands (!preset, !theme, !debug, !help), window.Thalor DevTools API, and Vitest test suite",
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
  PUMPKIN: 12,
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
  12: "Pumpkin Hat",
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

// Full age-by-age Sploop.io upgrade paths (weapons + utility/buildings so every age upgrades smoothly)
// Common utility IDs: 6=Boost, 8=Platform, 9=Trap, 14=Windmill, 16=Cosy Bed, 19=Powermill, 48=Roof
export const UPGRADE_PATHS: Record<string, number[]> = {
  none: [],
  katana_musket: [1, 17, 26, 27, 4, 9, 19, 8, 16],
  katana_hammer: [1, 17, 15, 9, 19, 8, 16],
  naginata_musket: [2, 28, 26, 27, 4, 9, 19, 8, 16],
  stick_shield: [3, 13, 11, 6, 19, 8, 16],
};

export const RawEntityType = {
  PLAYER: 0,
  SPIKE: 2,
  TRAP: 6,
  HARD_SPIKE: 7,
  WOOD_SPIKE: 17,
  FIREBALL: 29,
} as const;
