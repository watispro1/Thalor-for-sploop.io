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

  // Priority & mutual-exclusion timers (prevents multiple combat modules fighting on the same tick)
  private healLoopActive = false;
  private readonly recentHealTimes: number[] = [];
  private lastHealAt = 0;
  private actionBusyUntil = 0;
  private manualHatLockUntil = 0;
  private lastTrapSwingAt = 0;
  private activeAutoHatSource: "none" | "trap" | "scuba" | "jungle" | "boost" | "sync" = "none";
  private autoHatRestoreSince = 0;

  // Trap escape state machine (sticky + hysteresis so it never flickers in/out of "trapped")
  private trapSession: {
    id: number;
    startedAt: number;
    ringPlaced: number;
    lastRingAt: number;
  } | null = null;
  private spikeTargetId: number | null = null;
  private spikeTargetUntil = 0;

  /** Trap detection radius on entry (matches Dsync) and the looser radius used to stay "trapped". */
  static readonly TRAP_ENTER_DIST = 60;
  static readonly TRAP_EXIT_DIST = 95;
  static readonly TRAP_SPIKE_DIST = 100;
  static readonly TRAP_SWING_MS = 260;
  static readonly TRAP_RING_MAX = 2;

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

  /** Call when user manually equips a hat so AutoHats don't immediately overwrite it. */
  notifyManualHatEquip(lockMs = 2500): void {
    this.manualHatLockUntil = performance.now() + lockMs;
    this.activeAutoHatSource = "none";
  }

  private isActionLocked(now: number): boolean {
    return now < this.actionBusyUntil;
  }

  private lockAction(ms: number): void {
    this.actionBusyUntil = Math.max(this.actionBusyUntil, performance.now() + ms);
  }

  private isUserBusy(): boolean {
    return this.activeMacros.size > 0 || this.state.flags.fastBreaking || this.state.keysDown.lmb;
  }

  /** Returns true if eating now stays safely under Sploop.io's Clown Hat threshold. */
  private canEatSafely(now: number, settings: ThalorSettings): boolean {
    if (!settings.combat.antiClownHeal) return true;
    const cutoff = now - 1050;
    while (this.recentHealTimes.length && this.recentHealTimes[0]! < cutoff) {
      this.recentHealTimes.shift();
    }
    const minSpacing = Math.max(95, (Number(settings.combat.autoHealDelay) || 145) - 25);
    if (now - this.lastHealAt < minSpacing) return false;
    // Cap to max 4 heals per ~1.05s to avoid Sploop.io Clown Hat
    return this.recentHealTimes.length < 4;
  }

  private performSafeHeal(): boolean {
    const now = performance.now();
    const settings = this.getSettings();
    if (!this.canEatSafely(now, settings)) return false;
    this.lastHealAt = now;
    this.recentHealTimes.push(now);
    this.lockAction(85);
    this.protocol.place(ItemType.FOOD, this.state.mouse.angle);
    return true;
  }

  private startHealLoop(): void {
    if (this.healLoopActive) return;
    this.healLoopActive = true;

    const settings0 = this.getSettings();
    const hp0 = this.state.player.health;
    const baseDelay = Math.max(95, Math.min(260, Number(settings0.combat.autoHealDelay) || 145));
    // Humanized initial reaction delay (never 0ms — instant 0ms eats trigger Clown Hat!)
    const initialDelay = settings0.combat.legitMode
      ? Math.floor(130 + Math.random() * 80)
      : settings0.combat.antiClownHeal
        ? Math.floor((hp0 < 40 ? Math.max(95, baseDelay - 35) : baseDelay - 15) + Math.random() * 32)
        : Math.floor(70 + Math.random() * 25);

    const step = () => {
      const settings = this.getSettings();
      const hp = this.state.player.health;
      if (!this.state.player.alive) {
        this.healLoopActive = false;
        return;
      }
      const isLegit = settings.combat.legitMode;
      const shouldHeal = isLegit
        ? settings.combat.legitAutoHeal && hp <= 65
        : settings.combat.autoHeal && hp <= 95;

      if (!shouldHeal) {
        this.healLoopActive = false;
        return;
      }

      this.performSafeHeal();

      const cfgDelay = Math.max(95, Math.min(260, Number(settings.combat.autoHealDelay) || 145));
      const jitter = Math.floor((Math.random() - 0.5) * 36);
      let nextDelay = cfgDelay + jitter;
      if (isLegit) {
        nextDelay = Math.floor(150 + Math.random() * 90);
      } else if (hp < 40) {
        nextDelay = Math.max(105, cfgDelay - 25) + Math.floor(Math.random() * 24);
      } else if (hp < 75) {
        nextDelay = Math.max(125, cfgDelay - 10) + Math.floor(Math.random() * 28);
      } else {
        nextDelay = Math.max(155, cfgDelay + 25) + Math.floor(Math.random() * 35);
      }
      setTimeout(step, Math.max(95, nextDelay));
    };

    setTimeout(step, initialDelay);
  }

  /**
   * Single Hat Priority Arbiter — chooses at most ONE hat per tick so
   * Trap-Break Demolist, Auto Scuba, Auto Jungle, Auto Boost, and manual hotkeys never fight.
   */
  private evaluateAutoHat(
    now: number,
    settings: ThalorSettings,
    enemy: TrackedEntity | null,
    nearDist: number,
    hp: number,
    trapped: boolean,
  ): void {
    if (this.state.flags.fastBreaking || now < this.manualHatLockUntil) return;

    let desiredSource: "none" | "trap" | "scuba" | "jungle" | "boost" = "none";
    let desiredHat: number | null = null;

    if (trapped && settings.combat.autoBreakTrap && !settings.combat.legitMode) {
      desiredSource = "trap";
      desiredHat = Hats.DEMOLIST;
    } else if (settings.combat.autoScuba && isInRiver(this.state.player.y)) {
      desiredSource = "scuba";
      desiredHat = Hats.SCUBA;
    } else if (settings.combat.autoJungle && hp <= 60) {
      desiredSource = "jungle";
      desiredHat = Hats.JUNGLE;
    } else if (
      !settings.combat.legitMode &&
      settings.combat.autoBoostChase &&
      enemy &&
      nearDist > 230 &&
      nearDist < 650 &&
      hp >= 75
    ) {
      desiredSource = "boost";
      desiredHat = Hats.BOOST;
    }

    if (desiredHat !== null) {
      this.autoHatRestoreSince = 0;
      if (this.state.player.hat !== desiredHat) {
        // Respect the real 1.5s server cooldown: forced swaps inside it are silently ignored
        // by the server, which used to leave the client spamming hat packets every tick.
        if (this.protocol.hatReady()) {
          this.protocol.equipHat(desiredHat, true, false);
        }
      }
      this.activeAutoHatSource = desiredSource;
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
      if (now - this.autoHatRestoreSince > 6000) {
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

  /** Returns the hostile trap we're stuck in (sticky until it breaks or we leave it), or null. */
  private detectTrap(origin: Vec2): TrackedEntity | null {
    if (this.trapSession) {
      const ent = this.state.entities.get(this.trapSession.id);
      if (
        ent &&
        ent.type === RawEntityType.TRAP &&
        !isAlly(this.state, ent) &&
        origin.distanceTo(ent) <= CombatEngine.TRAP_EXIT_DIST
      ) {
        return ent;
      }
      return null;
    }
    let best: TrackedEntity | null = null;
    let bestD = CombatEngine.TRAP_ENTER_DIST;
    for (const ent of this.state.entities.values()) {
      if (ent.type !== RawEntityType.TRAP || isAlly(this.state, ent)) continue;
      const d = origin.distanceTo(ent);
      if (d < bestD) {
        bestD = d;
        best = ent;
      }
    }
    return best;
  }

  /** Nearest hostile spike that can hurt us while trapped (sticky target for ~700ms to stop aim flicker). */
  private detectLethalSpike(origin: Vec2, now: number): TrackedEntity | null {
    if (this.spikeTargetId !== null && now < this.spikeTargetUntil) {
      const ent = this.state.entities.get(this.spikeTargetId);
      if (ent && origin.distanceTo(ent) < CombatEngine.TRAP_SPIKE_DIST + 10) return ent;
    }
    let best: TrackedEntity | null = null;
    let bestD = CombatEngine.TRAP_SPIKE_DIST;
    for (const ent of this.state.entities.values()) {
      if (
        ent.type !== RawEntityType.SPIKE &&
        ent.type !== RawEntityType.HARD_SPIKE &&
        ent.type !== RawEntityType.WOOD_SPIKE
      ) continue;
      if (isAlly(this.state, ent)) continue;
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

  /** Best weapon slot for breaking structures: Hammer secondary if owned, otherwise primary. */
  private getBreakSlot(): number {
    const sec = this.state.itemBar.secondary;
    return sec === 15 ? ItemType.SECONDARY : ItemType.PRIMARY;
  }

  private endTrapSession(): void {
    if (!this.trapSession) return;
    this.trapSession = null;
    this.spikeTargetId = null;
    this.state.flags.breakingTrap = false;
    this.state.flags.trapId = null;
    // Restore main weapon once (not every swing)
    this.protocol.restoreWeapon(false);
  }

  /** True while the trap-escape routine owns the weapon. */
  isTrapped(): boolean {
    return this.trapSession !== null;
  }

  tick(): void {
    if (!this.state.player.alive) {
      this.trapSession = null;
      this.spikeTargetId = null;
      this.activeAutoHatSource = "none";
      return;
    }

    const now = performance.now();
    const settings = this.getSettings();
    const enemy = this.state.nearestEnemy;
    const origin = new Vec2(this.state.player.x, this.state.player.y);
    const nearDist = enemy ? origin.distanceTo(enemy) : Infinity;
    const nearAngle = enemy ? origin.angleTo(enemy) : this.state.mouse.angle;
    const hp = this.state.player.health;
    const isLegit = settings.combat.legitMode;

    // Detect if trapped in an ENEMY trap (own/clan traps are ignored via owner sid)
    let enemyTrap: TrackedEntity | null = null;
    let lethalSpike: TrackedEntity | null = null;
    if (!isLegit && settings.combat.autoBreakTrap) {
      enemyTrap = this.detectTrap(origin);
      if (enemyTrap) lethalSpike = this.detectLethalSpike(origin, now);
    }
    if (!enemyTrap && this.trapSession) {
      this.endTrapSession();
    }

    // Run unified Hat Priority Arbiter (never fights itself)
    this.evaluateAutoHat(now, settings, enemy, nearDist, hp, Boolean(enemyTrap));

    // =========================================================================
    // PRIORITY 1: SURVIVAL (Anti-Sync & AutoHeal) — Anti-Clown spaced timing
    // =========================================================================
    if (!isLegit && settings.combat.antiSync && enemy && nearDist <= 185 && hp <= 55 && !this.state.flags.antiSyncCooldown) {
      this.state.flags.antiSyncCooldown = true;
      this.lockAction(120);
      // Space emergency heals (never 0ms double-eat, which triggers instant Clown Hat)
      const firstDelay = settings.combat.antiClownHeal ? Math.floor(90 + Math.random() * 25) : 35;
      setTimeout(() => {
        if (!this.state.player.alive || this.state.player.health > 85) return;
        this.performSafeHeal();
        if (this.state.player.health <= 45) {
          setTimeout(() => {
            if (this.state.player.alive && this.state.player.health <= 70) {
              this.performSafeHeal();
            }
          }, Math.floor(145 + Math.random() * 30));
        }
      }, firstDelay);
      this.notify("warning", "Anti-Sync", "Blocked insta-kill burst!", 1600);
      setTimeout(() => {
        this.state.flags.antiSyncCooldown = false;
      }, 420);
      return;
    }

    if (isLegit) {
      if (settings.combat.legitAutoHeal && hp <= 65) {
        this.startHealLoop();
      }
      return;
    }

    if (settings.combat.autoHeal && hp <= 95) {
      this.startHealLoop();
    } else if (hp >= 100) {
      this.state.flags.healthWarned = false;
    } else if (hp < 100 && !settings.combat.autoHeal && !this.state.flags.healthWarned) {
      this.state.flags.healthWarned = true;
      this.notify("warning", "Auto Heal Off", "Auto Heal is currently disabled.", 3200);
    }

    // If an action lock is active (e.g. mid-heal or mid-combo), stop here
    if (this.isActionLocked(now)) return;

    // =========================================================================
    // PRIORITY 2: ANTI-FIREBALL
    // =========================================================================
    if (settings.combat.antiFireball && !this.state.flags.antiFireballCooldown) {
      for (const ent of this.state.entities.values()) {
        if (ent.type === RawEntityType.FIREBALL && origin.distanceTo(ent) < 170) {
          this.state.flags.antiFireballCooldown = true;
          this.lockAction(120);
          this.protocol.place(ItemType.PLATFORM, origin.angleTo(ent));
          setTimeout(() => {
            this.state.flags.antiFireballCooldown = false;
          }, 420);
          return;
        }
      }
    }

    // =========================================================================
    // PRIORITY 3: AUTO BREAK TRAP (calm, exclusive weapon ownership while trapped)
    // =========================================================================
    if (enemyTrap) {
      const targetObj = lethalSpike || enemyTrap;
      const breakAngle = origin.angleTo(targetObj);
      this.state.flags.trapId = enemyTrap.id;

      if (!this.trapSession || this.trapSession.id !== enemyTrap.id) {
        const isNew = !this.trapSession;
        this.trapSession = { id: enemyTrap.id, startedAt: now, ringPlaced: 0, lastRingAt: 0 };
        this.state.flags.breakingTrap = true;
        // Give the very first swing a short humanized delay instead of panicking instantly
        this.lastTrapSwingAt = now - CombatEngine.TRAP_SWING_MS + 90;
        if (isNew) {
          this.notify(
            lethalSpike ? "warning" : "info",
            "Auto Break",
            lethalSpike ? "Breaking enemy spike first, then trap!" : "Breaking enemy trap...",
            1600,
          );
        }
      }
      const session = this.trapSession;

      // Defensive traps toward a nearby enemy: capped per trap session, never spammed
      if (
        settings.combat.antiTrapRing &&
        enemy &&
        nearDist < 200 &&
        session.ringPlaced < CombatEngine.TRAP_RING_MAX &&
        now - session.lastRingAt >= 450 &&
        now - session.startedAt >= 120
      ) {
        const offset = session.ringPlaced === 0 ? 0 : 0.6;
        session.ringPlaced++;
        session.lastRingAt = now;
        this.lockAction(100);
        this.protocol.place(ItemType.TRAP, nearAngle + offset);
        return;
      }

      // Hold the break weapon (only re-select if a heal/placement switched it) and swing on a steady cadence.
      // No per-swing weapon restore: swapping every swing resets weapon reload and never breaks the trap.
      // If the player is swinging manually, let them aim (we still keep Demolist + heals running).
      const manualSwing = this.state.keysDown.lmb || this.state.flags.fastBreaking;
      if (!manualSwing && now - this.lastTrapSwingAt >= CombatEngine.TRAP_SWING_MS) {
        this.lastTrapSwingAt = now;
        this.protocol.selectSlot(this.getBreakSlot(), false);
        this.protocol.hit(breakAngle);
      }
      return; // Exclusive while trapped
    }

    // Yield all lower-priority automations while user is manually swinging, fast-breaking, or holding a macro
    if (this.isUserBusy()) return;

    // =========================================================================
    // PRIORITY 4: FINISHERS (Naginata Sync / Musket Sync) — at most ONE per tick
    // =========================================================================
    if (
      settings.combat.naginataSync &&
      enemy &&
      hp >= 55 &&
      enemy.health <= 65 &&
      nearDist <= 165 &&
      !this.state.flags.hitSyncCooldown
    ) {
      this.state.flags.hitSyncCooldown = true;
      this.lockAction(180);
      this.protocol.selectSlot(ItemType.PRIMARY, true);
      if (this.protocol.hatReady() && this.state.player.hat !== Hats.BERSERKER) {
        // Temporary hat: don't overwrite savedHat; the hat arbiter restores it once cooldown allows
        this.protocol.equipHat(Hats.BERSERKER, true, false);
        this.activeAutoHatSource = "sync";
      }
      this.protocol.hit(nearAngle);
      setTimeout(() => {
        this.state.flags.hitSyncCooldown = false;
      }, 750);
      return;
    }

    if (
      settings.combat.musketSync &&
      hasSecondaryWeapon(this.state) &&
      enemy &&
      hp >= 55 &&
      enemy.health <= 49 &&
      nearDist <= 950 &&
      !this.state.flags.shotSyncCooldown
    ) {
      this.state.flags.shotSyncCooldown = true;
      this.lockAction(160);
      const aimDir = computeAimAngle(this.state, settings, enemy, 28);
      this.protocol.selectSlot(ItemType.SECONDARY, true);
      this.protocol.hit(aimDir);
      this.protocol.restoreWeapon(true);
      setTimeout(() => {
        this.state.flags.shotSyncCooldown = false;
      }, 1400);
      return;
    }

    // =========================================================================
    // PRIORITY 5: OFFENSIVE PLACEMENT (Auto Placer OR Auto Turret, never both)
    // =========================================================================
    if (
      settings.combat.autoPlacer &&
      enemy &&
      hp >= 65 &&
      nearDist <= 200 &&
      !this.state.flags.autoPlacerCooldown
    ) {
      this.state.flags.autoPlacerCooldown = true;
      this.lockAction(130);
      let enemyInMyTrap = false;
      for (const ent of this.state.entities.values()) {
        if (ent.type === RawEntityType.TRAP && isAlly(this.state, ent) && Math.hypot(ent.x - enemy.x, ent.y - enemy.y) < 60) {
          enemyInMyTrap = true;
          break;
        }
      }
      if (enemyInMyTrap) {
        this.protocol.place(ItemType.SPIKE, nearAngle + (Math.random() - 0.5) * 0.7);
      } else {
        this.protocol.place(ItemType.TRAP, nearAngle);
      }
      setTimeout(() => {
        this.state.flags.autoPlacerCooldown = false;
      }, Math.max(90, 1000 / settings.combat.placementCps));
      return;
    }

    if (
      settings.combat.autoTurret &&
      enemy &&
      hp >= 70 &&
      nearDist <= 300 &&
      !this.state.flags.autoTurretCooldown
    ) {
      this.state.flags.autoTurretCooldown = true;
      this.lockAction(150);
      this.protocol.place(ItemType.TURRET, nearAngle);
      setTimeout(() => {
        this.state.flags.autoTurretCooldown = false;
      }, 1800);
      return;
    }

    // =========================================================================
    // PRIORITY 6: PASSIVE / OUT-OF-COMBAT (Auto Mill, Auto Break My Obj)
    // =========================================================================
    const isSafe = nearDist >= 360 && hp >= 85;
    if (isSafe && settings.combat.autoMill && !this.state.flags.autoMillCooldown) {
      if (this.state.flags.lastMoveX < 0 || this.state.flags.lastMoveY < 0) {
        this.state.flags.lastMoveX = this.state.player.x;
        this.state.flags.lastMoveY = this.state.player.y;
      } else {
        const moved = Math.hypot(
          this.state.player.x - this.state.flags.lastMoveX,
          this.state.player.y - this.state.flags.lastMoveY,
        );
        if (moved > 95) {
          this.state.flags.autoMillCooldown = true;
          this.lockAction(140);
          const backAngle = Math.atan2(
            this.state.flags.lastMoveY - this.state.player.y,
            this.state.flags.lastMoveX - this.state.player.x,
          );
          this.state.flags.lastMoveX = this.state.player.x;
          this.state.flags.lastMoveY = this.state.player.y;
          this.protocol.place(ItemType.WINDMILL, backAngle);
          setTimeout(() => {
            this.state.flags.autoMillCooldown = false;
          }, 450);
          return;
        }
      }
    }

    if (isSafe && settings.combat.autoBreakMyObj && nearDist >= 480) {
      for (const ent of this.state.entities.values()) {
        if (!isAlly(this.state, ent)) continue;
        const isTrapOrSpike =
          ent.type === RawEntityType.TRAP ||
          ent.type === RawEntityType.SPIKE ||
          ent.type === RawEntityType.HARD_SPIKE ||
          ent.type === RawEntityType.WOOD_SPIKE;
        if (isTrapOrSpike && origin.distanceTo(ent) <= 150) {
          this.lockAction(200);
          this.protocol.selectSlot(hasSecondaryWeapon(this.state) ? ItemType.SECONDARY : ItemType.PRIMARY, true);
          this.protocol.hit(origin.angleTo(ent));
          this.protocol.restoreWeapon(true);
          return;
        }
      }
    }

    // Passive Auto Chat (doesn't touch weapon/hat slots)
    if (settings.misc.autoChat && !this.state.flags.autoChatCooldown) {
      const msgs = settings.misc.autoChatMessages.filter((m) => m && m.trim().length > 0);
      if (msgs.length > 0) {
        this.state.flags.autoChatCooldown = true;
        this.protocol.chat(msgs[this.state.flags.autoChatIndex % msgs.length]!);
        this.state.flags.autoChatIndex++;
        setTimeout(() => {
          this.state.flags.autoChatCooldown = false;
        }, 2400);
      }
    }
  }

  executeSpikeInsta(): void {
    const settings = this.getSettings();
    if (settings.combat.legitMode || !this.state.player.alive) return;
    this.lockAction(220);
    this.notifyManualHatEquip(600);
    const dir = computeAimAngle(this.state, settings, this.state.nearestEnemy, 35);
    if (this.state.player.hat !== Hats.BERSERKER) {
      this.protocol.equipHat(Hats.BERSERKER, true, false);
      this.activeAutoHatSource = "sync"; // arbiter restores savedHat once the 1.5s cooldown passes
    }
    this.protocol.selectSlot(ItemType.PRIMARY, true);
    this.protocol.hit(dir);
    setTimeout(() => {
      this.protocol.place(ItemType.SPIKE, dir);
    }, 55);
  }

  executeSpikeCircle(): void {
    const settings = this.getSettings();
    if (settings.combat.legitMode || !this.state.player.alive) return;
    this.lockAction(220);
    const base = this.state.nearestEnemy
      ? Math.atan2(this.state.nearestEnemy.y - this.state.player.y, this.state.nearestEnemy.x - this.state.player.x)
      : this.state.mouse.angle;
    const offsets = [0, Math.PI / 2, Math.PI, (Math.PI * 3) / 2];
    offsets.forEach((off, idx) => {
      setTimeout(() => {
        this.protocol.place(ItemType.SPIKE, base + off);
      }, idx * 32);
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
