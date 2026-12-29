# Changelog

## 3.4.2 (2026-12-29)
- Fixed Auto Heal leaking duplicate heal timers across death and respawn, and fixed High-Ping mode ignoring the 195ms pace on the first heal.
- Fixed Anti-Sync dropping heals in Hybrid and Safe modes when Anti-Clown is on, and made Lovey raw burst heals update heal timing and action locks properly.
- Fixed hat ownership getting stuck after dying or switching servers so hats buy and equip reliably on the next life.
- Synced native hat-shop clicks with the hat cooldown and manual lock, and stopped auto-hat logic from thinking a cooldown-blocked hat is active.
- Fixed Musket Sync and Double Musket Sync trying to fire with non-ranged secondaries like Hammer, Shield, or Pearl.
- Fixed food and building placements triggering fake weapon reload lockouts on the next swing.
- Stopped finisher and placer Berserker swaps from overriding manual hat locks, Scuba, or Immunity, and restored your weapon after Naginata Sync.
- Guarded Auto Replacer, Spike Insta, Spike Circle, Legit Place Assist, and auto-upgrade timers against dying or getting trapped mid-action, and kept left-click held when Bullspam stops.
- Fixed Fast Break and trap weapon restore ignoring your Auto Break Weapon setting.
- Fixed Multibox slaves spamming idle stop packets and walking toward `(0, 0)` when the Master is dead, plus forwarded Thalor-sent combat packets to slaves.
- Fixed multi-word profile names in `//profile`, live toggling of Clean UI, spinning spikes cropping sprite sheets, stale `//status` PPS/CPS, and background tab UI polling.

## 3.3.0 (2026-12-25)
- Ignore dead, despawned, and malformed targets before aim, finishers, or placement automation can act on them.
- Anti-Fireball now ignores projectiles travelling away from you, avoiding wasted platform placements.
- Clear defense and finisher cooldown timers immediately on combat reset, preventing delayed callbacks from crossing lives.

## 3.2.0 (2026-12-25)
- Hardened Multibox input handling: malformed or oversized cross-tab messages are ignored before they can reach game actions.
- Made update version comparison SemVer 2.0 compliant, including prerelease ordering and build metadata support.
- Added an 8-second updater timeout so a stalled network request cannot leave update checks hanging.

## 3.1.0 (2026-12-25)
- Split combat into separate files under `src/combat/` (`aim`, `context`, `damage`, `defense`, `engine`, `finishers`, `geometry`, `hats`, `healing`, `macros`, `passive`, `placer`, `trapEscape`, `weapons`) and moved Auto Replacer out of `src/protocol.ts`.
- Upgraded to `sploop.io-api` v3 (reusing its wire constants, angle/biome/socket helpers, and `api.selfTest()`).
- Added weapon reload tracking and `ATTACK_ANIMATION` swing detection so finishers wait for your weapon to be ready.
- Double Musket Sync now runs a Primary + Berserker + Musket swap combo in melee range instead of only widening the HP cutoff.
- Auto Immunity now swaps in before a nearby heavy weapon or Berserker swing lands.
- Trap-kill spikes now pick free angles closest to the trapped enemy instead of fixed player offsets, and trap intercept skips spots already covered by an ally trap.
- Auto Heal trims wait slightly on moderate/high ping (without crossing the anti-clown floor) and speeds up when trapped next to a hostile spike.
- Trap escape now paces swings to your break weapon's speed, and dying immediately clears trap flags and stops active macros.

## 3.0.0 (2026-12-24)
- Rebuilt the menu into a draggable, resizable window with saved layout, sidebar tabs, search jump, favorites, and keyboard navigation.
- Added an Interface tab with menu scale, compact mode, tooltips, animations toggle, and a shortcut list.
- Added keybind conflict warnings and an unbind button.
- Reworked Status HUD, Target HUD, ArrayList, and Keystrokes with drag-and-snap layout editing.
- Replaced the 3 fixed profile slots with unlimited named profiles and per-profile import/export.
- Moved settings to a schema with automatic migrations from v2 configs.
- Fixed CI by resolving `sploop.io-api` from npm instead of a local folder.

## 2.12.1 (2026-12-24)
- Tightened game WebSocket matching so unrelated page sockets can't take over the connection.
- Blocked Thalor chat commands (`//` and `!`) before they reach the server so other players don't see them.
- Switched `sploop.io-api` to npm, updated dev dependencies, and added GitHub Actions CI.

## 2.12.0 (2026-12-24)
- Holding left click no longer pauses Aimbot, finishers, Auto Placer, or Auto Turret.
- Heals, placements, and finishers now resume a held left click right after firing.
- Aimbot now compares against your actual sent angle and stays active during Bullspam.
- Stopped Berserker and Crystal swaps from fighting Bullspam, manual hat keys, or Scuba/Immunity.

## 2.11.0 (2026-12-24)
- Fixed Left-Click Bullspam firing when clicking Sploop.io or Thalor UI buttons.
- Tracked Space and LMB Bullspam holds separately so releasing one doesn't stop the other.
- Restored your real main weapon (Musket/Bow) after Bullspam stops or on alt-tab.
- Added settings sanitization so bad saved configs or imports fall back to safe defaults.
- Reduced Aimbot packet spam by only resending when aim moves ~2 degrees or every 400ms.

## 2.10.1 (2026-12-24)
- Fixed Live Chat Log missing binary chat packets and outgoing messages.

## 2.10.0 (2026-12-24)
- Added Auto Place Style selector (Dsync+ vs Lovey Flank).
- Added Auto Break Spike First, Trap After Break, and Auto Break Weapon options.
- Raised Anti-Trap Ring cap to 3 flanking traps with clearance checks.
- Auto Replacer now drops spikes when a trapped enemy breaks a building while Naginata Sync is on.
- Anti-Sync now swaps to Crystal Gear when hat cooldown is ready.

## 2.9.0 (2026-12-24)
- Added Aimbot, Double Musket Sync, High-Ping AutoHeal mode, and Pumpkin Hat keybind.
- Added flanking angle fallbacks to Anti-Trap when the front arc is blocked.
- Added Winter Snow, kill border glow, low-HP vignette, and Target HUD Tie status.

## 2.8.0 (2026-12-24)
- Added Bullspam / Hitspam (Space, LMB, or Both) without hat swapping.
- Added Auto Immunity for close-range Berserker/Spike fights and hit-spam.

## 2.7.0 - 2.7.2 (2026-12-24)
- Fixed getting stuck holding a trap or spike after placing during a fight.
- Fixed same-tick healing causing shame/Clown Hat.
- Added lead prediction to Auto Turret and blocked Spike Insta/Circle while trapped.
- Sped up Anti-Trap response, added spike fallback when blocked, and added big-hit burst heal.

## 2.5.0 - 2.6.1 (2026-12-24)
- Added Live Chat Log, Katana + Hammer upgrade path, Heal Mode selector, and 2-tier Anti-Sync healing.
- Upgraded Auto Place to stagger up to 3 spikes around trapped enemies.
- Fixed dying to hit-spam with faster emergency heals under repeated hits.
- Added 3-slot config profiles, `//profile` and `//status` commands, trap warning rings, and stale entity cleanup.

## 2.3.0 - 2.4.5 (2026-12-24)
- Fixed WebSocket capture, insta-placing across all presets, hotbar sync, and slow hat swaps.
- Added Anti-Clown Heal Guard, Anti-Boost Trap, sticky trap breaking, Bug Report tab, and hat priority handling.
- Removed the sound effects system.

## 2.0.0 - 2.2.0 (2026-12-23 - 2026-12-24)
- Rebuilt Thalor in modular TypeScript on `sploop.io-api` v2 with a single `thalor.user.js` bundle.
- Added Auto Updater, Multibox (BETA), Packet Inspector, debug overlays, Keystrokes HUD, smooth zoom, and Vitest tests.

## 1.0.0 - 1.2.0 (2026-12-23)
- Initial release of Thalor for Sploop.io with Shadow DOM UI, radar, velocity lead, hat cooldown bar, themes, and presets.
