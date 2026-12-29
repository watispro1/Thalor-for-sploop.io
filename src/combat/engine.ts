import type { Vec2 } from "sploop.io-api";
import { AimbotModule } from "./aim.js";
import {
  PLACE_BLOCK_DIST,
  PLACE_OFFSET,
  SHAME_GAP_MS,
  TICK_SHAME_MS,
  TRAP_ENTER_DIST,
  TRAP_EXIT_DIST,
  TRAP_RING_MAX,
  TRAP_SPIKE_DIST,
  TRAP_SWING_MS,
} from "./constants.js";
import { ActionLock, buildCombatTick } from "./context.js";
import { DamageTracker } from "./damage.js";
import { DefenseModule } from "./defense.js";
import { FinishersModule } from "./finishers.js";
import { findFreePlacementAngle, findFreePlacementAngles, isPlacementFree } from "./geometry.js";
import { HatArbiter } from "./hats.js";
import { getLoveyHealDelay, HealingModule } from "./healing.js";
import { MacroManager } from "./macros.js";
import { PassiveModule } from "./passive.js";
import { PlacerModule } from "./placer.js";
import { TrapEscapeModule } from "./trapEscape.js";
import type { CombatDeps } from "./types.js";
import { WeaponTracker } from "./weapons.js";
import { ItemType } from "../constants.js";

/**
 * Combat orchestrator that wires every combat module together and runs
 * the priority pipeline on each server update tick.
 */
export class CombatEngine {
  static readonly TRAP_ENTER_DIST = TRAP_ENTER_DIST;
  static readonly TRAP_EXIT_DIST = TRAP_EXIT_DIST;
  static readonly TRAP_SPIKE_DIST = TRAP_SPIKE_DIST;
  static readonly TRAP_SWING_MS = TRAP_SWING_MS;
  static readonly TRAP_RING_MAX = TRAP_RING_MAX;
  static readonly PLACE_OFFSET = PLACE_OFFSET;
  static readonly PLACE_BLOCK_DIST = PLACE_BLOCK_DIST;
  static readonly SHAME_GAP_MS = SHAME_GAP_MS;
  static readonly TICK_SHAME_MS = TICK_SHAME_MS;

  private readonly deps: CombatDeps;
  private readonly actionLock = new ActionLock();
  private readonly damage: DamageTracker;
  private readonly weapons = new WeaponTracker();
  private readonly hats: HatArbiter;
  private readonly aimbot: AimbotModule;
  private readonly trapEscape: TrapEscapeModule;
  private readonly healing: HealingModule;
  private readonly defense: DefenseModule;
  private readonly finishers: FinishersModule;
  private readonly placer: PlacerModule;
  private readonly passive: PassiveModule;
  private readonly macros: MacroManager;

  constructor(opts: CombatDeps) {
    this.deps = opts;
    this.damage = new DamageTracker(opts.state);
    this.hats = new HatArbiter(opts, this.damage, this.weapons);
    this.aimbot = new AimbotModule(opts);
    this.trapEscape = new TrapEscapeModule(opts, { actionLock: this.actionLock });
    this.macros = new MacroManager(opts, {
      actionLock: this.actionLock,
      hats: this.hats,
      isTrapped: () => this.trapEscape.isTrapped(),
    });
    this.healing = new HealingModule(opts, {
      actionLock: this.actionLock,
      damage: this.damage,
      hats: this.hats,
      isTrapped: () => this.trapEscape.isTrapped(),
      hasLethalSpike: () => this.trapEscape.hasLethalSpike(),
      onHealPlaced: () => this.trapEscape.clearHoldingAttack(),
    });
    this.defense = new DefenseModule(opts, this.actionLock);
    this.finishers = new FinishersModule(opts, {
      actionLock: this.actionLock,
      hats: this.hats,
      weapons: this.weapons,
      isBullspamming: () => this.macros.isBullspamming(),
    });
    this.placer = new PlacerModule(opts, {
      actionLock: this.actionLock,
      hats: this.hats,
      isTrapped: () => this.trapEscape.isTrapped(),
      isBullspamming: () => this.macros.isBullspamming(),
    });
    this.passive = new PassiveModule(opts, this.actionLock);

    // Wire reactive protocol hooks so protocol.ts stays free of combat logic
    opts.protocol.setEntityDestroyedHandler((ev) => this.placer.onEntityDestroyed(ev));
    opts.protocol.setAttackAnimationHandler((entityId) => {
      const now = performance.now();
      if (entityId === opts.state.player.id) {
        if (now - opts.protocol.getLastPlaceAt() < 180) return;
        const w = opts.state.player.weapon;
        if (w < 0) return;
        const slot =
          opts.state.itemBar.secondary >= 0 && w === opts.state.itemBar.secondary
            ? ItemType.SECONDARY
            : ItemType.PRIMARY;
        this.weapons.recordLocalSwing(slot, now);
      } else {
        this.weapons.recordEnemySwing(entityId, now);
      }
    });
    opts.protocol.setManualHatHandler(() => this.hats.notifyManualEquip(1600));
  }

  notifyManualHatEquip(lockMs = 1600): void {
    this.hats.notifyManualEquip(lockMs);
  }

  isTrapped(): boolean {
    return this.trapEscape.isTrapped();
  }

  isBullspamming(): boolean {
    return this.macros.isBullspamming();
  }

  getLoveyHealDelay(hp: number): number {
    return getLoveyHealDelay(hp);
  }

  isPlacementFree(origin: Vec2, angle: number): boolean {
    return isPlacementFree(this.deps.state, origin, angle);
  }

  findFreePlacementAngle(origin: Vec2, base: number, maxSpread = Math.PI): number | null {
    return findFreePlacementAngle(this.deps.state, origin, base, maxSpread);
  }

  findFreePlacementAngles(
    origin: Vec2,
    base: number,
    count: number,
    maxSpread = 1.4,
    minSep = 0.45,
  ): number[] {
    return findFreePlacementAngles(this.deps.state, origin, base, count, maxSpread, minSep);
  }

  tick(): void {
    const { state, getSettings } = this.deps;
    if (!state.player.alive) {
      this.macros.stopAllMacros();
      this.trapEscape.reset();
      this.healing.reset();
      this.damage.reset();
      this.weapons.reset();
      this.hats.reset();
      this.aimbot.reset();
      this.defense.reset();
      this.finishers.reset();
      this.actionLock.reset();
      return;
    }

    const tick = buildCombatTick(state, getSettings());

    // Trap detection always runs so auto-placement never spams while trapped, even if Auto Break is off
    const { enemyTrap, lethalSpike, canAutoBreak } = this.trapEscape.updateDetection(tick);

    // Unified Hat Priority Arbiter (never fights itself)
    this.hats.evaluate(tick, Boolean(enemyTrap) && canAutoBreak);

    // PRIORITY 1: SURVIVAL (Anti-Sync & AutoHeal)
    const antiSyncFired = this.healing.tick(tick);

    // PRIORITY 2: TRAP ESCAPE — runs even during heal locks so it never stalls
    if (enemyTrap) {
      this.trapEscape.tick(tick, enemyTrap, lethalSpike, canAutoBreak);
      return;
    }

    if (antiSyncFired || tick.isLegit) return;
    if (this.actionLock.isLocked(tick.now)) return;

    // PRIORITY 3: ANTI-FIREBALL & ANTI-BOOST
    if (this.defense.tick(tick)) return;

    // AIMBOT — runs before manual-busy gate so it keeps helping while swinging or bullspamming
    this.aimbot.tick(tick, this.isTrapped());

    // Yield placement/finisher automation only while manually driving a build/heal macro or fast-breaking
    if (this.macros.isUserBusy()) return;

    // PRIORITY 4: FINISHERS (Naginata Sync / Musket Sync)
    if (this.finishers.tick(tick)) return;

    // PRIORITY 5: OFFENSIVE PLACEMENT (Auto Placer OR Auto Turret)
    if (this.placer.tick(tick)) return;

    // PRIORITY 6: PASSIVE / OUT-OF-COMBAT (Auto Mill, Auto Break My Obj, Auto Chat)
    this.passive.tick(tick);
  }

  executeSpikeInsta(): void {
    this.macros.executeSpikeInsta();
  }

  executeSpikeCircle(): void {
    this.macros.executeSpikeCircle();
  }

  startBullspam(): void {
    this.macros.startBullspam();
  }

  stopBullspam(): void {
    this.macros.stopBullspam();
  }

  startMacro(id: string, action: () => void, getIntervalMs: () => number): void {
    this.macros.startMacro(id, action, getIntervalMs);
  }

  stopMacro(id: string): void {
    this.macros.stopMacro(id);
  }

  stopAllMacros(): void {
    this.macros.stopAllMacros();
  }

  getPlacementInterval(): number {
    return this.macros.getPlacementInterval();
  }
}
