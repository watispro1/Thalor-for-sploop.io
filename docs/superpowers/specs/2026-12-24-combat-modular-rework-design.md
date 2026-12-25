# Modular Combat Rework Design

## Intent & Why

All of Thalor's combat logic currently lives in a single ~1,200-line monolithic [`CombatEngine`](file:///home/antigravity/watispro1/Thalor-for-sploop.io/src/combat.ts) class, with `AutoReplacer` also embedded directly inside [`SploopProtocolAdapter.processEntityUpdate`](file:///home/antigravity/watispro1/Thalor-for-sploop.io/src/protocol.ts). Every combat subsystem—healing, anti-sync, trap escape, hat arbitration, aimbot, finishers, offensive placement, defensive counters, passive tasks, and macros—shares mutable fields, scattered `setTimeout`/`setInterval` timers, and boolean cooldown flags in `state.flags`.

The user wants to heavily rework how combat is structured by separating basically everything into its own focused file, matching the clean modular organization already established in `src/settings/` and `src/ui/`.

## Goals, Non-Goals, and Anti-Goals

### Goals
- Replace the monolithic `src/combat.ts` with a modular `src/combat/` directory where every distinct combat responsibility lives in its own focused, readable, independently testable file.
- Move `AutoReplacer` out of `src/protocol.ts` into `src/combat/` so `protocol.ts` is strictly wire protocol + entity tracking, with zero combat decision logic.
- Introduce a clean per-tick context (`CombatTick`) and shared coordination primitives (`ActionLock` and module-owned cooldowns) so modules interact through explicit interfaces instead of tangled fields on a god class.
- Keep `CombatEngine` as a thin orchestrator that wires the modules together and runs the strict priority pipeline on every tick.
- Preserve all existing combat behavior, settings, presets, keybinds, HUD/overlay integration, and `window.Thalor.combat` API compatibility.
- Add focused unit tests for the separated combat modules while keeping every existing test in `tests/thalor.test.ts` green.

### Non-Goals
- Changing user-facing settings schema, presets, keybinds, or menu UI.
- Re-tuning PvP timings, damage thresholds, or distances (e.g., shame gap, trap radii, heal delays, hat cooldowns).
- Replacing `setTimeout`/`setInterval` loops (AutoHeal loop, Bullspam interval, held macros, staggered multi-spike placement) with a brand-new central frame scheduler.

### Anti-Goals
- Breaking existing PvP timings or introducing regressions in trap escape, anti-clown healing, bullspam, or hat cooldown conservation.
- Creating circular imports between `src/combat/` modules.
- Leaving `AutoReplacer` behind in `src/protocol.ts` or leaving dead/duplicate code in `src/combat.ts`.
- Breaking any existing test in `tests/` or breaking the single-file IIFE userscript build (`thalor.user.js`).

## Constraints

- **TypeScript & Build:** `tsconfig.json` uses `strict: true`, `noUnusedLocals: true`, `noUnusedParameters: true`, `moduleResolution: "Bundler"`. All relative imports use `.js` extensions. `tsup` bundles `src/index.ts` into `thalor.user.js`.
- **Conventions:** Match `src/settings/index.ts` and `src/ui/index.ts`—the public entry point is `src/combat/index.ts`, and callers (`src/index.ts`, `src/overlay.ts`, `tests/thalor.test.ts`) import from `./combat/index.js` (or `../src/combat/index.js`).
- **Existing `ThalorState.flags` observers:** Other files (`src/overlay.ts`, `src/protocol.ts`, `src/index.ts`, `src/ui/`, `tests/thalor.test.ts`) read and write specific `state.flags` properties:
  - `breakingTrap`, `trapId` (overlay trap indicator, `protocol.restoreWeapon`, tests)
  - `fastBreaking` (index keybind, combat checks)
  - `lastDamageAt` (protocol damage detection, damage/shame tracker)
  - `healthWarned`, `lastMoveX`, `lastMoveY`, `autoChatIndex` (passive/survival state)
  - Cooldown flags (`antiSyncCooldown`, `antiTrapRingCooldown`, `hitSyncCooldown`, `shotSyncCooldown`, `autoPlacerCooldown`, `autoTurretCooldown`, `antiFireballCooldown`, `antiBoostCooldown`, `autoMillCooldown`, `autoChatCooldown`) are read/reset in `ThalorState` and may be inspected by debug/tests—either keep them mirrored or replace internal gating cleanly while preserving any flags tests touch.
- **Test wiring for `AutoReplacer`:** Existing tests in `tests/thalor.test.ts` construct `new SploopProtocolAdapter({ ..., onCombatTick: () => {} })` and `new CombatEngine({ state, getSettings, protocol: adapter, notify })`, then invoke `adapter.handleIncomingRaw(pkt)` directly to test `AutoReplacer`. Therefore, `CombatEngine`'s constructor must register its entity-destroyed handler on `protocol` automatically (matching `protocol.setMultiboxHooks` / `protocol.setOutgoingChatCommandHandler`).

## Approaches Considered

1. **Approach 1 — Modular `src/combat/` with a Priority Pipeline & Shared Context (Selected)**
   - Split every combat responsibility into its own file under `src/combat/` with a thin `CombatEngine` orchestrator, shared `CombatContext`/`CombatTick` snapshot, and `AutoReplacer` moved out of `src/protocol.ts` via an entity-destroyed callback.
   - *Trade-offs:* Clean, small, independently testable modules (~60–180 lines each), clear dependency graph, zero behavior regressions, and easy to extend in the future.
   - *Why chosen:* User selected Option 1. Delivers full file-per-feature separation and clean coordination without risking live PvP timing regressions.

2. **Approach 2 — Pure File Extraction**
   - Extract helper functions out of `src/combat.ts` without changing internal coordination or moving `AutoReplacer` out of `protocol.ts`.
   - *Trade-offs:* Lowest effort, but leaves tangled state/flags and combat logic leaked across files. Rejected because it doesn't truly rework how combat is organized.

3. **Approach 3 — Modular Split + Central Action Scheduler**
   - Full file split plus replacing all `setTimeout`/`setInterval` loops with a single central action/swing/hat scheduler and reworking combos.
   - *Trade-offs:* Eliminates racing timers, but changes live PvP timing enough to require heavy test rewrites and in-game re-tuning. Rejected to keep scope focused on clean modular separation without timing regressions.

## Architecture & Module Breakdown

Replace `src/combat.ts` with `src/combat/` containing the following files:

```
src/combat/
├── index.ts          # Public barrel: CombatEngine, predictTargetPosition, computeAimAngle, isInRiver, types
├── types.ts          # CombatDeps, CombatTick, CombatModule, NotifyFn, HatSource, DestroyedEntityEvent
├── constants.ts      # Combat tuning constants (TRAP_*, PLACE_*, SHAME_GAP_MS, TICK_SHAME_MS, RIVER_Y_*)
├── geometry.ts       # isInRiver(), isPlacementFree(), findFreePlacementAngle(), findFreePlacementAngles()
├── aim.ts            # predictTargetPosition(), computeAimAngle(), AimbotModule
├── damage.ts         # DamageTracker (rolling 900ms hit-spam window, shame estimate & decay)
├── context.ts        # ActionLock (actionBusyUntil), CooldownTracker, buildCombatTick()
├── hats.ts           # HatArbiter (Demolist > Scuba > Immunity > Jungle > Boost > Restore, manual lock, sync source)
├── healing.ts        # HealingModule (AutoHeal loop, getLoveyHealDelay, Anti-Clown guard, 2-tier Anti-Sync, big-hit heal)
├── trapEscape.ts     # TrapEscapeModule (sticky trap/spike detection, Anti-Trap ring, break swings, Trap-After-Break)
├── defense.ts        # DefenseModule (Anti-Fireball platform, Anti-Boost trap)
├── finishers.ts      # FinishersModule (Naginata Sync, Musket / Double Musket Sync)
├── placer.ts         # PlacerModule (Auto Placer Dsync+ & Lovey Flank, Auto Turret, Auto Replacer on entity destroy)
├── passive.ts        # PassiveModule (Auto Mill, Auto Break My Obj, Auto Chat)
├── macros.ts         # MacroManager (Spike Insta, Spike Circle, Bullspam, held placement/heal macros, isUserBusy)
└── engine.ts         # CombatEngine orchestrator (wires modules, runs strict priority pipeline, exposes public API)
```

### Dependency Direction (Acyclic)
- **Layer 0 (Pure/Stateless):** `constants.ts`, `types.ts`, `geometry.ts`, pure functions in `aim.ts`
- **Layer 1 (Shared State Helpers):** `context.ts`, `damage.ts`, `hats.ts`
- **Layer 2 (Feature Modules):** `healing.ts`, `trapEscape.ts`, `defense.ts`, `finishers.ts`, `placer.ts`, `passive.ts`, `macros.ts`, `AimbotModule` in `aim.ts`
- **Layer 3 (Orchestrator & Public Entry):** `engine.ts`, `index.ts`

No Layer 2 module imports another Layer 2 module directly; cross-module queries (such as `isTrapped()`, `isBullspamming()`, `isUserBusy()`, `hatArbiter.markTempSource("sync")`, `actionLock.lock(ms)`) flow through explicit interfaces passed in via `CombatServices` / `CombatTick`.

### Strict Tick Priority Pipeline (`engine.ts`)
Each `CombatEngine.tick()` executes in the exact priority order proven in v2.x–v3.0:
1. **Alive check:** If `!state.player.alive`, call `reset()` on all modules (`trapEscape`, `healing`, `damage`, `hats`, `aimbot`, `actionLock`) and return.
2. **Build `CombatTick` snapshot:** Compute `now`, `settings`, `origin`, `enemy`, `nearDist`, `nearAngle`, `hp`, `isLegit`, plus trap detection (`enemyTrap`, `lethalSpike`, `canAutoBreak`). If `trapEscape` had a session and `!enemyTrap`, end the trap session (including Trap-After-Break).
3. **Hat Priority Arbiter (`hats.evaluate`):** Always runs once per tick (Demolist > Scuba > Immunity > Jungle > Boost > Restore), respecting `fastBreaking` and manual hat locks.
4. **Priority 1 — Survival (`healing.tick`):** Runs 2-tier Anti-Sync, big-hit burst heal, AutoHeal loop trigger, and AutoHeal-off warning. Returns whether Anti-Sync fired.
5. **Priority 2 — Trap Escape (`trapEscape.tick`):** If `enemyTrap` is present, runs trap escape (even during heal locks) and returns immediately so no placers/turrets/finishers run while trapped.
6. **Early exits:** If `antiSyncFired || isLegit || actionLock.isLocked(now)`, return.
7. **Priority 3 — Defensive Counters (`defense.tick`):** Anti-Fireball, then Anti-Boost. If either acts, return.
8. **Aimbot (`aimbot.tick`):** Runs BEFORE the `isUserBusy()` gate so it keeps tracking while swinging or bullspamming (pauses while trapped or fast-breaking). Does not block the rest of the tick.
9. **Manual-busy gate:** If `macros.isUserBusy()`, return.
10. **Priority 4 — Finishers (`finishers.tick`):** Naginata Sync, then Musket / Double Musket Sync. At most one per tick; if one acts, return.
11. **Priority 5 — Offensive Placement (`placer.tick`):** Auto Placer (Dsync+ or Lovey Flank), then Auto Turret. At most one per tick; if one acts, return.
12. **Priority 6 — Passive / Out-of-Combat (`passive.tick`):** Auto Mill, Auto Break My Obj (only when safe: `nearDist >= 360 && hp >= 85`), and Auto Chat.

### Protocol Integration (`AutoReplacer`)
- Add `setEntityDestroyedHandler(handler: (ev: DestroyedEntityEvent) => void): void` to `SploopProtocolAdapter` in `src/protocol.ts`.
- When `flags & 2` removes an entity in `processEntityUpdate`, `protocol.ts` still cleans up `state.entities`, `api.world`, and `state.flags.trapId`/`breakingTrap`, then invokes the registered handler with `{ entity: oldEntity, x, y, prevNearestEnemy: prevNearest }`.
- `CombatEngine` registers `placer.onEntityDestroyed(...)` in its constructor. All `AutoReplacer` logic (checking `settings.combat.autoReplacer`, `!legitMode`, `!breakingTrap`, ally building match, Naginata-trapped SPIKE override, `<= 155px` range) lives inside `src/combat/placer.ts`.

### Public API Compatibility (`CombatEngine` & `src/combat/index.ts`)
`CombatEngine` retains all public methods and static constants so `src/index.ts`, `window.Thalor.combat`, and existing tests continue working without changes:
- Static constants: `TRAP_ENTER_DIST`, `TRAP_EXIT_DIST`, `TRAP_SPIKE_DIST`, `TRAP_SWING_MS`, `TRAP_RING_MAX`, `PLACE_OFFSET`, `PLACE_BLOCK_DIST`, `SHAME_GAP_MS`, `TICK_SHAME_MS`
- Methods: `tick()`, `notifyManualHatEquip(lockMs?)`, `isTrapped()`, `isBullspamming()`, `executeSpikeInsta()`, `executeSpikeCircle()`, `startBullspam()`, `stopBullspam()`, `startMacro(id, action, getIntervalMs)`, `stopMacro(id)`, `stopAllMacros()`, `getPlacementInterval()`, `isPlacementFree(origin, angle)`, `findFreePlacementAngle(origin, base, maxSpread?)`, `findFreePlacementAngles(origin, base, count, maxSpread?, minSep?)`, `getLoveyHealDelay(hp)`
- Named exports from `src/combat/index.ts`: `CombatEngine`, `predictTargetPosition`, `computeAimAngle`, `isInRiver`, plus module classes/types for direct unit testing.

## What's Left to the Builder

- Exact internal helper decomposition within each module file (as long as each file stays focused and under ~200 lines).
- Whether `state.flags.*Cooldown` booleans are kept updated in sync with cooldown timers or delegated to a small `Cooldowns` helper that mirrors them for debug/HUD visibility.
- Structure and cases of the new per-module unit test file (`tests/combat.test.ts`), alongside verifying all existing tests in `tests/thalor.test.ts`, `tests/settings.test.ts`, and `tests/ui.test.ts`.
- Updating `CHANGELOG.md` / version bump only if appropriate (not required unless requested).
