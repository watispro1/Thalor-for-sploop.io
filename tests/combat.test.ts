import { describe, expect, it, vi } from "vitest";
import { createSploopAPI, Vec2 } from "sploop.io-api";
import { ClientPacket, Hats, ItemType, RawEntityType } from "../src/constants.js";
import { createInitialState, SploopProtocolAdapter } from "../src/protocol.js";
import { cloneSettings, DEFAULT_SETTINGS } from "../src/settings/index.js";
import {
  findFreePlacementAngle,
  findFreePlacementAngles,
  getBreakSlot,
  isInRiver,
  isPlacementFree,
} from "../src/combat/geometry.js";
import { ActionLock, buildCombatTick } from "../src/combat/context.js";
import { DamageTracker } from "../src/combat/damage.js";
import { AimbotModule, computeAimAngle, predictTargetPosition } from "../src/combat/aim.js";
import { HatArbiter } from "../src/combat/hats.js";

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
