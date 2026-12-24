# Changelog

All notable changes to **Thalor [Sploop.io]** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.2.0] - 2026-12-23

### Fixed
- **Weapon Selection & Upgrade Desync**: Stopped sending hotbar slot indices (`0..10`) on `ClientPacket.SELECT_BY_ID` (`2`). Thalor now observes outgoing `UPGRADE`, `SELECT_BY_ID`, and `SELECT_ITEM` packets as well as `SPAWN` item arrays to track your exact owned primary/secondary weapon IDs and active weapon slot.
- **Missing Secondary Weapon Glitches**: Fast Break, Auto Break Trap, Auto Break My Obj, Musket Sync, and post-placement weapon restore now safely fall back to Primary whenever a secondary weapon hasn't been unlocked yet.
- **UI Styling Bleed from Sploop.io**: Moved the entire Thalor UI (Menu, Status HUD, Target HUD, and Toast Notifications) into an isolated **Shadow DOM** with an `all: initial` reset so Sploop.io's global CSS rules can never distort buttons, inputs, fonts, or layout.
- **HUD Overlap**: Repositioned Target HUD to top-center, Corner Radar to bottom-right, and Toasts above the radar so they never collide with Sploop.io's bottom hotbar or top-right leaderboard.

### Improved
- Added error boundaries around incoming packet handling, combat ticks, and overlay rendering so unexpected game updates or edge cases cannot crash the client loop.
- Updated mouse-button rebinding inside Shadow DOM using `e.composedPath()` and Shadow-aware typing detection so typing inside menu search/chat inputs never triggers macros.

---

## [1.1.0] - 2026-12-23

### Added
- **Predictive Velocity Aim**: Tracks smoothed enemy velocity `(vx, vy)` across server ticks to lead shots for **Musket Sync**, **Spike Insta**, and a live **Predictive Lead Dot** on the canvas overlay.
- **Hat Cooldown Tracker & Bar**: Tracks Sploop.io's 1.5s hat-swap cooldown with a live progress bar (`READY` / remaining seconds) and current hat indicator in the Status HUD.
- **Auto Scuba (River Detection)**: Automatically equips Scuba Gear when entering the river and restores your previous hat upon leaving.
- **Equip Last Hat on Spawn**: Remembers your last combat hat and re-equips it automatically on respawn.
- **Auto Bed on Spawn**: Automatically places a Cosy Bed behind you shortly after spawning.
- **Auto Accept Clan Requests**: Automatically accepts incoming clan join requests.
- **Anti-Trap Defense Ring**: Places defensive trap/spike cover toward nearby enemies while Auto Break Trap is escaping a trap.
- **Placement Modes**: Choose between **Standard (Cursor)**, **Triple Spread (Fan)**, and **Smart Enemy-Aimed** placement for macros.
- **Corner Radar / Minimap**: Real-time circular radar showing enemies (red), teammates (green), traps (amber/blue), spikes, and your aim heading.
- **Tracer Info Badges**: Optional distance (`px`) and `HP` badges rendered along enemy tracers.
- **Mouse Button Keybinds**: Bind macros, combat actions, or hats to mouse buttons (`RMB`, `MMB`, `MB4`, `MB5`) in addition to keyboard keys.
- **Draggable HUDs + Live FPS Counter**: Drag the Status HUD and Target HUD anywhere on screen while the Thalor menu is open; positions persist in `localStorage`. Added live FPS readout to the Status HUD.
- **5 Accent Theme Presets**: Switch between *Obsidian Violet*, *Crimson Blood*, *Cyber Cyan*, *Emerald Matrix*, and *Solar Gold*.
- **Quick Playstyle Presets**: One-click **Balanced**, **Full Rage PvP**, and **Legit Mode** presets in the Combat tab.
- **Menu Search Bar**: Instantly filter settings and keybinds inside the menu.
- **In-Game Changelog Tab**: View release notes directly inside the Thalor menu.

### Improved
- Refactored input dispatch so keyboard and mouse buttons share a single unified macro & keybind pipeline.
- Prevented unnecessary hat packets during cooldowns and when the requested hat is already equipped.

---

## [1.0.0] - 2026-12-23

### Added
- Initial release of **Thalor [Sploop.io]** combining concepts from **Dsync Client** and **Lovey Mod** in zero-dependency vanilla JavaScript.
- Tabbed menu UI (`ESC` to toggle) with **Keybinds**, **Combat**, **Visuals**, **Misc**, and **Credits**.
- Combat modules: Auto Heal, Anti-Sync / Anti-Insta, Auto Break Trap, Auto Placer, Auto Replacer, Auto Break My Obj, Musket Sync, Naginata Sync, Auto Mill, Fast Break, Spike Insta, and Legit Mode.
- Visuals & HUD: Status HUD (CPS, PPS, Ping, Kills), ArrayList, Target HUD, Enemy/Teammate Tracers, Rainbow Mode, Visual Aim Line, Custom Crosshair, Spinning Spikes, Night Mode with falling stars, and Clean UI.
- Misc: Kill Chat (`{KILL}`, `{NAME}`), Auto Chat, Auto Spawn, PPS Kick Protection, Toast Notifications, and JSON settings export/import/reset.
