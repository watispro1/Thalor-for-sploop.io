import { describe, expect, it, vi } from "vitest";
import { createSploopAPI, Vec2 } from "sploop.io-api";
import { ClientPacket, Hats, ItemType, RawEntityType, ServerPacket } from "../src/constants.js";
import { createInitialState, SploopProtocolAdapter } from "../src/protocol.js";
import { cloneSettings, DEFAULT_SETTINGS } from "../src/settings/index.js";
import {
  findFreePlacementAngle,
  findFreePlacementAngles,
  findSpikeAnglesAroundTarget,
  getBreakSlot,
  hasAllyTrapNear,
  isInRiver,
  isPlacementFree,
} from "../src/combat/geometry.js";
import { ActionLock, buildCombatTick } from "../src/combat/context.js";
import { DamageTracker } from "../src/combat/damage.js";
import { AimbotModule, computeAimAngle, predictTargetPosition } from "../src/combat/aim.js";
import { HatArbiter } from "../src/combat/hats.js";
import { applyPingAdjustment, getLoveyHealDelay, HealingModule } from "../src/combat/healing.js";
import { TrapEscapeModule } from "../src/combat/trapEscape.js";
import { DefenseModule } from "../src/combat/defense.js";
import { FinishersModule } from "../src/combat/finishers.js";
import { PlacerModule } from "../src/combat/placer.js";
import { PassiveModule } from "../src/combat/passive.js";
import { MacroManager } from "../src/combat/macros.js";
import { CombatEngine } from "../src/combat/index.js";
import { getWeaponReloadMs, isHeavyWeapon, WeaponTracker } from "../src/combat/weapons.js";

function makeTestHarness() {
  const api = createSploopAPI({ autoMountUi: false });
  const state = createInitialState();
  const settings = cloneSettings(DEFAULT_SETTINGS);
  const sent: Uint8Array[] = [];
  vi.spyOn(api.socket, "isConnected").mockReturnValue(true);
  vi.spyOn(api.socket, "sendRaw").mockImplementation((d) => {
    if (d instanceof Uint8Array) sent.push(d);
    return true;
  });
  const protocol = new SploopProtocolAdapter({
    api,
    state,
    getSettings: () => settings,
    notify: () => {},
    onCombatTick: () => {},
  });
  state.player.alive = true;
  state.player.id = 42;
  state.player.sid = 7;
  state.player.x = 1000;
  state.player.y = 5000;
  state.player.health = 100;
  state.itemBar.primary = 17;
  return { api, state, settings, protocol, sent };
}

describe("combat foundation modules", () => {
  it("detects river band, map-edge bounds, fireball pass-through, and entity clearance", () => {
    expect(isInRiver(8500)).toBe(true);
    expect(isInRiver(8050)).toBe(false);
    expect(isInRiver(8950)).toBe(false);

    const state = createInitialState();
    state.player.id = 1;
    // Map edge rejection (< 30)
    expect(isPlacementFree(state, new Vec2(50, 5000), Math.PI)).toBe(false);
    expect(isPlacementFree(state, new Vec2(9950, 5000), 0)).toBe(false);

    // Fireball and local player never block placement
    state.entities.set(1, {
      id: 1, sid: 1, type: RawEntityType.PLAYER, x: 585, y: 5000,
      vx: 0, vy: 0, dir: 0, weapon: 0, hat: 0, team: 0, health: 100, alive: true,
    });
    state.entities.set(2, {
      id: 2, sid: 9, type: RawEntityType.FIREBALL, x: 585, y: 5000,
      vx: 0, vy: 0, dir: 0, weapon: 0, hat: 0, team: 0, health: 100, alive: true,
    });
    expect(isPlacementFree(state, new Vec2(500, 5000), 0)).toBe(true);

    // Other player (< 62px) blocks placement
    state.entities.set(3, {
      id: 3, sid: 2, type: RawEntityType.PLAYER, x: 585, y: 5000,
      vx: 0, vy: 0, dir: 0, weapon: 0, hat: 0, team: 0, health: 100, alive: true,
    });
    expect(isPlacementFree(state, new Vec2(500, 5000), 0)).toBe(false);
    expect(findFreePlacementAngle(state, new Vec2(500, 5000), 0, 1.0)).not.toBe(0);

    // Building (< 72px) blocks placement
    state.entities.delete(3);
    state.entities.set(4, {
      id: 4, sid: 2, type: RawEntityType.SPIKE, x: 585, y: 5065,
      vx: 0, vy: 0, dir: 0, weapon: 0, hat: 0, team: 0, health: 100, alive: true,
    });
    expect(isPlacementFree(state, new Vec2(500, 5000), 0)).toBe(false);
    state.entities.delete(4);

    const multi = findFreePlacementAngles(state, new Vec2(500, 5000), 0, 3, 1.4, 0.45);
    expect(multi.length).toBe(3);
  });

  it("selects break slot respecting autoBreakWeapon and Hammer (15) only in auto mode", () => {
    const state = createInitialState();
    const settings = cloneSettings(DEFAULT_SETTINGS);
    state.itemBar.primary = 17;
    state.itemBar.secondary = 4; // Musket
    expect(getBreakSlot(state, settings)).toBe(ItemType.PRIMARY);
    state.itemBar.secondary = 15; // Hammer
    expect(getBreakSlot(state, settings)).toBe(ItemType.SECONDARY);
    settings.combat.autoBreakWeapon = "primary";
    expect(getBreakSlot(state, settings)).toBe(ItemType.PRIMARY);
    settings.combat.autoBreakWeapon = "secondary";
    expect(getBreakSlot(state, settings)).toBe(ItemType.SECONDARY);
  });

  it("tracks ActionLock, CombatTick snapshot, and DamageTracker hit-spam + shame budget", () => {
    const lock = new ActionLock();
    lock.lock(100);
    expect(lock.isLocked(performance.now())).toBe(true);
    lock.reset();
    expect(lock.isLocked(performance.now())).toBe(false);

    const state = createInitialState();
    state.player.x = 100;
    state.player.y = 200;
    state.player.health = 80;
    const tick = buildCombatTick(state, cloneSettings(DEFAULT_SETTINGS), 1000);
    expect(tick.nearDist).toBe(Infinity);
    expect(tick.hp).toBe(80);

    state.nearestEnemy = {
      id: 9, sid: 9, type: RawEntityType.PLAYER, x: 120, y: 200,
      vx: 0, vy: 0, dir: 0, weapon: 0, hat: 0, team: 0, health: 0, alive: false,
    };
    expect(buildCombatTick(state, cloneSettings(DEFAULT_SETTINGS), 1000).enemy).toBeNull();

    const dmg = new DamageTracker(state);
    state.flags.lastDamageAt = 1000;
    expect(dmg.isUnderHitSpam(1100)).toBe(false);
    state.flags.lastDamageAt = 1200;
    expect(dmg.isUnderHitSpam(1300)).toBe(true);
    dmg.noteHeal(1250); // inside 140ms SHAME_GAP_MS
    expect(dmg.getShameEstimate()).toBe(1);
    dmg.noteHeal(1500); // clean heal reduces shame
    expect(dmg.getShameEstimate()).toBe(0);
    dmg.reset();
    expect(dmg.isUnderHitSpam(1500)).toBe(false);
  });
});

describe("aim and hat arbiter modules", () => {
  it("clamps predictive lead and throttles Aimbot angle sends", () => {
    const { state, settings, protocol, sent } = makeTestHarness();
    const target = {
      id: 99, sid: 99, type: RawEntityType.PLAYER, x: 1200, y: 5000,
      vx: 500, vy: 0, dir: 0, weapon: 0, hat: 0, team: 0, health: 100, alive: true,
    };
    const pred = predictTargetPosition(state.player, target, 28);
    expect(pred.x).toBeLessThanOrEqual(1380.01);

    settings.combat.predictiveAim = false;
    expect(computeAimAngle(state, settings, target)).toBeCloseTo(0, 4);

    settings.combat.aimbot = true;
    state.nearestEnemy = target;
    const aimbot = new AimbotModule({ state, protocol });

    aimbot.tick(buildCombatTick(state, settings, 1000), false);
    expect(sent.filter((p) => p[0] === ClientPacket.ANGLE).length).toBe(1);

    // Same angle within 400ms does not resend
    aimbot.tick(buildCombatTick(state, settings, 1200), false);
    expect(sent.filter((p) => p[0] === ClientPacket.ANGLE).length).toBe(1);

    // Heartbeat after >400ms resends
    aimbot.tick(buildCombatTick(state, settings, 1500), false);
    expect(sent.filter((p) => p[0] === ClientPacket.ANGLE).length).toBe(2);

    // Pauses while trapped
    aimbot.tick(buildCombatTick(state, settings, 2100), true);
    expect(sent.filter((p) => p[0] === ClientPacket.ANGLE).length).toBe(2);
  });

  it("enforces HatArbiter priority, manual-lock Demolist override, and 4s restore timeout", () => {
    const { state, settings, protocol, sent } = makeTestHarness();
    const damage = new DamageTracker(state);
    const hats = new HatArbiter({ state, protocol }, damage);

    settings.combat.autoScuba = true;
    state.player.y = 8500; // in river
    state.player.savedHat = Hats.CRYSTAL;
    state.player.lastHatEquipTime = -5000;

    // Manual hat lock blocks Scuba
    hats.notifyManualEquip(1600);
    hats.evaluate(buildCombatTick(state, settings, performance.now()), false);
    expect(sent.some((p) => p[0] === ClientPacket.HAT && p[1] === Hats.SCUBA)).toBe(false);

    // Trap Demolist overrides manual hat lock
    hats.evaluate(buildCombatTick(state, settings, performance.now()), true);
    expect(sent.some((p) => p[0] === ClientPacket.HAT && p[1] === Hats.DEMOLIST)).toBe(true);
    expect(hats.getActiveSource()).toBe("trap");

    // Leave river and trap; server never confirms savedHat -> gives up after 4000ms
    state.player.y = 5000;
    state.player.hat = Hats.DEMOLIST;
    const t0 = performance.now() + 2000;
    hats.evaluate(buildCombatTick(state, settings, t0), false);
    expect(hats.getActiveSource()).toBe("trap");
    hats.evaluate(buildCombatTick(state, settings, t0 + 4100), false);
    expect(hats.getActiveSource()).toBe("none");
  });
});

describe("healing and trap escape modules", () => {
  it("paces AutoHeal safely, triggers Anti-Sync, and aborts pending timers on death", () => {
    expect(getLoveyHealDelay(20)).toBe(20);
    expect(getLoveyHealDelay(50)).toBe(77);
    expect(getLoveyHealDelay(80)).toBe(110);

    vi.useFakeTimers();
    const { state, settings, protocol, sent } = makeTestHarness();
    const actionLock = new ActionLock();
    const damage = new DamageTracker(state);
    const hats = new HatArbiter({ state, protocol }, damage);
    let healCallbacks = 0;

    const healing = new HealingModule(
      { state, getSettings: () => settings, protocol, notify: () => {} },
      { actionLock, damage, hats, isTrapped: () => false, onHealPlaced: () => { healCallbacks++; } },
    );

    state.player.health = 60;
    const antiSyncFired = healing.tick(buildCombatTick(state, settings));
    expect(antiSyncFired).toBe(false);
    // Must not eat at 0ms
    expect(sent.some((p) => p[0] === ClientPacket.SELECT_ITEM && p[1] === ItemType.FOOD)).toBe(false);
    vi.advanceTimersByTime(220);
    expect(sent.some((p) => p[0] === ClientPacket.SELECT_ITEM && p[1] === ItemType.FOOD)).toBe(true);
    expect(healCallbacks).toBeGreaterThan(0);

    // Death aborts subsequent loop ticks cleanly
    sent.length = 0;
    state.player.alive = false;
    healing.reset();
    vi.advanceTimersByTime(500);
    expect(sent.length).toBe(0);
    vi.useRealTimers();
  });

  it("runs Anti-Sync with Crystal Gear unless Naginata finisher window is active", () => {
    const { state, settings, protocol, sent } = makeTestHarness();
    const actionLock = new ActionLock();
    const damage = new DamageTracker(state);
    const hats = new HatArbiter({ state, protocol }, damage);
    const healing = new HealingModule(
      { state, getSettings: () => settings, protocol, notify: () => {} },
      { actionLock, damage, hats, isTrapped: () => false, onHealPlaced: () => {} },
    );

    state.player.lastHatEquipTime = -5000;
    state.player.health = 60;
    state.nearestEnemy = {
      id: 99, sid: 99, type: RawEntityType.PLAYER, x: 1120, y: 5000,
      vx: 0, vy: 0, dir: 0, weapon: 28, hat: 0, team: 0, health: 50, alive: true,
    };
    settings.combat.naginataSync = true;
    const fired = healing.tick(buildCombatTick(state, settings));
    expect(fired).toBe(true);
    // Finisher window (enemy <= 65 && hp >= 55) skips Crystal swap
    expect(sent.some((p) => p[0] === ClientPacket.HAT && p[1] === Hats.CRYSTAL)).toBe(false);
    state.player.alive = false;
    healing.reset();
  });

  it("handles sticky trap detection, lethal spike priority, and Trap-After-Break", () => {
    const { state, settings, protocol, sent } = makeTestHarness();
    const actionLock = new ActionLock();
    const trapEscape = new TrapEscapeModule(
      { state, getSettings: () => settings, protocol, notify: () => {} },
      { actionLock },
    );

    settings.combat.autoBreakTrap = true;
    settings.combat.autoBreakSpike = true;
    settings.combat.trapAfterBreak = true;
    settings.combat.antiTrapRing = false;

    // Place hostile trap within 60px entry distance
    state.entities.set(500, {
      id: 500, sid: 99, type: RawEntityType.TRAP, x: 1020, y: 5000,
      vx: 0, vy: 0, dir: 0, weapon: 0, hat: 0, team: 0, health: 100, alive: true,
    });
    state.nearestEnemy = {
      id: 99, sid: 99, type: RawEntityType.PLAYER, x: 1160, y: 5000,
      vx: 0, vy: 0, dir: 0, weapon: 17, hat: 0, team: 0, health: 100, alive: true,
    };

    const tick1 = buildCombatTick(state, settings, 1000);
    const det1 = trapEscape.updateDetection(tick1);
    expect(det1.enemyTrap?.id).toBe(500);
    trapEscape.tick(tick1, det1.enemyTrap!, det1.lethalSpike, det1.canAutoBreak);
    expect(trapEscape.isTrapped()).toBe(true);
    expect(sent.some((p) => p[0] === ClientPacket.ATTACK)).toBe(true);

    // Hysteresis: moving to 80px (< 95px exit) stays trapped
    state.player.x = 1100;
    const tick2 = buildCombatTick(state, settings, 1100);
    expect(trapEscape.updateDetection(tick2).enemyTrap?.id).toBe(500);

    // Trap destroyed -> ends session and places Trap-After-Break
    sent.length = 0;
    state.entities.delete(500);
    const tick3 = buildCombatTick(state, settings, 1200);
    expect(trapEscape.updateDetection(tick3).enemyTrap).toBeNull();
    expect(trapEscape.isTrapped()).toBe(false);
    expect(sent.some((p) => p[0] === ClientPacket.SELECT_ITEM && p[1] === ItemType.TRAP)).toBe(true);
  });
});

describe("defense, finishers, placer, and autoReplacer modules", () => {
  it("blocks fireballs with platforms and boost rushers with traps", () => {
    const { state, settings, protocol, sent } = makeTestHarness();
    const actionLock = new ActionLock();
    const defense = new DefenseModule({ state, protocol }, actionLock);

    settings.combat.antiFireball = true;
    state.entities.set(600, {
      id: 600, sid: 99, type: RawEntityType.FIREBALL, x: 1120, y: 5000,
      vx: -20, vy: 0, dir: Math.PI, weapon: 0, hat: 0, team: 0, health: 100, alive: true,
    });
    expect(defense.tick(buildCombatTick(state, settings))).toBe(true);
    expect(sent.some((p) => p[0] === ClientPacket.SELECT_ITEM && p[1] === ItemType.PLATFORM)).toBe(true);

    // A nearby projectile travelling away should not waste a defensive platform.
    sent.length = 0;
    state.flags.antiFireballCooldown = false;
    state.entities.get(600)!.vx = 20;
    expect(defense.tick(buildCombatTick(state, settings))).toBe(false);
    expect(sent).toHaveLength(0);

    sent.length = 0;
    state.entities.delete(600);
    settings.combat.antiBoost = true;
    state.nearestEnemy = {
      id: 99, sid: 99, type: RawEntityType.PLAYER, x: 1220, y: 5000,
      vx: -20, vy: 0, dir: Math.PI, weapon: 17, hat: Hats.BOOST, team: 0, health: 100, alive: true,
    };
    expect(defense.tick(buildCombatTick(state, settings))).toBe(true);
    expect(sent.some((p) => p[0] === ClientPacket.SELECT_ITEM && p[1] === ItemType.TRAP)).toBe(true);
  });

  it("clears defensive and finisher cooldowns immediately on reset", () => {
    vi.useFakeTimers();
    const { state, settings, protocol } = makeTestHarness();
    const defense = new DefenseModule({ state, protocol }, new ActionLock());
    settings.combat.antiFireball = true;
    state.entities.set(600, {
      id: 600, sid: 99, type: RawEntityType.FIREBALL, x: 1120, y: 5000,
      vx: -20, vy: 0, dir: Math.PI, weapon: 0, hat: 0, team: 0, health: 100, alive: true,
    });
    defense.tick(buildCombatTick(state, settings));
    expect(state.flags.antiFireballCooldown).toBe(true);
    defense.reset();
    expect(state.flags.antiFireballCooldown).toBe(false);
    vi.runAllTimers();
    expect(state.flags.antiFireballCooldown).toBe(false);
    vi.useRealTimers();
  });

  it("executes Naginata Sync and Double Musket Sync respecting bullspam and held LMB", () => {
    const { state, settings, protocol, sent } = makeTestHarness();
    const actionLock = new ActionLock();
    const damage = new DamageTracker(state);
    const hats = new HatArbiter({ state, protocol }, damage);
    let bullspamming = true;
    const finishers = new FinishersModule(
      { state, protocol },
      { actionLock, hats, isBullspamming: () => bullspamming },
    );

    settings.combat.naginataSync = true;
    state.player.lastHatEquipTime = -5000;
    state.keysDown.lmb = true;
    state.nearestEnemy = {
      id: 99, sid: 99, type: RawEntityType.PLAYER, x: 1120, y: 5000,
      vx: 0, vy: 0, dir: 0, weapon: 17, hat: 0, team: 0, health: 55, alive: true,
    };
    expect(finishers.tick(buildCombatTick(state, settings))).toBe(true);
    // Must not swap to Berserker while bullspamming
    expect(sent.some((p) => p[0] === ClientPacket.HAT && p[1] === Hats.BERSERKER)).toBe(false);
    // Must resume held LMB attack
    expect(sent[sent.length - 1]?.[0]).toBe(ClientPacket.ATTACK);

    // Double Musket Sync at 68 HP
    sent.length = 0;
    bullspamming = false;
    settings.combat.naginataSync = false;
    settings.combat.musketSync = true;
    settings.combat.doubleMusketSync = true;
    state.itemBar.secondary = 4; // Musket
    state.nearestEnemy.x = 1400;
    state.nearestEnemy.health = 68;
    expect(finishers.tick(buildCombatTick(state, settings))).toBe(true);
    expect(sent.some((p) => p[0] === ClientPacket.SELECT_BY_ID && p[1] === 4)).toBe(true);
  });

  it("places AutoPlacer traps/spikes, AutoTurret, and handles AutoReplacer via protocol hook", () => {
    const { state, settings, protocol, sent } = makeTestHarness();
    const actionLock = new ActionLock();
    const damage = new DamageTracker(state);
    const hats = new HatArbiter({ state, protocol }, damage);
    const placer = new PlacerModule(
      { state, getSettings: () => settings, protocol },
      { actionLock, hats, isTrapped: () => false, isBullspamming: () => false },
    );
    protocol.setEntityDestroyedHandler((ev) => placer.onEntityDestroyed(ev));

    settings.combat.autoPlacer = true;
    settings.combat.autoPlaceStyle = "lovey_flank";
    state.nearestEnemy = {
      id: 99, sid: 99, type: RawEntityType.PLAYER, x: 1150, y: 5000,
      vx: 0, vy: 0, dir: 0, weapon: 17, hat: 0, team: 0, health: 100, alive: true,
    };
    expect(placer.tick(buildCombatTick(state, settings))).toBe(true);
    expect(sent.some((p) => p[0] === ClientPacket.SELECT_ITEM && p[1] === ItemType.TRAP)).toBe(true);

    // AutoReplacer via protocol MOVE_UPDATE removal (flags & 2)
    sent.length = 0;
    settings.combat.autoReplacer = true;
    settings.combat.naginataSync = true;
    state.entities.set(801, {
      id: 801, sid: 7, type: RawEntityType.TRAP, x: 1150, y: 5000,
      vx: 0, vy: 0, dir: 0, weapon: 0, hat: 0, team: 0, health: 100, alive: true,
    });
    state.entities.set(802, {
      id: 802, sid: 7, type: RawEntityType.TRAP, x: 1090, y: 5000,
      vx: 0, vy: 0, dir: 0, weapon: 0, hat: 0, team: 0, health: 100, alive: true,
    });
    // Build a 1-entity MOVE_UPDATE packet destroying 802 (flags=2)
    const pkt = new Uint8Array(1 + 19);
    pkt[0] = ServerPacket.MOVE_UPDATE;
    pkt[1] = RawEntityType.TRAP;
    pkt[2] = 7;
    pkt[3] = 802 & 0xff;
    pkt[4] = (802 >> 8) & 0xff;
    pkt[5] = 1090 & 0xff;
    pkt[6] = (1090 >> 8) & 0xff;
    pkt[7] = 5000 & 0xff;
    pkt[8] = (5000 >> 8) & 0xff;
    pkt[9] = 2; // destroyed
    protocol.handleIncomingRaw(pkt);
    // Enemy is in ally trap 801 + naginataSync ON -> replaces broken trap with SPIKE
    expect(sent.some((p) => p[0] === ClientPacket.SELECT_ITEM && p[1] === ItemType.SPIKE)).toBe(true);
  });
});

describe("passive and macro manager modules", () => {
  it("runs Auto Mill, Auto Break My Obj (skipping enemy-occupied traps), and Auto Chat", () => {
    const { state, settings, protocol, sent } = makeTestHarness();
    const actionLock = new ActionLock();
    const passive = new PassiveModule({ state, protocol }, actionLock);

    // Auto Mill places windmill behind player after moving >95px when safe
    settings.combat.autoMill = true;
    settings.misc.autoChat = false;
    state.flags.lastMoveX = 1000;
    state.flags.lastMoveY = 5000;
    state.player.x = 1120;
    passive.tick(buildCombatTick(state, settings));
    expect(sent.some((p) => p[0] === ClientPacket.SELECT_ITEM && p[1] === ItemType.WINDMILL)).toBe(true);

    // Auto Break My Obj skips own trap when enemy is within 220px of it
    sent.length = 0;
    settings.combat.autoMill = false;
    settings.combat.autoBreakMyObj = true;
    state.entities.set(900, {
      id: 900, sid: 7, type: RawEntityType.TRAP, x: 1200, y: 5000,
      vx: 0, vy: 0, dir: 0, weapon: 0, hat: 0, team: 0, health: 100, alive: true,
    });
    state.nearestEnemy = {
      id: 99, sid: 99, type: RawEntityType.PLAYER, x: 1400, y: 5000,
      vx: 0, vy: 0, dir: 0, weapon: 0, hat: 0, team: 0, health: 100, alive: true,
    };
    // nearDist = 280 < 480 -> does not break
    passive.tick(buildCombatTick(state, settings));
    expect(sent.length).toBe(0);

    // Auto Chat rotates messages
    settings.misc.autoChat = true;
    settings.misc.autoChatMessages = ["Hello", "World", "", ""];
    passive.tick(buildCombatTick(state, settings));
    expect(sent.some((p) => p[0] === ClientPacket.CHAT)).toBe(true);
  });

  it("manages Bullspam, Spike Insta/Circle, and suppresses placement macros while trapped", () => {
    const { state, settings, protocol, sent } = makeTestHarness();
    const actionLock = new ActionLock();
    const damage = new DamageTracker(state);
    const hats = new HatArbiter({ state, protocol }, damage);
    let trapped = true;
    const macros = new MacroManager(
      { state, getSettings: () => settings, protocol },
      { actionLock, hats, isTrapped: () => trapped },
    );

    settings.combat.autoBreakTrap = true;
    settings.combat.bullspam = true;

    // While trapped: placement macro is suppressed, heal macro still runs
    let spikeCalls = 0;
    let healCalls = 0;
    macros.startMacro("spike", () => { spikeCalls++; }, () => 100);
    macros.startMacro("heal", () => { healCalls++; }, () => 100);
    expect(spikeCalls).toBe(0);
    expect(healCalls).toBe(1);
    expect(macros.isUserBusy()).toBe(true);
    macros.stopAllMacros();

    // Spike Insta & Spike Circle no-op while trapped
    sent.length = 0;
    macros.executeSpikeInsta();
    macros.executeSpikeCircle();
    expect(sent.length).toBe(0);

    // Bullspam never equips Berserker and does NOT mark isUserBusy()
    trapped = false;
    state.mainWeapon = ItemType.SECONDARY;
    state.itemBar.secondary = 4; // Musket
    macros.startBullspam();
    expect(macros.isBullspamming()).toBe(true);
    expect(macros.isUserBusy()).toBe(false);
    expect(sent.some((p) => p[0] === ClientPacket.HAT && p[1] === Hats.BERSERKER)).toBe(false);
    sent.length = 0;
    macros.stopBullspam();
    expect(macros.isBullspamming()).toBe(false);
    // Restores player's real main weapon (Musket = 4)
    expect(sent.some((p) => p[0] === ClientPacket.SELECT_BY_ID && p[1] === 4)).toBe(true);
  });
});

describe("CombatEngine orchestrator", () => {
  it("runs trap escape during active heal lock, suppresses placers while trapped, and resets cleanly on death", () => {
    vi.useFakeTimers();
    const { state, settings, protocol, sent } = makeTestHarness();
    const combat = new CombatEngine({ state, getSettings: () => settings, protocol, notify: () => {} });

    expect(CombatEngine.TRAP_ENTER_DIST).toBe(60);
    expect(CombatEngine.SHAME_GAP_MS).toBe(140);
    expect(CombatEngine.TICK_SHAME_MS).toBe(115);
    expect(combat.getLoveyHealDelay(20)).toBe(20);

    settings.combat.autoBreakTrap = true;
    settings.combat.autoPlacer = true;
    settings.combat.antiTrapRing = false;
    state.player.health = 70;
    state.entities.set(777, {
      id: 777, sid: 99, type: RawEntityType.TRAP, x: 1015, y: 5000,
      vx: 0, vy: 0, dir: 0, weapon: 0, hat: 0, team: 0, health: 100, alive: true,
    });
    state.nearestEnemy = {
      id: 99, sid: 99, type: RawEntityType.PLAYER, x: 1150, y: 5000,
      vx: 0, vy: 0, dir: 0, weapon: 17, hat: 0, team: 0, health: 100, alive: true,
    };

    combat.tick();
    expect(combat.isTrapped()).toBe(true);
    // Heal fires after delay (which acquires ActionLock), trap escape must still swing on next tick
    vi.advanceTimersByTime(200);
    sent.length = 0;
    combat.tick();
    expect(sent.some((p) => p[0] === ClientPacket.ATTACK)).toBe(true);
    // AutoPlacer must not drop a spike/trap while trapped
    expect(sent.some((p) => p[0] === ClientPacket.SELECT_ITEM && p[1] === ItemType.SPIKE)).toBe(false);

    // Death resets trap session and stops further heals
    state.player.alive = false;
    combat.tick();
    expect(combat.isTrapped()).toBe(false);
    sent.length = 0;
    vi.advanceTimersByTime(500);
    expect(sent.length).toBe(0);
    vi.useRealTimers();
  });
});

describe("weapon reload and enemy swing tracking", () => {
  it("tracks local weapon reload readiness, heavy weapon classification, and enemy swing windows", () => {
    expect(getWeaponReloadMs(17)).toBe(300); // Katana
    expect(getWeaponReloadMs(28)).toBe(400); // Naginata
    expect(getWeaponReloadMs(4)).toBe(1250); // Musket
    expect(getWeaponReloadMs(999)).toBe(320); // default fallback
    expect(isHeavyWeapon(28)).toBe(true);
    expect(isHeavyWeapon(13)).toBe(false);

    const tracker = new WeaponTracker();
    // Ready initially before any swing
    expect(tracker.isSlotReady(ItemType.PRIMARY, 28, 1000)).toBe(true);
    tracker.recordLocalSwing(ItemType.PRIMARY, 1000);
    expect(tracker.isSlotReady(ItemType.PRIMARY, 28, 1150)).toBe(false);
    // 400 * 0.85 = 340ms -> ready at 1340
    expect(tracker.isSlotReady(ItemType.PRIMARY, 28, 1340)).toBe(true);

    tracker.recordEnemySwing(99, 2000);
    expect(tracker.isEnemySwinging(99, 2200)).toBe(true);
    expect(tracker.isEnemySwinging(99, 2350)).toBe(false);

    tracker.reset();
    expect(tracker.isEnemySwinging(99, 2100)).toBe(false);
    expect(tracker.isSlotReady(ItemType.PRIMARY, 28, 1150)).toBe(true);
  });

  it("parses binary and JSON ATTACK_ANIMATION packets via setAttackAnimationHandler", () => {
    const { state, protocol } = makeTestHarness();
    const seen: number[] = [];
    protocol.setAttackAnimationHandler((id) => seen.push(id));

    state.entities.set(300, {
      id: 300, sid: 12, type: RawEntityType.PLAYER, x: 1100, y: 5000,
      vx: 0, vy: 0, dir: 0, weapon: 28, hat: 0, team: 0, health: 100, alive: true,
    });

    // Binary 16-bit entity id
    protocol.handleIncomingRaw(new Uint8Array([ServerPacket.ATTACK_ANIMATION, 300 & 0xff, (300 >> 8) & 0xff]));
    // Binary 8-bit sid fallback
    protocol.handleIncomingRaw(new Uint8Array([ServerPacket.ATTACK_ANIMATION, 12]));
    // JSON packet
    protocol.handleIncomingRaw(JSON.stringify([ServerPacket.ATTACK_ANIMATION, 300]));
    // Short packet safely ignored
    protocol.handleIncomingRaw(new Uint8Array([ServerPacket.ATTACK_ANIMATION]));

    expect(seen).toEqual([300, 300, 300]);
  });

  it("executes Primary + Berserker + Musket melee insta when doubleMusketSync is on and respects reload", () => {
    const { state, settings, protocol, sent } = makeTestHarness();
    const actionLock = new ActionLock();
    const damage = new DamageTracker(state);
    const weapons = new WeaponTracker();
    const hats = new HatArbiter({ state, protocol }, damage, weapons);
    const finishers = new FinishersModule(
      { state, protocol },
      { actionLock, hats, weapons, isBullspamming: () => false },
    );

    settings.combat.musketSync = true;
    settings.combat.doubleMusketSync = true;
    state.player.lastHatEquipTime = -5000;
    state.itemBar.primary = 28; // Naginata
    state.itemBar.secondary = 4; // Musket
    state.nearestEnemy = {
      id: 99, sid: 99, type: RawEntityType.PLAYER, x: 1120, y: 5000,
      vx: 0, vy: 0, dir: 0, weapon: 17, hat: 0, team: 0, health: 68, alive: true,
    };

    expect(finishers.tick(buildCombatTick(state, settings, 1000))).toBe(true);
    // Should equip Berserker, hit Primary (28), then hit Secondary (4)
    expect(sent.some((p) => p[0] === ClientPacket.HAT && p[1] === Hats.BERSERKER)).toBe(true);
    const selects = sent.filter((p) => p[0] === ClientPacket.SELECT_BY_ID).map((p) => p[1]);
    expect(selects.indexOf(28)).toBeGreaterThanOrEqual(0);
    expect(selects.indexOf(4)).toBeGreaterThan(selects.indexOf(28));
    expect(sent.filter((p) => p[0] === ClientPacket.ATTACK).length).toBeGreaterThanOrEqual(2);

    // Reload gate: Naginata Sync must wait while primary is still on reload
    sent.length = 0;
    state.flags.shotSyncCooldown = false;
    settings.combat.musketSync = false;
    settings.combat.naginataSync = true;
    state.nearestEnemy.health = 50;
    expect(finishers.tick(buildCombatTick(state, settings, 1100))).toBe(false);
    expect(finishers.tick(buildCombatTick(state, settings, 1400))).toBe(true);
  });

  it("pre-equips Immunity when a close enemy starts a heavy weapon swing", () => {
    const { state, settings, protocol, sent } = makeTestHarness();
    const damage = new DamageTracker(state);
    const weapons = new WeaponTracker();
    const hats = new HatArbiter({ state, protocol }, damage, weapons);

    settings.combat.autoImmunity = true;
    state.player.lastHatEquipTime = -5000;
    state.player.health = 100;
    state.nearestEnemy = {
      id: 99, sid: 99, type: RawEntityType.PLAYER, x: 1180, y: 5000,
      vx: 0, vy: 0, dir: Math.PI, weapon: 28, hat: Hats.CRYSTAL, team: 0, health: 100, alive: true,
    };

    // Before enemy swings: full HP + enemy not wearing Berserker/Spike -> no Immunity
    hats.evaluate(buildCombatTick(state, settings, 1000), false);
    expect(sent.some((p) => p[0] === ClientPacket.HAT && p[1] === Hats.IMMUNITY)).toBe(false);

    // Enemy swings with Naginata (heavy weapon) -> pre-equips Immunity
    weapons.recordEnemySwing(99, 1050);
    hats.evaluate(buildCombatTick(state, settings, 1100), false);
    expect(sent.some((p) => p[0] === ClientPacket.HAT && p[1] === Hats.IMMUNITY)).toBe(true);
  });

  it("picks spike angles hugging a trapped enemy and skips duplicate traps on already-covered spots", () => {
    const { state, settings, protocol, sent } = makeTestHarness();
    const target = {
      id: 99, sid: 99, type: RawEntityType.PLAYER, x: 1140, y: 5000,
      vx: 0, vy: 0, dir: 0, weapon: 17, hat: 0, team: 0, health: 100, alive: true,
    };
    state.entities.set(99, target);

    const angles = findSpikeAnglesAroundTarget(state, new Vec2(1000, 5000), target, 3, 0.45);
    expect(angles.length).toBeGreaterThan(0);
    // First chosen spike must land closest to the enemy (within ~95px of target)
    const sx = 1000 + Math.cos(angles[0]!) * 85;
    const sy = 5000 + Math.sin(angles[0]!) * 85;
    expect(Math.hypot(sx - target.x, sy - target.y)).toBeLessThan(95);

    // Duplicate trap guard
    state.entities.set(501, {
      id: 501, sid: 7, type: RawEntityType.TRAP, x: 1140, y: 5050,
      vx: 0, vy: 0, dir: 0, weapon: 0, hat: 0, team: 0, health: 100, alive: true,
    });
    expect(hasAllyTrapNear(state, 1140, 5000, 95)).toBe(true);

    // PlacerModule skips placing a redundant trap when predicted enemy spot is already covered by ally trap
    const actionLock = new ActionLock();
    const damage = new DamageTracker(state);
    const hats = new HatArbiter({ state, protocol }, damage);
    const placer = new PlacerModule(
      { state, getSettings: () => settings, protocol },
      { actionLock, hats, isTrapped: () => false, isBullspamming: () => false },
    );
    settings.combat.autoPlacer = true;
    settings.combat.autoPlaceStyle = "dsync_plus";
    state.nearestEnemy = target;
    // Trap 501 is 50px away from target (not trapped inside <62px? Wait: 50 < 62 means trapped; put at 75px so NOT trapped yet but covered)
    state.entities.get(501)!.y = 5075;
    expect(placer.tick(buildCombatTick(state, settings))).toBe(false);
    expect(sent.length).toBe(0);
  });

  it("applies ping adjustment without breaking TICK_SHAME_MS floor and clears trap flags + macros on death", () => {
    // Low ping (<= 40ms): no trim
    expect(applyPingAdjustment(140, 30, 115)).toBe(140);
    // 100ms ping: trims min(25, round(60 * 0.35)) = 21ms -> 119ms
    expect(applyPingAdjustment(140, 100, 115)).toBe(119);
    // Never drops below minFloor (TICK_SHAME_MS = 115)
    expect(applyPingAdjustment(120, 150, 115)).toBe(115);
    // Never increases a delay that is already below minFloor
    expect(applyPingAdjustment(80, 100, 115)).toBe(80);

    const { state, settings, protocol } = makeTestHarness();
    const combat = new CombatEngine({ state, getSettings: () => settings, protocol, notify: () => {} });

    settings.combat.autoBreakTrap = true;
    settings.combat.bullspam = true;
    state.entities.set(780, {
      id: 780, sid: 99, type: RawEntityType.TRAP, x: 1015, y: 5000,
      vx: 0, vy: 0, dir: 0, weapon: 0, hat: 0, team: 0, health: 100, alive: true,
    });
    combat.tick();
    expect(state.flags.breakingTrap).toBe(true);
    expect(state.flags.trapId).toBe(780);
    combat.startBullspam();
    expect(combat.isBullspamming()).toBe(true);

    // Death immediately clears breakingTrap, trapId, and stops Bullspam
    state.player.alive = false;
    combat.tick();
    expect(state.flags.breakingTrap).toBe(false);
    expect(state.flags.trapId).toBeNull();
    expect(combat.isBullspamming()).toBe(false);
  });
});

describe("healing lifecycle, Anti-Sync timing, and first-tick trap detection", () => {
  it("cancels pending heal timers on reset so death+respawn never spawns duplicate heal loops", () => {
    vi.useFakeTimers();
    const { state, settings, protocol, sent } = makeTestHarness();
    const actionLock = new ActionLock();
    const damage = new DamageTracker(state);
    const hats = new HatArbiter({ state, protocol }, damage);
    const healing = new HealingModule(
      { state, getSettings: () => settings, protocol, notify: () => {} },
      { actionLock, damage, hats, isTrapped: () => false, onHealPlaced: () => {} },
    );

    settings.combat.healMode = "lovey";
    settings.combat.antiClownHeal = false;
    state.player.health = 75; // lovey delay = 110ms, below bigHit (>=30) threshold
    healing.tick(buildCombatTick(state, settings));

    // Die after 50ms (before the first 110ms timer fires), reset, then respawn at 60ms
    vi.advanceTimersByTime(50);
    state.player.alive = false;
    healing.reset();

    vi.advanceTimersByTime(10);
    state.player.alive = true;
    state.player.health = 75;
    healing.tick(buildCombatTick(state, settings));

    // At t=115ms the stale first-life timer would have fired if not cancelled
    vi.advanceTimersByTime(55);
    const foodsBeforeSecondLife = sent.filter(
      (p) => p[0] === ClientPacket.SELECT_ITEM && p[1] === ItemType.FOOD,
    );
    expect(foodsBeforeSecondLife.length).toBe(0);

    // At t=175ms (115ms after respawn), only the single second-life heal fires
    vi.advanceTimersByTime(60);
    const foodsAfterSecondLife = sent.filter(
      (p) => p[0] === ClientPacket.SELECT_ITEM && p[1] === ItemType.FOOD,
    );
    expect(foodsAfterSecondLife.length).toBe(1);
    vi.useRealTimers();
  });

  it("delivers Anti-Sync heal after shame floor in Hybrid mode and tracks Lovey raw burst heals", () => {
    vi.useFakeTimers();
    const { state, settings, protocol, sent } = makeTestHarness();
    const actionLock = new ActionLock();
    const damage = new DamageTracker(state);
    const hats = new HatArbiter({ state, protocol }, damage);
    let healCallbacks = 0;
    const healing = new HealingModule(
      { state, getSettings: () => settings, protocol, notify: () => {} },
      { actionLock, damage, hats, isTrapped: () => false, onHealPlaced: () => { healCallbacks++; } },
    );

    // Hybrid + antiClownHeal ON, damage just happened (lastDamageAt = now), autoHeal OFF so only Anti-Sync can heal
    settings.combat.autoHeal = false;
    settings.combat.antiSync = true;
    settings.combat.antiClownHeal = true;
    settings.combat.healMode = "hybrid";
    state.player.health = 55;
    state.flags.lastDamageAt = performance.now();
    state.nearestEnemy = {
      id: 99, sid: 99, type: RawEntityType.PLAYER, x: 1120, y: 5000,
      vx: 0, vy: 0, dir: 0, weapon: 28, hat: 0, team: 0, health: 100, alive: true,
    };

    expect(healing.tick(buildCombatTick(state, settings))).toBe(true);
    // Must not silently drop at 20-40ms; must actually eat once the 115ms shame floor clears
    vi.advanceTimersByTime(140);
    const hybridFoods = sent.filter((p) => p[0] === ClientPacket.SELECT_ITEM && p[1] === ItemType.FOOD);
    expect(hybridFoods.length).toBe(1);
    expect(healCallbacks).toBe(1);

    // Lovey raw burst at hp <= 50 must still notify onHealPlaced and acquire ActionLock
    sent.length = 0;
    healCallbacks = 0;
    actionLock.reset();
    state.flags.antiSyncCooldown = false;
    settings.combat.healMode = "lovey";
    settings.combat.antiClownHeal = false;
    state.player.health = 45;

    expect(healing.tick(buildCombatTick(state, settings))).toBe(true);
    const loveyFoods = sent.filter((p) => p[0] === ClientPacket.SELECT_ITEM && p[1] === ItemType.FOOD);
    expect(loveyFoods.length).toBe(2);
    expect(healCallbacks).toBe(2);
    expect(actionLock.isLocked(performance.now())).toBe(true);
    vi.useRealTimers();
  });

  it("applies high_ping 195ms pacing on the very first heal when ping >= 80", () => {
    vi.useFakeTimers();
    const { state, settings, protocol, sent } = makeTestHarness();
    const actionLock = new ActionLock();
    const damage = new DamageTracker(state);
    const hats = new HatArbiter({ state, protocol }, damage);
    const healing = new HealingModule(
      { state, getSettings: () => settings, protocol, notify: () => {} },
      { actionLock, damage, hats, isTrapped: () => false, onHealPlaced: () => {} },
    );

    settings.combat.healMode = "high_ping";
    settings.combat.antiClownHeal = false;
    state.stats.ping = 110;
    state.player.health = 60;
    healing.tick(buildCombatTick(state, settings));

    // Should not fire at 120ms (old fallback was 70-95ms)
    vi.advanceTimersByTime(120);
    expect(sent.some((p) => p[0] === ClientPacket.SELECT_ITEM && p[1] === ItemType.FOOD)).toBe(false);
    // Fires at 195ms
    vi.advanceTimersByTime(80);
    expect(sent.some((p) => p[0] === ClientPacket.SELECT_ITEM && p[1] === ItemType.FOOD)).toBe(true);
    vi.useRealTimers();
  });

  it("reports isTrapped() true on tick 1 before healing runs so Anti-Sync does not equip Crystal while trapped", () => {
    const { state, settings, protocol, sent } = makeTestHarness();
    const combat = new CombatEngine({ state, getSettings: () => settings, protocol, notify: () => {} });

    settings.combat.autoBreakTrap = false;
    settings.combat.antiSync = true;
    state.player.lastHatEquipTime = -5000;
    state.player.health = 55;
    state.entities.set(781, {
      id: 781, sid: 99, type: RawEntityType.TRAP, x: 1015, y: 5000,
      vx: 0, vy: 0, dir: 0, weapon: 0, hat: 0, team: 0, health: 100, alive: true,
    });
    state.nearestEnemy = {
      id: 99, sid: 99, type: RawEntityType.PLAYER, x: 1120, y: 5000,
      vx: 0, vy: 0, dir: 0, weapon: 28, hat: 0, team: 0, health: 100, alive: true,
    };

    combat.tick();
    // Anti-Sync must see isTrapped() === true on tick 1 and NOT swap to Crystal
    const hats = sent.filter((p) => p[0] === ClientPacket.HAT).map((p) => p[1]);
    expect(hats).not.toContain(Hats.CRYSTAL);
  });
});

describe("finishers, hat arbiter, placer, weapon reload, and macro safety", () => {
  it("only fires musketSync and doubleMusketSync with ranged secondaries (Musket/Bow/Crossbow)", () => {
    const { state, settings, protocol, sent } = makeTestHarness();
    const actionLock = new ActionLock();
    const damage = new DamageTracker(state);
    const weapons = new WeaponTracker();
    const hats = new HatArbiter({ state, protocol }, damage, weapons);
    const finishers = new FinishersModule(
      { state, protocol },
      { actionLock, hats, weapons, isBullspamming: () => false },
    );

    settings.combat.musketSync = true;
    settings.combat.doubleMusketSync = true;
    state.itemBar.primary = 28; // Naginata
    state.nearestEnemy = {
      id: 99, sid: 99, type: RawEntityType.PLAYER, x: 1120, y: 5000,
      vx: 0, vy: 0, dir: 0, weapon: 17, hat: 0, team: 0, health: 40, alive: true,
    };

    // Hammer (15), Shield (11), and Pearl (50) must NOT trigger musketSync or doubleMusketSync
    for (const nonRanged of [15, 11, 50]) {
      state.itemBar.secondary = nonRanged;
      state.flags.shotSyncCooldown = false;
      sent.length = 0;
      expect(finishers.tick(buildCombatTick(state, settings, 1000))).toBe(false);
      expect(sent.length).toBe(0);
    }

    // Bow (26) and Crossbow (27) are ranged secondaries and SHOULD fire
    state.itemBar.secondary = 26;
    state.flags.shotSyncCooldown = false;
    expect(finishers.tick(buildCombatTick(state, settings, 1000))).toBe(true);
    expect(sent.some((p) => p[0] === ClientPacket.SELECT_BY_ID && p[1] === 26)).toBe(true);
  });

  it("ignores local ATTACK_ANIMATION echoes right after place() so healing/placing does not lock out Musket", () => {
    const { state, settings, protocol } = makeTestHarness();
    const combat = new CombatEngine({ state, getSettings: () => settings, protocol, notify: () => {} });

    settings.combat.musketSync = true;
    settings.combat.doubleMusketSync = false;
    state.itemBar.primary = 28;
    state.itemBar.secondary = 4; // Musket
    state.player.weapon = 4;
    state.mainWeapon = ItemType.SECONDARY;
    state.nearestEnemy = {
      id: 99, sid: 99, type: RawEntityType.PLAYER, x: 1400, y: 5000,
      vx: 0, vy: 0, dir: 0, weapon: 17, hat: 0, team: 0, health: 40, alive: true,
    };

    // Place food -> protocol immediately restores weapon (4) -> server echoes ATTACK_ANIMATION for local player
    protocol.place(ItemType.FOOD, 0);
    state.player.weapon = 4;
    protocol.handleIncomingRaw(new Uint8Array([ServerPacket.ATTACK_ANIMATION, state.player.id & 0xff, (state.player.id >> 8) & 0xff]));

    // Musket must NOT be falsely locked out by the food place animation
    combat.tick();
    expect(state.flags.shotSyncCooldown).toBe(true);
  });

  it("respects manual hat lock and active Scuba/Immunity during finisher and placer Berserker swaps, and HatArbiter does not claim unequipped hats", () => {
    const { state, settings, protocol, sent } = makeTestHarness();
    const actionLock = new ActionLock();
    const damage = new DamageTracker(state);
    const weapons = new WeaponTracker();
    const hats = new HatArbiter({ state, protocol }, damage, weapons);

    // HatArbiter on cooldown must NOT mark activeAutoHatSource as "immunity" when it could not equip
    settings.combat.autoImmunity = true;
    state.player.hat = Hats.CRYSTAL;
    state.player.lastHatEquipTime = performance.now(); // cooldown active
    state.player.health = 50;
    state.nearestEnemy = {
      id: 99, sid: 99, type: RawEntityType.PLAYER, x: 1120, y: 5000,
      vx: 0, vy: 0, dir: 0, weapon: 28, hat: Hats.BERSERKER, team: 0, health: 50, alive: true,
    };
    hats.evaluate(buildCombatTick(state, settings), false);
    expect(hats.getActiveSource()).toBe("none");

    // Manual hat lock must block FinishersModule & PlacerModule from ripping off hat for Berserker
    state.player.lastHatEquipTime = -5000;
    hats.notifyManualEquip(2000);
    const finishers = new FinishersModule(
      { state, protocol },
      { actionLock, hats, weapons, isBullspamming: () => false },
    );
    settings.combat.naginataSync = true;
    state.player.health = 80;
    state.itemBar.primary = 28;
    state.itemBar.secondary = 4;
    state.mainWeapon = ItemType.SECONDARY;
    sent.length = 0;
    expect(finishers.tick(buildCombatTick(state, settings))).toBe(true);
    expect(sent.some((p) => p[0] === ClientPacket.HAT && p[1] === Hats.BERSERKER)).toBe(false);
    // Naginata Sync must also restore mainWeapon (secondary Musket = 4)
    expect(sent.some((p) => p[0] === ClientPacket.SELECT_BY_ID && p[1] === 4)).toBe(true);
  });

  it("guards AutoReplacer on alive/trapped/actionLock/free-spot and preserves held LMB on stopBullspam()", () => {
    vi.useFakeTimers();
    const { state, settings, protocol, sent } = makeTestHarness();
    const actionLock = new ActionLock();
    const damage = new DamageTracker(state);
    const hats = new HatArbiter({ state, protocol }, damage);
    const placer = new PlacerModule(
      { state, getSettings: () => settings, protocol },
      { actionLock, hats, isTrapped: () => true, isBullspamming: () => false },
    );

    settings.combat.autoReplacer = true;
    const enemy = {
      id: 99, sid: 99, type: RawEntityType.PLAYER, x: 1150, y: 5000,
      vx: 0, vy: 0, dir: 0, weapon: 17, hat: 0, team: 0, health: 100, alive: true,
    };
    const oldTrap = {
      id: 550, sid: 7, type: RawEntityType.TRAP, x: 1085, y: 5000,
      vx: 0, vy: 0, dir: 0, weapon: 0, hat: 0, team: 0, health: 100, alive: true,
    };

    // Suppressed when trapped
    placer.onEntityDestroyed({ entity: oldTrap, x: 1085, y: 5000, prevNearestEnemy: enemy });
    expect(sent.length).toBe(0);

    // Suppressed when dead or action-locked or spot blocked
    const placerFree = new PlacerModule(
      { state, getSettings: () => settings, protocol },
      { actionLock, hats, isTrapped: () => false, isBullspamming: () => false },
    );
    state.player.alive = false;
    placerFree.onEntityDestroyed({ entity: oldTrap, x: 1085, y: 5000, prevNearestEnemy: enemy });
    expect(sent.length).toBe(0);

    state.player.alive = true;
    // Spot blocked by another building right at (1085, 5000)
    state.entities.set(551, {
      id: 551, sid: 7, type: RawEntityType.SPIKE, x: 1085, y: 5000,
      vx: 0, vy: 0, dir: 0, weapon: 0, hat: 0, team: 0, health: 100, alive: true,
    });
    placerFree.onEntityDestroyed({ entity: oldTrap, x: 1085, y: 5000, prevNearestEnemy: enemy });
    expect(sent.length).toBe(0);
    state.entities.delete(551);

    // stopBullspam must NOT send STOP_ATTACK if LMB is still held, and SpikeInsta timeout must abort on death
    actionLock.reset();
    const macros = new MacroManager(
      { state, getSettings: () => settings, protocol },
      { actionLock, hats, isTrapped: () => false },
    );
    settings.combat.bullspam = true;
    state.keysDown.lmb = true;
    macros.startBullspam();
    sent.length = 0;
    macros.stopBullspam();
    expect(sent.some((p) => p[0] === ClientPacket.STOP_ATTACK)).toBe(false);

    // SpikeInsta timeout aborts if player dies before 55ms
    macros.executeSpikeInsta();
    sent.length = 0;
    state.player.alive = false;
    vi.advanceTimersByTime(100);
    expect(sent.some((p) => p[0] === ClientPacket.SELECT_ITEM && p[1] === ItemType.SPIKE)).toBe(false);
    vi.useRealTimers();
  });
});


