# Combat PvP Upgrade & Copy Cleanup Design

## Intent & Why

Now that combat is split into clean modules under `src/combat/`, we can fix the real in-fight weaknesses that the old monolithic code couldn't handle cleanly:
1. Finishers don't track weapon reload times, and `doubleMusketSync` only raises the HP threshold instead of doing a real Primary + Musket insta combo.
2. Combat ignores incoming `ATTACK_ANIMATION` packets, so hats and anti-sync only react *after* you lose HP instead of before a big swing lands.
3. Trap-kill spikes fan around the player's angle instead of hugging the trapped enemy's hitbox, and trap intercepts can double-place on already covered spots.
4. Healing only adjusts for ping in one hardcoded `high_ping` cliff and doesn't tighten up when trapped next to a hostile spike.
5. Trap escape uses a fixed 200ms swing cadence and death cleanup leaves `breakingTrap`/`trapId`/macros hanging until the next packet or interval.
6. User-facing text (`CHANGELOG.md`, `CHANGELOG` in `src/constants.ts`, and some combat notifications/comments) reads like AI-generated copy (em-dash spam, bold bullet prefixes, buzzwords, internal function names).

## Goals, Non-Goals, and Anti-Goals

### Goals
- Add `src/combat/weapons.ts` with weapon reload/reach tables and `WeaponTracker` (local weapon cooldowns + enemy swing tracking via `ServerPacket.ATTACK_ANIMATION`).
- Upgrade `FinishersModule` to execute a real Primary + Berserker + Musket insta combo when `doubleMusketSync` is on and the target is in melee range, and gate finishers on weapon readiness.
- Upgrade `HatArbiter` to react to incoming nearby enemy swings (`ATTACK_ANIMATION`) with `IMMUNITY` when `autoImmunity` is on.
- Upgrade `geometry.ts` and `PlacerModule` with enemy-hugging spike placement (`findSpikeAnglesAroundTarget`) and duplicate-trap avoidance.
- Add smooth ping-aware heal timing and trapped-spike urgency to `HealingModule` without breaking `antiClownHeal` / `TICK_SHAME_MS`.
- Make `TrapEscapeModule` use weapon-aware swing cadence and clear `breakingTrap`/`trapId` on `reset()`; stop active macros on death in `CombatEngine.tick()`.
- Clean up `CHANGELOG.md`, `CHANGELOG` in `src/constants.ts`, and combat toast/comment copy so it reads naturally like a normal developer wrote it.

### Non-Goals
- Adding new menu settings or changing the settings schema / presets / keybinds.
- Changing Sploop.io protocol opcodes or breaking `window.Thalor.combat` public methods.
- Rewriting `README.md` or UI panel layouts (unless copy cleanup touches them lightly).

### Anti-Goals
- Triggering Clown Hat / shame from ping-adjusted healing when `antiClownHeal` is enabled (hard `TICK_SHAME_MS = 115ms` floor stays enforced).
- Breaking any existing tests in `tests/thalor.test.ts`, `tests/settings.test.ts`, `tests/ui.test.ts`, or `tests/combat.test.ts`.
- Introducing circular dependencies in `src/combat/`.

## Constraints

- Same TypeScript strict mode (`strict: true`, `noUnusedLocals`, `noUnusedParameters`) and acyclic layering:
  - `weapons.ts` lives in Layer 1 (depends only on `constants.ts` and `types.ts`).
  - `protocol.ts` stays free of combat logic; it only parses `ServerPacket.ATTACK_ANIMATION` (opcode `29`) and invokes `attackAnimationHandler` / `localAttackHandler` callbacks registered by `CombatEngine`.
- Existing tests in `tests/thalor.test.ts` construct `CombatEngine` and call `tick()` without simulating prior `ATTACK_ANIMATION` packets, so `WeaponTracker` must treat weapons as ready initially (`lastSwingAt = -Infinity`).
- `npm run check` (`tsc --noEmit && vitest run && tsup`) must pass cleanly.

## Approaches Considered

1. **Option 1 — Full PvP Upgrade + Copy Cleanup (Selected)**
   - Adds `weapons.ts` + `ATTACK_ANIMATION` hook, real Primary+Musket insta combo, pre-hit swing Immunity, enemy-hugging trap spikes, ping-aware + lethal-spike healing, weapon-aware trap escape + clean death reset, and plain human copy in `CHANGELOG.md` / `src/constants.ts`.
   - *Why chosen:* User picked Option 1 and asked to clean up the AI-sounding text.

2. **Option 2 — Offense & Trap Kills Only**
   - Only combo + spike placement upgrades; leaves survival and hat reactions untouched. Rejected.

3. **Option 3 — Survival & Anti-Insta Only**
   - Only pre-hit hats + healing + trap-escape fixes; leaves combos and trapping untouched. Rejected.

## Detailed Design

### 1. Weapon Stats & Swing Tracking (`src/combat/weapons.ts` + `src/protocol.ts`)
- Weapon table `WEAPON_STATS: Record<number, { reloadMs: number; range: number; heavy?: boolean }>`:
  - `0` (Tool Hammer): 350ms, 100px
  - `1` (Stone Sword): 300ms, 120px
  - `2` (Stone Spear): 380ms, 145px
  - `3` (Stone Axe): 340ms, 115px
  - `4` (Musket): 1250ms, 950px, heavy
  - `11` (Shield): 400ms, 90px
  - `13` (Stick): 240ms, 115px
  - `15` (Hammer): 350ms, 110px
  - `17` (Katana): 300ms, 130px, heavy
  - `26` (Bow): 600ms, 700px
  - `27` (Crossbow): 700ms, 800px
  - `28` (Naginata): 400ms, 165px, heavy
  - `30` (Great Axe): 360ms, 120px, heavy
  - `31` (Bat): 320ms, 115px
  - `50` (Pearl): 500ms, 500px
  - `57` (Scythe): 350ms, 135px, heavy
- `getWeaponReloadMs(weaponId: number): number` (defaults to `320`)
- `isHeavyWeapon(weaponId: number): boolean`
- `WeaponTracker` class:
  - `recordLocalSwing(slot: number, now: number): void`
  - `isSlotReady(slot: number, weaponId: number, now: number): boolean` (uses `reloadMs * 0.85` grace so high-ping players don't stall, and returns `true` if never swung)
  - `recordEnemySwing(entityId: number, now: number): void`
  - `isEnemySwinging(entityId: number, now: number, windowMs?: number): boolean` (default `280ms`)
  - `reset(): void`
- In `src/protocol.ts`:
  - Add `setAttackAnimationHandler(handler: ((entityId: number) => void) | null)` and parse `case ServerPacket.ATTACK_ANIMATION` (handles binary `[29, idLo, idHi]` / `[29, sid]` and JSON `[29, id]`, resolving to tracked entity id if needed).
  - Record local primary/secondary swings in `CombatEngine` when `FinishersModule` or `TrapEscapeModule` swings (and via `ATTACK_ANIMATION` for `entityId === state.player.id`).

### 2. Real Insta Combos (`src/combat/finishers.ts`)
- When `doubleMusketSync` is enabled, `musketSync` is enabled, `hasSecondaryWeapon(state)`, `enemy`, `hp >= 55`, `enemy.health <= 70`, `nearDist <= 165`, `!state.flags.shotSyncCooldown`, and both primary & secondary slots are ready:
  - Lock action (`200ms`), set `shotSyncCooldown = true` (`1400ms`).
  - Equip `Hats.BERSERKER` if hat is ready and not bullspamming (marking temp source `"sync"`).
  - Select `ItemType.PRIMARY` -> `hit(nearAngle)`, record primary swing.
  - Immediately select `ItemType.SECONDARY` -> `hit(computeAimAngle(state, settings, enemy, 28))`, record secondary swing.
  - `restoreWeapon(true)` -> `resumeHeldAttack()`.
- Otherwise:
  - `naginataSync`: same conditions (`hp >= 55`, `enemy.health <= 65`, `nearDist <= 165`), gated by `weapons.isSlotReady(ItemType.PRIMARY, state.itemBar.primary, now)`.
  - `musketSync`: same conditions (`hp >= 55`, `enemy.health <= (doubleMusketSync ? 70 : 49)`, `nearDist <= 950`), gated by `weapons.isSlotReady(ItemType.SECONDARY, state.itemBar.secondary, now)`.

### 3. Pre-Hit Swing Immunity (`src/combat/hats.ts`)
- In `HatArbiter.evaluate`: when `!isLegit && settings.combat.autoImmunity && enemy`:
  - Trigger `IMMUNITY` if `nearDist <= 260` and any of:
    - `enemy.hat === Hats.BERSERKER || enemy.hat === Hats.SPIKE_GEAR`
    - `hp <= 70`
    - `damage.isUnderHitSpam(now)`
    - `nearDist <= 240 && weapons.isEnemySwinging(enemy.id, now) && (isHeavyWeapon(enemy.weapon) || enemy.hat === Hats.BERSERKER)`

### 4. Enemy-Hugging Spike Placement & Trap Dedup (`src/combat/geometry.ts`, `src/combat/placer.ts`)
- `findSpikeAnglesAroundTarget(state, origin, target, count, minSep = 0.45)`:
  - Samples 16 angles around `origin` (centered on `origin.angleTo(target)`).
  - Filters to `isPlacementFree(state, origin, angle)`.
  - Sorts by distance from placed spike center `(origin + PLACE_OFFSET * dir)` to `target`, preferring spots that land closest to the enemy hitbox (ideally `50..105px` from target).
  - Picks up to `count` angles separated by at least `minSep` radians.
- `hasAllyTrapNear(state, x, y, radius = 95)`:
  - Used in Dsync+ trap intercept to avoid placing redundant traps when an ally trap already covers the predicted enemy position.

### 5. Ping-Aware Healing & Trapped-Spike Urgency (`src/combat/healing.ts`)
- Ping compensation helper `applyPingAdjustment(delayMs, ping, minFloor)` (builder call):
  - Applies only to scheduled loop/initial/burst delays in `hybrid` and `lovey` modes when `ping > 40`, trimming `Math.min(25, Math.round((ping - 40) * 0.35))` ms without dropping below `minFloor` (`TICK_SHAME_MS` when `antiClownHeal` is on).
  - Leaves `high_ping` mode's `195ms` cadence at `ping >= 80` intact and never trims `msUntilSafeEat`'s `SHAME_GAP_MS` / `TICK_SHAME_MS` floors so `safe` mode and anti-clown guarantees never weaken.
- Pass `hasLethalSpike: () => boolean` into `HealingModule`:
  - When `isTrapped() && hasLethalSpike()` and `hp <= 75`, use urgent danger-tier pacing (still respecting `TICK_SHAME_MS` when `antiClownHeal` is on).

### 6. Weapon-Aware Trap Escape & Clean Death Reset (`src/combat/trapEscape.ts`, `src/combat/engine.ts`)
- `TrapEscapeModule` exposes `hasLethalSpike(): boolean` (true while a lethal spike target is active in the current trap session).
- Trap break swing interval uses `Math.max(160, Math.min(280, Math.round(getWeaponReloadMs(breakId) * 0.65)))` instead of hardcoded `200ms`.
- `TrapEscapeModule.reset()` clears `state.flags.breakingTrap = false` and `state.flags.trapId = null`.
- `CombatEngine.tick()` calls `this.macros.stopAllMacros()` on `!state.player.alive`.

### 7. Human Copy Cleanup & Version Bump (`CHANGELOG.md`, `src/constants.ts`, `package.json`, `tsup.config.ts`)
- Bump version from `3.0.0` to `3.1.0` across `package.json`, `src/constants.ts` (`VERSION`), `tsup.config.ts` (`@version`), and `CHANGELOG.md` so `updater.ts` notifies `3.0.0` users of the combat rework (builder call; can fold into `3.0.0` instead if preferred).
- Rewrite `CHANGELOG.md` and `CHANGELOG` in `src/constants.ts` in plain, short, human-sounding entries (no em-dashes, no bold-label template on every line, no marketing fluff, no internal function names).
- Add a clean `3.1.0` entry for the combat rework and PvP upgrades.
- Keep toast notifications in `src/combat/` short and natural.

## What's Left to the Builder

- Exact sampling angles in `findSpikeAnglesAroundTarget` (e.g., 16 evenly spaced offsets around `origin.angleTo(target)`).
- Exact wording of cleaned-up `CHANGELOG.md` and `src/constants.ts` entries (preserving accurate version numbers, dates, and facts while sounding natural).
- Unit tests in `tests/combat.test.ts` covering every new capability and edge case.
