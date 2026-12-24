# Thalor [Sploop.io]

**Thalor** is a modular, open-source Sploop.io userscript client built on top of [`watispro1/sploop.io-api` v2](https://github.com/watispro1/sploop.io-api). It combines the protocol, tabbed interface, and combat utilities of **Dsync Client** with the HUD, Target HUD, Night Mode, Spinning Spikes, Syncs, and Legit Mode of **Lovey Mod**, plus a dedicated **Debug / Modder Inspector** suite, **Multibox (BETA)**, **Auto Updater**, and **Session Stats**—compiled via `tsup` into a single zero-dependency `thalor.user.js`.

See [CHANGELOG.md](CHANGELOG.md) for the full release history (latest: **v3.0.0**).

## Installation

1. Install a userscript manager such as [Tampermonkey](https://www.tampermonkey.net/) or [Violentmonkey](https://violentmonkey.github.io/).
2. Click the raw script link to install:
   **[Install Thalor (`thalor.user.js`)](https://raw.githubusercontent.com/watispro1/Thalor-for-sploop.io/main/thalor.user.js)**
3. Open [sploop.io](https://sploop.io/) and press **`ESC`** to open the Thalor menu.

Upgrading from 2.x? Your settings, keybinds and Slot 1–3 profiles are migrated automatically on first load.

## The Menu (v3)

- **Window** — Floating, draggable (by the header) and resizable (bottom-right grip) window that remembers its position and size. Double-click the header to re-centre, the grip to reset the size.
- **Sidebar tabs with icons** — Favorites, Combat, Keybinds, Visuals, HUD, Multibox, Misc · Profiles, Interface · Debug, Bug Report · Changelog, Credits.
- **Grouped cards** — Every setting sits in a themed card with a one-line description, an inactive look when the feature it depends on is off, and a ↺ reset button once it differs from the default.
- **Search** — Press `/` or `Ctrl+F`. Results highlight the matching words, show the tab and current value, and `Enter` jumps to the setting (scrolls to it and flashes it). Keybinds are searchable too.
- **Favorites** — Click the ☆ next to any setting or keybind (or focus it and press `P`) to pin it to the Favorites tab.
- **Interface tab** — Menu Scale (0.6×–1.4×) for small or large screens, Compact Mode (denser 3-column layout, icon-only sidebar, descriptions as tooltips), description and animation toggles.
- **Keyboard navigation**

  | Key | Action |
  | --- | --- |
  | `Esc` (Toggle Menu bind) | Open / close the menu (clears an active search first) |
  | `/` or `Ctrl+F` | Search |
  | `↑` `↓` | Move between settings (or tabs when the sidebar is focused) |
  | `←` `→` | Adjust the focused setting |
  | `Enter` / `Space` | Toggle or edit the focused setting |
  | `P` | Pin / unpin the focused setting |
  | `PgUp` / `PgDn`, `Alt+1…9` | Switch tabs |

- **Keybinds** — Click a binding and press a key or `RMB`/`MMB`/`MB4`/`MB5`; `Backspace` unbinds, clicking the binding again cancels. Duplicate bindings are outlined in red with a tooltip naming the clash.
- **Profiles** — Unlimited named profiles: save current as new, load, overwrite, rename, duplicate, delete, and export a single profile. Import any Thalor JSON (current or older versions) either as a new profile or applied directly. Loading a profile keeps your interface preferences (window, scale, favorites). Chat: `//profile <name | number>`.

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
- **HUD layout editor** — While the menu is open every visible HUD panel can be dragged; panels snap to screen edges, centre lines and each other (hold `Alt` to place freely), and double-click resets a panel. Each panel has its own show/hide toggle and scale (HUD tab).
- **Status HUD** — FPS, Ping, CPS, PPS, Kills and current hat as compact tiles, coordinates & biome line, and the **1.5s Hat Cooldown Bar**.
- **ArrayList** — Standalone list of active modules, longest first, that right-aligns itself when placed on the right half of the screen (hidden in Legit Mode).
- **Target HUD** — Nearest enemy's name, HP bar coloured by health, distance / weapon / hat chips and Winning / Losing / Tie / Trapped status.
- **Keystrokes HUD** — WASD + mouse buttons.
- **Corner Radar / Minimap** — Shows nearby enemies, teammates, traps, spikes, and your aim direction.
- **Tracers + Info Badges** — Enemy and teammate tracers with custom colors, Rainbow Mode, and distance/HP badges.
- **Visual Aim Line, Predictive Lead Dot & Custom Crosshair**
- **7 Accent Theme Presets** — Obsidian Violet, Crimson Blood, Cyber Cyan, Emerald Matrix, Solar Gold, Midnight Sakura, Arctic Frost. The theme is shared by the menu, HUD, toasts, radar and overlays.
- **Spinning Spikes** — Smooth animated spike rotation with adjustable speed.
- **Night Mode** — Dark atmosphere overlay with falling stars.
- **Clean UI** — Removes ad/promo clutter safely.

### Misc & Modder Tools
- **Debug / Modder Tab** — Live incoming/outgoing WebSocket Packet Logger (opcode, decoded name, byte size, hex preview, filter/pause/clear), live State & Weapon-Bar Inspector, one-click Browser Self-Test, and Canvas Debug Overlays (Enemy Hitboxes, Range Rings, Entity ID/Velocity Labels, Velocity Vectors).
- **DevTools API (`window.Thalor`)** — Inspect and test `api`, `state`, `protocol`, `combat`, `overlay`, and `ui` live in the browser console.
- **Chat Commands** (`//` or `!` prefix, never sent to public chat) — `preset <balanced|rage|legit>`, `profile <name|number>`, `theme <name>`, `status`, `coords`, `zoom`, `debug`, `bug`, `update`, `multibox`, and `help`.
- **In-Game Changelog Tab** (collapsible releases).
- **Kill Chat** (`{KILL}` and `{NAME}` variables) and rotating **Auto Chat**.
- **Auto Spawn** & **Auto Accept Clan Requests**.
- **PPS Kick Protection** — Throttles outgoing packets to prevent server kicks.
- **Settings Backup** — Export/Import your configuration as JSON (older exports are migrated) or reset to defaults.

## Development & Testing

```bash
npm install
npm run typecheck   # TypeScript strict check
npm test            # Run Vitest unit test suite
npm run build       # Bundle src/ + sploop.io-api into thalor.user.js
npm run check       # Run typecheck, tests, and build
```

### Project layout

```text
src/
  index.ts            bootstrap, input dispatch, chat commands
  protocol.ts         Sploop.io binary protocol adapter
  combat.ts           combat engine
  multibox.ts         local BroadcastChannel multibox (BETA)
  overlay.ts          canvas overlay (radar, tracers, effects)
  settings/
    types.ts          ThalorSettings + typed setting paths
    schema.ts         single source of truth: label, description, default, range/options, tab, group
    defaults.ts       DEFAULT_SETTINGS derived from the schema
    sanitize.ts       schema-driven validation (types, ranges, enums)
    migrations.ts     versioned config migrations (configVersion)
    store.ts          load/save/reset
    profiles.ts       named profiles + import/export
  ui/
    index.ts          ThalorUI facade used by index.ts
    menu.ts           menu shell: sidebar, pages, favorites, keyboard nav
    window.ts         draggable/resizable/scalable window
    search.ts         ranking + highlight (pure) · searchBox.ts dropdown
    components/       toggle, slider, select, color, text, keybind, row chrome
    panels/           custom cards (stats, presets, multibox status, profiles, debug, …)
    hud/              Status/Target/ArrayList/Keystrokes HUD with snap-to-edge dragging
    styles.ts theme.ts tooltip.ts toast.ts geometry.ts atmosphere.ts
```

Adding a setting means adding one entry to `src/settings/schema.ts` (and the field to `types.ts`); the menu, search, defaults and sanitizing pick it up automatically. Changing the shape of saved data requires a new entry in `MIGRATIONS` and bumping `CONFIG_VERSION`.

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
