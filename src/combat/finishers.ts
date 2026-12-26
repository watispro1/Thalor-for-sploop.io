import { Hats, ItemType } from "../constants.js";
import { hasSecondaryWeapon } from "../protocol.js";
import { computeAimAngle } from "./aim.js";
import type { ActionLock } from "./context.js";
import type { HatArbiter } from "./hats.js";
import type { CombatDeps, CombatTick } from "./types.js";
import type { WeaponTracker } from "./weapons.js";

export interface FinishersServices {
  actionLock: ActionLock;
  hats: HatArbiter;
  weapons?: WeaponTracker;
  isBullspamming: () => boolean;
}

/** Priority 4 finishers: Primary+Musket melee insta, Naginata Sync, and ranged Musket Sync. */
export class FinishersModule {
  private readonly deps: Pick<CombatDeps, "state" | "protocol">;
  private readonly services: FinishersServices;
  private readonly cooldownTimers = new Map<"hit" | "shot", ReturnType<typeof setTimeout>>();

  constructor(deps: Pick<CombatDeps, "state" | "protocol">, services: FinishersServices) {
    this.deps = deps;
    this.services = services;
  }

  /** Returns true if a finisher fired on this tick. */
  tick(tick: CombatTick): boolean {
    const { state, protocol } = this.deps;
    const { now, settings, enemy, hp, nearDist, nearAngle } = tick;
    const weapons = this.services.weapons;

    const primaryReady = !weapons || weapons.isSlotReady(ItemType.PRIMARY, state.itemBar.primary, now);
    const secondaryReady = !weapons || weapons.isSlotReady(ItemType.SECONDARY, state.itemBar.secondary, now);

    // Real melee insta combo: Primary + Berserker + Secondary (Musket) when both slots are ready in close range
    if (
      settings.combat.musketSync &&
      settings.combat.doubleMusketSync &&
      hasSecondaryWeapon(state) &&
      enemy &&
      hp >= settings.combat.minFinisherHealth &&
      enemy.health <= settings.combat.doubleMusketSyncHealth &&
      nearDist <= 165 &&
      !state.flags.shotSyncCooldown &&
      primaryReady &&
      secondaryReady
    ) {
      state.flags.shotSyncCooldown = true;
      this.services.actionLock.lock(200);
      if (protocol.hatReady() && !this.services.isBullspamming() && state.player.hat !== Hats.BERSERKER) {
        protocol.equipHat(Hats.BERSERKER, true, false);
        this.services.hats.markTempSource("sync");
      }
      protocol.selectSlot(ItemType.PRIMARY, true);
      protocol.hit(nearAngle);
      weapons?.recordLocalSwing(ItemType.PRIMARY, now);

      const aimDir = computeAimAngle(state, settings, enemy, 28);
      protocol.selectSlot(ItemType.SECONDARY, true);
      protocol.hit(aimDir);
      weapons?.recordLocalSwing(ItemType.SECONDARY, now);

      protocol.restoreWeapon(true);
      protocol.resumeHeldAttack();
      this.clearCooldown("shot", 1400);
      return true;
    }

    if (
      settings.combat.naginataSync &&
      enemy &&
      hp >= settings.combat.minFinisherHealth &&
      enemy.health <= settings.combat.naginataSyncHealth &&
      nearDist <= 165 &&
      !state.flags.hitSyncCooldown &&
      primaryReady
    ) {
      state.flags.hitSyncCooldown = true;
      this.services.actionLock.lock(180);
      protocol.selectSlot(ItemType.PRIMARY, true);
      if (protocol.hatReady() && !this.services.isBullspamming() && state.player.hat !== Hats.BERSERKER) {
        protocol.equipHat(Hats.BERSERKER, true, false);
        this.services.hats.markTempSource("sync");
      }
      protocol.hit(nearAngle);
      weapons?.recordLocalSwing(ItemType.PRIMARY, now);
      protocol.resumeHeldAttack();
      this.clearCooldown("hit", 750);
      return true;
    }

    if (
      settings.combat.musketSync &&
      hasSecondaryWeapon(state) &&
      enemy &&
      hp >= settings.combat.minFinisherHealth &&
      enemy.health <= (settings.combat.doubleMusketSync ? settings.combat.doubleMusketSyncHealth : settings.combat.musketSyncHealth) &&
      nearDist <= 950 &&
      !state.flags.shotSyncCooldown &&
      secondaryReady
    ) {
      state.flags.shotSyncCooldown = true;
      this.services.actionLock.lock(160);
      const aimDir = computeAimAngle(state, settings, enemy, 28);
      protocol.selectSlot(ItemType.SECONDARY, true);
      protocol.hit(aimDir);
      weapons?.recordLocalSwing(ItemType.SECONDARY, now);
      protocol.restoreWeapon(true);
      protocol.resumeHeldAttack();
      this.clearCooldown("shot", 1400);
      return true;
    }

    return false;
  }

  private clearCooldown(kind: "hit" | "shot", delay: number): void {
    const existing = this.cooldownTimers.get(kind);
    if (existing) clearTimeout(existing);
    this.cooldownTimers.set(kind, setTimeout(() => {
      if (kind === "hit") this.deps.state.flags.hitSyncCooldown = false;
      else this.deps.state.flags.shotSyncCooldown = false;
      this.cooldownTimers.delete(kind);
    }, delay));
  }

  reset(): void {
    for (const timer of this.cooldownTimers.values()) clearTimeout(timer);
    this.cooldownTimers.clear();
    this.deps.state.flags.hitSyncCooldown = false;
    this.deps.state.flags.shotSyncCooldown = false;
  }
}
