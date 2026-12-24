import { GameMath, Vec2 } from "sploop.io-api";
import { Hats, ItemType, RawEntityType } from "./constants.js";
import type { SploopProtocolAdapter, ThalorState, TrackedEntity } from "./protocol.js";
import { hasSecondaryWeapon, isAlly } from "./protocol.js";
import type { ThalorSettings } from "./settings.js";

export function isInRiver(y: number): boolean {
  // Exact Sploop.io river Y-band (matches Dsync Client)
  return y > 8050 && y < 8950;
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
  private healLoopActive = false;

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

  private startHealLoop(): void {
    if (this.healLoopActive) return;
    this.healLoopActive = true;
    const step = () => {
      const settings = this.getSettings();
      const hp = this.state.player.health;
      if (!this.state.player.alive) {
        this.healLoopActive = false;
        return;
      }
      const isLegit = settings.combat.legitMode;
      const shouldHeal = isLegit
        ? settings.combat.legitAutoHeal && hp < 65
        : settings.combat.autoHeal && hp < 100;

      if (!shouldHeal) {
        this.healLoopActive = false;
        return;
      }

      this.protocol.place(ItemType.FOOD, this.state.mouse.angle);

      let delay = 160;
      if (isLegit) {
        delay = Math.floor(85 + Math.random() * 80);
      } else if (hp < 36) {
        delay = 45;
      } else if (hp < 74) {
        delay = 65;
      } else if (hp < 90) {
        delay = 115;
      }
      setTimeout(step, delay);
    };
    step();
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

    // 1. Auto Heal (Dedicated continuous Dsync-style loop)
    if (isLegit) {
      if (settings.combat.legitAutoHeal && hp < 65) {
        this.startHealLoop();
      }
    } else {
      if (settings.combat.autoHeal && hp < 100) {
        this.startHealLoop();
      } else if (hp >= 100) {
        this.state.flags.healthWarned = false;
      } else if (hp < 100 && !settings.combat.autoHeal && !this.state.flags.healthWarned) {
        this.state.flags.healthWarned = true;
        this.notify("warning", "Auto Heal Off", "Auto Heal is currently disabled.", 3200);
      }
    }

    // 2. Auto Scuba (River Detection — uses server-confirmed player.hat)
    if (settings.combat.autoScuba && !this.state.flags.breakingTrap && !this.state.flags.fastBreaking) {
      const inRiver = isInRiver(this.state.player.y);
      if (inRiver && this.state.player.hat !== Hats.SCUBA) {
        if (!this.state.flags.inRiverScuba) {
          this.state.flags.preScubaHat = this.state.player.hat || this.state.player.savedHat || Hats.CRYSTAL;
        }
        if (this.protocol.equipHat(Hats.SCUBA)) {
          this.state.flags.inRiverScuba = true;
        }
      } else if (!inRiver && this.state.flags.inRiverScuba) {
        if (this.protocol.equipHat(this.state.flags.preScubaHat || Hats.CRYSTAL)) {
          this.state.flags.inRiverScuba = false;
        }
      }
    }

    // 3. Auto Jungle on Low HP (uses server-confirmed player.hat)
    if (
      settings.combat.autoJungle &&
      !this.state.flags.breakingTrap &&
      !this.state.flags.fastBreaking &&
      !this.state.flags.inRiverScuba
    ) {
      if (hp <= 65 && this.state.player.hat !== Hats.JUNGLE) {
        if (!this.state.flags.inJungleRegen) {
          this.state.flags.preJungleHat = this.state.player.hat || this.state.player.savedHat || Hats.CRYSTAL;
        }
        if (this.protocol.equipHat(Hats.JUNGLE)) {
          this.state.flags.inJungleRegen = true;
        }
      } else if (hp >= 95 && this.state.flags.inJungleRegen) {
        if (this.protocol.equipHat(this.state.flags.preJungleHat || Hats.CRYSTAL)) {
          this.state.flags.inJungleRegen = false;
        }
      }
    }

    if (isLegit) return;

    // 4. Auto Boost Chase (uses server-confirmed player.hat)
    if (
      settings.combat.autoBoostChase &&
      enemy &&
      !this.state.flags.breakingTrap &&
      !this.state.flags.fastBreaking &&
      !this.state.flags.inRiverScuba &&
      !this.state.flags.inJungleRegen
    ) {
      if (nearDist > 220 && nearDist < 650 && this.state.player.hat !== Hats.BOOST) {
        if (this.protocol.equipHat(Hats.BOOST)) {
          this.state.flags.inBoostChase = true;
        }
      } else if (nearDist <= 185 && this.state.flags.inBoostChase) {
        if (this.protocol.equipHat(Hats.CRYSTAL)) {
          this.state.flags.inBoostChase = false;
        }
      }
    }

    // 5. Anti-Sync / Anti-Insta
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

    // 6. Anti-Fireball (places platform toward incoming fireball)
    if (settings.combat.antiFireball && !this.state.flags.antiFireballCooldown) {
      for (const ent of this.state.entities.values()) {
        if (ent.type === RawEntityType.FIREBALL && origin.distanceTo(ent) < 170) {
          this.state.flags.antiFireballCooldown = true;
          this.protocol.place(ItemType.PLATFORM, origin.angleTo(ent));
          setTimeout(() => {
            this.state.flags.antiFireballCooldown = false;
          }, 400);
          break;
        }
      }
    }

    // 7. Auto Break Trap + Anti-Trap Defense Ring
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

        if (settings.combat.antiTrapRing && enemy && nearDist < 220 && !this.state.flags.antiTrapRingCooldown) {
          this.state.flags.antiTrapRingCooldown = true;
          this.protocol.place(ItemType.TRAP, nearAngle);
          this.protocol.place(ItemType.SPIKE, nearAngle + 0.55);
          setTimeout(() => {
            this.state.flags.antiTrapRingCooldown = false;
          }, 160);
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

    // 8. Naginata / Melee Sync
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

    // 9. Musket Sync (with GameMath velocity prediction)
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

    // 10. Auto Turret
    if (
      settings.combat.autoTurret &&
      enemy &&
      nearDist <= 300 &&
      !this.state.flags.breakingTrap &&
      !this.state.flags.autoTurretCooldown
    ) {
      this.state.flags.autoTurretCooldown = true;
      this.protocol.place(ItemType.TURRET, nearAngle);
      setTimeout(() => {
        this.state.flags.autoTurretCooldown = false;
      }, 1600);
    }

    // 11. Auto Placer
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

    // 12. Auto Break My Obj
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

    // 13. Auto Mill
    if (settings.combat.autoMill && !this.state.flags.autoMillCooldown) {
      if (this.state.flags.lastMoveX < 0 || this.state.flags.lastMoveY < 0) {
        this.state.flags.lastMoveX = this.state.player.x;
        this.state.flags.lastMoveY = this.state.player.y;
      } else {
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
    }

    // 14. Auto Chat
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

  executeSpikeCircle(): void {
    const settings = this.getSettings();
    if (settings.combat.legitMode || !this.state.player.alive) return;
    const base = this.state.nearestEnemy
      ? Math.atan2(this.state.nearestEnemy.y - this.state.player.y, this.state.nearestEnemy.x - this.state.player.x)
      : this.state.mouse.angle;
    const offsets = [0, Math.PI / 2, Math.PI, (Math.PI * 3) / 2];
    offsets.forEach((off, idx) => {
      setTimeout(() => {
        this.protocol.place(ItemType.SPIKE, base + off);
      }, idx * 28);
    });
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
