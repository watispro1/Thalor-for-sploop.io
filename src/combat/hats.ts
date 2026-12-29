import { Hats } from "../constants.js";
import type { ThalorState } from "../protocol.js";
import type { DamageTracker } from "./damage.js";
import { isInRiver } from "./geometry.js";
import type { CombatDeps, CombatTick, HatSource } from "./types.js";
import { isHeavyWeapon, type WeaponTracker } from "./weapons.js";

/**
 * Picks at most one hat per tick so Demolist, Scuba, Immunity, Jungle, Boost,
 * and manual hat hotkeys never fight each other.
 */
export class HatArbiter {
  private readonly state: ThalorState;
  private readonly protocol: CombatDeps["protocol"];
  private readonly damage: DamageTracker;
  private readonly weapons?: WeaponTracker;
  private manualHatLockUntil = 0;
  private activeAutoHatSource: HatSource = "none";
  private autoHatRestoreSince = 0;

  constructor(deps: Pick<CombatDeps, "state" | "protocol">, damage: DamageTracker, weapons?: WeaponTracker) {
    this.state = deps.state;
    this.protocol = deps.protocol;
    this.damage = damage;
    this.weapons = weapons;
  }

  /** Call when user manually equips a hat so AutoHats don't immediately overwrite it. */
  notifyManualEquip(lockMs = 1600): void {
    this.manualHatLockUntil = performance.now() + lockMs;
    this.activeAutoHatSource = "none";
  }

  isManualLocked(now: number): boolean {
    return now < this.manualHatLockUntil;
  }

  /** True when a manual hat lock, Scuba, or Immunity owns the hat slot. */
  isProtected(now: number): boolean {
    return (
      this.isManualLocked(now) ||
      this.activeAutoHatSource === "scuba" ||
      this.activeAutoHatSource === "immunity"
    );
  }

  getActiveSource(): HatSource {
    return this.activeAutoHatSource;
  }

  markTempSource(source: HatSource): void {
    this.activeAutoHatSource = source;
  }

  evaluate(tick: CombatTick, trapNeedsDemolist: boolean): void {
    if (this.state.flags.fastBreaking) return;

    const { now, settings, enemy, nearDist, hp } = tick;
    // Only trap DEMOLIST overrides a manual hat lock so you don't die in a trap after tapping a hat key
    if (!trapNeedsDemolist && now < this.manualHatLockUntil) return;

    let desiredSource: Exclude<HatSource, "sync"> = "none";
    let desiredHat: number | null = null;

    const incomingHeavySwing = Boolean(
      enemy &&
        nearDist <= 240 &&
        this.weapons?.isEnemySwinging(enemy.id, now) &&
        (isHeavyWeapon(enemy.weapon) || enemy.hat === Hats.BERSERKER),
    );

    if (trapNeedsDemolist) {
      desiredSource = "trap";
      desiredHat = Hats.DEMOLIST;
    } else if (settings.combat.autoScuba && isInRiver(this.state.player.y)) {
      desiredSource = "scuba";
      desiredHat = Hats.SCUBA;
    } else if (
      !settings.combat.legitMode &&
      settings.combat.autoImmunity &&
      enemy &&
      nearDist <= 260 &&
      (enemy.hat === Hats.BERSERKER ||
        enemy.hat === Hats.SPIKE_GEAR ||
        hp <= 70 ||
        this.damage.isUnderHitSpam(now) ||
        incomingHeavySwing)
    ) {
      desiredSource = "immunity";
      desiredHat = Hats.IMMUNITY;
    } else if (settings.combat.autoJungle && hp <= 60 && nearDist > 165) {
      // Don't burn the 1.5s hat cooldown on Jungle while in melee range against another player
      desiredSource = "jungle";
      desiredHat = Hats.JUNGLE;
    } else if (
      !settings.combat.legitMode &&
      settings.combat.autoBoostChase &&
      enemy &&
      nearDist > 290 &&
      nearDist < 650 &&
      hp >= 80
    ) {
      // Only Boost outside combat range so your hat cooldown is ready when the fight starts
      desiredSource = "boost";
      desiredHat = Hats.BOOST;
    }

    if (desiredHat !== null) {
      this.autoHatRestoreSince = 0;
      if (this.state.player.hat === desiredHat) {
        this.activeAutoHatSource = desiredSource;
      } else if (this.protocol.hatReady()) {
        this.protocol.equipHat(desiredHat, true, false);
        this.activeAutoHatSource = desiredSource;
      }
      return;
    }

    // Condition ended — restore previous combat hat, retrying until the server confirms it
    if (this.activeAutoHatSource !== "none") {
      const restoreHat = this.state.player.savedHat || Hats.CRYSTAL;
      if (this.state.player.hat === restoreHat) {
        this.activeAutoHatSource = "none";
        this.autoHatRestoreSince = 0;
        return;
      }
      if (!this.autoHatRestoreSince) this.autoHatRestoreSince = now;
      if (now - this.autoHatRestoreSince > 4000) {
        // Hat not owned / not enough gold — give up instead of retrying forever
        this.activeAutoHatSource = "none";
        this.autoHatRestoreSince = 0;
        return;
      }
      if (this.protocol.hatReady()) {
        this.protocol.equipHat(restoreHat, true);
      }
    }
  }

  reset(): void {
    this.activeAutoHatSource = "none";
    this.autoHatRestoreSince = 0;
  }
}
