import { Vec2 } from "sploop.io-api";
import { ItemType, RawEntityType } from "../constants.js";
import type { TrackedEntity } from "../protocol.js";
import { isAlly, isEnemyInAllyTrap } from "../protocol.js";
import {
  TRAP_ENTER_DIST,
  TRAP_EXIT_DIST,
  TRAP_RING_MAX,
  TRAP_SPIKE_DIST,
} from "./constants.js";
import type { ActionLock } from "./context.js";
import { findFreePlacementAngle, getBreakSlot, isPlacementFree } from "./geometry.js";
import type { CombatDeps, CombatTick } from "./types.js";
import { getWeaponReloadMs } from "./weapons.js";

export interface TrapDetection {
  enemyTrap: TrackedEntity | null;
  lethalSpike: TrackedEntity | null;
  canAutoBreak: boolean;
}

/**
 * Sticky trap escape: hysteresis detection, lethal spike priority,
 * Anti-Trap defense ring (up to 3 flanking placements), weapon-paced swings, and Trap-After-Break.
 */
export class TrapEscapeModule {
  private readonly deps: CombatDeps;
  private readonly actionLock: ActionLock;
  private trapSession: {
    id: number;
    startedAt: number;
    ringPlaced: number;
    lastRingAt: number;
  } | null = null;
  private detectedTrapId: number | null = null;
  private spikeTargetId: number | null = null;
  private spikeTargetUntil = 0;
  private lastTrapSwingAt = 0;
  private holdingAttack = false;

  constructor(deps: CombatDeps, services: { actionLock: ActionLock }) {
    this.deps = deps;
    this.actionLock = services.actionLock;
  }

  isTrapped(): boolean {
    const id = this.trapSession?.id ?? this.detectedTrapId;
    return id !== null && this.deps.state.entities.has(id);
  }

  hasLethalSpike(): boolean {
    return this.spikeTargetId !== null;
  }

  clearHoldingAttack(): void {
    this.holdingAttack = false;
  }

  private detectTrap(origin: Vec2): TrackedEntity | null {
    const { state } = this.deps;
    if (this.trapSession) {
      const ent = state.entities.get(this.trapSession.id);
      if (
        ent &&
        ent.type === RawEntityType.TRAP &&
        !isAlly(state, ent) &&
        origin.distanceTo(ent) <= TRAP_EXIT_DIST
      ) {
        return ent;
      }
      return null;
    }
    let best: TrackedEntity | null = null;
    let bestD = TRAP_ENTER_DIST;
    for (const ent of state.entities.values()) {
      if (ent.type !== RawEntityType.TRAP || isAlly(state, ent)) continue;
      const d = origin.distanceTo(ent);
      if (d < bestD) {
        bestD = d;
        best = ent;
      }
    }
    return best;
  }

  private detectLethalSpike(origin: Vec2, now: number): TrackedEntity | null {
    const { state } = this.deps;
    if (this.spikeTargetId !== null && now < this.spikeTargetUntil) {
      const ent = state.entities.get(this.spikeTargetId);
      if (ent && origin.distanceTo(ent) < TRAP_SPIKE_DIST + 10) return ent;
    }
    let best: TrackedEntity | null = null;
    let bestD = TRAP_SPIKE_DIST;
    for (const ent of state.entities.values()) {
      if (
        ent.type !== RawEntityType.SPIKE &&
        ent.type !== RawEntityType.HARD_SPIKE &&
        ent.type !== RawEntityType.WOOD_SPIKE
      ) {
        continue;
      }
      if (isAlly(state, ent)) continue;
      const d = origin.distanceTo(ent);
      if (d < bestD) {
        bestD = d;
        best = ent;
      }
    }
    this.spikeTargetId = best ? best.id : null;
    this.spikeTargetUntil = best ? now + 700 : 0;
    return best;
  }

  private endSession(): void {
    if (!this.trapSession) return;
    const { state, protocol, getSettings } = this.deps;
    this.trapSession = null;
    this.detectedTrapId = null;
    this.spikeTargetId = null;
    state.flags.breakingTrap = false;
    state.flags.trapId = null;
    if (this.holdingAttack) {
      this.holdingAttack = false;
      if (!state.keysDown.lmb) protocol.stopAttack();
    }

    const settings = getSettings();
    const enemy = state.nearestEnemy;
    if (
      !settings.combat.legitMode &&
      settings.combat.trapAfterBreak &&
      enemy &&
      !state.flags.antiTrapRingCooldown
    ) {
      const origin = new Vec2(state.player.x, state.player.y);
      if (origin.distanceTo(enemy) <= 220) {
        const angle = findFreePlacementAngle(state, origin, origin.angleTo(enemy), 0.9);
        if (angle !== null) {
          state.flags.antiTrapRingCooldown = true;
          const placeItem = isEnemyInAllyTrap(state, enemy) ? ItemType.SPIKE : ItemType.TRAP;
          protocol.place(placeItem, angle);
          setTimeout(() => {
            state.flags.antiTrapRingCooldown = false;
          }, 480);
          return;
        }
      }
    }

    protocol.restoreWeapon(false);
  }

  updateDetection(tick: CombatTick): TrapDetection {
    const enemyTrap = this.detectTrap(tick.origin);
    this.detectedTrapId = enemyTrap ? enemyTrap.id : null;
    const lethalSpike = enemyTrap ? this.detectLethalSpike(tick.origin, tick.now) : null;
    const canAutoBreak = !tick.isLegit && tick.settings.combat.autoBreakTrap;
    if (!enemyTrap && this.trapSession) {
      this.endSession();
    }
    return { enemyTrap, lethalSpike, canAutoBreak };
  }

  tick(
    tick: CombatTick,
    trap: TrackedEntity,
    lethalSpike: TrackedEntity | null,
    canAutoBreak: boolean,
  ): void {
    const { state, protocol, notify } = this.deps;
    const { now, settings, enemy, nearDist, nearAngle, origin } = tick;

    state.flags.trapId = trap.id;
    if (!this.trapSession || this.trapSession.id !== trap.id) {
      const isNew = !this.trapSession;
      this.trapSession = { id: trap.id, startedAt: now, ringPlaced: 0, lastRingAt: 0 };
      state.flags.breakingTrap = canAutoBreak;
      this.lastTrapSwingAt = 0;
      if (isNew) {
        if (canAutoBreak) {
          notify(
            lethalSpike ? "warning" : "info",
            "Auto Break",
            lethalSpike ? "Breaking spike first, then trap." : "Breaking out of trap...",
            1600,
          );
        } else if (!settings.combat.legitMode) {
          notify("warning", "Trapped", "Auto Break Trap is off in Combat settings.", 2600);
        }
      }
    }
    if (!canAutoBreak) return;

    const session = this.trapSession;
    if (
      settings.combat.antiTrapRing &&
      !lethalSpike &&
      enemy &&
      nearDist < 220 &&
      !state.flags.antiTrapRingCooldown &&
      session.ringPlaced < TRAP_RING_MAX &&
      now - session.startedAt >= 100 &&
      (session.lastRingAt === 0 || now - session.lastRingAt >= 480) &&
      state.player.health >= 40
    ) {
      let alreadyCovered = false;
      for (const ent of state.entities.values()) {
        if (ent.type !== RawEntityType.TRAP || !isAlly(state, ent)) continue;
        if (origin.distanceTo(ent) > 135) continue;
        const diff = Math.abs(
          Math.atan2(Math.sin(origin.angleTo(ent) - nearAngle), Math.cos(origin.angleTo(ent) - nearAngle)),
        );
        if (diff < 0.7) {
          alreadyCovered = true;
          break;
        }
      }
      session.lastRingAt = now;
      if (!alreadyCovered) {
        const trapAngle = origin.angleTo(trap);
        const flankCandidates = [trapAngle - Math.PI / 2, trapAngle + Math.PI / 2, trapAngle + Math.PI];
        const angle =
          findFreePlacementAngle(state, origin, nearAngle, 1.35) ??
          flankCandidates.find((a) => isPlacementFree(state, origin, a)) ??
          null;
        if (angle !== null) {
          session.ringPlaced++;
          state.flags.antiTrapRingCooldown = true;
          this.actionLock.lock(85);
          protocol.place(ItemType.TRAP, angle);
          this.holdingAttack = false;
          setTimeout(() => {
            state.flags.antiTrapRingCooldown = false;
          }, 480);
          return;
        } else if (nearDist <= 165) {
          const spikeAngle = findFreePlacementAngle(state, origin, nearAngle, Math.PI);
          if (spikeAngle !== null) {
            session.ringPlaced++;
            state.flags.antiTrapRingCooldown = true;
            this.actionLock.lock(85);
            protocol.place(ItemType.SPIKE, spikeAngle);
            this.holdingAttack = false;
            setTimeout(() => {
              state.flags.antiTrapRingCooldown = false;
            }, 480);
            return;
          }
          session.ringPlaced = TRAP_RING_MAX;
        } else {
          session.ringPlaced = TRAP_RING_MAX;
        }
      }
    }

    const breakSlot = getBreakSlot(state, settings);
    const breakId = breakSlot === ItemType.SECONDARY ? state.itemBar.secondary : state.itemBar.primary;

    if (state.keysDown.lmb || state.flags.fastBreaking) {
      if (state.player.weapon !== breakId) {
        protocol.selectSlot(breakSlot, true);
      }
      this.holdingAttack = false;
      return;
    }

    const target = settings.combat.autoBreakSpike && lethalSpike ? lethalSpike : trap;
    const breakAngle = origin.angleTo(target);
    const needsWeapon = state.player.weapon !== breakId;
    const swingCadenceMs = Math.max(160, Math.min(280, Math.round(getWeaponReloadMs(breakId) * 0.65)));
    if (now - this.lastTrapSwingAt >= swingCadenceMs || !this.holdingAttack || needsWeapon) {
      const needsForce = !this.holdingAttack || needsWeapon;
      this.lastTrapSwingAt = now;
      if (needsForce) {
        protocol.selectSlot(breakSlot, true);
      }
      protocol.attack(breakAngle);
      this.holdingAttack = true;
    } else {
      protocol.sendAngle(breakAngle);
    }
  }

  reset(): void {
    this.trapSession = null;
    this.detectedTrapId = null;
    this.spikeTargetId = null;
    this.holdingAttack = false;
    this.deps.state.flags.breakingTrap = false;
    this.deps.state.flags.trapId = null;
  }
}
