# Changelog

All notable changes to **Thalor [Sploop.io]** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [3.0.0] - 2026-12-24

A ground-up rework of the menu, HUD and settings system. Combat, protocol and multibox behaviour are unchanged: same settings, same defaults.

### Added — menu
- **New modular menu** (`src/ui/`, replacing the 2,000-line `ui.ts`): draggable, resizable window that remembers its position/size; sidebar tabs with icons and sections; grouped setting cards; smooth open/close and tab transitions.
- **Descriptions everywhere**: every setting shows a one-line description (or a tooltip in Compact Mode), dims when the feature it depends on is off, and gets a reset-to-default button once modified.
- **Search that jumps**: highlighted matches, tab › group breadcrumbs and current values in the results; `Enter` scrolls to and flashes the setting. Keybinds are searchable.
- **Favorites**: pin any setting or keybind (☆ or `P`) to a Favorites tab.
- **Interface tab**: Menu Scale (0.6×–1.4×), Compact Mode, Show Descriptions, Animations, and a keyboard-shortcut cheat sheet.
- **Keyboard navigation**: `/` / `Ctrl+F` search, arrows to move and adjust, `Enter`/`Space` to toggle, `P` to pin, `PgUp`/`PgDn` and `Alt+1…9` for tabs; `Esc` clears the search before closing.
- **Keybind UX**: conflict highlighting with a tooltip naming the clash, an unbind button, and clicking the binding again cancels (left click is never bound by accident).
- **Profiles tab**: unlimited named profiles — create, load, overwrite, rename, duplicate, delete, per-profile export, import as profile or import & apply. Loading keeps your interface prefs. `//profile` accepts a name or number.
- **Multibox panel** (UI only): plain-language connection status, linked-tab list, and setup steps.

### Added — HUD
- Redesigned **Status HUD** (metric tiles, coordinates line, cooldown bar), **Target HUD** (HP-coloured bar, distance/weapon/hat chips, Winning/Losing/Tie/Trapped pill), standalone **ArrayList** (longest-first, auto right-align, slide-in) and themed **Keystrokes**.
- **Layout editor** while the menu is open: drag with snap-to-edges/centre/other-panels guides (`Alt` to place freely), double-click to reset, per-element show/hide and scale (HUD tab), Reset all positions.
- Radar and "Breaking Trap" pill restyled to match the theme; radar shows its range.

### Changed — settings
- **Schema-driven settings** (`src/settings/schema.ts`): one definition per setting (label, description, default, range/options, tab, group). `DEFAULT_SETTINGS`, sanitizing and the menu are derived from it.
- **Versioned migrations** (`configVersion`, now 3): stored settings, profiles and imported files from 2.x upgrade automatically. HUD positions moved from `visuals.hudPos/targetPos` to the new `hud` section; legacy `profile_1..3` slots become "Slot 1..3".
- Unknown theme ids now fall back to the default theme when loading.

### Code quality
- Split UI into small modules (components, panels, hud, window, search, theme, tooltip, toast); removed dead code; enabled `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch` and `noImplicitOverride`.
- New Vitest suites for the settings schema, migrations, profiles, search, geometry/snapping, components, keybind capture and a mounted-menu integration test (82 tests total).

### Fixed
- **CI**: `package-lock.json` linked `sploop.io-api` to a local `../sploop.io-api` folder, so `npm ci` failed on GitHub Actions. It now resolves from the npm registry.

---

## [2.12.1] - 2026-12-24

### Fixed
- **Strict game WebSocket detection**: Replaced `/sploop\.io|ws|wss/i` with `isSploopGameSocketUrl()` checking `ws:`/`wss:` and hostname `sploop.io` / `*.sploop.io` so unrelated sockets on the page can never take over `gameWs`.
- **Private chat commands**: Outgoing `ClientPacket.CHAT` frames matching Thalor commands (`//...` or `!...`) are now intercepted and blocked in `WebSocket.prototype.send` before hitting the server, so other players never see them in public chat.
- **Portable dependency**: Switched `sploop.io-api` from `file:../sploop.io-api` to `^2.0.0` from npm.

### Chore / Security
- **Dev dependencies upgraded**: Bumped `vitest` to `^4.0.0` and `happy-dom` to `^21.0.4`, resolving all critical, high, and moderate `npm audit` advisories.
- **GitHub Actions CI**: Added `.github/workflows/ci.yml` to run `typecheck`, `test`, `build`, and `node --check thalor.user.js` on every push and PR to `main`.

---

## [2.12.0] - 2026-12-24

### Fixed — combat flow
- **Automation was effectively off during fights**: `isUserBusy()` treated *holding left click* as "the user is busy", which disabled Naginata/Musket Sync, Auto Place, Auto Turret and Aimbot whenever you were attacking. Now only manual build/heal macros and Fast Break count as busy; held LMB and Bullspam do not.
- **Heals/placements cancelled your swing**: each `place()` / finisher ends with `STOP_ATTACK`, which drops a held left-click. New `resumeHeldAttack()` re-sends your attack after Auto Heal, placements, Naginata/Musket Sync and Auto Break My Obj.
- **Aimbot could stall after a placement**: it tracked its own last angle, so a cursor re-sync from `place()` (or your mouse) left it up to 400ms off-target. It now compares against the angle actually on the wire (`getLastSentAngle()`), and also runs during Bullspam.
- **Hat-cooldown fights**: Naginata finisher and trapped-enemy Auto Place no longer equip Berserker while Bullspam runs; Anti-Sync's Crystal swap skips the Naginata finisher window, manual hat lock, and active Scuba/Immunity.

---

## [2.11.0] - 2026-12-24

### Fixed
- **Left-Click Bullspam firing from UI clicks**: With the LMB/Both trigger, clicking Sploop.io's hat shop, clan menu, settings, chat, or any button started hit-spam packets. It now only starts from clicks that land on the game canvas.
- **Wrong UI host id in click/scroll guards**: Earlier guards looked for `thalor-ui-host`, but Thalor's real shadow host is `thalor-shadow-host`, so that check never matched. All UI detection now goes through one shared helper (`src/dom-utils.ts`).
- **Bullspam stopping on the wrong release**: Space and LMB holds are tracked separately — tapping LMB while holding Space no longer cuts the spam; it stops only when every trigger is released.
- **Stuck on Primary after Bullspam**: Stopping bullspam (including via alt-tab / tab hidden) now returns your hotbar to your real main weapon, which matters for Musket/Bow users.

### Added
- **Settings sanitizing** (`sanitizeSettings`): Applied to storage load, config profile slots, and JSON import. Wrong types reset to defaults, numeric values are clamped (CPS, heal delay, PPS cap, spawn delay, radar size/range, spin speed, follow distance), and unknown enum values fall back to safe defaults — so a corrupted or hand-edited file can't crash combat or overlay code.

### Improved
- **Aimbot packet usage**: Only re-sends the aim angle when it moved ~2° or after 400ms, instead of on every update tick.

---

## [2.10.1] - 2026-12-24

### Fixed
- **Live Chat Log showing nothing**: `ENTITY_CHAT` (`30`) previously ignored binary `Uint8Array` packets and nested JSON formats, and outgoing `ClientPacket.CHAT` (`7`) messages were not recorded. Both incoming (binary + JSON) and outgoing chat messages are now captured and deduplicated cleanly.

---

## [2.10.0] - 2026-12-24

### Added
- **Auto Place Style Selector (Combat tab)**: Choose between **Dsync+** (staggered 3-spike trap kill + velocity-predicted trap intercept) and **Lovey v0.4 Flank** (`±1.5 rad` flanking spikes on trapped enemies, `±0.45 rad` flanking traps otherwise, with clearance checks).
- **Granular Auto Break Controls (Combat tab)**:
  - **Auto Break Spike First** (`combat.autoBreakSpike`): Toggle whether lethal spikes are broken before the trap.
  - **Trap After Break** (`combat.trapAfterBreak`): Drops a Trap (or Spike if the enemy is trapped) when breaking free.
  - **Auto Break Weapon** (`combat.autoBreakWeapon`): `Auto (Hammer or Primary)`, `Primary Only`, or `Secondary`.

### Improved
- **Anti-Trap Defense Ring**: Increased max defensive traps per session to `3` (supporting Lovey v0.4's `-90°`, `+90°`, `+180°` flanking ring with clearance checks).
- **Lovey v0.4 AutoReplacer**: Replaces broken ally buildings with a **SPIKE** when an enemy is trapped in your trap and **Naginata Sync** is enabled.
- **Lovey v0.4 Anti-Sync Crystal Swap**: Equips **Crystal Gear** (if cooldown is ready and not trapped) to mitigate insta-kill bursts.

---

## [2.9.0] - 2026-12-24

### Added
- **Aimbot (Auto Aim)**: Automatically sends predictive aim angles toward the nearest enemy within `800px` (pauses automatically while trapped so it never fights Auto Break).
- **Double Musket Sync (`<= 70 HP`)**: Widens Musket Sync's trigger threshold for 2-player musket sync bursts.
- **High-Ping AutoHeal Mode**: New **Heal Mode** option using a steady `195ms` cadence whenever `ping >= 80ms` (falls back to Hybrid speed on low ping).
- **Pumpkin Hat Support**: Added `Hats.PUMPKIN = 12` with `KeyY` default hotkey.
- **Winter Snow (Canvas) & Kill Border Effect**: Lightweight zero-DOM canvas snowflakes and a `1.8s` radial kill glow.

### Improved
- **Anti-Trap Flanking Fallback**: Adds Lovey v0.4's `±90°` and `180°` trap-relative flanking angles when direct enemy angles are blocked (with `isPlacementFree()` checks).
- **Dynamic Low-HP Damage Vignette**: Smoothly scales red screen vignette intensity below `60 HP`.
- **Target HUD "Tie" Status**: Displays `Tie` in amber when your HP matches the enemy's HP.

---

## [2.8.0] - 2026-12-24

### Added
- **Bullspam / Hitspam (No Hat Swap)**: Hold **Space** (default), **Left Click**, or **Both** (configurable via **Bullspam Trigger** in the Combat tab) for rapid `80ms` melee hit-spam aimed at your cursor (or predicted enemy within `220px`). Never swaps hats or equips Berserker so your `1.5s` hat cooldown stays free, and yields automatically while trapped or fast-breaking.
- **Auto Immunity (PvP)**: Integrated into the Hat Priority Arbiter (`Demolist > Scuba > Immunity > Jungle > Boost > Restore`). Equips **Immunity** when an enemy within `260px` is wearing Berserker/Spike Gear, when `HP <= 70` in melee, or during sustained hit-spam, without overwriting your saved main hat.

---

## [2.7.2] - 2026-12-24

### Fixed
- **Trap/spike stuck in hand during fights (root cause)**: `selectSlot()` previously returned early after sending `SELECT_BY_ID ([2, itemId])` and skipped `SELECT_ITEM ([0, slotIndex])`. Matching Dsync Client, it now sends **both** packets whenever selecting primary or secondary so the active hotbar slot always switches cleanly back off trap/spike/food.
- **Trap Escape cleanup**: Removed the now-redundant manual `SELECT_ITEM` packet from `runTrapEscape()`.

---

## [2.7.1] - 2026-12-24

### Fixed
- **Same-tick healing shame**: Added a hard 1-server-tick anti-shame floor (`TICK_SHAME_MS = 115ms`) when **Anti-Clown Heal Guard** is ON (only waived at `HP <= 25` while shame budget allows). Big-hit burst heal now schedules after `>1` server tick instead of firing at `0ms` inside `tick()`.
- **Trap-safe hotkeys**: `executeSpikeInsta()` and `executeSpikeCircle()` now bail out while trapped so they never interrupt Auto Break.

### Improved
- **Predictive Auto Turret**: Auto Turret now uses `predictTargetPosition()` to lead moving enemies.

---

## [2.7.0] - 2026-12-24

### Changed
- **Heavily Upgraded Anti-Trap (Dsync+)**:
  - Faster defensive reaction (`100ms` instead of `260ms`) and wider free-spot search (`±1.35 rad`).
  - **Spike Fallback**: if trapped with an enemy `<= 165px` away and no free trap spot exists in front, drops a defensive **SPIKE** at the nearest free angle.
  - **Escape Trap**: when breaking free of an enemy trap with a close chasing enemy (`<= 220px`), places 1 protective trap so you aren't immediately re-trapped.
- **Heavily Upgraded Healing (Lovey Mod+)**:
  - **Big-Hit Burst Heal**: taking `>= 30` damage in a single tick immediately triggers a safe heal in `hybrid` and `lovey` modes.
  - **Crystal Gear Anti-Sync**: aligns with Lovey Mod's `HP <= 50` + Crystal Gear check.
  - **Safe-Mode Survival**: waives the shame gap at `HP <= 30` (1-hit death range) even in `safe` mode while shame budget remains.
  - **Heal Loop Resilience**: wraps `step()` in `try/catch` and resets `healLoopActive` / `lastTickHp` on death so healing can never get permanently stuck.

---

## [2.6.1] - 2026-12-24

### Added
- **Live Chat Log (Misc → Chat)**: Records incoming and outgoing in-game chat messages (capped at `100` entries) with timestamps, sender names, **Copy Log**, and **Clear** buttons.
- **Katana + Hammer Upgrade Path**: Added `katana_hammer` (`[1, 17, 15, 9, 19, 8, 16]`) to **Auto Upgrade Path**.

---

## [2.6.0] - 2026-12-24

### Added
- **Heal Mode Selector (Combat tab)**:
  - **Hybrid (default)**: Lovey Mod's damage-scaled speed curve (`110ms` light, `77ms` medium, `20–30ms` heavy) combined with Thalor's rolling `max 4 eats / ~1.05s` anti-clown burst cap and hit-spam override.
  - **Lovey Fast**: Exact Lovey Mod damage-scaled heal speed + instant double-eat Anti-Sync.
  - **Safe**: Conservative anti-shame humanized delays.
- **Dsync+ Multi-Spike Free-Angle Placement (`findFreePlacementAngles`)**: Computes distinct, non-overlapping placement angles spaced `>= 0.45 rad` apart.

### Changed
- **Lovey-Style 2-Tier Anti-Sync**: Triggers at `HP <= 65` (single fast heal) and escalates at `HP <= 50` (double emergency burst).
- **Dsync+ Smart AutoPlace**: Staggers up to **3 clean non-overlapping spikes** around a trapped enemy (with Berserker swap if ready) instead of random overlapping junk, and places velocity-predicted trap intercepts (+ optional backup trap in Double/Enemy modes).

---

## [2.5.1] - 2026-12-24

### Fixed
- **Dying to hit-spamming**: Continuous hits resetting `lastDamageAt` every `~110–130ms` used to hold AutoHeal behind the `140ms` shame gap until `HP <= 22`. Thalor now tracks a rolling `900ms` hit-spam window and waives the shame gap whenever `HP <= 52` (or `HP <= 68` with `2+` hits in `900ms`) while shame budget remains — keeping the `max 4 eats / ~1.05s` burst cap intact.
- **Urgent hit-spam response**: When `HP <= 42` under sustained hit-spam, the initial heal reaction tightens to `25–50ms`.

---

## [2.5.0] - 2026-12-24

### Added
- **Config Profiles (Slots 1–3)**: Save and load up to 3 local configs from **Misc → Settings Profile** or switch instantly with `//profile 1 | 2 | 3`.
- **`//status` Chat Command**: Displays current Thalor version, mode (`LEGIT`/`RAGE`), FPS, Ping, and PPS.
- **Trap Warning Rings (Overlay)**: Draws a dashed amber ring around nearby hostile traps (`<= 220px`) and a solid green ring around ally traps holding an enemy (hidden in Legit & Performance modes).
- **Upgraded Target HUD**: Shows the nearest enemy's weapon name and displays `TRAPPED` when they are stuck in an ally trap.

### Changed
- **Smart Trap Kill**: Auto Placer now swaps to **Berserker** (if cooldown is ready) before spiking a trapped enemy.
- **Danger-Aware AutoHeal**: Uses tighter safe cadence when `HP <= 35` while trapped or in melee range (`<= 165px`).
- **Smart Auto Break My Obj**: Never breaks your own trap while an enemy is within `220px` of it.
- **Stale-Entity Pruning**: Automatically prunes distant (`> 1800px`) entities when the tracked map exceeds `400` entries to prevent memory creep in long sessions.

---

## [2.4.5] - 2026-12-24

### Fixed
- **Slow hat swaps in PvP**: `equipHat()` now exits immediately if you're already wearing that hat, so forced calls never resend packets or reset the `1.5s` cooldown timer.
- **Owned-hat tracking**: Records hats confirmed via `MOVE_UPDATE` and sends a single `[5, id]` packet for owned hats instead of always double-sending.
- **Manual hat lock & trap priority**: Reduced manual hat lock from `2.5s` to `1.6s` (matching the real `1.5s` cooldown) and allowed trap **Demolist** to override it so you never get stuck without Demolist after pressing a hat key.
- **Cooldown conservation**: **Auto Boost Chase** now only equips outside `290px` (`HP >= 80`) and **Auto Jungle** only equips when `nearDist > 165px` so they stop burning your hat cooldown mid-fight. Lowered restore give-up timeout from `6s` to `4s`.

---

## [2.4.4] - 2026-12-24

### Fixed
- **Anti-Trap Defense Ring double-swap**: Returns cleanly after placing a defensive trap instead of firing trap-break packets in the same tick, preventing weapon desyncs and dropped packets.
- **Duplicate coverage check**: Skips placing when an ally trap already covers the enemy direction (within `135px` and `±0.7 rad`).
- **Wider clearance search & global cooldown**: Widened placement search arc to `±1.15 rad` and wired up the `500ms` `antiTrapRingCooldown` so switching between traps never bursts.

---

## [2.4.3] - 2026-12-24

### Fixed
- **Stuck holding trap/spike in enemy trap**: `selectSlot()` and `observeOutgoingRaw()` now clear `state.player.weapon = -1` whenever a non-weapon slot (food, wall, spike, trap, etc.) is selected, so Trap Escape immediately detects you aren't holding a weapon and swaps back to primary/Hammer.
- **Force-switch even while holding LMB**: Trap Escape now pulls you off a trap/spike onto your break weapon even while LMB is held, and sends both `SELECT_BY_ID` and `SELECT_ITEM` when starting or recovering so native slot state stays in sync.
- **Placement macros paused while trapped**: Holding `V`, `F`, `E`, `N`, `H`, `R`, or `P` when stepping into a trap no longer interrupts Auto Break (the `Q` heal macro still works normally).
- **Anti-Trap Ring priority**: Waits `260ms` after entering a trap and skips completely if a lethal enemy spike is nearby.

---

## [2.4.2] - 2026-12-24

### Added
- **In-Game Bug Reporter**: New **Bug Report** tab (also opened via `//bug` / `!bug`) lets you enter a title, category, and reproduction steps, optionally attach a safe diagnostic snapshot (version, weapons, enabled combat flags, stats, last 15 packet headers — no tokens or private chat), and either **Open GitHub Issue** (pre-filled) or **Copy Markdown Report**.
- **Breaking Trap Overlay Badge**: Shows a subtle `BREAKING TRAP` pill above center whenever Trap Escape has control.
- **`ui.openTab(tabName)` Helper**: Opens the menu directly to a target tab.

---

## [2.4.1] - 2026-12-24

### Fixed
- **Random arrow shots while breaking a trap**: `restoreWeapon()` now keeps your break weapon (Hammer `15` or primary) while `breakingTrap` is active so eating food or placing a trap inside a trap never swaps you back to Bow/Musket. `selectSlot()` also updates `state.player.weapon` optimistically and `runTrapEscape()` forces the break slot when resuming attack.
- **Hat shop / UI scroll zooming the camera**: Smooth zoom now ignores wheel events over `hat-menu`, `clan-menu`, `shop`, `pop-ui`, `chat-wrapper`, `thalor-ui-host`, or any vertically scrollable element.

---

## [2.4.0] - 2026-12-24

### Added
- **Anti-Boost Trap**: Detects high-speed rushing enemies (closing velocity toward you >= 12 or wearing Boost Hat within 240px) and automatically places a trap along their predicted approach angle using free-spot clearance checking. Toggle in Combat tab (enabled by default in Rage preset).

### Changed
- **Upgraded AutoReplace**: Replaces destroyed ally buildings with the **matching type** (`SPIKE` → `SPIKE`, `TRAP` → `TRAP`), skips non-building entities, ignores distant (>155px) destructions, and pauses while trapped.
- **Upgraded Smart Autoplace**: Uses velocity-predicted trap intercepts for moving enemies and picks the cleanest free spike angle around trapped enemies.

### Fixed
- **Auto Break My Obj weapon selection**: Now uses `getBreakSlot()` so breaking never switches to Bow, Crossbow, Musket, or Pearl — only Hammer (`15`) secondary or your primary weapon.

---

## [2.3.6] - 2026-12-24

### Fixed
- **Shortcut `1` / `2` after placing**: `triggerBindDown` no longer calls `stopImmediatePropagation()` for the primary/secondary weapon keys, so Sploop.io's native client hotbar stays in sync with the server.
- **Weapon & aim restore on macro release**: Releasing any placement key (`V`, `F`, `E`, `N`, `H`, `R`, `P`, `Q`) now restores your primary or secondary weapon and re-sends your cursor angle (unless you're trapped or fast-breaking).
- **Cursor angle re-sync after `place()`**: Whenever a placement uses an angle different from your cursor (e.g. enemy-aimed mode), Thalor re-sends your cursor angle so you don't have to move the mouse to regain aim.
- **Fast Break improvements**: Uses secondary only if it's the Hammer (`15`), avoids saving Demolist, restores your `savedHat` on release, and cleans up cleanly on window `blur` or hidden tab.
- **Clearance checks for Auto Mill & Spike Circle**: Both now skip blocked placement angles instead of wasting packets.
- **`equipHat()` & death cleanup**: `equipHat()` no longer triggers the 1.5s cooldown timer if packets failed to send, and `DIED` clears stale `nearestEnemy`, `trapId`, `fastBreaking`, and `lastDamageAt`.

---

## [2.3.5] - 2026-12-24

### Fixed
- **Stuck in trap / no progress**: Trap Escape now runs at Priority 2 even while a heal action lock is active, starts attacking the trap or lethal spike immediately by holding attack (full weapon swing speed), tracks the target angle every tick, and automatically resumes after healing.
- **Placing when blocked**: Added placement clearance checks (`isPlacementFree` / `findFreePlacementAngle`) to Anti-Trap Ring, Anti-Fireball, Auto Placer, and Auto Turret so the mod stops spamming placements when no free spot exists.
- **Anti-Trap Ring**: Only attempts placement when `HP >= 45`, checks for a free spot in the front arc, and stops retrying for the rest of that trap if blocked.
- **Trap-safe auto-placer lock**: Enemy trap detection now always runs even if Auto Break Trap is disabled, so lower-priority placers never spam while you are trapped.
- **Shame / Clown Hat while taking damage**: Added `lastDamageAt` tracking and a `140ms` post-damage shame gap with dynamic retry timing (only bypassed in emergencies at `<= 22 HP` while shame budget remains).

---

## [2.3.4] - 2026-12-24

### Fixed
- **Trap panic**: own and clan traps are now recognised by owner `sid` (same check Dsync uses), so standing next to your own trap no longer starts an endless Auto Break / Anti-Trap loop.
- **Auto Break Trap rewrite**: the trapped state is sticky (enters at 60px, leaves at 95px or when the trap breaks), so it doesn't flicker. It holds the break weapon instead of swapping on every swing (swapping reset the weapon reload), swings every 260ms, and uses the Hammer automatically if you have it. The main weapon is restored once when you're free.
- **Anti-Trap Defense Ring**: capped at 2 placements per trapped session (it used to place every 360ms).
- **Hat spam**: AutoHat equips now wait for the 1.5s hat cooldown instead of sending forced hat packets every tick (that spam also set off the PPS Guard and blocked heals).
- **Stuck hats**: after a trap, Naginata Sync or Spike Insta, the hat restore retries until the server confirms it, and gives up after 6s if the hat can't be equipped.
- **Saved hat corruption**: Berserker (syncs) and Boost (chase) are no longer saved as your main hat.

### Changed
- Auto Break lets you aim yourself while you hold LMB or Fast Break. Demolist and AutoHeal keep running.

---

## [2.3.3] - 2026-12-24

### Fixed
- **Anti-Clown AutoHeal**: Fixed AutoHeal triggering Sploop.io's Clown Hat easily by eliminating 0ms instant eats and robotic 45ms/65ms spam. Added **Anti-Clown Heal Guard** (enabled by default) with humanized reaction delays (`95–155ms`), `±20ms` jitter, and a rolling rate cap of **max 4 heals per ~1.05s**.
- **Anti-Sync Double-Eat Clowning**: Replaced 0ms back-to-back double food eats with safe spaced emergency heals (`90–115ms`, then `145–175ms` if still `<= 45 HP`).

### Added
- **AutoHeal Delay (ms) Slider** (`95–260ms`, default `145ms`) and **Anti-Clown Heal Guard** toggle in the Combat tab.

---

## [2.3.2] - 2026-12-24

### Fixed
- **Combat Priority Arbiter & Action Mutex**: Enforced strict single-action-per-tick execution (`Survival > Anti-Fireball > Auto Break Trap > Finishers > Offensive Placement > Passive`) with `actionBusyUntil` locking so combat modules never fight over your weapon or place multiple objects simultaneously.
- **Unified Hat Priority Arbiter**: Consolidated all AutoHats into a single priority evaluator (`Trap-Break Demolist > Auto Scuba > Auto Jungle > Auto Boost Chase > Restore`) with a `2.5s` manual-hat lock so AutoHats never overwrite hats you equip manually.
- **Manual Input Yielding**: Auto Placer, Auto Turret, Auto Mill, Auto Break My Obj, and Syncs now yield automatically whenever you hold `LMB`, Fast Break, or a placement macro.
- **Out-of-Combat Guard**: Scoped Auto Mill and Auto Break My Obj strictly to safe states (no enemy within `360px` and `HP >= 85`).

---

## [2.3.1] - 2026-12-24

### Fixed
- **AutoHeal**: Replaced the reactive cooldown timer with a dedicated Dsync-style heal loop (`45ms` / `65ms` / `115ms` / `160ms`) sending clean `[0, 2] -> ATTACK -> STOP_ATTACK -> weapon restore` sequences.
- **AutoHats & Hat Hotkeys**: `equipHat()` now sends buy+equip (`[5, id]` twice) for unowned hats and compares against server-confirmed `player.hat` so Auto Scuba, Auto Jungle, Auto Boost Chase, Auto Break Demolist, and all manual hat hotkeys work reliably.
- **AutoUpgrade**: Expanded `UPGRADE_PATHS` with full age-by-age building/utility IDs plus `offered[0]` fallback so the upgrade bar never stalls at early ages before reaching Katana / Naginata / Musket.
- **Keybinds**: Moved `keydown`/`keyup` listeners to capture phase with `stopImmediatePropagation()` on bound action/hat/macro keys so Sploop.io's native listeners never fight or drop Thalor keybinds.

---

## [2.3.0] - 2026-12-24

### Fixed
- **Critical WebSocket Capture Fix**: Hooked `WebSocket.prototype.send` directly (with `WeakSet` tracking and auxiliary-socket isolation) so closing secondary/ping sockets never disconnects Thalor from the live Sploop.io game socket, and outgoing packets never loop recursively.
- **Insta-Place & `V` Spike Fix**: Fixed `place()` to follow Sploop.io's exact packet sequence (`weapon -> SELECT_ITEM -> ATTACK -> STOP_ATTACK -> force weapon restore`) so pressing `V` (Spike), `F` (Trap), `E` (Wall), `N` (Windmill), `Q` (Heal), `H` (Platform), `R` (Turret), or `P` (Bed) always insta-places cleanly across **all presets** (Balanced, Rage, and Legit) without leaving your weapon stuck on the placed item.
- **`isTyping()` Hotkey Block Fix**: Removed the `#chat-wrapper` false-positive check that could silently block hotkeys when chat was closed.

### Removed
- **Sound / SFX System**: Completely removed all Web Audio sound alerts, volume slider, and sidebar SFX toggle.

### Added
- **Live WebSocket Status Badge**: Shows `WS: CONNECTED` (green) or `WS: WAITING` (amber) directly in the Thalor menu header.

---

## [2.2.0] - 2026-12-24

### Added
- **Upgraded to `sploop.io-api` v2.0.0**:
  - Migrated mod registration to the fluent `ModBuilder` (`api.createMod(...)`).
  - Integrated `StatsTracker` (`api.stats`) for live **Kills, Deaths, K/D Ratio, Current Streak, Best Streak, and All-Time Kills** with a dedicated **Session Stats** Bento card in Combat and live K/D pill in the menu header.
  - Integrated `SoundManager` (`api.sound`) for zero-dependency Web Audio synth SFX (**Kill chime**, **Low HP warning**, **Menu click**, **Preset/Update chime**) with an SFX toggle and volume slider.
  - Integrated `PacketDebugger` (`api.debugger`) into the Debug tab with live `IN / OUT` packet counters and a 1-click **Export Dump** JSON button.
  - Integrated `ThemeManager` (`api.theme`) color synchronization.
- **Redesigned Tactical-Glass Menu UI**:
  - New top header with Thalor emblem SVG, `v2.2.0 • api v2` pill, live K/D & Streak pill, and **global cross-tab search bar**.
  - New **SVG icon sidebar** with quick **LEGIT**, **SFX**, and **PERF MODE** toggle pills in the sidebar footer.
  - Smooth `scale + opacity` open/close animations and cleaner Bento section cards.
- **Performance Overhaul**:
  - Cached all Shadow DOM HUD element references once at startup (eliminating repeated `querySelector` calls every tick).
  - Dirty-checked `ArrayList` and `PacketLogger` rendering (zero redundant `innerHTML` rebuilds).
  - Lazy hex formatting in the packet hot path (only formatted when rendering the Debug log).
  - Cached `#game-canvas` lookup, skipped redundant `clearRect` calls while dead, capped Night Mode stars (max 14, paused when tab hidden), and added a **Performance Mode** toggle (disables `backdrop-filter` blur & stars, runs overlay at 30fps).

---

## [2.1.0] - 2026-12-24

### Added
- **Auto Updater (`src/updater.ts`)**: Checks GitHub (`raw.githubusercontent.com`) on startup for newer versions, displays an in-menu **Update Available** banner with a 1-click install link, plus a manual **Check Now** button in Misc and `!update` chat command.
- **Multibox (BETA) (`src/multibox.ts`)**: Zero-server multi-tab sync using `BroadcastChannel` with a dedicated **Multibox [BETA]** tab:
  - **Master / Slave** tab roles, custom channel names, live Tab ID & Connected Peers counter, and **Test Sync Ping**.
  - **Follow Master Position** with configurable follow distance slider.
  - Individual toggles for **Sync Raw Movement**, **Sync Aim & Attack**, **Sync Place & Heal**, **Sync Hats**, and **Sync Chat**.
- **New Combat Features**:
  - **Auto Jungle (Low HP)**: Swaps to Jungle Gear when HP drops below 60% and restores previous hat near full HP.
  - **Auto Boost Chase**: Equips Boost Hat while chasing mid-range enemies and switches to Crystal Gear up close.
  - **Auto Turret**, **Anti-Fireball Platform**, and **Spike Circle (360° Cage)** hotkey (`L` by default).
- **New Visuals & HUD**:
  - **Keystrokes HUD (`W A S D` + `LMB / RMB`)** inside Shadow DOM.
  - **Accurate Coordinates & Biome Readout** (`snow < 2000`, `plains 2000–8000`, `river 8000–9000`, `desert >= 9000`) in clean lowercase + Zoom `%` in Status HUD, with pre-spawn placeholder (`spawn to track coords`).
  - **Color-Coded FPS & Ping** in Status HUD and a 1-click **Reset HUD Positions** button in Visuals.
  - **Damage Vignette Flash** (red screen-edge pulse when taking damage).
  - **Smooth Wheel Zoom** (+ Reverse Zoom option) and configurable **Radar Size & Range** sliders.
  - **2 New Themes**: *Midnight Sakura* and *Arctic Frost* (7 total).
- **New Misc Features**:
  - **Auto Upgrade Path** (`Katana + Musket`, `Naginata + Musket`, `Stick + Shield`).
  - **Auto Spawn Delay** slider (`100ms`–`2000ms`), **Anti-AFK Nudge**, **Streamer / Privacy Mode**, and **Hide Game Chat Box**.
  - **Exact Kill Tracking**: Parses `KILL_UPDATE` (`22`) and `KILLED` (`28`) victim names accurately for Kill Chat `{NAME}` / `{KILL}`.
  - **Lowercase `//` & `!` Chat Commands**: `//multibox <master|slave|off>`, `//update`, `//coords`, `//zoom <reset|value>`, `//preset`, `//theme`, `//debug`, `//help`.
- **Reliability Fixes**:
  - Fixed Auto Scuba river detection to match Sploop.io's actual `8050–8950` Y-band.
  - Fixed Auto Mill false placement on spawn by initializing `lastMoveX`/`lastMoveY` on first position update.
  - Throttled Anti-Trap Defense Ring (`160ms` cooldown) so it doesn't spam packets or interrupt weapon swings.

---

## [2.0.0] - 2026-12-23

### Added
- **Built on `watispro1/sploop.io-api`**: Rebuilt Thalor as a modular TypeScript project (`src/constants.ts`, `src/settings.ts`, `src/protocol.ts`, `src/combat.ts`, `src/overlay.ts`, `src/ui.ts`, `src/index.ts`) powered by `sploop.io-api`'s `SocketHook`, `PacketRegistry`, `PacketCodec`, `WorldState`, `ModManager`, `OverlayRenderer`, `Vec2`/`GameMath`, `StorageManager`, and `CommandRouter`—bundled by `tsup` into a single zero-dependency `thalor.user.js`.
- **Debug & Modder Tools Tab**:
  - **Live WebSocket Packet Logger** with direction filter (`ALL` / `IN` / `OUT`), opcode, decoded name, byte count, hex preview, Pause/Resume, and Clear.
  - **Live State & Weapon-Bar Inspector** displaying Player ID, coordinates, active weapon ID, `itemBar` (Primary/Secondary), entity/enemy counts, and nearest enemy velocity `(vx, vy)`.
  - **One-Click Browser Self-Test** to verify angle codec, Shadow DOM isolation, item bar, and entity tracking live.
  - **Debug Canvas Overlays**: Enemy Hitboxes + HP bars, Range Rings (`65px` trap / `165px` melee / `200px` placer), Entity ID & Velocity labels, and Enemy Velocity Vectors.
- **DevTools API (`window.Thalor`)**: Exposes `{ version, api, state, getSettings, protocol, combat, overlay, ui }` in the browser console for live modder inspection and testing.
- **Target Priority Selector**: Switch target selection between **Nearest Enemy**, **Lowest HP**, and **Highest Threat (Berserker)**.
- **Chat Commands**: `!preset <balanced|rage|legit>`, `!theme <violet|crimson|cyan|emerald|gold>`, `!debug`, and `!help` via `sploop.io-api`'s `CommandRouter`.
- **Automated Vitest Test Suite**: Unit tests covering binary angle encoding/decoding, `SPAWN` + `UPGRADE` weapon-bar tracking, `MOVE_UPDATE` entity parsing + `WorldState` mirroring, `GameMath.predictPosition` clamping, PPS Guard throttling, and settings presets.

### Improved
- Upgraded Legit Mode with human-like angular jitter and randomized reaction curves.
- Fixed Auto Replacer to reference the previous tick's nearest enemy cleanly during entity removal flags.

---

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
