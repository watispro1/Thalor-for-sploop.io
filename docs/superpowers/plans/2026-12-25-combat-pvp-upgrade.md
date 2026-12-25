# Combat PvP Upgrade & Copy Cleanup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (native inline execution chosen by user) to implement this plan task-by-task.

**Goal:** Upgrade `src/combat/` with weapon reload and enemy swing tracking, real Primary+Musket insta combos, pre-hit Immunity swaps, enemy-hugging trap kills, ping-aware healing, weapon-paced trap escape, full death cleanup, and plain human-written changelog/copy bumped to `3.1.0`.

**Architecture:** Add `src/combat/weapons.ts` (Layer 1) wired to `ServerPacket.ATTACK_ANIMATION` (opcode `29`) via `protocol.setAttackAnimationHandler(...)`. Upgrade `finishers.ts`, `hats.ts`, `geometry.ts`, `placer.ts`, `healing.ts`, `trapEscape.ts`, and `engine.ts` while preserving acyclic layering and all existing public APIs and tests.

**Tech Stack:** TypeScript 5.8 (`strict: true`, `noUnusedLocals`, `noUnusedParameters`), `sploop.io-api`, Vitest 4, tsup.

**Spec:** [docs/superpowers/specs/2026-12-25-combat-pvp-upgrade-design.md](../../specs/2026-12-25-combat-pvp-upgrade-design.md)

## Global Constraints

- Acyclic layering in `src/combat/`: `weapons.ts` is Layer 1; no Layer 2 module imports another Layer 2 module.
- `WeaponTracker` treats weapons as ready initially (`lastSwingAt = -Infinity`) so existing tests pass without prior swing packets.
- `applyPingAdjustment` never drops below `TICK_SHAME_MS` (`115ms`) when `antiClownHeal` is on, and never alters `high_ping` (`195ms`) or `msUntilSafeEat` shame floors.
- Bump version to `3.1.0` in `package.json`, `src/constants.ts`, `tsup.config.ts`, and `CHANGELOG.md`.
- `npm run check` (`tsc --noEmit && vitest run && tsup`) must pass cleanly.

## Review Focus

- **Binary & JSON `ATTACK_ANIMATION` decoding:** Handles `[29, idLo, idHi]`, `[29, sid]`, and JSON `[29, id]` without crashing on short packets, and maps local player swings to local weapon cooldowns (Task 1).
- **Double Musket melee insta vs ranged shot:** Fires Primary + Berserker + Secondary combo when `<= 165px` and both slots ready; falls back to ranged Musket shot at `165..950px`; skips Berserker when bullspamming (Task 2).
- **Pre-hit Immunity without fighting manual locks:** Equips `IMMUNITY` when a close (`<= 240px`) enemy starts a heavy/Berserker swing, while still respecting `manualHatLockUntil` and `fastBreaking` (Task 2).
- **Enemy-hugging spikes & duplicate trap guard:** `findSpikeAnglesAroundTarget` ranks free spots closest to the trapped enemy hitbox, and `hasAllyTrapNear` prevents double-trapping an already covered spot (Task 3).
- **Ping adjustment floor & death cleanup:** Ping compensation respects `TICK_SHAME_MS` when `antiClownHeal` is on; death clears `breakingTrap`, `trapId`, and stops active macros immediately (Task 4).

---

### Task 1: Weapon Stats, `WeaponTracker` & `ATTACK_ANIMATION` Hook

**Files:**
- Create: `src/combat/weapons.ts`
- Modify: `src/protocol.ts`
- Test: `tests/combat.test.ts`

- [ ] **Step 1: Write failing tests** for `getWeaponReloadMs`, `isHeavyWeapon`, `WeaponTracker` (local reload readiness + enemy swing window), and `protocol.setAttackAnimationHandler` (binary + JSON opcode 29).
- [ ] **Step 2: Run `npx vitest run tests/combat.test.ts`** -> FAIL.
- [ ] **Step 3: Implement `src/combat/weapons.ts` and add `setAttackAnimationHandler` + `case ServerPacket.ATTACK_ANIMATION` in `src/protocol.ts`.**
- [ ] **Step 4: Run `npx vitest run tests/combat.test.ts && npm run typecheck`** -> PASS.
- [ ] **Step 5: Commit.**

### Task 2: Real Insta Combos (`finishers.ts`) & Pre-Hit Swing Immunity (`hats.ts`)

**Files:**
- Modify: `src/combat/finishers.ts`
- Modify: `src/combat/hats.ts`
- Test: `tests/combat.test.ts`

- [ ] **Step 1: Write failing tests** for Primary + Berserker + Musket melee insta combo, reload gating on Naginata/Musket sync, and pre-hit `IMMUNITY` swap on heavy enemy swing.
- [ ] **Step 2: Run `npx vitest run tests/combat.test.ts`** -> FAIL.
- [ ] **Step 3: Update `src/combat/finishers.ts` and `src/combat/hats.ts`** to accept `WeaponTracker` and implement the combo, reload gating, and swing-threat Immunity check.
- [ ] **Step 4: Run `npx vitest run tests/combat.test.ts && npm run typecheck`** -> PASS.
- [ ] **Step 5: Commit.**

### Task 3: Enemy-Hugging Trap Kills & Duplicate-Trap Guard (`geometry.ts`, `placer.ts`)

**Files:**
- Modify: `src/combat/geometry.ts`
- Modify: `src/combat/placer.ts`
- Test: `tests/combat.test.ts`

- [ ] **Step 1: Write failing tests** for `findSpikeAnglesAroundTarget` (prefers spots closest to trapped enemy), `hasAllyTrapNear`, and `PlacerModule` skipping redundant traps.
- [ ] **Step 2: Run `npx vitest run tests/combat.test.ts`** -> FAIL.
- [ ] **Step 3: Implement `findSpikeAnglesAroundTarget` and `hasAllyTrapNear` in `src/combat/geometry.ts` and wire them into `src/combat/placer.ts`.**
- [ ] **Step 4: Run `npx vitest run tests/combat.test.ts && npm run typecheck`** -> PASS.
- [ ] **Step 5: Commit.**

### Task 4: Ping-Aware Healing, Weapon-Paced Trap Escape & Full Death Reset (`healing.ts`, `trapEscape.ts`, `engine.ts`, `index.ts`)

**Files:**
- Modify: `src/combat/healing.ts`
- Modify: `src/combat/trapEscape.ts`
- Modify: `src/combat/engine.ts`
- Modify: `src/combat/index.ts`
- Test: `tests/combat.test.ts`

- [ ] **Step 1: Write failing tests** for `applyPingAdjustment` (respects `TICK_SHAME_MS` floor), trapped-spike urgency, weapon-paced trap-break cadence, `TrapEscapeModule.reset()` clearing `breakingTrap`/`trapId`, and `CombatEngine.tick()` stopping active macros on death.
- [ ] **Step 2: Run `npx vitest run tests/combat.test.ts`** -> FAIL.
- [ ] **Step 3: Implement updates in `healing.ts`, `trapEscape.ts`, `engine.ts`, and export `weapons.ts` helpers in `index.ts`.**
- [ ] **Step 4: Run `npm run check`** -> PASS.
- [ ] **Step 5: Commit.**

### Task 5: Human Copy Cleanup & `3.1.0` Version Bump

**Files:**
- Modify: `package.json`
- Modify: `tsup.config.ts`
- Modify: `src/constants.ts`
- Modify: `CHANGELOG.md`
- Modify: `src/combat/healing.ts`, `src/combat/trapEscape.ts` (natural toast copy)

- [ ] **Step 1: Bump version to `3.1.0`** in `package.json`, `tsup.config.ts`, `src/constants.ts`.
- [ ] **Step 2: Rewrite `CHANGELOG.md` and `CHANGELOG` in `src/constants.ts`** in plain, concise, human-written style (adding `3.1.0` entry, removing AI-sounding phrasing and em-dash spam).
- [ ] **Step 3: Tighten combat toast notifications** in `healing.ts` and `trapEscape.ts`.
- [ ] **Step 4: Run `npm run check`** (typecheck + all tests + rebuild `thalor.user.js`) -> PASS.
- [ ] **Step 5: Commit.**
