# Thalor [Sploop.io]

**Thalor** is an open-source Sploop.io userscript client combining the protocol, tabbed interface, and combat utilities of **Dsync Client** with the HUD, Target HUD, Night Mode, Spinning Spikes, Syncs, and Legit Mode of **Lovey Mod**—rebuilt cleanly in zero-dependency vanilla JavaScript.

## Installation

1. Install a userscript manager such as [Tampermonkey](https://www.tampermonkey.net/) or [Violentmonkey](https://violentmonkey.github.io/).
2. Click the raw script link to install:
   **[Install Thalor (`thalor.user.js`)](https://raw.githubusercontent.com/watispro1/Thalor-for-sploop.io/main/thalor.user.js)**
3. Open [sploop.io](https://sploop.io/) and press **`ESC`** to open the Thalor menu.

## Features

### Keybinds
- Live-rebindable hotkeys for all weapons, placeables (Wall, Spike, Windmill, Trap/Boost, Platform, Turret, Cosy Bed, Food), and all 11 hats + Unequip.
- Instant **Fast Break** (hold to equip Demolist + attack, restores previous hat & weapon on release), **Spike Insta**, and **Auto Attack** toggle.
- Click any keybind button and press a key to rebind, or `Backspace` to unbind.

### Combat
- **Auto Heal** — Damage-scaled healing reaction times.
- **Anti-Sync / Anti-Insta** — Emergency burst-heal protection when taking heavy damage near enemies.
- **Auto Break Trap** — Detects enemy traps, prioritizes lethal enemy spikes, equips Demolist, and restores Crystal Gear when free.
- **Auto Placer & Auto Replacer** — Automated trap/spike placement and replacement around nearby enemies.
- **Auto Break My Obj** — Cleans up your own traps/spikes when no enemies are nearby.
- **Musket Sync & Naginata Sync** — Automated finisher combos when an enemy drops below HP thresholds.
- **Auto Mill** — Places windmills behind you while moving.
- **Configurable Placement CPS** — 1–60 CPS slider with built-in PPS Kick Protection.
- **Legit Mode** — One-click toggle that disables rage features and switches to humanized **Legit Auto Heal** and **Place Assist**.

### Visuals & HUD
- **Status HUD & ArrayList** — Live CPS, PPS, Ping, Kills, Rage/Legit badge, and active module list.
- **Target HUD** — Displays nearest enemy HP bar, distance, equipped hat, and Winning/Losing status.
- **Tracers** — Enemy and teammate tracers with custom colors and Rainbow Mode.
- **Visual Aim Line & Custom Crosshair**
- **Spinning Spikes** — Smooth animated spike rotation with adjustable speed.
- **Night Mode** — Dark atmosphere overlay with falling stars.
- **Clean UI** — Removes ad/promo clutter safely.

### Misc
- **Kill Chat** (`{KILL}` and `{NAME}` variables) and rotating **Auto Chat**.
- **Auto Spawn** — Automatically rejoins after death.
- **PPS Kick Protection** — Throttles outgoing packets to prevent server kicks.
- **Settings Backup** — Export/Import your configuration as JSON or reset to defaults.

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
