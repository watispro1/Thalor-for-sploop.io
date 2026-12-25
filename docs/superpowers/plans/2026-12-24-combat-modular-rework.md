# Modular Combat Rework Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the monolithic 1,200-line `src/combat.ts` and inline `AutoReplacer` logic in `src/protocol.ts` with a modular, acyclic `src/combat/` directory coordinated by a thin `CombatEngine` priority pipeline.

**Architecture:** Every combat subsystem (`aim`, `geometry`, `damage`, `hats`, `healing`, `trapEscape`, `defense`, `finishers`, `placer`, `passive`, `macros`) lives in its own focused file under `src/combat/`. A shared per-tick snapshot (`CombatTick`), `ActionLock`, and explicit service callbacks prevent circular imports and tangled mutable state, while `CombatEngine` preserves the exact existing public API, static constants, and PvP timings.

**Tech Stack:** TypeScript 5.8 (`strict: true`, `noUnusedLocals`, `noUnusedParameters`, `moduleResolution: "Bundler"`), `sploop.io-api` (`GameMath`, `Vec2`), Vitest 4, tsup (IIFE userscript bundle to `thalor.user.js`).

**Spec:** [docs/superpowers/specs/2026-12-24-combat-modular-rework-design.md](../../specs/2026-12-24-combat-modular-rework-design.md)

## Global Constraints

- TypeScript strict mode (`strict: true`, `noUnusedLocals: true`, `noUnusedParameters: true`) with `.js` extensions on all relative imports.
- Public barrel at `src/combat/index.ts`, matching `src/settings/index.ts` and `src/ui/index.ts`; delete `src/combat.ts` and update imports in `src/index.ts`, `src/overlay.ts`, and `tests/thalor.test.ts`.
- Strict acyclic layering: Layer 0 (`constants`, `types`, `geometry`, pure `aim` functions) -> Layer 1 (`context`, `damage`, `hats`) -> Layer 2 (feature modules) -> Layer 3 (`engine`, `index`). No Layer 2 module imports another Layer 2 module directly.
- Preserve all existing PvP tuning constants, settings behavior, `state.flags` fields observed by HUD/overlay/protocol/tests, and `CombatEngine` public methods + static constants.
- `CombatEngine` constructor must automatically register its entity-destroyed handler on `SploopProtocolAdapter` (`protocol.setEntityDestroyedHandler(...)`) so existing tests that instantiate `SploopProtocolAdapter` + `CombatEngine` and call `adapter.handleIncomingRaw(...)` pass without modification.
- `npm run check` (`tsc --noEmit && vitest run && tsup`) must pass cleanly.

## Review Focus

- **Death mid-loop / mid-session cleanup:** Player dies while AutoHeal, Bullspam, or a trap session is active -> `reset()` clears all session state, `healLoopActive`, `shameEstimate`, and `activeAutoHatSource`, and pending heal timers exit cleanly when `!state.player.alive` (pinned in Task 3 & Task 6).
- **Map-edge & entity clearance boundaries:** Placement spots outside `[30, 9970]` or within `62px` of another player / `72px` of a building are rejected, while `FIREBALL` entities and the local player never block placement (pinned in Task 1).
- **Hat restore timeout & manual-lock override:** Unowned `savedHat` stops retrying after `4000ms`; trap-escape Demolist overrides `manualHatLockUntil` while Scuba/Immunity/Jungle/Boost respect it (pinned in Task 2).
- **Trap-escape priority over heal lock & placement macros:** While trapped with `autoBreakTrap` enabled, `TrapEscapeModule` still swings during an active `ActionLock`, and held placement macros pause while the `heal` macro stays active (pinned in Task 5 & Task 6).
- **AutoReplacer via `protocol.setEntityDestroyedHandler`:** Removing an ally spike/trap via `MOVE_UPDATE` (`flags & 2`) triggers `PlacerModule.onEntityDestroyed` (Spike->Spike, Trap->Trap, or Spike when Naginata Sync is on and enemy is in an ally trap), skipping when `breakingTrap` is true or distance `> 155px` (pinned in Task 4).

---

### Task 1: Foundation Layer (`constants`, `types`, `geometry`, `context`, `damage`)

**Files:**
- Create: `src/combat/constants.ts`
- Create: `src/combat/types.ts`
- Create: `src/combat/geometry.ts`
- Create: `src/combat/context.ts`
- Create: `src/combat/damage.ts`
- Create: `tests/combat.test.ts`

**Interfaces:**
- Produces in `src/combat/constants.ts`:
  - `RIVER_Y_MIN = 8050`, `RIVER_Y_MAX = 8950`
  - `TRAP_ENTER_DIST = 60`, `TRAP_EXIT_DIST = 95`, `TRAP_SPIKE_DIST = 100`, `TRAP_SWING_MS = 200`, `TRAP_RING_MAX = 3`
  - `PLACE_OFFSET = 85`, `PLACE_BLOCK_DIST = 72`, `PLACE_PLAYER_BLOCK_DIST = 62`, `MAP_MARGIN = 30`, `MAP_SIZE = 10000`
  - `SHAME_GAP_MS = 140`, `TICK_SHAME_MS = 115`
- Produces in `src/combat/types.ts`:
  - `NotifyFn = (type: "info" | "warning" | "error", title: string, desc: string, ms?: number) => void`
  - `HatSource = "none" | "trap" | "scuba" | "immunity" | "jungle" | "boost" | "sync"`
  - `CombatDeps = { state: ThalorState; getSettings: () => ThalorSettings; protocol: SploopProtocolAdapter; notify: NotifyFn }`
  - `DestroyedEntityEvent = { entity: TrackedEntity; x: number; y: number; prevNearestEnemy: TrackedEntity | null }`
  - `CombatTick = { now: number; settings: ThalorSettings; origin: Vec2; enemy: TrackedEntity | null; nearDist: number; nearAngle: number; hp: number; isLegit: boolean }`
- Produces in `src/combat/geometry.ts`:
  - `isInRiver(y: number): boolean`
  - `isPlacementFree(state: ThalorState, origin: Vec2, angle: number): boolean`
  - `findFreePlacementAngle(state: ThalorState, origin: Vec2, base: number, maxSpread?: number): number | null`
  - `findFreePlacementAngles(state: ThalorState, origin: Vec2, base: number, count: number, maxSpread?: number, minSep?: number): number[]`
  - `getBreakSlot(state: ThalorState, settings: ThalorSettings): number`
- Produces in `src/combat/context.ts`:
  - `ActionLock` class: `isLocked(now: number): boolean`, `lock(ms: number): void`, `reset(): void`
  - `buildCombatTick(state: ThalorState, settings: ThalorSettings, now?: number): CombatTick`
- Produces in `src/combat/damage.ts`:
  - `DamageTracker` class: `constructor(state: ThalorState)`, `recordDamageIfNew(now: number): void`, `isUnderHitSpam(now: number): boolean`, `getShameEstimate(): number`, `decayShame(now: number): void`, `noteHeal(now: number): void`, `reset(): void`

- [ ] **Step 1: Write failing unit tests for foundation modules in `tests/combat.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { Vec2 } from "sploop.io-api";
import { ItemType, RawEntityType } from "../src/constants.js";
import { createInitialState } from "../src/protocol.js";
import { cloneSettings, DEFAULT_SETTINGS } from "../src/settings/index.js";
import {
  findFreePlacementAngle,
  findFreePlacementAngles,
  getBreakSlot,
  isInRiver,
  isPlacementFree,
} from "../src/combat/geometry.js";
import { ActionLock, buildCombatTick } from "../src/combat/context.js";
import { DamageTracker } from "../src/combat/damage.js";

describe("combat foundation modules", () => {
  it("detects river band, map-edge bounds, fireball pass-through, and entity clearance", () => {
    expect(isInRiver(8500)).toBe(true);
    expect(isInRiver(8050)).toBe(false);
    expect(isInRiver(8950)).toBe(false);

    const state = createInitialState();
    state.player.id = 1;
    // Map edge rejection (< 30)
    expect(isPlacementFree(state, new Vec2(50, 5000), Math.PI)).toBe(false);
    // Fireball and local player never block placement
    state.entities.set(1, { id: 1, sid: 1, type: RawEntityType.PLAYER, x: 585, y: 5000, vx: 0, vy: 0, dir: 0, weapon: 0, hat: 0, team: 0, health: 100, alive: true });
    state.entities.set(2, { id: 2, sid: 9, type: RawEntityType.FIREBALL, x: 585, y: 5000, vx: 0, vy: 0, dir: 0, weapon: 0, hat: 0, team: 0, health: 100, alive: true });
    expect(isPlacementFree(state, new Vec2(500, 5000), 0)).toBe(true);

    // Other player (< 62px) and building (< 72px) block placement
    state.entities.set(3, { id: 3, sid: 2, type: RawEntityType.PLAYER, x: 585, y: 5000, vx: 0, vy: 0, dir: 0, weapon: 0, hat: 0, team: 0, health: 100, alive: true });
    expect(isPlacementFree(state, new Vec2(500, 5000), 0)).toBe(false);
    expect(findFreePlacementAngle(state, new Vec2(500, 5000), 0, 1.0)).not.toBe(0);

    const multi = findFreePlacementAngles(state, new Vec2(500, 5000), 0, 3, 1.4, 0.45);
    expect(multi.length).toBe(3);
  });

  it("selects break slot respecting autoBreakWeapon and Hammer (15) only in auto mode", () => {
    const state = createInitialState();
    const settings = cloneSettings(DEFAULT_SETTINGS);
    state.itemBar.primary = 17;
    state.itemBar.secondary = 4; // Musket
    expect(getBreakSlot(state, settings)).toBe(ItemType.PRIMARY);
    state.itemBar.secondary = 15; // Hammer
    expect(getBreakSlot(state, settings)).toBe(ItemType.SECONDARY);
    settings.combat.autoBreakWeapon = "primary";
    expect(getBreakSlot(state, settings)).toBe(ItemType.PRIMARY);
  });

  it("tracks ActionLock, CombatTick snapshot, and DamageTracker hit-spam + shame budget", () => {
    const lock = new ActionLock();
    lock.lock(100);
    expect(lock.isLocked(performance.now())).toBe(true);
    lock.reset();
    expect(lock.isLocked(performance.now())).toBe(false);

    const state = createInitialState();
    state.player.x = 100;
    state.player.y = 200;
    state.player.health = 80;
    const tick = buildCombatTick(state, cloneSettings(DEFAULT_SETTINGS), 1000);
    expect(tick.nearDist).toBe(Infinity);
    expect(tick.hp).toBe(80);

    const dmg = new DamageTracker(state);
    state.flags.lastDamageAt = 1000;
    expect(dmg.isUnderHitSpam(1100)).toBe(false);
    state.flags.lastDamageAt = 1200;
    expect(dmg.isUnderHitSpam(1300)).toBe(true);
    dmg.noteHeal(1250); // inside 140ms SHAME_GAP_MS
    expect(dmg.getShameEstimate()).toBe(1);
    dmg.noteHeal(1500); // clean heal reduces shame
    expect(dmg.getShameEstimate()).toBe(0);
    dmg.reset();
    expect(dmg.isUnderHitSpam(1500)).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/combat.test.ts`
Expected: FAIL (cannot resolve `../src/combat/geometry.js`, `context.js`, `damage.js`).

- [ ] **Step 3: Implement `constants.ts`, `types.ts`, `geometry.ts`, `context.ts`, and `damage.ts`**

- `src/combat/constants.ts`: export all combat tuning constants matching `src/combat.ts` (`RIVER_Y_MIN = 8050`, `RIVER_Y_MAX = 8950`, `TRAP_ENTER_DIST = 60`, `TRAP_EXIT_DIST = 95`, `TRAP_SPIKE_DIST = 100`, `TRAP_SWING_MS = 200`, `TRAP_RING_MAX = 3`, `PLACE_OFFSET = 85`, `PLACE_BLOCK_DIST = 72`, `PLACE_PLAYER_BLOCK_DIST = 62`, `MAP_MARGIN = 30`, `MAP_SIZE = 10000`, `SHAME_GAP_MS = 140`, `TICK_SHAME_MS = 115`, `HIT_SPAM_WINDOW_MS = 900`, `SHAME_DECAY_MS = 3000`).
- `src/combat/types.ts`: define `NotifyFn`, `HatSource`, `CombatDeps`, `DestroyedEntityEvent`, `CombatTick`.
- `src/combat/geometry.ts`: implement `isInRiver`, `isPlacementFree`, `findFreePlacementAngle`, `findFreePlacementAngles`, and `getBreakSlot` using exact step offsets and clearances from `src/combat.ts`.
- `src/combat/context.ts`: implement `ActionLock` (`isLocked`, `lock`, `reset`) and `buildCombatTick`.
- `src/combat/damage.ts`: implement `DamageTracker` with rolling 900ms `recentDamageTimes`, `shameEstimate`, `decayShame`, `noteHeal`, and `reset`.

- [ ] **Step 4: Run test and typecheck to verify they pass**

Run: `npx vitest run tests/combat.test.ts && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add docs/superpowers/specs/2026-12-24-combat-modular-rework-design.md docs/superpowers/plans/2026-12-24-combat-modular-rework.md src/combat/constants.ts src/combat/types.ts src/combat/geometry.ts src/combat/context.ts src/combat/damage.ts tests/combat.test.ts
git commit -m "feat(combat): add foundation modules (constants, types, geometry, context, damage)"
```

---

### Task 2: Aim & Hat Priority Arbiter (`aim.ts`, `hats.ts`)

**Files:**
- Create: `src/combat/aim.ts`
- Create: `src/combat/hats.ts`
- Test: `tests/combat.test.ts`

**Interfaces:**
- Consumes: `CombatDeps`, `CombatTick`, `HatSource` from `./types.js`; `isInRiver` from `./geometry.js`; `DamageTracker` from `./damage.js`.
- Produces in `src/combat/aim.ts`:
  - `predictTargetPosition(player: { x: number; y: number }, target: TrackedEntity, projectileSpeed?: number): Vec2`
  - `computeAimAngle(state: ThalorState, settings: ThalorSettings, target: TrackedEntity | null, projectileSpeed?: number): number`
  - `AimbotModule` class: `constructor(deps: Pick<CombatDeps, "state" | "protocol">)`, `tick(tick: CombatTick, trapped: boolean): void`, `reset(): void`
- Produces in `src/combat/hats.ts`:
  - `HatArbiter` class:
    - `constructor(deps: Pick<CombatDeps, "state" | "protocol">, damage: DamageTracker)`
    - `notifyManualEquip(lockMs?: number): void`
    - `isManualLocked(now: number): boolean`
    - `getActiveSource(): HatSource`
    - `markTempSource(source: HatSource): void`
    - `evaluate(tick: CombatTick, trapNeedsDemolist: boolean): void`
    - `reset(): void`

- [ ] **Step 1: Add failing unit tests for `aim.ts` and `hats.ts` in `tests/combat.test.ts`**

Test assertions to add:
- `predictTargetPosition` clamps lead to `maxLead = 180`; `computeAimAngle` respects `settings.combat.predictiveAim`.
- `AimbotModule.tick` sends `ClientPacket.ANGLE` when wire angle differs by `> 0.035 rad` or after `> 400ms`, skips when `trapped` or `fastBreaking` or `nearDist > 800`.
- `HatArbiter.evaluate`:
  - Priority order: `DEMOLIST` (trap) > `SCUBA` (river) > `IMMUNITY` (close Berserker/Spike/HP<=70/hit-spam) > `JUNGLE` (HP<=60 & dist>165) > `BOOST` (290<dist<650 & HP>=80).
  - `notifyManualEquip(1600)` blocks Scuba/Immunity/Jungle/Boost, but `trapNeedsDemolist = true` overrides the manual lock.
  - When the condition ends and server never confirms `savedHat`, `HatArbiter` gives up retrying after `4000ms` and resets `getActiveSource()` to `"none"`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/combat.test.ts`
Expected: FAIL (cannot resolve `../src/combat/aim.js` / `../src/combat/hats.js`).

- [ ] **Step 3: Implement `src/combat/aim.ts` and `src/combat/hats.ts`**

- `src/combat/aim.ts`: port `predictTargetPosition`, `computeAimAngle`, and `AimbotModule` (comparing against `protocol.getLastSentAngle()` with `0.035 rad` threshold and `400ms` heartbeat).
- `src/combat/hats.ts`: port unified `HatArbiter` with `manualHatLockUntil`, `activeAutoHatSource`, `autoHatRestoreSince`, and `4000ms` restore give-up.

- [ ] **Step 4: Run test and typecheck to verify they pass**

Run: `npx vitest run tests/combat.test.ts && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/combat/aim.ts src/combat/hats.ts tests/combat.test.ts
git commit -m "feat(combat): add aim and hat priority arbiter modules"
```

---

### Task 3: Survival & Trap Escape (`healing.ts`, `trapEscape.ts`)

**Files:**
- Create: `src/combat/healing.ts`
- Create: `src/combat/trapEscape.ts`
- Test: `tests/combat.test.ts`

**Interfaces:**
- Consumes: `CombatDeps`, `CombatTick` from `./types.js`; `ActionLock` from `./context.js`; `DamageTracker` from `./damage.js`; `HatArbiter` from `./hats.js`; `findFreePlacementAngle`, `getBreakSlot`, `isPlacementFree` from `./geometry.js`; constants from `./constants.js`.
- Produces in `src/combat/healing.ts`:
  - `getLoveyHealDelay(hp: number): number`
  - `HealingModule` class:
    - `constructor(deps: CombatDeps, services: { actionLock: ActionLock; damage: DamageTracker; hats: HatArbiter; isTrapped: () => boolean; onHealPlaced: () => void })`
    - `tick(tick: CombatTick): boolean` (returns `true` if `antiSyncFired`)
    - `reset(): void`
- Produces in `src/combat/trapEscape.ts`:
  - `TrapEscapeModule` class:
    - `constructor(deps: CombatDeps, services: { actionLock: ActionLock })`
    - `isTrapped(): boolean`
    - `clearHoldingAttack(): void`
    - `updateDetection(tick: CombatTick): { enemyTrap: TrackedEntity | null; lethalSpike: TrackedEntity | null; canAutoBreak: boolean }` (handles sticky trap detection, sticky 700ms lethal spike detection, and calling `endSession()` including Trap-After-Break when trap clears)
    - `tick(tick: CombatTick, enemyTrap: TrackedEntity, lethalSpike: TrackedEntity | null, canAutoBreak: boolean): void`
    - `reset(): void`

- [ ] **Step 1: Add failing unit tests for `healing.ts` and `trapEscape.ts` in `tests/combat.test.ts`**

Test assertions to add:
- `getLoveyHealDelay`: `hp=20` -> `20ms`, `hp=50` -> `77ms`, `hp=80` -> `110ms`.
- `HealingModule.tick`: does not eat at 0ms when `antiClownHeal` is on; eats after delay; calls `onHealPlaced` callback; on `reset()` + `state.player.alive = false`, pending timers abort without placing food.
- `HealingModule.tick` Anti-Sync: triggers at `hp <= 65 && nearDist <= 185`, returns `true`, equips Crystal Gear unless finisher window (`naginataSync && enemy.health <= 65 && hp >= 55`) or manual lock / Scuba / Immunity.
- `TrapEscapeModule`: enters trap at `< 60px`, stays sticky up to `95px` hysteresis, breaks lethal spike first when `autoBreakSpike` is on, places up to `TRAP_RING_MAX` (3) flanking traps/spikes when `antiTrapRing` is on, and drops Trap-After-Break when exiting a trap with an enemy `<= 220px`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/combat.test.ts`
Expected: FAIL (cannot resolve `../src/combat/healing.js` / `../src/combat/trapEscape.js`).

- [ ] **Step 3: Implement `src/combat/healing.ts` and `src/combat/trapEscape.ts`**

- `src/combat/healing.ts`: port `getLoveyHealDelay`, `msUntilSafeEat`, `performSafeHeal`, `startHealLoop`, 2-tier Anti-Sync, big-hit burst heal, AutoHeal-off warning, and `reset()`.
- `src/combat/trapEscape.ts`: port `detectTrap`, `detectLethalSpike`, `endSession` (with Trap-After-Break), Anti-Trap defense ring (with Lovey v0.4 flanking fallback), LMB/fastBreak weapon pull, held break swing, and `reset()`.

- [ ] **Step 4: Run test and typecheck to verify they pass**

Run: `npx vitest run tests/combat.test.ts && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/combat/healing.ts src/combat/trapEscape.ts tests/combat.test.ts
git commit -m "feat(combat): add healing and trap escape modules"
```

---

### Task 4: Defense, Finishers, Placer & AutoReplacer (`defense.ts`, `finishers.ts`, `placer.ts`, `protocol.ts`)

**Files:**
- Create: `src/combat/defense.ts`
- Create: `src/combat/finishers.ts`
- Create: `src/combat/placer.ts`
- Modify: `src/protocol.ts:340-375` and `src/protocol.ts:1092-1133`
- Test: `tests/combat.test.ts`

**Interfaces:**
- Consumes: `CombatDeps`, `CombatTick`, `DestroyedEntityEvent` from `./types.js`; `ActionLock` from `./context.js`; `HatArbiter` from `./hats.js`; `computeAimAngle`, `predictTargetPosition` from `./aim.js`; `findFreePlacementAngle`, `findFreePlacementAngles`, `isPlacementFree` from `./geometry.js`.
- Produces in `src/combat/defense.ts`:
  - `DefenseModule` class: `constructor(deps: Pick<CombatDeps, "state" | "protocol">, actionLock: ActionLock)`, `tick(tick: CombatTick): boolean`
- Produces in `src/combat/finishers.ts`:
  - `FinishersModule` class: `constructor(deps: Pick<CombatDeps, "state" | "protocol">, services: { actionLock: ActionLock; hats: HatArbiter; isBullspamming: () => boolean })`, `tick(tick: CombatTick): boolean`
- Produces in `src/combat/placer.ts`:
  - `PlacerModule` class: `constructor(deps: Pick<CombatDeps, "state" | "getSettings" | "protocol">, services: { actionLock: ActionLock; hats: HatArbiter; isTrapped: () => boolean; isBullspamming: () => boolean })`, `tick(tick: CombatTick): boolean`, `onEntityDestroyed(ev: DestroyedEntityEvent): void`
- Produces in `src/protocol.ts`:
  - `SploopProtocolAdapter.setEntityDestroyedHandler(handler: ((ev: { entity: TrackedEntity; x: number; y: number; prevNearestEnemy: TrackedEntity | null }) => void) | null): void`

- [ ] **Step 1: Add failing unit tests for `defense.ts`, `finishers.ts`, `placer.ts`, and `protocol.setEntityDestroyedHandler` in `tests/combat.test.ts`**

Test assertions to add:
- `DefenseModule.tick`: places `PLATFORM` toward fireball `< 170px`; places `TRAP` in path of rushing enemy (`closingSpeed >= 12` or `BOOST` hat `<= 240px`); returns `true` when it acts.
- `FinishersModule.tick`: Naginata Sync swaps to `BERSERKER` (unless bullspamming), hits, and resumes held attack; Musket Sync fires at `<= 49 HP` (or `<= 70 HP` with `doubleMusketSync`), restores weapon, and resumes held attack.
- `PlacerModule.tick`: Dsync+ 3-spike trap kill (with Berserker swap unless bullspamming), Dsync+ lead trap intercept, Lovey Flank `±1.5` spike / `±0.45` trap, Auto Turret at `hp >= 70 && nearDist <= 300`.
- `PlacerModule.onEntityDestroyed` wired through `adapter.setEntityDestroyedHandler`: replaces ally Spike->Spike, Trap->Trap, and Trap->Spike when `naginataSync` is on and enemy is in an ally trap; skips when `state.flags.breakingTrap` is true or distance `> 155px`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/combat.test.ts`
Expected: FAIL (cannot resolve new modules / `setEntityDestroyedHandler` not defined).

- [ ] **Step 3: Implement `defense.ts`, `finishers.ts`, `placer.ts`, and update `src/protocol.ts`**

- `src/combat/defense.ts`: port Anti-Fireball and Anti-Boost logic.
- `src/combat/finishers.ts`: port Naginata Sync and Musket / Double Musket Sync logic.
- `src/combat/placer.ts`: port Auto Placer (Lovey Flank, Dsync+ Trap Kill, Dsync+ Trap Intercept), Auto Turret, and `onEntityDestroyed` (moved from `src/protocol.ts`).
- `src/protocol.ts`: add `entityDestroyedHandler` field + `setEntityDestroyedHandler(...)` method; replace the inline `autoReplacer` block in `processEntityUpdate` (lines ~1101-1131) with a call to `this.entityDestroyedHandler?.({ entity: oldEntity, x, y, prevNearestEnemy: prevNearest })` when `oldEntity` exists. (Also remove now-unused `isEnemyInAllyTrap` import/usage inside `processEntityUpdate` if no longer referenced there, keeping `isEnemyInAllyTrap` exported from `protocol.ts` for other modules/tests.)

- [ ] **Step 4: Run `tests/combat.test.ts` and typecheck to verify they pass**

Run: `npx vitest run tests/combat.test.ts && npm run typecheck`
Expected: PASS. (Note: `tests/thalor.test.ts` will temporarily fail on the 2 `autoReplacer` tests until Task 6 wires `CombatEngine` to `setEntityDestroyedHandler`.)

- [ ] **Step 5: Commit**

```bash
git add src/combat/defense.ts src/combat/finishers.ts src/combat/placer.ts src/protocol.ts tests/combat.test.ts
git commit -m "feat(combat): add defense, finishers, placer modules and move autoReplacer out of protocol"
```

---

### Task 5: Passive Tasks & Macros (`passive.ts`, `macros.ts`)

**Files:**
- Create: `src/combat/passive.ts`
- Create: `src/combat/macros.ts`
- Test: `tests/combat.test.ts`

**Interfaces:**
- Consumes: `CombatDeps`, `CombatTick` from `./types.js`; `ActionLock` from `./context.js`; `HatArbiter` from `./hats.js`; `computeAimAngle` from `./aim.js`; `findFreePlacementAngle`, `getBreakSlot`, `isPlacementFree` from `./geometry.js`.
- Produces in `src/combat/passive.ts`:
  - `PassiveModule` class: `constructor(deps: Pick<CombatDeps, "state" | "protocol">, actionLock: ActionLock)`, `tick(tick: CombatTick): void`
- Produces in `src/combat/macros.ts`:
  - `MacroManager` class:
    - `constructor(deps: Pick<CombatDeps, "state" | "getSettings" | "protocol">, services: { actionLock: ActionLock; hats: HatArbiter; isTrapped: () => boolean })`
    - `isUserBusy(): boolean`
    - `isBullspamming(): boolean`
    - `executeSpikeInsta(): void`
    - `executeSpikeCircle(): void`
    - `startBullspam(): void`
    - `stopBullspam(): void`
    - `startMacro(id: string, action: () => void, getIntervalMs: () => number): void`
    - `stopMacro(id: string): void`
    - `stopAllMacros(): void`
    - `getPlacementInterval(): number`

- [ ] **Step 1: Add failing unit tests for `passive.ts` and `macros.ts` in `tests/combat.test.ts`**

Test assertions to add:
- `PassiveModule.tick`: Auto Mill places windmill behind player after moving `> 95px` when safe (`nearDist >= 360 && hp >= 85`); Auto Break My Obj skips own trap when enemy is `< 220px` from it; Auto Chat rotates non-empty messages.
- `MacroManager`:
  - `isUserBusy()` returns `false` while only `"bullspam"` is active, `true` when `"spike"` macro or `state.flags.fastBreaking` is active.
  - While `isTrapped()` returns `true` and `autoBreakTrap` is on, `startMacro("spike", ...)` suppresses placement while `startMacro("heal", ...)` still executes.
  - `executeSpikeInsta` and `executeSpikeCircle` no-op while trapped or in legit mode.
  - `startBullspam` / `stopBullspam` never equips Berserker and restores weapon on stop.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/combat.test.ts`
Expected: FAIL (cannot resolve `../src/combat/passive.js` / `../src/combat/macros.js`).

- [ ] **Step 3: Implement `src/combat/passive.ts` and `src/combat/macros.ts`**

- `src/combat/passive.ts`: port Auto Mill, Auto Break My Obj, and Auto Chat.
- `src/combat/macros.ts`: port `executeSpikeInsta`, `executeSpikeCircle`, `startBullspam`, `stopBullspam`, `startMacro`, `stopMacro`, `stopAllMacros`, `getPlacementInterval`, `isUserBusy`, `isBullspamming`.

- [ ] **Step 4: Run test and typecheck to verify they pass**

Run: `npx vitest run tests/combat.test.ts && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/combat/passive.ts src/combat/macros.ts tests/combat.test.ts
git commit -m "feat(combat): add passive and macro manager modules"
```

---

### Task 6: Orchestrator, Public Barrel & Full Cutover (`engine.ts`, `index.ts`, delete `src/combat.ts`)

**Files:**
- Create: `src/combat/engine.ts`
- Create: `src/combat/index.ts`
- Delete: `src/combat.ts`
- Modify: `src/index.ts:2`
- Modify: `src/overlay.ts:3`
- Modify: `tests/thalor.test.ts:4`
- Test: `tests/combat.test.ts` + full test suite

**Interfaces:**
- Consumes: All modules from Tasks 1–5.
- Produces in `src/combat/engine.ts`:
  - `CombatEngine` class with full backward-compatible API, static constants (`TRAP_ENTER_DIST`, `TRAP_EXIT_DIST`, `TRAP_SPIKE_DIST`, `TRAP_SWING_MS`, `TRAP_RING_MAX`, `PLACE_OFFSET`, `PLACE_BLOCK_DIST`, `SHAME_GAP_MS`, `TICK_SHAME_MS`), constructor registering `protocol.setEntityDestroyedHandler((ev) => this.placer.onEntityDestroyed(ev))`, and strict priority `tick()` pipeline.
- Produces in `src/combat/index.ts`:
  - Re-exports `CombatEngine`, `predictTargetPosition`, `computeAimAngle`, `isInRiver`, plus all module classes and types.

- [ ] **Step 1: Add integration tests for `CombatEngine` pipeline in `tests/combat.test.ts`**

Test assertions to add:
- Trap escape still swings during an active heal `ActionLock`, while offensive placement/finishers are suppressed while trapped.
- Death (`state.player.alive = false`) cleanly resets trap session, heal loop, shame estimate, and auto-hat source.
- Static constants and delegated helper methods (`isPlacementFree`, `findFreePlacementAngle`, `findFreePlacementAngles`, `getLoveyHealDelay`) match expected values.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/combat.test.ts`
Expected: FAIL (cannot resolve `../src/combat/index.js`).

- [ ] **Step 3: Implement `src/combat/engine.ts` and `src/combat/index.ts`, delete `src/combat.ts`, and update imports**

- Create `src/combat/engine.ts` orchestrating all modules in the exact priority order from the spec and wiring `protocol.setEntityDestroyedHandler` in the constructor.
- Create `src/combat/index.ts` barrel exporting `CombatEngine`, `predictTargetPosition`, `computeAimAngle`, `isInRiver`, and module classes/types.
- Delete `src/combat.ts`.
- Update imports in `src/index.ts`, `src/overlay.ts`, and `tests/thalor.test.ts` from `./combat.js` / `../src/combat.js` to `./combat/index.js` / `../src/combat/index.js`.

- [ ] **Step 4: Run full verification suite (`npm run check`)**

Run: `npm run check`
Expected: `tsc --noEmit` exits 0, all Vitest suites (`tests/combat.test.ts`, `tests/thalor.test.ts`, `tests/settings.test.ts`, `tests/ui.test.ts`) PASS, and `tsup` builds `thalor.user.js` cleanly.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "refactor(combat): replace monolithic combat.ts with modular src/combat/ pipeline"
```
