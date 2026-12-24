import { GameMath, Vec2 } from "sploop.io-api";
import { Hats, ItemType, RawEntityType } from "./constants.js";
import type { SploopProtocolAdapter, ThalorState, TrackedEntity } from "./protocol.js";
import { hasSecondaryWeapon, isAlly, isEnemyInAllyTrap } from "./protocol.js";
import type { ThalorSettings } from "./settings/index.js";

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
  private lastHealAt = -Infinity;
  private lastAimSentAt = 0;
  private lastTickHp = 100;
  private actionBusyUntil = 0;
  private manualHatLockUntil = 0;
  private lastTrapSwingAt = 0;
  private activeAutoHatSource: "none" | "trap" | "scuba" | "immunity" | "jungle" | "boost" | "sync" = "none";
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
  static readonly TRAP_SWING_MS = 200;
  static readonly TRAP_RING_MAX = 3;
  /** Distance from player center to where a placed object lands, and min clearance to other entities. */
  static readonly PLACE_OFFSET = 85;
  static readonly PLACE_BLOCK_DIST = 72;
  private holdingAttack = false;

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
  notifyManualHatEquip(lockMs = 1600): void {
    this.manualHatLockUntil = performance.now() + lockMs;
    this.activeAutoHatSource = "none";
  }

  private isActionLocked(now: number): boolean {
    return now < this.actionBusyUntil;
  }

  private lockAction(ms: number): void {
    this.actionBusyUntil = Math.max(this.actionBusyUntil, performance.now() + ms);
  }

  /**
   * True while the player is manually driving a build/heal macro or fast-breaking.
   * Holding LEFT CLICK (your normal attack) and Bullspam deliberately do NOT count: combat
   * automation (finishers, Aimbot, Auto Place) must keep working while you're swinging.
   */
  private isUserBusy(): boolean {
    if (this.state.flags.fastBreaking) return true;
    for (const id of this.activeMacros.keys()) {
      if (id !== "bullspam") return true;
    }
    return false;
  }

  /** True while Space/LMB Bullspam is running (hat-swapping finishers must stand down). */
  isBullspamming(): boolean {
    return this.activeMacros.has("bullspam");
  }

  /**
   * Sploop shame rule: eating within 1 server tick (~100-115ms) of taking damage triggers a shame point.
   * Keep SHAME_GAP_MS = 140ms (safe) and TICK_SHAME_MS = 115ms (hard 1-tick floor when antiClownHeal is ON).
   */
  static readonly SHAME_GAP_MS = 140;
  static readonly TICK_SHAME_MS = 115;
  private shameEstimate = 0;
  private lastShameDecayAt = 0;
  private lastRecordedDmgAt = 0;
  private readonly recentDamageTimes: number[] = [];

  private recordDamageIfNew(now: number): void {
    const dmgAt = this.state.flags.lastDamageAt;
    if (dmgAt > this.lastRecordedDmgAt) {
      this.lastRecordedDmgAt = dmgAt;
      this.recentDamageTimes.push(dmgAt);
    }
    const cutoff = now - 900;
    while (this.recentDamageTimes.length && this.recentDamageTimes[0]! < cutoff) {
      this.recentDamageTimes.shift();
    }
  }

  private isUnderHitSpam(now: number): boolean {
    this.recordDamageIfNew(now);
    return this.recentDamageTimes.length >= 2;
  }

  /** Returns up to `count` distinct free placement angles around `base`, spaced >= minSep rad apart. */
  findFreePlacementAngles(
    origin: Vec2,
    base: number,
    count: number,
    maxSpread = 1.4,
    minSep = 0.45,
  ): number[] {
    const steps = [0, 0.48, -0.48, 0.96, -0.96, 1.38, -1.38, 1.85, -1.85, Math.PI];
    const picked: number[] = [];
    for (const off of steps) {
      if (picked.length >= count) break;
      if (Math.abs(off) > maxSpread) continue;
      const cand = base + off;
      if (!this.isPlacementFree(origin, cand)) continue;
      const tooClose = picked.some((p) => {
        const d = Math.abs(Math.atan2(Math.sin(cand - p), Math.cos(cand - p)));
        return d < minSep;
      });
      if (!tooClose) picked.push(cand);
    }
    return picked;
  }

  /** Computes Lovey Mod damage-scaled heal delay (ms). */
  getLoveyHealDelay(hp: number): number {
    const dmgTaken = Math.max(0, 100 - hp);
    if (dmgTaken >= 70) return Math.max(20, 100 - dmgTaken);
    if (dmgTaken >= 40) return 77;
    return 110;
  }

  /** ms until eating is safe (0 = safe now). */
  private msUntilSafeEat(now: number, settings: ThalorSettings): number {
    const mode = settings.combat.healMode || "hybrid";
    if (!settings.combat.antiClownHeal || mode === "lovey") return 0;
    this.recordDamageIfNew(now);
    const cutoff = now - 1050;
    while (this.recentHealTimes.length && this.recentHealTimes[0]! < cutoff) {
      this.recentHealTimes.shift();
    }
    // Shame decays slowly over time
    if (this.shameEstimate > 0 && now - this.lastShameDecayAt > 3000) {
      this.shameEstimate--;
      this.lastShameDecayAt = now;
    }
    const baseCfg = Number(settings.combat.autoHealDelay) || 145;
    const minSpacing = mode === "hybrid" ? Math.max(70, Math.min(110, baseCfg - 45)) : Math.max(95, baseCfg - 25);
    let wait = Math.max(0, this.lastHealAt + minSpacing - now);
    // Cap to max 4 heals per ~1.05s
    if (this.recentHealTimes.length >= 4) {
      wait = Math.max(wait, this.recentHealTimes[0]! + 1050 - now);
    }
    // Never eat within 1 server tick (~115ms) of taking damage when Anti-Clown is ON.
    // Waived only at true 1-hit death range (HP <= 25) while shame budget allows.
    const sinceDmg = now - this.state.flags.lastDamageAt;
    const hardFloor = mode === "hybrid" ? CombatEngine.TICK_SHAME_MS : CombatEngine.SHAME_GAP_MS;
    const criticalEmergency = this.state.player.health <= 25 && this.shameEstimate < 3;
    if (sinceDmg < hardFloor && !criticalEmergency) {
      wait = Math.max(wait, hardFloor - sinceDmg);
    }
    return wait;
  }

  /** Returns true if eating now stays safely under Sploop.io's shame / Clown Hat threshold. */
  private canEatSafely(now: number, settings: ThalorSettings): boolean {
    return this.msUntilSafeEat(now, settings) <= 0;
  }

  private performSafeHeal(): boolean {
    const now = performance.now();
    const settings = this.getSettings();
    if (!this.canEatSafely(now, settings)) return false;
    if (now - this.state.flags.lastDamageAt < CombatEngine.SHAME_GAP_MS) {
      this.shameEstimate++; // emergency eat inside the gap
      this.lastShameDecayAt = now;
    } else if (this.shameEstimate > 0) {
      this.shameEstimate--; // clean heals remove shame
    }
    this.lastHealAt = now;
    this.recentHealTimes.push(now);
    this.lockAction(85);
    this.holdingAttack = false; // place() releases the attack; trap escape resumes next tick
    this.protocol.place(ItemType.FOOD, this.state.mouse.angle);
    return true;
  }

  private startHealLoop(): void {
    if (this.healLoopActive) return;
    this.healLoopActive = true;

    const settings0 = this.getSettings();
    const hp0 = this.state.player.health;
    const now0 = performance.now();
    const mode0 = settings0.combat.healMode || "hybrid";
    const baseDelay = Math.max(95, Math.min(260, Number(settings0.combat.autoHealDelay) || 145));
    const urgentHitSpam = hp0 <= 42 && this.isUnderHitSpam(now0) && !settings0.combat.legitMode;
    // Never eat at 0ms (same tick = instant shame!) when antiClownHeal is ON
    const initialDelay =
      settings0.combat.legitMode
        ? Math.floor(130 + Math.random() * 80)
        : mode0 === "lovey" && !settings0.combat.antiClownHeal
          ? this.getLoveyHealDelay(hp0)
          : urgentHitSpam && !settings0.combat.antiClownHeal
            ? Math.floor(25 + Math.random() * 25)
            : mode0 === "hybrid"
              ? Math.max(CombatEngine.TICK_SHAME_MS, this.getLoveyHealDelay(hp0) + Math.floor(Math.random() * 22))
              : settings0.combat.antiClownHeal
                ? Math.floor((hp0 < 40 ? Math.max(CombatEngine.TICK_SHAME_MS, baseDelay - 25) : baseDelay - 15) + Math.random() * 28)
                : Math.floor(70 + Math.random() * 25);

    const step = () => {
      try {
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

        if (!this.performSafeHeal()) {
          // Not safe yet (shame gap / spacing): retry exactly when it opens instead of skipping a whole cycle
          const wait = this.msUntilSafeEat(performance.now(), settings);
          setTimeout(step, Math.max(15, wait + 4 + Math.floor(Math.random() * 12)));
          return;
        }

        const cfgDelay = Math.max(95, Math.min(260, Number(settings.combat.autoHealDelay) || 145));
        const healMode = settings.combat.healMode || "hybrid";
        const jitter = Math.floor((Math.random() - 0.5) * 36);
        let nextDelay = cfgDelay + jitter;
        if (isLegit) {
          nextDelay = Math.floor(150 + Math.random() * 90);
        } else if (healMode === "lovey") {
          nextDelay = this.getLoveyHealDelay(hp);
        } else if (healMode === "high_ping") {
          nextDelay = this.state.stats.ping >= 80 ? 195 : Math.max(65, this.getLoveyHealDelay(hp) + Math.floor(Math.random() * 20));
        } else if (healMode === "hybrid") {
          nextDelay = Math.max(65, this.getLoveyHealDelay(hp) + Math.floor(Math.random() * 20));
        } else if (hp <= 35 && (this.isTrapped() || (this.state.nearestEnemy && Math.hypot(this.state.nearestEnemy.x - this.state.player.x, this.state.nearestEnemy.y - this.state.player.y) <= 165))) {
          nextDelay = Math.max(95, cfgDelay - 30) + Math.floor(Math.random() * 18);
        } else if (hp < 40) {
          nextDelay = Math.max(105, cfgDelay - 25) + Math.floor(Math.random() * 24);
        } else if (hp < 75) {
          nextDelay = Math.max(125, cfgDelay - 10) + Math.floor(Math.random() * 28);
        } else {
          nextDelay = Math.max(155, cfgDelay + 25) + Math.floor(Math.random() * 35);
        }
        setTimeout(step, Math.max(healMode === "lovey" ? 20 : 65, nextDelay));
      } catch {
        this.healLoopActive = false;
      }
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
    if (this.state.flags.fastBreaking) return;

    const trapNeedsDemolist = trapped && settings.combat.autoBreakTrap && !settings.combat.legitMode;
    // Only trap DEMOLIST overrides a manual hat lock so you don't die in a trap after tapping a hat key
    if (!trapNeedsDemolist && now < this.manualHatLockUntil) return;

    let desiredSource: "none" | "trap" | "scuba" | "immunity" | "jungle" | "boost" = "none";
    let desiredHat: number | null = null;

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
      (enemy.hat === Hats.BERSERKER || enemy.hat === Hats.SPIKE_GEAR || hp <= 70 || this.isUnderHitSpam(now))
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
      if (this.state.player.hat !== desiredHat) {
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

  /** Best weapon slot for breaking structures (respects autoBreakWeapon; 'auto' uses Hammer 15 only, never Bow/Musket). */
  private getBreakSlot(): number {
    const pref = this.getSettings().combat.autoBreakWeapon || "auto";
    if (pref === "primary") return ItemType.PRIMARY;
    if (pref === "secondary" && hasSecondaryWeapon(this.state)) return ItemType.SECONDARY;
    const sec = this.state.itemBar.secondary;
    return sec === 15 ? ItemType.SECONDARY : ItemType.PRIMARY;
  }

  private endTrapSession(): void {
    if (!this.trapSession) return;
    this.trapSession = null;
    this.spikeTargetId = null;
    this.state.flags.breakingTrap = false;
    this.state.flags.trapId = null;
    if (this.holdingAttack) {
      this.holdingAttack = false;
      if (!this.state.keysDown.lmb) this.protocol.stopAttack();
    }
    // Lovey v0.4 Trap After Break (T_A_B): drop a protective trap (or spike if enemy is trapped) when breaking free
    const settings = this.getSettings();
    const enemy = this.state.nearestEnemy;
    if (
      !settings.combat.legitMode &&
      settings.combat.trapAfterBreak &&
      enemy &&
      !this.state.flags.antiTrapRingCooldown
    ) {
      const origin = new Vec2(this.state.player.x, this.state.player.y);
      const dist = origin.distanceTo(enemy);
      if (dist <= 220) {
        const angle = this.findFreePlacementAngle(origin, origin.angleTo(enemy), 0.9);
        if (angle !== null) {
          this.state.flags.antiTrapRingCooldown = true;
          const placeItem = isEnemyInAllyTrap(this.state, enemy) ? ItemType.SPIKE : ItemType.TRAP;
          this.protocol.place(placeItem, angle);
          setTimeout(() => {
            this.state.flags.antiTrapRingCooldown = false;
          }, 480);
          return;
        }
      }
    }
    // Restore main weapon once (not every swing)
    this.protocol.restoreWeapon(false);
  }

  /**
   * Can an object be placed at `angle`? Sploop rejects placements that overlap anything, so we check
   * the spot in front of the player against every known entity (buildings + players).
   */
  isPlacementFree(origin: Vec2, angle: number): boolean {
    const tx = origin.x + Math.cos(angle) * CombatEngine.PLACE_OFFSET;
    const ty = origin.y + Math.sin(angle) * CombatEngine.PLACE_OFFSET;
    if (tx < 30 || ty < 30 || tx > 9970 || ty > 9970) return false;
    for (const ent of this.state.entities.values()) {
      if (ent.id === this.state.player.id) continue;
      if (ent.type === RawEntityType.FIREBALL) continue;
      const block = ent.type === RawEntityType.PLAYER ? 62 : CombatEngine.PLACE_BLOCK_DIST;
      if (Math.hypot(ent.x - tx, ent.y - ty) < block) return false;
    }
    return true;
  }

  /** Nearest free placement angle to `base` within ±maxSpread radians, or null if fully blocked. */
  findFreePlacementAngle(origin: Vec2, base: number, maxSpread = Math.PI): number | null {
    const steps = [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05, 1.4, -1.4, 1.9, -1.9, 2.5, -2.5, Math.PI];
    for (const off of steps) {
      if (Math.abs(off) > maxSpread) continue;
      if (this.isPlacementFree(origin, base + off)) return base + off;
    }
    return null;
  }

  private runTrapEscape(
    now: number,
    settings: ThalorSettings,
    trap: TrackedEntity,
    lethalSpike: TrackedEntity | null,
    enemy: TrackedEntity | null,
    nearDist: number,
    nearAngle: number,
    canAutoBreak: boolean,
    origin: Vec2,
  ): void {
    this.state.flags.trapId = trap.id;
    if (!this.trapSession || this.trapSession.id !== trap.id) {
      const isNew = !this.trapSession;
      this.trapSession = { id: trap.id, startedAt: now, ringPlaced: 0, lastRingAt: 0 };
      this.state.flags.breakingTrap = canAutoBreak;
      this.lastTrapSwingAt = 0; // swing immediately — every ms in a trap counts
      if (isNew) {
        if (canAutoBreak) {
          this.notify(
            lethalSpike ? "warning" : "info",
            "Auto Break",
            lethalSpike ? "Breaking enemy spike first, then trap!" : "Breaking enemy trap...",
            1600,
          );
        } else if (!settings.combat.legitMode) {
          this.notify("warning", "Trapped", "Auto Break Trap is OFF — enable it in Combat.", 2600);
        }
      }
    }
    if (!canAutoBreak) return; // still suppress all auto-placing while trapped
    const session = this.trapSession;

    // Anti-Trap Defense Ring (Dsync+): max 2 defensive placements per trap session.
    // Places a TRAP toward a close enemy (or SPIKE fallback if trap arc is blocked and enemy <= 165px).
    // Returns cleanly after placing so we never double-swap in one tick.
    if (
      settings.combat.antiTrapRing &&
      !lethalSpike &&
      enemy &&
      nearDist < 220 &&
      !this.state.flags.antiTrapRingCooldown &&
      session.ringPlaced < CombatEngine.TRAP_RING_MAX &&
      now - session.startedAt >= 100 &&
      (session.lastRingAt === 0 || now - session.lastRingAt >= 480) &&
      this.state.player.health >= 40
    ) {
      let alreadyCovered = false;
      for (const ent of this.state.entities.values()) {
        if (ent.type !== RawEntityType.TRAP || !isAlly(this.state, ent)) continue;
        if (origin.distanceTo(ent) > 135) continue;
        const diff = Math.abs(Math.atan2(Math.sin(origin.angleTo(ent) - nearAngle), Math.cos(origin.angleTo(ent) - nearAngle)));
        if (diff < 0.7) {
          alreadyCovered = true;
          break;
        }
      }
      session.lastRingAt = now;
      if (!alreadyCovered) {
        // Lovey v0.4 degree+radius anti-trap tech: prefer direct enemy angle, else clean flanking/behind angles (z ± 90°, z + 180°)
        const trapAngle = origin.angleTo(trap);
        const flankCandidates = [
          trapAngle - Math.PI / 2,
          trapAngle + Math.PI / 2,
          trapAngle + Math.PI,
        ];
        const angle =
          this.findFreePlacementAngle(origin, nearAngle, 1.35) ??
          flankCandidates.find((a) => this.isPlacementFree(origin, a)) ??
          null;
        if (angle !== null) {
          session.ringPlaced++;
          this.state.flags.antiTrapRingCooldown = true;
          this.lockAction(85);
          this.protocol.place(ItemType.TRAP, angle);
          this.holdingAttack = false;
          setTimeout(() => {
            this.state.flags.antiTrapRingCooldown = false;
          }, 480);
          return;
        } else if (nearDist <= 165) {
          const spikeAngle = this.findFreePlacementAngle(origin, nearAngle, Math.PI);
          if (spikeAngle !== null) {
            session.ringPlaced++;
            this.state.flags.antiTrapRingCooldown = true;
            this.lockAction(85);
            this.protocol.place(ItemType.SPIKE, spikeAngle);
            this.holdingAttack = false;
            setTimeout(() => {
              this.state.flags.antiTrapRingCooldown = false;
            }, 480);
            return;
          }
          session.ringPlaced = CombatEngine.TRAP_RING_MAX;
        } else {
          session.ringPlaced = CombatEngine.TRAP_RING_MAX;
        }
      }
    }

    const breakSlot = this.getBreakSlot();
    const breakId = breakSlot === ItemType.SECONDARY ? this.state.itemBar.secondary : this.state.itemBar.primary;

    // If the player is holding LMB / Fast Break, let them aim manually — BUT still pull them
    // off a trap/spike/food onto their break weapon so they don't keep holding a buildable.
    if (this.state.keysDown.lmb || this.state.flags.fastBreaking) {
      if (this.state.player.weapon !== breakId) {
        this.protocol.selectSlot(breakSlot, true);
      }
      this.holdingAttack = false;
      return;
    }

    // Force-select break weapon whenever not confirmed held or when (re-)starting a swing.
    // Respects autoBreakSpike (Lovey A_B_S): breaks lethal spike first only when enabled.
    const target = settings.combat.autoBreakSpike && lethalSpike ? lethalSpike : trap;
    const breakAngle = origin.angleTo(target);
    const needsWeapon = this.state.player.weapon !== breakId;
    if (now - this.lastTrapSwingAt >= CombatEngine.TRAP_SWING_MS || !this.holdingAttack || needsWeapon) {
      const needsForce = !this.holdingAttack || needsWeapon;
      this.lastTrapSwingAt = now;
      if (needsForce) {
        // selectSlot() now sends both SELECT_BY_ID and SELECT_ITEM([0, slot])
        this.protocol.selectSlot(breakSlot, true);
      }
      this.protocol.attack(breakAngle);
      this.holdingAttack = true;
    } else {
      this.protocol.sendAngle(breakAngle);
    }
  }

  /** True while the trap-escape routine owns the weapon. */
  isTrapped(): boolean {
    return this.trapSession !== null;
  }

  tick(): void {
    if (!this.state.player.alive) {
      this.trapSession = null;
      this.spikeTargetId = null;
      this.holdingAttack = false;
      this.healLoopActive = false;
      this.lastTickHp = 100;
      this.shameEstimate = 0;
      this.lastRecordedDmgAt = 0;
      this.recentDamageTimes.length = 0;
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

    // Detect if trapped in an ENEMY trap (own/clan traps are ignored via owner sid).
    // Detection always runs so auto-placement never spams while trapped, even if Auto Break is off.
    const enemyTrap: TrackedEntity | null = this.detectTrap(origin);
    const lethalSpike: TrackedEntity | null = enemyTrap ? this.detectLethalSpike(origin, now) : null;
    const canAutoBreak = !isLegit && settings.combat.autoBreakTrap;
    if (!enemyTrap && this.trapSession) {
      this.endTrapSession();
    }

    // Run unified Hat Priority Arbiter (never fights itself)
    this.evaluateAutoHat(now, settings, enemy, nearDist, hp, Boolean(enemyTrap) && canAutoBreak);

    // =========================================================================
    // PRIORITY 1: SURVIVAL (Lovey-style 2-tier Anti-Sync & AutoHeal)
    // =========================================================================
    const bigHit = this.lastTickHp - hp >= 30;
    this.lastTickHp = hp;
    let antiSyncFired = false;
    const isCrystal = this.state.player.hat === Hats.CRYSTAL;
    if (
      !isLegit &&
      settings.combat.antiSync &&
      enemy &&
      nearDist <= 185 &&
      (hp <= 65 || (hp <= 50 && isCrystal)) &&
      !this.state.flags.antiSyncCooldown
    ) {
      antiSyncFired = true;
      this.state.flags.antiSyncCooldown = true;
      // Lovey v0.4 Anti-Sync: equip Crystal Gear to cut incoming burst damage — but never fight the Naginata
      // finisher window (it wants Berserker), your manual hat lock, or a Scuba/Immunity hat that is protecting you.
      const finisherWindow = settings.combat.naginataSync && enemy.health <= 65 && hp >= 55;
      const hatBusy =
        now < this.manualHatLockUntil ||
        this.activeAutoHatSource === "scuba" ||
        this.activeAutoHatSource === "immunity";
      if (!isCrystal && !finisherWindow && !hatBusy && this.protocol.hatReady() && !this.isTrapped()) {
        this.protocol.equipHat(Hats.CRYSTAL, true, false);
        this.activeAutoHatSource = "sync";
      }
      const isLoveyRaw = settings.combat.healMode === "lovey" || !settings.combat.antiClownHeal;
      // Tier 2 (HP <= 50): emergency burst; Tier 1 (HP 51–65): single fast heal
      if (isLoveyRaw && hp <= 50) {
        this.protocol.place(ItemType.FOOD, this.state.mouse.angle);
        this.protocol.place(ItemType.FOOD, this.state.mouse.angle);
      } else {
        setTimeout(() => {
          if (!this.state.player.alive || this.state.player.health > 88) return;
          this.performSafeHeal();
          if (hp <= 50 && this.state.player.alive && this.state.player.health <= 75) {
            setTimeout(() => {
              if (this.state.player.alive && this.state.player.health <= 80) {
                this.performSafeHeal();
              }
            }, isLoveyRaw ? 25 : 95);
          }
        }, isLoveyRaw ? 0 : Math.floor(20 + Math.random() * 20));
      }
      this.startHealLoop();
      this.notify("warning", "Anti-Sync", "Blocked insta-kill burst!", 1600);
      setTimeout(() => {
        this.state.flags.antiSyncCooldown = false;
      }, 420);
    }

    // Never eat on the same tick (0ms) that damage appeared — schedule after >1 server tick to avoid shame
    if (!antiSyncFired && bigHit && !isLegit && settings.combat.autoHeal && (settings.combat.healMode || "hybrid") !== "safe") {
      const waitMs =
        settings.combat.healMode === "lovey" && !settings.combat.antiClownHeal
          ? this.getLoveyHealDelay(hp)
          : Math.max(CombatEngine.TICK_SHAME_MS + 5, this.getLoveyHealDelay(hp));
      setTimeout(() => {
        if (this.state.player.alive && this.state.player.health <= 95) {
          this.performSafeHeal();
        }
      }, waitMs);
    }

    if (isLegit) {
      if (settings.combat.legitAutoHeal && hp <= 65) {
        this.startHealLoop();
      }
    } else if (settings.combat.autoHeal && hp <= 95) {
      this.startHealLoop();
    } else if (hp >= 100) {
      this.state.flags.healthWarned = false;
    } else if (hp < 100 && !settings.combat.autoHeal && !this.state.flags.healthWarned) {
      this.state.flags.healthWarned = true;
      this.notify("warning", "Auto Heal Off", "Auto Heal is currently disabled.", 3200);
    }

    // =========================================================================
    // PRIORITY 2: TRAP ESCAPE — runs even during heal locks so it never stalls
    // =========================================================================
    if (enemyTrap) {
      this.runTrapEscape(now, settings, enemyTrap, lethalSpike, enemy, nearDist, nearAngle, canAutoBreak, origin);
      return; // nothing else (placers, turrets, syncs) runs while trapped
    }

    if (antiSyncFired || isLegit) return;

    // If an action lock is active (e.g. mid-heal or mid-combo), stop here
    if (this.isActionLocked(now)) return;

    // =========================================================================
    // PRIORITY 3: ANTI-FIREBALL & ANTI-BOOST
    // =========================================================================
    if (settings.combat.antiFireball && !this.state.flags.antiFireballCooldown) {
      for (const ent of this.state.entities.values()) {
        if (ent.type === RawEntityType.FIREBALL && origin.distanceTo(ent) < 170) {
          const angle = this.findFreePlacementAngle(origin, origin.angleTo(ent), 0.8);
          if (angle === null) break;
          this.state.flags.antiFireballCooldown = true;
          this.lockAction(120);
          this.protocol.place(ItemType.PLATFORM, angle);
          setTimeout(() => {
            this.state.flags.antiFireballCooldown = false;
          }, 420);
          return;
        }
      }
    }

    if (
      settings.combat.antiBoost &&
      enemy &&
      nearDist <= 340 &&
      nearDist >= 75 &&
      !this.state.flags.antiBoostCooldown
    ) {
      // Velocity component pointing directly toward the player
      const toMeX = (origin.x - enemy.x) / nearDist;
      const toMeY = (origin.y - enemy.y) / nearDist;
      const closingSpeed = (enemy.vx || 0) * toMeX + (enemy.vy || 0) * toMeY;
      const isBoostRushing = closingSpeed >= 12 || (enemy.hat === Hats.BOOST && nearDist <= 240);
      if (isBoostRushing) {
        const pred = predictTargetPosition(this.state.player, enemy, 24);
        const interceptAngle = origin.angleTo(pred);
        const freeAngle = this.findFreePlacementAngle(origin, interceptAngle, 0.85);
        if (freeAngle !== null) {
          this.state.flags.antiBoostCooldown = true;
          this.lockAction(130);
          this.protocol.place(ItemType.TRAP, freeAngle);
          setTimeout(() => {
            this.state.flags.antiBoostCooldown = false;
          }, 520);
          return;
        }
      }
    }

    // (Trap escape handled above in runTrapEscape)

    // Aimbot runs BEFORE the manual-busy gate so it still helps while you swing or bullspam.
    // It compares against the angle actually on the wire (incl. place() cursor re-syncs and your own
    // mouse packets), and only re-sends when that is ~2 degrees off or every 400ms.
    if (!isLegit && settings.combat.aimbot && enemy && nearDist <= 800 && !this.isTrapped() && !this.state.flags.fastBreaking) {
      const aim = computeAimAngle(this.state, settings, enemy, 28);
      const wire = this.protocol.getLastSentAngle();
      const diff = Number.isFinite(wire) ? Math.abs(Math.atan2(Math.sin(aim - wire), Math.cos(aim - wire))) : Infinity;
      if (diff > 0.035 || now - this.lastAimSentAt > 400) {
        this.lastAimSentAt = now;
        this.protocol.sendAngle(aim);
      }
    }

    // Yield placement/finisher automation only while you manually drive a build/heal macro or fast-break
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
      if (this.protocol.hatReady() && !this.isBullspamming() && this.state.player.hat !== Hats.BERSERKER) {
        // Temporary hat: don't overwrite savedHat; the hat arbiter restores it once cooldown allows
        this.protocol.equipHat(Hats.BERSERKER, true, false);
        this.activeAutoHatSource = "sync";
      }
      this.protocol.hit(nearAngle);
      this.protocol.resumeHeldAttack();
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
      enemy.health <= (settings.combat.doubleMusketSync ? 70 : 49) &&
      nearDist <= 950 &&
      !this.state.flags.shotSyncCooldown
    ) {
      this.state.flags.shotSyncCooldown = true;
      this.lockAction(160);
      const aimDir = computeAimAngle(this.state, settings, enemy, 28);
      this.protocol.selectSlot(ItemType.SECONDARY, true);
      this.protocol.hit(aimDir);
      this.protocol.restoreWeapon(true);
      this.protocol.resumeHeldAttack();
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
      hp >= 60 &&
      nearDist <= 210 &&
      !this.state.flags.autoPlacerCooldown
    ) {
      const enemyInMyTrap = isEnemyInAllyTrap(this.state, enemy);
      const style = settings.combat.autoPlaceStyle || "dsync_plus";
      if (style === "lovey_flank") {
        // Lovey v0.4 flanking AutoPlacer: ±1.5 rad spikes on trapped enemy, ±0.45 rad traps otherwise (clearance-checked)
        const offsets = enemyInMyTrap ? [1.5, -1.5, 0] : [0.45, -0.45, 0];
        const freeOff = offsets.find((o) => this.isPlacementFree(origin, nearAngle + o));
        if (freeOff !== undefined) {
          this.state.flags.autoPlacerCooldown = true;
          this.lockAction(120);
          if (enemyInMyTrap && this.protocol.hatReady() && !this.isBullspamming() && this.state.player.hat !== Hats.BERSERKER) {
            this.protocol.equipHat(Hats.BERSERKER, true, false);
            this.activeAutoHatSource = "sync";
          }
          this.protocol.place(enemyInMyTrap ? ItemType.SPIKE : ItemType.TRAP, nearAngle + freeOff);
          setTimeout(() => {
            this.state.flags.autoPlacerCooldown = false;
          }, Math.max(90, 1000 / settings.combat.placementCps));
          return;
        }
      } else if (enemyInMyTrap) {
        // Dsync+ Smart Trap Kill: swap to Berserker if ready, then stagger up to 3 clean NON-overlapping spikes
        const angles = this.findFreePlacementAngles(origin, nearAngle, 3, 1.4, 0.45);
        if (angles.length > 0) {
          this.state.flags.autoPlacerCooldown = true;
          this.lockAction(150);
          if (this.protocol.hatReady() && !this.isBullspamming() && this.state.player.hat !== Hats.BERSERKER) {
            this.protocol.equipHat(Hats.BERSERKER, true, false);
            this.activeAutoHatSource = "sync";
          }
          angles.forEach((a, idx) => {
            if (idx === 0) {
              this.protocol.place(ItemType.SPIKE, a);
            } else {
              setTimeout(() => {
                if (this.state.player.alive && !this.isTrapped()) {
                  this.protocol.place(ItemType.SPIKE, a);
                }
              }, idx * 28);
            }
          });
          setTimeout(() => {
            this.state.flags.autoPlacerCooldown = false;
          }, Math.max(120, 1000 / settings.combat.placementCps));
          return;
        }
      } else {
        // Dsync+ Smart Trap Intercept: predict enemy position and drop a trap (+ tight backup angle if free)
        const pred = predictTargetPosition(this.state.player, enemy, 24);
        const angles = this.findFreePlacementAngles(origin, origin.angleTo(pred), 2, 0.95, 0.5);
        if (angles.length > 0) {
          this.state.flags.autoPlacerCooldown = true;
          this.lockAction(130);
          this.protocol.place(ItemType.TRAP, angles[0]!);
          if (angles[1] !== undefined && settings.combat.placementMode !== "standard") {
            setTimeout(() => {
              if (this.state.player.alive && !this.isTrapped()) {
                this.protocol.place(ItemType.TRAP, angles[1]!);
              }
            }, 30);
          }
          setTimeout(() => {
            this.state.flags.autoPlacerCooldown = false;
          }, Math.max(90, 1000 / settings.combat.placementCps));
          return;
        }
      }
    }

    if (
      settings.combat.autoTurret &&
      enemy &&
      hp >= 70 &&
      nearDist <= 300 &&
      !this.state.flags.autoTurretCooldown
    ) {
      const pred = predictTargetPosition(this.state.player, enemy, 26);
      const angle = this.findFreePlacementAngle(origin, origin.angleTo(pred), 0.9);
      if (angle !== null) {
        this.state.flags.autoTurretCooldown = true;
        this.lockAction(150);
        this.protocol.place(ItemType.TURRET, angle);
        setTimeout(() => {
          this.state.flags.autoTurretCooldown = false;
        }, 1800);
        return;
      }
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
          const backAngle = Math.atan2(
            this.state.flags.lastMoveY - this.state.player.y,
            this.state.flags.lastMoveX - this.state.player.x,
          );
          const freeAngle = this.findFreePlacementAngle(origin, backAngle, 0.9);
          this.state.flags.lastMoveX = this.state.player.x;
          this.state.flags.lastMoveY = this.state.player.y;
          if (freeAngle !== null) {
            this.state.flags.autoMillCooldown = true;
            this.lockAction(140);
            this.protocol.place(ItemType.WINDMILL, freeAngle);
            setTimeout(() => {
              this.state.flags.autoMillCooldown = false;
            }, 450);
            return;
          }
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
          // Never break our own trap if an enemy is near/inside it
          if (ent.type === RawEntityType.TRAP && enemy && Math.hypot(enemy.x - ent.x, enemy.y - ent.y) < 220) {
            continue;
          }
          this.lockAction(200);
          this.protocol.selectSlot(this.getBreakSlot(), true);
          this.protocol.hit(origin.angleTo(ent));
          this.protocol.restoreWeapon(true);
          this.protocol.resumeHeldAttack();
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
    if (settings.combat.legitMode || !this.state.player.alive || this.isTrapped()) return;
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
    if (settings.combat.legitMode || !this.state.player.alive || this.isTrapped()) return;
    this.lockAction(220);
    const base = this.state.nearestEnemy
      ? Math.atan2(this.state.nearestEnemy.y - this.state.player.y, this.state.nearestEnemy.x - this.state.player.x)
      : this.state.mouse.angle;
    const offsets = [0, Math.PI / 2, Math.PI, (Math.PI * 3) / 2];
    const origin = new Vec2(this.state.player.x, this.state.player.y);
    const valid = offsets.filter((off) => this.isPlacementFree(origin, base + off));
    valid.forEach((off, idx) => {
      setTimeout(() => {
        this.protocol.place(ItemType.SPIKE, base + off);
      }, idx * 32);
    });
  }

  /**
   * Bullspam / Hitspam (Space or LMB hold): fast weapon hit-spam with ZERO Berserker/hat swapping
   * so your 1.5s hat cooldown is never wasted. Yields automatically while trapped or fast-breaking.
   */
  startBullspam(): void {
    const settings = this.getSettings();
    if (!settings.combat.bullspam || settings.combat.legitMode || !this.state.player.alive) return;
    if (this.activeMacros.has("bullspam")) return;

    const swing = () => {
      const s = this.getSettings();
      if (!s.combat.bullspam || s.combat.legitMode || !this.state.player.alive) {
        this.stopBullspam();
        return;
      }
      if (this.isTrapped() || this.state.flags.fastBreaking) return;

      const enemy = this.state.nearestEnemy;
      const dist = enemy
        ? Math.hypot(enemy.x - this.state.player.x, enemy.y - this.state.player.y)
        : Infinity;
      const dir =
        enemy && dist <= 220
          ? computeAimAngle(this.state, s, enemy, 35)
          : this.state.mouse.angle;

      // Ensure primary weapon is held (never swaps hats / never equips Berserker)
      this.protocol.selectSlot(ItemType.PRIMARY, false);
      this.protocol.hit(dir);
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
    this.stopMacro("bullspam");
    this.protocol.stopAttack();
    // Bullspam forces PRIMARY; hand the hotbar back to whichever weapon the player actually uses
    if (this.state.player.alive && !this.isTrapped() && !this.state.flags.fastBreaking) {
      this.protocol.restoreWeapon(false);
    }
  }

  startMacro(id: string, action: () => void, getIntervalMs: () => number): void {
    if (this.activeMacros.has(id)) return;
    const runIfAllowed = () => {
      // While trapped, suppress placement macros (spike/trap/wall/etc.) so they never pull you off your break weapon
      if (this.isTrapped() && id !== "heal" && this.getSettings().combat.autoBreakTrap && !this.getSettings().combat.legitMode) {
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
    const cps = Math.max(1, Math.min(60, Number(this.getSettings().combat.placementCps) || 25));
    return Math.round(1000 / cps);
  }
}
