import { GameMath, Vec2 } from "sploop.io-api";
import { Hats, ItemType, RawEntityType } from "./constants.js";
import type { SploopProtocolAdapter, ThalorState, TrackedEntity } from "./protocol.js";
import { hasSecondaryWeapon, isAlly } from "./protocol.js";
import type { ThalorSettings } from "./settings.js";

export function isInRiver(y: number): boolean {
  return y >= 4550 && y <= 5450;
}

export function predictTargetPosition(
  player: { x: number; y: number },
  target: TrackedEntity,
  projectileSpeed = 28,
): Vec2 {
  const origin = new Vec2(player.x, player.y);
  const pos = new Vec2(target.x, target.y);
  const vel = new Vec2(target.vx || 0, target.vy || 0);
  const predicted = GameMath.predictPosition(pos, vel, projectileSpeed, origin);
  // Clamp max lead distance to avoid wild overshoots on teleports
  const delta = predicted.sub(pos);
  const maxLead = 180;
  if (delta.length() > maxLead) {
    return pos.add(delta.normalize().scale(maxLead));
  }
  return predicted;
}

export function computeAimAngle(
  state: ThalorState,
  settings: ThalorSettings,
  target: TrackedEntity | null,
  projectileSpeed = 28,
): number {
  if (!target) return state.mouse.angle;
  const origin = new Vec2(state.player.x, state.player.y);
  if (!settings.combat.predictiveAim) {
    return origin.angleTo(target);
  }
  const pred = predictTargetPosition(state.player, target, projectileSpeed);
  return origin.angleTo(pred);
}

export class CombatEngine {
  private readonly state: ThalorState;
  private readonly getSettings: () => ThalorSettings;
  private readonly protocol: SploopProtocolAdapter;
  private readonly notify: (type: "info" | "warning" | "error", title: string, desc: string, ms?: number) => void;
  private readonly activeMacros = new Map<string, ReturnType<typeof setInterval>>();

  constructor(opts: {
    state: ThalorState;
    getSettings: () => ThalorSettings;
    protocol: SploopProtocolAdapter;
    notify: (type: "info" | "warning" | "error", title: string, desc: string, ms?: number) => void;
  }) {
    this.state = opts.state;
    this.getSettings = opts.getSettings;
    this.protocol = opts.protocol;
    this.notify = opts.notify;
  }

  tick(): void {
    if (!this.state.player.alive) return;

    const settings = this.getSettings();
    const enemy = this.state.nearestEnemy;
    const origin = new Vec2(this.state.player.x, this.state.player.y);
    const nearDist = enemy ? origin.distanceTo(enemy) : Infinity;
    const nearAngle = enemy ? origin.angleTo(enemy) : this.state.mouse.angle;
    const hp = this.state.player.health;
    const isLegit = settings.combat.legitMode;

    // 1. Auto Heal (Rage & Humanized Legit)
    if (isLegit) {
      if (settings.combat.legitAutoHeal && hp < 58 && !this.state.flags.healCooldown) {
        this.state.flags.healCooldown = true;
        const delay = Math.floor(65 + Math.random() * 80);
        setTimeout(() => {
          this.protocol.place(ItemType.FOOD, this.state.mouse.angle);
          setTimeout(() => {
            this.state.flags.healCooldown = false;
          }, 125);
        }, delay);
      }
    } else {
      if (settings.combat.autoHeal && hp < 100 && !this.state.flags.healCooldown) {
        this.state.flags.healCooldown = true;
        const dmg = 100 - hp;
        let delay = 105;
        if (dmg >= 70) delay = Math.max(15, 100 - dmg);
        else if (dmg >= 40) delay = 70;
        setTimeout(() => {
          this.protocol.place(ItemType.FOOD, this.state.mouse.angle);
          setTimeout(() => {
            this.state.flags.healCooldown = false;
          }, 60);
        }, delay);
      } else if (hp === 100) {
        this.state.flags.healthWarned = false;
      } else if (hp < 100 && !settings.combat.autoHeal && !this.state.flags.healthWarned) {
        this.state.flags.healthWarned = true;
        this.notify("warning", "Auto Heal Off", "Auto Heal is currently disabled.", 3200);
      }
    }

    // 2. Auto Scuba (River Detection)
    if (settings.combat.autoScuba && !this.state.flags.breakingTrap && !this.state.flags.fastBreaking) {
      const inRiver = isInRiver(this.state.player.y);
      if (inRiver && !this.state.flags.inRiverScuba && this.state.player.currentHat !== Hats.SCUBA) {
        this.state.flags.preScubaHat = this.state.player.currentHat || this.state.player.savedHat || Hats.CRYSTAL;
        if (this.protocol.equipHat(Hats.SCUBA)) {
          this.state.flags.inRiverScuba = true;
        }
      } else if (!inRiver && this.state.flags.inRiverScuba) {
        if (this.protocol.equipHat(this.state.flags.preScubaHat || Hats.CRYSTAL)) {
          this.state.flags.inRiverScuba = false;
        }
      }
    }

    if (isLegit) return;

    // 3. Anti-Sync / Anti-Insta
    if (settings.combat.antiSync && enemy && nearDist <= 185 && !this.state.flags.antiSyncCooldown) {
      if (hp <= 55) {
        this.state.flags.antiSyncCooldown = true;
        this.protocol.place(ItemType.FOOD, this.state.mouse.angle);
        if (hp <= 45) {
          this.protocol.place(ItemType.FOOD, this.state.mouse.angle);
        }
        this.notify("warning", "Anti-Sync", "Blocked potential insta-kill burst!", 1800);
        setTimeout(() => {
          this.state.flags.antiSyncCooldown = false;
        }, 240);
      }
    }

    // 4. Auto Break Trap + Anti-Trap Defense Ring
    if (settings.combat.autoBreakTrap) {
      let enemyTrap: TrackedEntity | null = null;
      let lethalSpike: TrackedEntity | null = null;

      for (const ent of this.state.entities.values()) {
        if (isAlly(this.state, ent)) continue;
        const d = origin.distanceTo(ent);
        if (ent.type === RawEntityType.TRAP && d < 65) {
          enemyTrap = ent;
        } else if (
          (ent.type === RawEntityType.SPIKE ||
            ent.type === RawEntityType.HARD_SPIKE ||
            ent.type === RawEntityType.WOOD_SPIKE) &&
          d < 105
        ) {
          lethalSpike = ent;
        }
      }

      if (enemyTrap) {
        const targetObj = lethalSpike || enemyTrap;
        const breakAngle = origin.angleTo(targetObj);
        this.state.flags.trapId = enemyTrap.id;

        if (!this.state.flags.breakingTrap) {
          this.state.flags.breakingTrap = true;
          this.protocol.equipHat(Hats.DEMOLIST, true);
          this.notify(
            lethalSpike ? "warning" : "info",
            "Auto Break",
            lethalSpike ? "Breaking enemy spike first, then trap!" : "Breaking enemy trap...",
            1800,
          );
        }

        if (settings.combat.antiTrapRing && enemy && nearDist < 220) {
          this.protocol.place(ItemType.TRAP, nearAngle);
          this.protocol.place(ItemType.SPIKE, nearAngle + 0.55);
        }

        const breakSlot =
          !settings.combat.musketSync && hasSecondaryWeapon(this.state)
            ? ItemType.SECONDARY
            : ItemType.PRIMARY;
        this.protocol.selectSlot(breakSlot);
        this.protocol.hit(breakAngle);
        this.protocol.restoreWeapon();
      } else if (this.state.flags.breakingTrap) {
        this.state.flags.breakingTrap = false;
        this.state.flags.trapId = null;
        this.protocol.equipHat(Hats.CRYSTAL, true);
      }
    }

    // 5. Naginata / Melee Sync
    if (
      settings.combat.naginataSync &&
      enemy &&
      enemy.health <= 65 &&
      nearDist <= 165 &&
      !this.state.flags.hitSyncCooldown
    ) {
      this.state.flags.hitSyncCooldown = true;
      this.protocol.selectSlot(ItemType.PRIMARY);
      this.protocol.equipHat(Hats.BERSERKER, true);
      this.protocol.hit(nearAngle);
      setTimeout(() => this.protocol.equipHat(Hats.CRYSTAL, true), 350);
      setTimeout(() => {
        this.state.flags.hitSyncCooldown = false;
      }, 700);
    }

    // 6. Musket Sync (with GameMath velocity prediction)
    if (
      settings.combat.musketSync &&
      hasSecondaryWeapon(this.state) &&
      enemy &&
      enemy.health <= 49 &&
      nearDist <= 950 &&
      !this.state.flags.shotSyncCooldown
    ) {
      this.state.flags.shotSyncCooldown = true;
      const aimDir = computeAimAngle(this.state, settings, enemy, 28);
      this.protocol.selectSlot(ItemType.SECONDARY);
      this.protocol.hit(aimDir);
      this.protocol.restoreWeapon();
      setTimeout(() => {
        this.state.flags.shotSyncCooldown = false;
      }, 1400);
    }

    // 7. Auto Placer
    if (
      settings.combat.autoPlacer &&
      enemy &&
      nearDist <= 200 &&
      !this.state.flags.breakingTrap &&
      !this.state.flags.autoPlacerCooldown
    ) {
      this.state.flags.autoPlacerCooldown = true;
      let enemyInMyTrap = false;
      for (const ent of this.state.entities.values()) {
        if (ent.type === RawEntityType.TRAP && isAlly(this.state, ent) && Math.hypot(ent.x - enemy.x, ent.y - enemy.y) < 60) {
          enemyInMyTrap = true;
          break;
        }
      }
      if (enemyInMyTrap) {
        this.protocol.place(ItemType.SPIKE, nearAngle + (Math.random() - 0.5) * 0.9);
        this.protocol.place(ItemType.TRAP, nearAngle);
      } else {
        this.protocol.place(ItemType.TRAP, nearAngle);
      }
      setTimeout(() => {
        this.state.flags.autoPlacerCooldown = false;
      }, Math.max(40, 1000 / settings.combat.placementCps));
    }

    // 8. Auto Break My Obj
    if (settings.combat.autoBreakMyObj && nearDist >= 480 && !this.state.flags.breakingTrap) {
      for (const ent of this.state.entities.values()) {
        if (!isAlly(this.state, ent)) continue;
        const isTrapOrSpike =
          ent.type === RawEntityType.TRAP ||
          ent.type === RawEntityType.SPIKE ||
          ent.type === RawEntityType.HARD_SPIKE ||
          ent.type === RawEntityType.WOOD_SPIKE;
        if (isTrapOrSpike && origin.distanceTo(ent) <= 150) {
          this.protocol.selectSlot(hasSecondaryWeapon(this.state) ? ItemType.SECONDARY : ItemType.PRIMARY);
          this.protocol.hit(origin.angleTo(ent));
          this.protocol.restoreWeapon();
          break;
        }
      }
    }

    // 9. Auto Mill
    if (settings.combat.autoMill && !this.state.flags.autoMillCooldown) {
      const moved = Math.hypot(
        this.state.player.x - this.state.flags.lastMoveX,
        this.state.player.y - this.state.flags.lastMoveY,
      );
      if (moved > 85) {
        this.state.flags.autoMillCooldown = true;
        const backAngle = Math.atan2(
          this.state.flags.lastMoveY - this.state.player.y,
          this.state.flags.lastMoveX - this.state.player.x,
        );
        this.state.flags.lastMoveX = this.state.player.x;
        this.state.flags.lastMoveY = this.state.player.y;
        this.protocol.place(ItemType.WINDMILL, backAngle);
        setTimeout(() => {
          this.state.flags.autoMillCooldown = false;
        }, 350);
      }
    }

    // 10. Auto Chat
    if (settings.misc.autoChat && !this.state.flags.autoChatCooldown) {
      const msgs = settings.misc.autoChatMessages.filter((m) => m && m.trim().length > 0);
      if (msgs.length > 0) {
        this.state.flags.autoChatCooldown = true;
        this.protocol.chat(msgs[this.state.flags.autoChatIndex % msgs.length]!);
        this.state.flags.autoChatIndex++;
        setTimeout(() => {
          this.state.flags.autoChatCooldown = false;
        }, 2200);
      }
    }
  }

  executeSpikeInsta(): void {
    const settings = this.getSettings();
    if (settings.combat.legitMode || !this.state.player.alive) return;
    const dir = computeAimAngle(this.state, settings, this.state.nearestEnemy, 35);
    this.protocol.equipHat(Hats.BERSERKER, true);
    this.protocol.selectSlot(ItemType.PRIMARY);
    this.protocol.hit(dir);
    setTimeout(() => {
      this.protocol.place(ItemType.SPIKE, dir);
      this.protocol.equipHat(Hats.CRYSTAL, true);
    }, 55);
  }

  startMacro(id: string, action: () => void, getIntervalMs: () => number): void {
    if (this.activeMacros.has(id)) return;
    action();
    const timer = setInterval(() => {
      if (!this.activeMacros.has(id)) return;
      action();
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
    for (const [id, timer] of this.activeMacros.entries()) {
      clearInterval(timer);
      this.activeMacros.delete(id);
    }
  }

  getPlacementInterval(): number {
    const cps = Math.max(1, Math.min(60, Number(this.getSettings().combat.placementCps) || 25));
    return Math.round(1000 / cps);
  }
}
