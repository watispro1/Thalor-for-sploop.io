import { Vec2 } from "sploop.io-api";
import { Hats, ItemType } from "../constants.js";
import { computeAimAngle } from "./aim.js";
import type { ActionLock } from "./context.js";
import { isPlacementFree } from "./geometry.js";
import type { HatArbiter } from "./hats.js";
import type { CombatDeps } from "./types.js";

export interface MacroServices {
  actionLock: ActionLock;
  hats: HatArbiter;
  isTrapped: () => boolean;
}

/**
 * Manages player-triggered combat macros: Spike Insta, Spike Circle, Bullspam/Hitspam,
 * and held placement/heal repeat loops.
 */
export class MacroManager {
  private readonly deps: Pick<CombatDeps, "state" | "getSettings" | "protocol">;
  private readonly services: MacroServices;
  private readonly activeMacros = new Map<string, ReturnType<typeof setInterval>>();

  constructor(deps: Pick<CombatDeps, "state" | "getSettings" | "protocol">, services: MacroServices) {
    this.deps = deps;
    this.services = services;
  }

  /**
   * True while the player is manually driving a build/heal macro or fast-breaking.
   * Holding LMB and Bullspam deliberately do NOT count so finishers/Aimbot/Auto Place keep working.
   */
  isUserBusy(): boolean {
    if (this.deps.state.flags.fastBreaking) return true;
    for (const id of this.activeMacros.keys()) {
      if (id !== "bullspam") return true;
    }
    return false;
  }

  /** True while Space/LMB Bullspam is running (hat-swapping finishers must stand down). */
  isBullspamming(): boolean {
    return this.activeMacros.has("bullspam");
  }

  executeSpikeInsta(): void {
    const { state, getSettings, protocol } = this.deps;
    const settings = getSettings();
    if (settings.combat.legitMode || !state.player.alive || this.services.isTrapped()) return;
    this.services.actionLock.lock(220);
    this.services.hats.notifyManualEquip(600);
    const dir = computeAimAngle(state, settings, state.nearestEnemy, 35);
    if (state.player.hat !== Hats.BERSERKER) {
      protocol.equipHat(Hats.BERSERKER, true, false);
      this.services.hats.markTempSource("sync");
    }
    protocol.selectSlot(ItemType.PRIMARY, true);
    protocol.hit(dir);
    setTimeout(() => {
      if (!state.player.alive || this.services.isTrapped()) return;
      protocol.place(ItemType.SPIKE, dir);
    }, 55);
  }

  executeSpikeCircle(): void {
    const { state, getSettings, protocol } = this.deps;
    const settings = getSettings();
    if (settings.combat.legitMode || !state.player.alive || this.services.isTrapped()) return;
    this.services.actionLock.lock(220);
    const base = state.nearestEnemy
      ? Math.atan2(state.nearestEnemy.y - state.player.y, state.nearestEnemy.x - state.player.x)
      : state.mouse.angle;
    const offsets = [0, Math.PI / 2, Math.PI, (Math.PI * 3) / 2];
    const origin = new Vec2(state.player.x, state.player.y);
    const valid = offsets.filter((off) => isPlacementFree(state, origin, base + off));
    valid.forEach((off, idx) => {
      setTimeout(() => {
        if (!state.player.alive || this.services.isTrapped()) return;
        protocol.place(ItemType.SPIKE, base + off);
      }, idx * 32);
    });
  }

  /**
   * Bullspam / Hitspam (Space or LMB hold): fast weapon hit-spam with ZERO Berserker/hat swapping
   * so your 1.5s hat cooldown is never wasted. Yields automatically while trapped or fast-breaking.
   */
  startBullspam(): void {
    const { state, getSettings, protocol } = this.deps;
    const settings = getSettings();
    if (!settings.combat.bullspam || settings.combat.legitMode || !state.player.alive) return;
    if (this.activeMacros.has("bullspam")) return;

    const swing = () => {
      const s = getSettings();
      if (!s.combat.bullspam || s.combat.legitMode || !state.player.alive) {
        this.stopBullspam();
        return;
      }
      if (this.services.isTrapped() || state.flags.fastBreaking) return;

      const enemy = state.nearestEnemy;
      const dist = enemy ? Math.hypot(enemy.x - state.player.x, enemy.y - state.player.y) : Infinity;
      const dir = enemy && dist <= 220 ? computeAimAngle(state, s, enemy, 35) : state.mouse.angle;

      // Ensure primary weapon is held (never swaps hats / never equips Berserker)
      protocol.selectSlot(ItemType.PRIMARY, false);
      protocol.hit(dir);
    };

    swing();
    const timer = setInterval(() => {
      if (!this.activeMacros.has("bullspam")) return;
      swing();
    }, 80);
    this.activeMacros.set("bullspam", timer);
  }

  stopBullspam(): void {
    if (!this.activeMacros.has("bullspam")) return;
    const { state, protocol } = this.deps;
    this.stopMacro("bullspam");
    if (!state.keysDown.lmb) {
      protocol.stopAttack();
    }
    if (state.player.alive && !this.services.isTrapped() && !state.flags.fastBreaking) {
      protocol.restoreWeapon(false);
    }
  }

  startMacro(id: string, action: () => void, getIntervalMs: () => number): void {
    if (this.activeMacros.has(id)) return;
    const runIfAllowed = () => {
      // While trapped, suppress placement macros (spike/trap/wall/etc.) so they never pull you off your break weapon
      if (
        this.services.isTrapped() &&
        id !== "heal" &&
        this.deps.getSettings().combat.autoBreakTrap &&
        !this.deps.getSettings().combat.legitMode
      ) {
        return;
      }
      action();
    };
    runIfAllowed();
    const timer = setInterval(() => {
      if (!this.activeMacros.has(id)) return;
      runIfAllowed();
    }, Math.max(16, getIntervalMs()));
    this.activeMacros.set(id, timer);
  }

  stopMacro(id: string): void {
    const timer = this.activeMacros.get(id);
    if (timer !== undefined) {
      clearInterval(timer);
      this.activeMacros.delete(id);
    }
  }

  stopAllMacros(): void {
    if (this.activeMacros.has("bullspam")) this.stopBullspam();
    for (const [id, timer] of this.activeMacros.entries()) {
      clearInterval(timer);
      this.activeMacros.delete(id);
    }
  }

  getPlacementInterval(): number {
    const cps = Math.max(1, Math.min(60, Number(this.deps.getSettings().combat.placementCps) || 25));
    return Math.round(1000 / cps);
  }
}
