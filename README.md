# Thalor [Sploop.io]

**Thalor** is a modular, open-source Sploop.io userscript client built on top of [`watispro1/sploop.io-api` v2](https://github.com/watispro1/sploop.io-api). It combines the protocol, tabbed interface, and combat utilities of **Dsync Client** with the HUD, Target HUD, Night Mode, Spinning Spikes, Syncs, and Legit Mode of **Lovey Mod**, plus a dedicated **Debug / Modder Inspector** suite, **Multibox (BETA)**, **Auto Updater**, and **Session Stats + Web Audio SFX**—compiled via `tsup` into a single zero-dependency `thalor.user.js`.

See [CHANGELOG.md](CHANGELOG.md) for the full release history (latest: **v2.2.0**).

## Installation

1. Install a userscript manager such as [Tampermonkey](https://www.tampermonkey.net/) or [Violentmonkey](https://violentmonkey.github.io/).
2. Click the raw script link to install:
   **[Install Thalor (`thalor.user.js`)](https://raw.githubusercontent.com/watispro1/Thalor-for-sploop.io/main/thalor.user.js)**
3. Open [sploop.io](https://sploop.io/) and press **`ESC`** to open the Thalor menu.

## Features

### Keybinds & Input
- Live-rebindable **keyboard & mouse button** (`RMB`, `MMB`, `MB4`, `MB5`) hotkeys for all weapons, placeables (Wall, Spike, Windmill, Trap/Boost, Platform, Turret, Cosy Bed, Food), and all 11 hats + Unequip.
- Instant **Fast Break** (hold to equip Demolist + attack, restores previous hat & weapon on release), **Spike Insta**, and **Auto Attack** toggle.
- Click any keybind button and press a key or mouse button to bind, or `Backspace` to unbind.

### Combat
- **Quick Playstyle Presets** — One-click **Balanced**, **Full Rage PvP**, and **Legit Mode** presets.
- **Predictive Velocity Aim** — Tracks enemy velocity to lead shots for **Musket Sync** and **Spike Insta**.
- **Auto Heal** — Damage-scaled healing reaction times.
- **Anti-Sync / Anti-Insta** — Emergency burst-heal protection when taking heavy damage near enemies.
- **Auto Break Trap + Anti-Trap Defense Ring** — Detects enemy traps, prioritizes lethal enemy spikes, places defensive cover, equips Demolist, and restores Crystal Gear when free.
- **Auto Scuba & Equip Last Hat** — Automatically swaps to Scuba Gear in the river and restores your last hat on spawn.
- **Auto Placer, Auto Replacer, Auto Mill & Auto Bed** — Full building automation with **Standard**, **Triple Spread (Fan)**, and **Smart Enemy-Aimed** placement modes.
- **Auto Break My Obj** — Cleans up your own traps/spikes when no enemies are nearby.
- **Musket Sync & Naginata Sync** — Automated finisher combos when an enemy drops below HP thresholds.
- **Configurable Placement CPS** — 1–60 CPS slider with built-in PPS Kick Protection.
- **Legit Mode** — One-click toggle that disables rage features and switches to humanized **Legit Auto Heal** and **Place Assist**.

### Visuals & HUD
- **Draggable Status HUD & ArrayList** — Live FPS, Ping, CPS, PPS, Kills, current hat, **1.5s Hat Cooldown Bar**, and active module list (drag anywhere while the menu is open).
- **Draggable Target HUD** — Displays nearest enemy HP bar, distance, equipped hat, and Winning/Losing status.
- **Corner Radar / Minimap** — Shows nearby enemies, teammates, traps, spikes, and your aim direction.
- **Tracers + Info Badges** — Enemy and teammate tracers with custom colors, Rainbow Mode, and distance/HP badges.
- **Visual Aim Line, Predictive Lead Dot & Custom Crosshair**
- **5 Accent Theme Presets** — Obsidian Violet, Crimson Blood, Cyber Cyan, Emerald Matrix, Solar Gold.
- **Spinning Spikes** — Smooth animated spike rotation with adjustable speed.
- **Night Mode** — Dark atmosphere overlay with falling stars.
- **Clean UI** — Removes ad/promo clutter safely.

### Misc & Modder Tools
- **Debug / Modder Tab** — Live incoming/outgoing WebSocket Packet Logger (opcode, decoded name, byte size, hex preview, filter/pause/clear), live State & Weapon-Bar Inspector, one-click Browser Self-Test, and Canvas Debug Overlays (Enemy Hitboxes, Range Rings, Entity ID/Velocity Labels, Velocity Vectors).
- **DevTools API (`window.Thalor`)** — Inspect and test `api`, `state`, `protocol`, `combat`, `overlay`, and `ui` live in the browser console.
- **Chat Commands** — `!preset <balanced|rage|legit>`, `!theme <violet|crimson|cyan|emerald|gold>`, `!debug`, and `!help`.
- **Menu Search Bar** & **In-Game Changelog Tab**.
- **Kill Chat** (`{KILL}` and `{NAME}` variables) and rotating **Auto Chat**.
- **Auto Spawn** & **Auto Accept Clan Requests**.
- **PPS Kick Protection** — Throttles outgoing packets to prevent server kicks.
- **Settings Backup** — Export/Import your configuration as JSON or reset to defaults.

## Development & Testing

```bash
npm install
npm run typecheck   # TypeScript strict check
npm test            # Run Vitest unit test suite
npm run build       # Bundle src/ + sploop.io-api into thalor.user.js
npm run check       # Run typecheck, tests, and build
```

## Default Keybinds

| Action | Default Key |
| :--- | :--- |
| Toggle Menu | `ESC` |
| Heal (Food) | `Q` |
| Wall | `E` |
| Spike | `V` |
| Trap / Boost | `F` |
| Windmill | `N` |
| Platform | `H` |
| Turret | `R` |
| Cosy Bed | `P` |
| Fast Break (Hold) | `K` |
| Spike Insta | `O` |
| Berserker Gear | `B` |
| Crystal Gear | `C` |
| Spike Gear | `T` |
| Boost Hat | `L-SHIFT` |
| Scuba Gear | `G` |
| Hood | `U` |
| Demolist | `Z` |
| Jungle Gear | `J` |
| Immunity Gear | `I` |
| Unequip Hat | `X` |

## Credits

- **Dsync Client [Sploop.io]** by [Murka007](https://github.com/Murka007/Dsync-client) (MIT License)
- **Lovey Mod** by Ilyax, Bianos, and Emre (MIT License)

## License

This project is licensed under the [MIT License](LICENSE).
