import { describe, expect, it, vi } from "vitest";
import { createSploopAPI } from "sploop.io-api";
import { ClientPacket, Hats, ItemType, RawEntityType, ServerPacket } from "../src/constants.js";
import { CombatEngine, predictTargetPosition } from "../src/combat/index.js";
import {
  createInitialState,
  decodeAngle8,
  encodeAngle16,
  getBiomeName,
  hasSecondaryWeapon,
  isAlly,
  isEnemyInAllyTrap,
  isSploopGameSocketUrl,
  recordOwnedWeapon,
  SploopProtocolAdapter,
} from "../src/protocol.js";
import { MultiboxManager } from "../src/multibox.js";
import { installSpinningSpikesHook, ThalorOverlay } from "../src/overlay.js";
import { checkForUpdates, compareSemver, parseUserscriptVersion } from "../src/updater.js";
import { buildBugReportMarkdown, buildGitHubIssueUrl } from "../src/ui/index.js";
import {
  applyPreset,
  cloneSettings,
  deepMerge,
  DEFAULT_SETTINGS,
  formatKey,
  ProfileStore,
  sanitizeSettings,
} from "../src/settings/index.js";
import { isInteractiveUiPath } from "../src/dom-utils.js";

function buildMoveUpdatePacket(
  entities: Array<{
    type: number;
    sid: number;
    id: number;
    x: number;
    y: number;
    flags?: number;
    dirByte?: number;
    weapon?: number;
    hat?: number;
    team?: number;
    hpByte?: number;
  }>,
): Uint8Array {
  const buf = new Uint8Array(1 + entities.length * 19);
  buf[0] = ServerPacket.MOVE_UPDATE;
  entities.forEach((e, idx) => {
    const off = 1 + idx * 19;
    buf[off + 0] = e.type;
    buf[off + 1] = e.sid;
    buf[off + 2] = e.id & 0xff;
    buf[off + 3] = (e.id >> 8) & 0xff;
    buf[off + 4] = e.x & 0xff;
    buf[off + 5] = (e.x >> 8) & 0xff;
    buf[off + 6] = e.y & 0xff;
    buf[off + 7] = (e.y >> 8) & 0xff;
    buf[off + 8] = e.flags ?? 0;
    buf[off + 9] = e.dirByte ?? 128;
    buf[off + 10] = e.weapon ?? 0;
    buf[off + 11] = e.hat ?? 0;
    buf[off + 12] = e.team ?? 0;
    buf[off + 13] = e.hpByte ?? 255;
  });
  return buf;
}

describe("Thalor v2.0.0 — sploop.io-api integration & protocol", () => {
  it("encodes and decodes 16-bit and 8-bit angles accurately", () => {
    const [lo, hi] = encodeAngle16(Math.PI / 2);
    const decoded = (((hi << 8) | lo) / 65535) * Math.PI * 2 - Math.PI;
    expect(Math.abs(decoded - Math.PI / 2)).toBeLessThan(0.005);
    expect(Math.abs(decodeAngle8(0) - -Math.PI)).toBeLessThan(0.01);
    expect(Math.abs(decodeAngle8(255) - Math.PI)).toBeLessThan(0.01);
  });

  it("tracks owned primary/secondary weapons and never sends slot indices on SELECT_BY_ID", () => {
    const api = createSploopAPI({ autoMountUi: false });
    const state = createInitialState();
    const settings = cloneSettings(DEFAULT_SETTINGS);
    const sent: Uint8Array[] = [];

    vi.spyOn(api.socket, "isConnected").mockReturnValue(true);
    vi.spyOn(api.socket, "sendRaw").mockImplementation((d) => {
      if (d instanceof Uint8Array) sent.push(d);
      return true;
    });

    const adapter = new SploopProtocolAdapter({
      api,
      state,
      getSettings: () => settings,
      notify: () => {},
      onCombatTick: () => {},
    });
    adapter.install();

    // Simulate SPAWN with Katana (17) and Apple (10) — no secondary weapon
    adapter.handleIncomingRaw(JSON.stringify([ServerPacket.SPAWN, 42, "Tester", 0, [17, 10]]));
    expect(state.player.id).toBe(42);
    expect(state.itemBar.primary).toBe(17);
    expect(hasSecondaryWeapon(state)).toBe(false);

    // Asking for SECONDARY when unowned must safely select PRIMARY (Katana = 17)
    adapter.selectSlot(ItemType.SECONDARY);
    expect(Array.from(sent[0]!)).toEqual([ClientPacket.SELECT_BY_ID, 17]);

    // Placing a spike must send SELECT_ITEM(4) -> ATTACK -> STOP_ATTACK -> force weapon restore
    sent.length = 0;
    state.player.weapon = 17;
    adapter.place(ItemType.SPIKE, 0);
    expect(Array.from(sent[0]!)).toEqual([ClientPacket.SELECT_ITEM, ItemType.SPIKE]);
    expect(sent[1]![0]).toBe(ClientPacket.ATTACK);
    expect(Array.from(sent[2]!)).toEqual([ClientPacket.STOP_ATTACK]);
    expect(Array.from(sent[3]!)).toEqual([ClientPacket.SELECT_BY_ID, 17]);

    // equipHat sends buy+equip ([5, id] x2)
    sent.length = 0;
    adapter.equipHat(Hats.BERSERKER, true);
    expect(Array.from(sent[0]!)).toEqual([ClientPacket.HAT, Hats.BERSERKER]);
    expect(Array.from(sent[1]!)).toEqual([ClientPacket.HAT, Hats.BERSERKER]);

    // AutoHeal must NOT eat at 0ms (prevents Clown Hat), and MUST eat after humanized reaction delay
    vi.useFakeTimers();
    sent.length = 0;
    state.player.alive = true;
    state.player.health = 60;
    const combat = new CombatEngine({
      state,
      getSettings: () => settings,
      protocol: adapter,
      notify: () => {},
    });
    combat.tick();
    expect(sent.some((p) => p[0] === ClientPacket.SELECT_ITEM && p[1] === ItemType.FOOD)).toBe(false);
    vi.advanceTimersByTime(220);
    expect(sent.some((p) => p[0] === ClientPacket.SELECT_ITEM && p[1] === ItemType.FOOD)).toBe(true);
    state.player.health = 100; // stop loop cleanly
    vi.useRealTimers();

    // Insta-placing works on balanced and rage presets too
    for (const preset of ["balanced", "rage"] as const) {
      applyPreset(settings, preset);
      sent.length = 0;
      adapter.place(ItemType.SPIKE, 0);
      expect(sent.some((p) => p[0] === ClientPacket.SELECT_ITEM && p[1] === ItemType.SPIKE)).toBe(true);
      expect(sent.some((p) => p[0] === ClientPacket.ATTACK)).toBe(true);
    }

    // Upgrading to Musket (4) unlocks secondary
    recordOwnedWeapon(state, 4);
    expect(hasSecondaryWeapon(state)).toBe(true);
    sent.length = 0;
    adapter.selectSlot(ItemType.SECONDARY);
    expect(Array.from(sent[0]!)).toEqual([ClientPacket.SELECT_BY_ID, 4]);
  });

  it("decodes MOVE_UPDATE, mirrors entities into sploop.io-api WorldState, and respects target priority", () => {
    const api = createSploopAPI({ autoMountUi: false });
    const state = createInitialState();
    const settings = cloneSettings(DEFAULT_SETTINGS);
    settings.combat.targetPriority = "lowest-hp";

    const adapter = new SploopProtocolAdapter({
      api,
      state,
      getSettings: () => settings,
      notify: () => {},
      onCombatTick: () => {},
    });
    adapter.install();

    adapter.handleIncomingRaw(JSON.stringify([ServerPacket.SPAWN, 1, "Me", 0, [28]]));
    const pkt = buildMoveUpdatePacket([
      { type: RawEntityType.PLAYER, sid: 1, id: 1, x: 1000, y: 1000, weapon: 28, hpByte: 255 },
      { type: RawEntityType.PLAYER, sid: 2, id: 2, x: 1100, y: 1000, hat: Hats.CRYSTAL, hpByte: 255 },
      { type: RawEntityType.PLAYER, sid: 3, id: 3, x: 1220, y: 1000, hat: Hats.BERSERKER, hpByte: 80 },
    ]);
    adapter.handleIncomingRaw(pkt);

    expect(state.enemiesList.length).toBe(2);
    expect(state.nearestEnemy?.id).toBe(3); // lowest-hp priority selects enemy #3
    expect(api.world.getEnemies().length).toBe(2);
    expect(api.world.getLocalPlayer().x).toBe(1000);
  });

  it("clamps velocity lead prediction via GameMath.predictPosition", () => {
    const pred = predictTargetPosition(
      { x: 0, y: 0 },
      { id: 2, sid: 2, type: 0, x: 200, y: 0, vx: 500, vy: 0, dir: 0, weapon: 0, hat: 0, team: 0, health: 100, alive: true },
      28,
    );
    expect(pred.x).toBeLessThanOrEqual(380.01);
    expect(pred.x).toBeGreaterThan(200);
  });

  it("enforces PPS Guard throttling", () => {
    const api = createSploopAPI({ autoMountUi: false });
    const state = createInitialState();
    const settings = cloneSettings(DEFAULT_SETTINGS);
    settings.misc.ppsGuard = true;
    settings.misc.maxPps = 3;

    vi.spyOn(api.socket, "isConnected").mockReturnValue(true);
    vi.spyOn(api.socket, "sendRaw").mockReturnValue(true);

    const adapter = new SploopProtocolAdapter({
      api,
      state,
      getSettings: () => settings,
      notify: () => {},
      onCombatTick: () => {},
    });

    expect(adapter.sendRawBytes([18])).toBe(true);
    expect(adapter.sendRawBytes([18])).toBe(true);
    expect(adapter.sendRawBytes([18])).toBe(true);
    expect(adapter.sendRawBytes([18])).toBe(false);
  });

  it("applies presets, merges settings safely, and formats mouse/keyboard binds", () => {
    const s = cloneSettings(DEFAULT_SETTINGS);
    applyPreset(s, "legit");
    expect(s.combat.legitMode).toBe(true);
    expect(s.combat.autoPlacer).toBe(false);

    applyPreset(s, "rage");
    expect(s.combat.legitMode).toBe(false);
    expect(s.combat.musketSync).toBe(true);

    const merged = deepMerge(cloneSettings(DEFAULT_SETTINGS) as unknown as Record<string, unknown>, {
      visuals: { theme: "cyan" },
    }) as unknown as typeof DEFAULT_SETTINGS;
    expect(merged.visuals.theme).toBe("cyan");
    expect(merged.visuals.radar).toBe(true);

    expect(formatKey("Mouse2")).toBe("RMB");
    expect(formatKey("Mouse3")).toBe("MB4");
    expect(formatKey("ShiftLeft")).toBe("L-SHIFT");
    expect(formatKey("KeyV")).toBe("V");
  });

  it("parses userscript versions, compares semver, and detects updates", async () => {
    expect(parseUserscriptVersion("// @version      2.2.0\n")).toBe("2.2.0");
    expect(compareSemver("2.2.0", "2.1.0")).toBe(1);
    expect(compareSemver("2.1.0", "2.1.0")).toBe(0);
    expect(compareSemver("2.0.9", "2.1.0")).toBe(-1);
    expect(compareSemver("3.2.0", "3.2.0-rc.1")).toBe(1);
    expect(compareSemver("3.2.0-beta.11", "3.2.0-beta.2")).toBe(1);
    expect(compareSemver("3.2.0+build.2", "3.2.0+build.1")).toBe(0);
    expect(compareSemver("3.2.0-01", "3.2.0")).toBe(0);

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => "// ==UserScript==\n// @version 2.3.0\n// ==/UserScript==",
    }) as unknown as typeof fetch;

    const res = await checkForUpdates("2.1.0", mockFetch);
    expect(res.updateAvailable).toBe(true);
    expect(res.remoteVersion).toBe("2.3.0");
  });

  it("handles Multibox (BETA) slave sync and accurate Sploop.io biome detection", () => {
    expect(getBiomeName(1500)).toBe("snow");
    expect(getBiomeName(5000)).toBe("plains");
    expect(getBiomeName(8500)).toBe("river");
    expect(getBiomeName(9400)).toBe("desert");

    const api = createSploopAPI({ autoMountUi: false });
    const state = createInitialState();
    state.player.alive = true;
    state.player.x = 1000;
    state.player.y = 1000;
    const settings = cloneSettings(DEFAULT_SETTINGS);
    settings.multibox.enabled = true;
    settings.multibox.role = "slave";
    settings.multibox.followMaster = true;
    settings.multibox.followDistance = 100;

    const adapter = new SploopProtocolAdapter({
      api,
      state,
      getSettings: () => settings,
      notify: () => {},
      onCombatTick: () => {},
    });
    const equipSpy = vi.spyOn(adapter, "equipHat").mockReturnValue(true);
    const moveAngleSpy = vi.spyOn(adapter, "moveAngle").mockImplementation(() => {});

    const mb = new MultiboxManager({
      state,
      getSettings: () => settings,
      protocol: adapter,
      notify: () => {},
    });

    mb.handleMessage({ type: "heartbeat", senderId: "tab_master", role: "master", x: 1400, y: 1000, ts: Date.now() });
    expect(mb.getPeers().length).toBe(1);
    mb.tickSlaveFollow();
    expect(moveAngleSpy).toHaveBeenCalledTimes(1);

    mb.handleMessage({ type: "hat", senderId: "tab_master", hatId: Hats.BERSERKER });
    expect(equipSpy).toHaveBeenCalledWith(Hats.BERSERKER, true);
    mb.handleMessage({ type: "hat", senderId: "tab_master", hatId: Number.NaN });
    mb.handleMessage({ type: "chat", senderId: "tab_master", text: "x".repeat(281) });
    expect(equipSpy).toHaveBeenCalledTimes(1);
  });

  it("integrates sploop.io-api v2 StatsTracker and PacketDebugger", () => {
    const api = createSploopAPI({ autoMountUi: false });
    const state = createInitialState();
    const settings = cloneSettings(DEFAULT_SETTINGS);

    const adapter = new SploopProtocolAdapter({
      api,
      state,
      getSettings: () => settings,
      notify: () => {},
      onCombatTick: () => {},
    });
    adapter.install();
    api.debugger.start();

    adapter.handleIncomingRaw(JSON.stringify([ServerPacket.KILLED, "Killed Rival"]));
    adapter.handleIncomingRaw(JSON.stringify([ServerPacket.KILLED, "Killed Rival2"]));
    adapter.handleIncomingRaw(JSON.stringify([ServerPacket.DIED]));

    const snap = api.stats.getSnapshot();
    expect(snap.kills).toBe(2);
    expect(snap.deaths).toBe(1);
    expect(snap.bestStreak).toBe(2);
    expect(snap.kdRatio).toBe(2);

    expect(typeof api.debugger.exportJSON()).toBe("string");
  });

  it("enforces strict single-action-per-tick priority mutex and yields to manual input", () => {
    const api = createSploopAPI({ autoMountUi: false });
    const state = createInitialState();
    const settings = cloneSettings(DEFAULT_SETTINGS);
    applyPreset(settings, "rage");
    const sent: Uint8Array[] = [];

    vi.spyOn(api.socket, "isConnected").mockReturnValue(true);
    vi.spyOn(api.socket, "sendRaw").mockImplementation((d) => {
      if (d instanceof Uint8Array) sent.push(d);
      return true;
    });

    const adapter = new SploopProtocolAdapter({
      api,
      state,
      getSettings: () => settings,
      notify: () => {},
      onCombatTick: () => {},
    });
    const combat = new CombatEngine({
      state,
      getSettings: () => settings,
      protocol: adapter,
      notify: () => {},
    });

    state.player.alive = true;
    state.player.x = 1000;
    state.player.y = 5000;
    state.player.health = 50; // triggers Anti-Sync
    state.nearestEnemy = {
      id: 99, sid: 99, type: 0, x: 1120, y: 5000, vx: 0, vy: 0, dir: 0,
      weapon: 17, hat: Hats.BERSERKER, team: 0, health: 40, alive: true,
    };

    combat.tick();
    // Anti-Sync MUST win exclusively — no TRAP (7), SPIKE (4), TURRET (10), or 0ms instant double-eat
    const placedSlots = sent.filter((p) => p[0] === ClientPacket.SELECT_ITEM).map((p) => p[1]);
    expect(placedSlots.length).toBe(0);

    // Holding LEFT CLICK (your normal attack) must NOT switch combat automation off any more.
    // Exactly one action wins the tick (the Naginata finisher), no placer/turret piles on top of it,
    // and your held click is put back afterwards because the finisher ends with STOP_ATTACK.
    sent.length = 0;
    state.player.health = 100;
    state.keysDown.lmb = true;
    combat.tick();
    expect(sent.filter((p) => p[0] === ClientPacket.SELECT_ITEM && p[1] >= ItemType.WALL).length).toBe(0);
    expect(sent[sent.length - 1]![0]).toBe(ClientPacket.ATTACK);

    // Manual hat lock prevents AutoHats from immediately overwriting user's chosen hat
    sent.length = 0;
    state.keysDown.lmb = false;
    state.player.y = 8500; // in river
    state.player.hat = Hats.BERSERKER;
    combat.notifyManualHatEquip(2500);
    combat.tick();
    expect(sent.filter((p) => p[0] === ClientPacket.HAT).length).toBe(0);
  });

  it("stays calm in traps: ignores own traps, no hat/weapon spam, restores hat after cooldown", () => {
    vi.useFakeTimers();
    const api = createSploopAPI({ autoMountUi: false });
    const state = createInitialState();
    const settings = cloneSettings(DEFAULT_SETTINGS);
    applyPreset(settings, "rage");
    settings.combat.autoHeal = false;
    settings.combat.antiTrapRing = false;
    settings.combat.autoPlacer = false;
    settings.combat.autoTurret = false;
    settings.combat.autoBoostChase = false;
    settings.misc.autoChat = false;
    const sent: Uint8Array[] = [];
    vi.spyOn(api.socket, "isConnected").mockReturnValue(true);
    vi.spyOn(api.socket, "sendRaw").mockImplementation((d) => {
      if (d instanceof Uint8Array) sent.push(d);
      return true;
    });
    const adapter = new SploopProtocolAdapter({
      api, state, getSettings: () => settings, notify: () => {}, onCombatTick: () => {},
    });
    const combat = new CombatEngine({ state, getSettings: () => settings, protocol: adapter, notify: () => {} });

    state.player.alive = true;
    state.player.id = 42;
    state.player.sid = 7;
    state.player.x = 1000;
    state.player.y = 5000;
    state.player.health = 100;
    state.player.hat = Hats.CRYSTAL;
    state.player.savedHat = Hats.CRYSTAL;
    state.player.lastHatEquipTime = -10000;
    state.itemBar.primary = 17;
    state.player.weapon = 17;

    // 1) Our OWN trap (same owner sid) right on top of us must never trigger Auto Break
    state.entities.set(500, {
      id: 500, sid: 7, type: RawEntityType.TRAP, x: 1010, y: 5000, vx: 0, vy: 0, dir: 0,
      weapon: 0, hat: 0, team: 0, health: 100, alive: true,
    });
    for (let i = 0; i < 5; i++) { combat.tick(); vi.advanceTimersByTime(100); }
    expect(combat.isTrapped()).toBe(false);
    expect(sent.length).toBe(0);

    // 2) Enemy trap: Demolist sent once, no hat spam, no per-swing weapon restore
    state.entities.delete(500);
    state.entities.set(501, {
      id: 501, sid: 99, type: RawEntityType.TRAP, x: 1020, y: 5000, vx: 0, vy: 0, dir: 0,
      weapon: 0, hat: 0, team: 0, health: 100, alive: true,
    });
    for (let i = 0; i < 12; i++) { combat.tick(); vi.advanceTimersByTime(100); }
    expect(combat.isTrapped()).toBe(true);
    const hatPackets = sent.filter((p) => p[0] === ClientPacket.HAT);
    expect(hatPackets.length).toBe(2); // buy+equip pair exactly once (server hasn't confirmed, cooldown gates retries)
    expect(hatPackets.every((p) => p[1] === Hats.DEMOLIST)).toBe(true);
    const attacks = sent.filter((p) => p[0] === ClientPacket.ATTACK).length;
    expect(attacks).toBeGreaterThanOrEqual(3);
    // At most one initial SELECT_BY_ID to guarantee break weapon — zero per-swing swap spam
    expect(sent.filter((p) => p[0] === ClientPacket.SELECT_BY_ID).length).toBeLessThanOrEqual(1);

    // Small position jitter must not flicker the trapped state (hysteresis)
    state.player.x = 1000 - 50; // 70 away: > enter radius, < exit radius
    combat.tick();
    expect(combat.isTrapped()).toBe(true);

    // 3) Trap destroyed -> hat restored only after cooldown, then stops
    state.player.hat = Hats.DEMOLIST;
    state.entities.delete(501);
    sent.length = 0;
    state.player.lastHatEquipTime = performance.now();
    combat.tick();
    expect(combat.isTrapped()).toBe(false);
    expect(sent.filter((p) => p[0] === ClientPacket.HAT).length).toBe(0);
    vi.advanceTimersByTime(1600);
    combat.tick();
    const restore = sent.filter((p) => p[0] === ClientPacket.HAT);
    expect(restore.length).toBe(2);
    expect(restore[0]![1]).toBe(Hats.CRYSTAL);
    state.player.hat = Hats.CRYSTAL;
    sent.length = 0;
    vi.advanceTimersByTime(1600);
    combat.tick();
    expect(sent.filter((p) => p[0] === ClientPacket.HAT).length).toBe(0);
    vi.useRealTimers();
  });

  it("never spams placements when blocked in a trap and defers heals inside the shame gap", () => {
    vi.useFakeTimers();
    const api = createSploopAPI({ autoMountUi: false });
    const state = createInitialState();
    const settings = cloneSettings(DEFAULT_SETTINGS);
    applyPreset(settings, "rage");
    settings.combat.autoHeal = true;
    settings.combat.antiClownHeal = true;
    settings.combat.autoBreakTrap = true;
    settings.combat.antiTrapRing = true;
    settings.combat.antiSync = false;
    settings.misc.autoChat = false;
    const sent: Uint8Array[] = [];
    vi.spyOn(api.socket, "isConnected").mockReturnValue(true);
    vi.spyOn(api.socket, "sendRaw").mockImplementation((d) => {
      if (d instanceof Uint8Array) sent.push(d);
      return true;
    });
    const adapter = new SploopProtocolAdapter({
      api, state, getSettings: () => settings, notify: () => {}, onCombatTick: () => {},
    });
    const combat = new CombatEngine({ state, getSettings: () => settings, protocol: adapter, notify: () => {} });

    state.player.alive = true;
    state.player.id = 42;
    state.player.sid = 7;
    state.player.x = 1000;
    state.player.y = 5000;
    state.player.health = 70;
    state.player.hat = Hats.CRYSTAL;
    state.player.savedHat = Hats.CRYSTAL;
    state.player.lastHatEquipTime = -10000;
    state.itemBar.primary = 17;
    state.player.weapon = 17;
    // Simulate just having taken damage (inside the 140ms shame gap)
    state.flags.lastDamageAt = performance.now();

    // Enemy trap right under us
    state.entities.set(600, {
      id: 600, sid: 99, type: RawEntityType.TRAP, x: 1008, y: 5000, vx: 0, vy: 0, dir: 0,
      weapon: 0, hat: 0, team: 0, health: 100, alive: true,
    });
    // Close enemy + spikes blocking the front arc (±0.75 rad) so there is no room to place
    state.nearestEnemy = {
      id: 99, sid: 99, type: RawEntityType.PLAYER, x: 1120, y: 5000, vx: 0, vy: 0, dir: Math.PI,
      weapon: 17, hat: Hats.BERSERKER, team: 0, health: 100, alive: true,
    };
    state.entities.set(601, {
      id: 601, sid: 99, type: RawEntityType.SPIKE, x: 1085, y: 5000, vx: 0, vy: 0, dir: 0,
      weapon: 0, hat: 0, team: 0, health: 100, alive: true,
    });
    state.entities.set(602, {
      id: 602, sid: 99, type: RawEntityType.SPIKE, x: 1070, y: 5055, vx: 0, vy: 0, dir: 0,
      weapon: 0, hat: 0, team: 0, health: 100, alive: true,
    });
    state.entities.set(603, {
      id: 603, sid: 99, type: RawEntityType.SPIKE, x: 1070, y: 4945, vx: 0, vy: 0, dir: 0,
      weapon: 0, hat: 0, team: 0, health: 100, alive: true,
    });

    // Tick immediately: should NOT place any trap, SHOULD immediately start attacking the trap/spike
    combat.tick();
    expect(sent.filter((p) => p[0] === ClientPacket.SELECT_ITEM && p[1] === ItemType.TRAP).length).toBe(0);
    expect(sent.filter((p) => p[0] === ClientPacket.ATTACK).length).toBeGreaterThanOrEqual(1);
    // And should NOT have eaten yet (inside shame gap)
    expect(sent.filter((p) => p[0] === ClientPacket.SELECT_ITEM && p[1] === ItemType.FOOD).length).toBe(0);

    // After shame gap passes (>140ms), heal loop should eat safely
    vi.advanceTimersByTime(260);
    expect(sent.filter((p) => p[0] === ClientPacket.SELECT_ITEM && p[1] === ItemType.FOOD).length).toBeGreaterThanOrEqual(1);
    // Still zero trap placements attempted
    expect(sent.filter((p) => p[0] === ClientPacket.SELECT_ITEM && p[1] === ItemType.TRAP).length).toBe(0);

    state.player.health = 100;
    vi.useRealTimers();
  });

  it("auto-restores primary or secondary weapon and cursor angle after placing", () => {
    const api = createSploopAPI({ autoMountUi: false });
    const state = createInitialState();
    const settings = cloneSettings(DEFAULT_SETTINGS);
    const sent: Uint8Array[] = [];
    vi.spyOn(api.socket, "isConnected").mockReturnValue(true);
    vi.spyOn(api.socket, "sendRaw").mockImplementation((d) => {
      if (d instanceof Uint8Array) sent.push(d);
      return true;
    });
    const adapter = new SploopProtocolAdapter({
      api, state, getSettings: () => settings, notify: () => {}, onCombatTick: () => {},
    });

    state.itemBar.primary = 17; // Katana
    state.itemBar.secondary = 4; // Musket
    state.mouse.angle = 0;

    // With PRIMARY as main weapon, placing SPIKE at angle 1.2 sends BOTH SELECT_BY_ID(17) and SELECT_ITEM(0), then re-syncs ANGLE
    state.mainWeapon = ItemType.PRIMARY;
    adapter.place(ItemType.SPIKE, 1.2);
    expect(Array.from(sent[sent.length - 3]!)).toEqual([ClientPacket.SELECT_BY_ID, 17]);
    expect(Array.from(sent[sent.length - 2]!)).toEqual([ClientPacket.SELECT_ITEM, ItemType.PRIMARY]);
    expect(sent[sent.length - 1]![0]).toBe(ClientPacket.ANGLE);

    // With SECONDARY as main weapon, placing SPIKE sends BOTH SELECT_BY_ID(4) and SELECT_ITEM(1)
    sent.length = 0;
    state.mainWeapon = ItemType.SECONDARY;
    adapter.place(ItemType.SPIKE, 0);
    expect(Array.from(sent[sent.length - 2]!)).toEqual([ClientPacket.SELECT_BY_ID, 4]);
    expect(Array.from(sent[sent.length - 1]!)).toEqual([ClientPacket.SELECT_ITEM, ItemType.SECONDARY]);
  });

  it("v2.4.0: Anti-Boost traps rushing enemies, AutoReplace matches type, AutoBreak ignores Bow/Musket", () => {
    const api = createSploopAPI({ autoMountUi: false });
    const state = createInitialState();
    const settings = cloneSettings(DEFAULT_SETTINGS);
    applyPreset(settings, "rage");
    settings.combat.autoHeal = false;
    settings.combat.autoPlacer = false;
    settings.combat.autoTurret = false;
    settings.combat.antiSync = false;
    settings.combat.antiBoost = true;
    settings.combat.autoReplacer = true;
    settings.misc.autoChat = false;

    const sent: Uint8Array[] = [];
    vi.spyOn(api.socket, "isConnected").mockReturnValue(true);
    vi.spyOn(api.socket, "sendRaw").mockImplementation((d) => {
      if (d instanceof Uint8Array) sent.push(d);
      return true;
    });
    const adapter = new SploopProtocolAdapter({
      api, state, getSettings: () => settings, notify: () => {}, onCombatTick: () => {},
    });
    const combat = new CombatEngine({ state, getSettings: () => settings, protocol: adapter, notify: () => {} });

    state.player.alive = true;
    state.player.id = 42;
    state.player.sid = 7;
    state.player.x = 1000;
    state.player.y = 5000;
    state.player.health = 100;
    state.itemBar.primary = 17; // Katana
    state.itemBar.secondary = 4; // Musket

    // 1) Anti-Boost: rushing enemy approaching fast triggers TRAP placement
    state.nearestEnemy = {
      id: 99, sid: 99, type: RawEntityType.PLAYER, x: 1240, y: 5000, vx: -20, vy: 0, dir: Math.PI,
      weapon: 17, hat: Hats.BOOST, team: 0, health: 100, alive: true,
    };
    combat.tick();
    expect(sent.some((p) => p[0] === ClientPacket.SELECT_ITEM && p[1] === ItemType.TRAP)).toBe(true);

    // 2) AutoBreak with Musket (4) or Bow (26) secondary MUST use primary (17), never secondary
    for (const rangedId of [4, 26]) {
      sent.length = 0;
      state.itemBar.secondary = rangedId;
      state.player.weapon = rangedId;
      state.entities.set(700, {
        id: 700, sid: 99, type: RawEntityType.TRAP, x: 1010, y: 5000, vx: 0, vy: 0, dir: 0,
        weapon: 0, hat: 0, team: 0, health: 100, alive: true,
      });
      combat.tick();
      expect(sent.some((p) => p[0] === ClientPacket.SELECT_BY_ID && p[1] === 17)).toBe(true);
      expect(sent.some((p) => p[0] === ClientPacket.SELECT_BY_ID && p[1] === rangedId)).toBe(false);
      state.entities.delete(700);
      combat.tick();
    }

    // 3) AutoReplace matches destroyed ally SPIKE with SPIKE (not TRAP)
    sent.length = 0;
    state.flags.breakingTrap = false;
    state.entities.set(800, {
      id: 800, sid: 7, type: RawEntityType.SPIKE, x: 1090, y: 5000, vx: 0, vy: 0, dir: 0,
      weapon: 0, hat: 0, team: 0, health: 100, alive: true,
    });
    const pkt = buildMoveUpdatePacket([
      { type: RawEntityType.SPIKE, sid: 7, id: 800, x: 1090, y: 5000, flags: 2 },
    ]);
    adapter.handleIncomingRaw(pkt);
    expect(sent.some((p) => p[0] === ClientPacket.SELECT_ITEM && p[1] === ItemType.SPIKE)).toBe(true);

    // 4) While breaking a trap with Bow (26) as mainWeapon, eating food must restore PRIMARY (17), never Bow
    sent.length = 0;
    state.itemBar.primary = 17;
    state.itemBar.secondary = 26;
    state.mainWeapon = ItemType.SECONDARY;
    state.flags.breakingTrap = true;
    adapter.place(ItemType.FOOD, 0);
    expect(sent.some((p) => p[0] === ClientPacket.SELECT_BY_ID && p[1] === 26)).toBe(false);
    expect(sent.some((p) => p[0] === ClientPacket.SELECT_BY_ID && p[1] === 17)).toBe(true);
  });

  it("v2.4.2: builds formatted bug report Markdown and pre-filled GitHub issue URL", () => {
    const state = createInitialState();
    const settings = cloneSettings(DEFAULT_SETTINGS);
    state.player.alive = true;
    state.player.health = 75;
    state.itemBar.primary = 17;
    state.itemBar.secondary = 26;
    state.packetLog.push({
      time: Date.now(),
      direction: "out",
      opcode: ClientPacket.SELECT_BY_ID,
      name: "SELECT_BY_ID",
      size: 2,
      raw: new Uint8Array([ClientPacket.SELECT_BY_ID, 17]),
    });

    const md = buildBugReportMarkdown({
      title: "Trap bug",
      category: "Combat / Trap",
      description: "Repro steps here",
      includeDiagnostics: true,
      state,
      settings,
    });
    expect(md).toContain("Combat / Trap");
    expect(md).toContain("Repro steps here");
    expect(md).toContain("SELECT_BY_ID");
    expect(md).toContain("primary=17");

    const mdNoDiag = buildBugReportMarkdown({
      title: "Trap bug",
      category: "Other",
      description: "Simple report",
      includeDiagnostics: false,
      state,
      settings,
    });
    expect(mdNoDiag).not.toContain("### Diagnostics");

    const url = buildGitHubIssueUrl({
      title: "Trap bug",
      category: "Combat / Trap",
      description: "Repro steps here",
      includeDiagnostics: true,
      state,
      settings,
    });
    expect(url.startsWith("https://github.com/watispro1/Thalor-for-sploop.io/issues/new?")).toBe(true);
    expect(url).toContain(encodeURIComponent("[Combat / Trap] Trap bug"));
  });

  it("v2.4.3: pulls off trap/spike immediately when trapped and suppresses placement macros", () => {
    vi.useFakeTimers();
    const api = createSploopAPI({ autoMountUi: false });
    const state = createInitialState();
    const settings = cloneSettings(DEFAULT_SETTINGS);
    applyPreset(settings, "rage");
    settings.combat.autoHeal = false;
    settings.combat.antiTrapRing = false;
    settings.combat.antiSync = false;
    settings.misc.autoChat = false;

    const sent: Uint8Array[] = [];
    vi.spyOn(api.socket, "isConnected").mockReturnValue(true);
    vi.spyOn(api.socket, "sendRaw").mockImplementation((d) => {
      if (d instanceof Uint8Array) sent.push(d);
      return true;
    });
    const adapter = new SploopProtocolAdapter({
      api, state, getSettings: () => settings, notify: () => {}, onCombatTick: () => {},
    });
    const combat = new CombatEngine({ state, getSettings: () => settings, protocol: adapter, notify: () => {} });

    state.player.alive = true;
    state.player.id = 42;
    state.player.sid = 7;
    state.player.x = 1000;
    state.player.y = 5000;
    state.player.health = 100;
    state.itemBar.primary = 17; // Katana
    state.itemBar.secondary = 26; // Bow
    // Player is currently holding a non-weapon (trap/spike) and holding LMB
    state.player.weapon = -1;
    state.keysDown.lmb = true;
    state.entities.set(900, {
      id: 900, sid: 99, type: RawEntityType.TRAP, x: 1010, y: 5000, vx: 0, vy: 0, dir: 0,
      weapon: 0, hat: 0, team: 0, health: 100, alive: true,
    });

    // Even with LMB held, trapped player is pulled onto PRIMARY (17)
    combat.tick();
    expect(sent.some((p) => p[0] === ClientPacket.SELECT_BY_ID && p[1] === 17)).toBe(true);
    expect(state.player.weapon).toBe(17);

    // Spike/trap macros must NOT fire while trapped
    sent.length = 0;
    let spikeRan = 0;
    let healRan = 0;
    combat.startMacro("spike", () => { spikeRan++; }, () => 50);
    combat.startMacro("heal", () => { healRan++; }, () => 50);
    vi.advanceTimersByTime(160);
    expect(spikeRan).toBe(0);
    expect(healRan).toBeGreaterThanOrEqual(1);
    combat.stopAllMacros();

    // Selecting a non-weapon slot clears cached weapon ID
    adapter.selectSlot(ItemType.SPIKE, true);
    expect(state.player.weapon).toBe(-1);

    vi.useRealTimers();
  });

  it("v2.4.4: Anti-Trap Ring waits 260ms, avoids double-swap, and skips when ally trap covers enemy", () => {
    vi.useFakeTimers();
    const api = createSploopAPI({ autoMountUi: false });
    const state = createInitialState();
    const settings = cloneSettings(DEFAULT_SETTINGS);
    applyPreset(settings, "rage");
    settings.combat.autoHeal = false;
    settings.combat.autoBreakTrap = true;
    settings.combat.antiTrapRing = true;
    settings.combat.antiSync = false;
    settings.misc.autoChat = false;

    const sent: Uint8Array[] = [];
    vi.spyOn(api.socket, "isConnected").mockReturnValue(true);
    vi.spyOn(api.socket, "sendRaw").mockImplementation((d) => {
      if (d instanceof Uint8Array) sent.push(d);
      return true;
    });
    const adapter = new SploopProtocolAdapter({
      api, state, getSettings: () => settings, notify: () => {}, onCombatTick: () => {},
    });
    const combat = new CombatEngine({ state, getSettings: () => settings, protocol: adapter, notify: () => {} });

    state.player.alive = true;
    state.player.id = 42;
    state.player.sid = 7;
    state.player.x = 1000;
    state.player.y = 5000;
    state.player.health = 100;
    state.itemBar.primary = 17;
    state.player.weapon = 17;
    state.nearestEnemy = {
      id: 99, sid: 99, type: RawEntityType.PLAYER, x: 1170, y: 5000, vx: 0, vy: 0, dir: Math.PI,
      weapon: 17, hat: Hats.CRYSTAL, team: 0, health: 100, alive: true,
    };
    state.entities.set(950, {
      id: 950, sid: 99, type: RawEntityType.TRAP, x: 995, y: 5000, vx: 0, vy: 0, dir: 0,
      weapon: 0, hat: 0, team: 0, health: 100, alive: true,
    });

    // t=0: starts breaking immediately, does NOT place defensive trap yet
    combat.tick();
    expect(sent.filter((p) => p[0] === ClientPacket.SELECT_ITEM && p[1] === ItemType.TRAP).length).toBe(0);

    // t=300ms: places 1 defensive trap and returns (no extra break ATTACK after STOP_ATTACK in same tick)
    sent.length = 0;
    vi.advanceTimersByTime(300);
    combat.tick();
    const trapIdx = sent.findIndex((p) => p[0] === ClientPacket.SELECT_ITEM && p[1] === ItemType.TRAP);
    expect(trapIdx).toBeGreaterThanOrEqual(0);
    expect(state.flags.antiTrapRingCooldown).toBe(true);
    // After the trap placement sequence ends with SELECT_BY_ID(17), there should be NO extra ATTACK packet
    const afterTrap = sent.slice(trapIdx + 1);
    const stopIdx = afterTrap.findIndex((p) => p[0] === ClientPacket.STOP_ATTACK);
    expect(afterTrap.slice(stopIdx + 1).some((p) => p[0] === ClientPacket.ATTACK)).toBe(false);

    // If an ally trap already covers the enemy side, Anti-Trap Ring skips placing
    vi.advanceTimersByTime(600);
    state.entities.set(951, {
      id: 951, sid: 7, type: RawEntityType.TRAP, x: 1085, y: 5000, vx: 0, vy: 0, dir: 0,
      weapon: 0, hat: 0, team: 0, health: 100, alive: true,
    });
    sent.length = 0;
    combat.tick();
    expect(sent.filter((p) => p[0] === ClientPacket.SELECT_ITEM && p[1] === ItemType.TRAP).length).toBe(0);

    vi.useRealTimers();
  });

  it("v2.4.5: skips no-op hat swaps, sends 1 packet for owned hats, and overrides manual lock for traps", () => {
    const api = createSploopAPI({ autoMountUi: false });
    const state = createInitialState();
    const settings = cloneSettings(DEFAULT_SETTINGS);
    applyPreset(settings, "rage");
    settings.combat.autoHeal = false;
    settings.combat.autoBreakTrap = true;
    settings.combat.antiTrapRing = false;
    settings.combat.antiSync = false;
    settings.misc.autoChat = false;

    const sent: Uint8Array[] = [];
    vi.spyOn(api.socket, "isConnected").mockReturnValue(true);
    vi.spyOn(api.socket, "sendRaw").mockImplementation((d) => {
      if (d instanceof Uint8Array) sent.push(d);
      return true;
    });
    const adapter = new SploopProtocolAdapter({
      api, state, getSettings: () => settings, notify: () => {}, onCombatTick: () => {},
    });
    const combat = new CombatEngine({ state, getSettings: () => settings, protocol: adapter, notify: () => {} });

    state.player.alive = true;
    state.player.id = 42;
    state.player.sid = 7;
    state.player.x = 1000;
    state.player.y = 5000;
    state.player.health = 100;
    state.player.lastHatEquipTime = -10000;

    // 1) Already wearing CRYSTAL -> equipHat returns false and sends nothing
    state.player.hat = Hats.CRYSTAL;
    expect(adapter.equipHat(Hats.CRYSTAL, true)).toBe(false);
    expect(sent.length).toBe(0);

    // 2) MOVE_UPDATE confirms DEMOLIST is owned -> next equip sends only 1 packet
    adapter.handleIncomingRaw(buildMoveUpdatePacket([
      { type: RawEntityType.PLAYER, sid: 7, id: 42, x: 1000, y: 5000, hat: Hats.DEMOLIST },
    ]));
    state.player.hat = Hats.CRYSTAL;
    state.player.lastHatEquipTime = -10000;
    sent.length = 0;
    expect(adapter.equipHat(Hats.DEMOLIST, true, false)).toBe(true);
    expect(sent.filter((p) => p[0] === ClientPacket.HAT).length).toBe(1);

    // 3) Trapped DEMOLIST overrides manual hat lock
    state.player.hat = Hats.BERSERKER;
    state.player.lastHatEquipTime = -10000;
    combat.notifyManualHatEquip(1600);
    state.entities.set(990, {
      id: 990, sid: 99, type: RawEntityType.TRAP, x: 1005, y: 5000, vx: 0, vy: 0, dir: 0,
      weapon: 0, hat: 0, team: 0, health: 100, alive: true,
    });
    sent.length = 0;
    combat.tick();
    expect(sent.some((p) => p[0] === ClientPacket.HAT && p[1] === Hats.DEMOLIST)).toBe(true);
  });

  it("v2.5.0: supports config profile slots, detects enemies in ally traps, and prunes stale entities", () => {
    const api = createSploopAPI({ autoMountUi: false });
    const state = createInitialState();
    const settings = cloneSettings(DEFAULT_SETTINGS);
    settings.visuals.theme = "cyan";
    const store = new ProfileStore(api.storage);
    const p1 = store.create("Slot 1", settings);
    const loaded1 = store.load(p1.id, cloneSettings(DEFAULT_SETTINGS));
    expect(loaded1.visuals.theme).toBe("cyan");
    expect(store.list()).toHaveLength(1);

    // Enemy inside ally trap detection
    state.player.id = 42;
    state.player.sid = 7;
    state.player.x = 1000;
    state.player.y = 5000;
    const victim = {
      id: 99, sid: 99, type: RawEntityType.PLAYER, x: 1120, y: 5000, vx: 0, vy: 0, dir: 0,
      weapon: 17, hat: 0, team: 0, health: 100, alive: true,
    };
    state.entities.set(1001, {
      id: 1001, sid: 7, type: RawEntityType.TRAP, x: 1110, y: 5000, vx: 0, vy: 0, dir: 0,
      weapon: 0, hat: 0, team: 0, health: 100, alive: true,
    });
    expect(isEnemyInAllyTrap(state, victim)).toBe(true);
    expect(isEnemyInAllyTrap(state, { ...victim, x: 1400 })).toBe(false);

    // Entity pruning guard when >400 distant entries accumulate
    for (let i = 2000; i < 2450; i++) {
      state.entities.set(i, {
        id: i, sid: 55, type: RawEntityType.SPIKE, x: 5000, y: 5000, vx: 0, vy: 0, dir: 0,
        weapon: 0, hat: 0, team: 0, health: 100, alive: true,
      });
    }
    const adapter = new SploopProtocolAdapter({
      api, state, getSettings: () => settings, notify: () => {}, onCombatTick: () => {},
    });
    adapter.handleIncomingRaw(buildMoveUpdatePacket([
      { type: RawEntityType.PLAYER, sid: 7, id: 42, x: 1000, y: 5000 },
    ]));
    expect(state.entities.size).toBeLessThan(400);
    expect(state.entities.has(1001)).toBe(true);
  });

  it("v2.5.1: waits >1 server tick before healing during hit-spam (no same-tick shame)", () => {
    vi.useFakeTimers();
    const api = createSploopAPI({ autoMountUi: false });
    const state = createInitialState();
    const settings = cloneSettings(DEFAULT_SETTINGS);
    applyPreset(settings, "rage");
    settings.combat.autoHeal = true;
    settings.combat.antiClownHeal = true;
    settings.combat.antiSync = false;
    settings.misc.autoChat = false;

    const sent: Uint8Array[] = [];
    vi.spyOn(api.socket, "isConnected").mockReturnValue(true);
    vi.spyOn(api.socket, "sendRaw").mockImplementation((d) => {
      if (d instanceof Uint8Array) sent.push(d);
      return true;
    });
    const adapter = new SploopProtocolAdapter({
      api, state, getSettings: () => settings, notify: () => {}, onCombatTick: () => {},
    });
    const combat = new CombatEngine({ state, getSettings: () => settings, protocol: adapter, notify: () => {} });

    state.player.alive = true;
    state.player.health = 50;
    state.flags.lastDamageAt = performance.now();
    combat.tick();
    // Same tick (0ms) MUST NOT heal
    expect(sent.filter((p) => p[0] === ClientPacket.SELECT_ITEM && p[1] === ItemType.FOOD).length).toBe(0);

    // After >1 server tick (160ms), heal fires cleanly
    vi.advanceTimersByTime(160);
    const heals = sent.filter((p) => p[0] === ClientPacket.SELECT_ITEM && p[1] === ItemType.FOOD).length;
    expect(heals).toBeGreaterThanOrEqual(1);
    state.player.health = 100;
    vi.useRealTimers();
  });

  it("v2.6.0: Lovey damage-scaled heal curve and Dsync+ multi-spike free-angle trap kill", () => {
    vi.useFakeTimers();
    const api = createSploopAPI({ autoMountUi: false });
    const state = createInitialState();
    const settings = cloneSettings(DEFAULT_SETTINGS);
    applyPreset(settings, "rage");
    settings.combat.autoHeal = false;
    settings.combat.antiSync = false;
    settings.combat.naginataSync = false;
    settings.combat.musketSync = false;
    settings.misc.autoChat = false;

    const sent: Uint8Array[] = [];
    vi.spyOn(api.socket, "isConnected").mockReturnValue(true);
    vi.spyOn(api.socket, "sendRaw").mockImplementation((d) => {
      if (d instanceof Uint8Array) sent.push(d);
      return true;
    });
    const adapter = new SploopProtocolAdapter({
      api, state, getSettings: () => settings, notify: () => {}, onCombatTick: () => {},
    });
    const combat = new CombatEngine({ state, getSettings: () => settings, protocol: adapter, notify: () => {} });

    // Lovey damage-scaled delay curve
    expect(combat.getLoveyHealDelay(75)).toBe(110);
    expect(combat.getLoveyHealDelay(50)).toBe(77);
    expect(combat.getLoveyHealDelay(20)).toBe(20);

    // Dsync+ multi-spike free-angle trap kill around a trapped enemy
    state.player.alive = true;
    state.player.id = 42;
    state.player.sid = 7;
    state.player.x = 1000;
    state.player.y = 5000;
    state.player.health = 100;
    state.nearestEnemy = {
      id: 99, sid: 99, type: RawEntityType.PLAYER, x: 1160, y: 5000, vx: 0, vy: 0, dir: 0,
      weapon: 17, hat: 0, team: 0, health: 100, alive: true,
    };
    state.entities.set(1500, {
      id: 1500, sid: 7, type: RawEntityType.TRAP, x: 1150, y: 5000, vx: 0, vy: 0, dir: 0,
      weapon: 0, hat: 0, team: 0, health: 100, alive: true,
    });
    combat.tick();
    vi.advanceTimersByTime(100);
    const spikesPlaced = sent.filter((p) => p[0] === ClientPacket.SELECT_ITEM && p[1] === ItemType.SPIKE).length;
    expect(spikesPlaced).toBeGreaterThanOrEqual(2);
    vi.useRealTimers();
  });

  it("v2.6.1: records in-game chat log (capped at 100) and supports Katana + Hammer upgrade path", () => {
    vi.useFakeTimers();
    const api = createSploopAPI({ autoMountUi: false });
    const state = createInitialState();
    const settings = cloneSettings(DEFAULT_SETTINGS);
    settings.misc.autoUpgradePath = "katana_hammer";
    const sent: Uint8Array[] = [];
    vi.spyOn(api.socket, "isConnected").mockReturnValue(true);
    vi.spyOn(api.socket, "sendRaw").mockImplementation((d) => {
      if (d instanceof Uint8Array) sent.push(d);
      return true;
    });
    const adapter = new SploopProtocolAdapter({
      api, state, getSettings: () => settings, notify: () => {}, onCombatTick: () => {},
    });

    state.player.id = 42;
    state.player.name = "Tester";
    adapter.handleIncomingRaw(JSON.stringify([ServerPacket.ENTITY_CHAT, 42, "gg"]));
    adapter.handleIncomingRaw(JSON.stringify([ServerPacket.ENTITY_CHAT, 99, "nice"]));
    expect(state.chatLog.length).toBe(2);
    expect(state.chatLog[0]?.isSelf).toBe(true);
    expect(state.chatLog[0]?.senderName).toBe("Tester");
    expect(state.chatLog[1]?.text).toBe("nice");

    for (let i = 0; i < 110; i++) {
      adapter.handleIncomingRaw(JSON.stringify([ServerPacket.ENTITY_CHAT, 99, `msg ${i}`]));
    }
    expect(state.chatLog.length).toBe(100);

    // Katana + Hammer upgrade path picks Katana (17) and Hammer (15)
    adapter.handleIncomingRaw(JSON.stringify([ServerPacket.UPGRADE, [18, 17, 28]]));
    vi.advanceTimersByTime(120);
    expect(sent.some((p) => p[0] === ClientPacket.UPGRADE && p[1] === 17)).toBe(true);

    sent.length = 0;
    adapter.handleIncomingRaw(JSON.stringify([ServerPacket.UPGRADE, [4, 11, 15]]));
    vi.advanceTimersByTime(120);
    expect(sent.some((p) => p[0] === ClientPacket.UPGRADE && p[1] === 15)).toBe(true);
    vi.useRealTimers();
  });

  it("v2.7.0: big-hit burst heal fires immediately and escape trap drops on trap exit", () => {
    vi.useFakeTimers();
    const api = createSploopAPI({ autoMountUi: false });
    const state = createInitialState();
    const settings = cloneSettings(DEFAULT_SETTINGS);
    applyPreset(settings, "rage");
    settings.combat.healMode = "hybrid";
    settings.combat.antiSync = false;
    settings.combat.autoPlacer = false;
    settings.combat.autoTurret = false;
    settings.misc.autoChat = false;

    const sent: Uint8Array[] = [];
    vi.spyOn(api.socket, "isConnected").mockReturnValue(true);
    vi.spyOn(api.socket, "sendRaw").mockImplementation((d) => {
      if (d instanceof Uint8Array) sent.push(d);
      return true;
    });
    const adapter = new SploopProtocolAdapter({
      api, state, getSettings: () => settings, notify: () => {}, onCombatTick: () => {},
    });
    const combat = new CombatEngine({ state, getSettings: () => settings, protocol: adapter, notify: () => {} });

    state.player.alive = true;
    state.player.id = 42;
    state.player.sid = 7;
    state.player.x = 1000;
    state.player.y = 5000;
    state.player.health = 100;
    state.flags.lastDamageAt = -10000;
    combat.tick(); // establish lastTickHp = 100

    // Big 40-dmg hit in a single tick MUST NOT eat at 0ms (same tick = shame!),
    // and MUST eat after >1 server tick (135ms)
    state.player.health = 60;
    combat.tick();
    expect(sent.some((p) => p[0] === ClientPacket.SELECT_ITEM && p[1] === ItemType.FOOD)).toBe(false);
    vi.advanceTimersByTime(140);
    expect(sent.some((p) => p[0] === ClientPacket.SELECT_ITEM && p[1] === ItemType.FOOD)).toBe(true);

    // Enter trap with close enemy, then trap breaks -> drops 1 escape trap
    state.player.health = 100;
    state.nearestEnemy = {
      id: 99, sid: 99, type: RawEntityType.PLAYER, x: 1170, y: 5000, vx: 0, vy: 0, dir: Math.PI,
      weapon: 17, hat: Hats.CRYSTAL, team: 0, health: 100, alive: true,
    };
    state.entities.set(1700, {
      id: 1700, sid: 99, type: RawEntityType.TRAP, x: 995, y: 5000, vx: 0, vy: 0, dir: 0,
      weapon: 0, hat: 0, team: 0, health: 100, alive: true,
    });
    combat.tick();
    expect(combat.isTrapped()).toBe(true);

    sent.length = 0;
    state.entities.delete(1700);
    combat.tick();
    expect(combat.isTrapped()).toBe(false);
    expect(sent.some((p) => p[0] === ClientPacket.SELECT_ITEM && p[1] === ItemType.TRAP)).toBe(true);
    vi.useRealTimers();
  });

  it("v2.8.0: Auto Immunity counters close Berserker enemies and Bullspam hit-spams with zero hat swaps", () => {
    vi.useFakeTimers();
    const api = createSploopAPI({ autoMountUi: false });
    const state = createInitialState();
    const settings = cloneSettings(DEFAULT_SETTINGS);
    applyPreset(settings, "rage");
    settings.combat.autoHeal = false;
    settings.combat.antiSync = false;
    settings.combat.autoPlacer = false;
    settings.combat.autoTurret = false;
    settings.combat.autoImmunity = true;
    settings.combat.bullspam = true;
    settings.misc.autoChat = false;

    const sent: Uint8Array[] = [];
    vi.spyOn(api.socket, "isConnected").mockReturnValue(true);
    vi.spyOn(api.socket, "sendRaw").mockImplementation((d) => {
      if (d instanceof Uint8Array) sent.push(d);
      return true;
    });
    const adapter = new SploopProtocolAdapter({
      api, state, getSettings: () => settings, notify: () => {}, onCombatTick: () => {},
    });
    const combat = new CombatEngine({ state, getSettings: () => settings, protocol: adapter, notify: () => {} });

    state.player.alive = true;
    state.player.id = 42;
    state.player.sid = 7;
    state.player.x = 1000;
    state.player.y = 5000;
    state.player.health = 100;
    state.player.hat = Hats.CRYSTAL;
    state.player.savedHat = Hats.CRYSTAL;
    state.player.lastHatEquipTime = -10000;
    state.itemBar.primary = 17;
    state.player.weapon = 17;

    // 1) Auto Immunity equips IMMUNITY (6) when a close Berserker enemy approaches
    state.nearestEnemy = {
      id: 99, sid: 99, type: RawEntityType.PLAYER, x: 1180, y: 5000, vx: 0, vy: 0, dir: Math.PI,
      weapon: 17, hat: Hats.BERSERKER, team: 0, health: 100, alive: true,
    };
    combat.tick();
    expect(sent.some((p) => p[0] === ClientPacket.HAT && p[1] === Hats.IMMUNITY)).toBe(true);
    expect(state.player.savedHat).toBe(Hats.CRYSTAL);

    // 2) Bullspam / Hitspam spams ATTACK + STOP_ATTACK and NEVER sends any HAT packet (no Berserker)
    sent.length = 0;
    combat.startBullspam();
    vi.advanceTimersByTime(250);
    combat.stopBullspam();
    const attacks = sent.filter((p) => p[0] === ClientPacket.ATTACK).length;
    const hats = sent.filter((p) => p[0] === ClientPacket.HAT).length;
    expect(attacks).toBeGreaterThanOrEqual(3);
    expect(hats).toBe(0);
    vi.useRealTimers();
  });

  it("v2.9.0: Aimbot tracks enemies, Double Musket Sync triggers <=70 HP, Pumpkin Hat & Kill Effect work", () => {
    const api = createSploopAPI({ autoMountUi: false });
    const state = createInitialState();
    const settings = cloneSettings(DEFAULT_SETTINGS);
    applyPreset(settings, "rage");
    settings.combat.autoHeal = false;
    settings.combat.antiSync = false;
    settings.combat.autoPlacer = false;
    settings.combat.autoTurret = false;
    settings.combat.naginataSync = false;
    settings.combat.musketSync = true;
    settings.combat.doubleMusketSync = true;
    settings.combat.aimbot = true;
    settings.misc.autoChat = false;

    const sent: Uint8Array[] = [];
    vi.spyOn(api.socket, "isConnected").mockReturnValue(true);
    vi.spyOn(api.socket, "sendRaw").mockImplementation((d) => {
      if (d instanceof Uint8Array) sent.push(d);
      return true;
    });
    const adapter = new SploopProtocolAdapter({
      api, state, getSettings: () => settings, notify: () => {}, onCombatTick: () => {},
    });
    const combat = new CombatEngine({ state, getSettings: () => settings, protocol: adapter, notify: () => {} });

    state.player.alive = true;
    state.player.id = 42;
    state.player.sid = 7;
    state.player.x = 1000;
    state.player.y = 5000;
    state.player.health = 100;
    state.itemBar.primary = 17;
    state.itemBar.secondary = 4; // Musket

    // 1) Aimbot sends ANGLE + Double Musket Sync fires at 65 HP
    state.nearestEnemy = {
      id: 99, sid: 99, type: RawEntityType.PLAYER, x: 1400, y: 5000, vx: 0, vy: 0, dir: Math.PI,
      weapon: 17, hat: 0, team: 0, health: 65, alive: true,
    };
    combat.tick();
    expect(sent.some((p) => p[0] === ClientPacket.ANGLE)).toBe(true);
    expect(sent.some((p) => p[0] === ClientPacket.SELECT_BY_ID && p[1] === 4)).toBe(true);

    // 2) Pumpkin Hat (12) equips cleanly
    sent.length = 0;
    expect(adapter.equipHat(Hats.PUMPKIN, true)).toBe(true);
    expect(sent.some((p) => p[0] === ClientPacket.HAT && p[1] === 12)).toBe(true);

    // 3) Kill sets killFlashUntil
    adapter.handleIncomingRaw(JSON.stringify([ServerPacket.KILLED, "Killed Bot"]));
    expect(state.flags.killFlashUntil).toBeGreaterThan(performance.now());
  });

  it("v2.10.0: Lovey v0.4 flank AutoPlacer, AutoBreakWeapon selector, and Naginata-Sync Spike Replacer", () => {
    const api = createSploopAPI({ autoMountUi: false });
    const state = createInitialState();
    const settings = cloneSettings(DEFAULT_SETTINGS);
    applyPreset(settings, "rage");
    settings.combat.autoHeal = false;
    settings.combat.antiSync = false;
    settings.combat.naginataSync = true;
    settings.combat.musketSync = false;
    settings.combat.autoPlacer = true;
    settings.combat.autoPlaceStyle = "lovey_flank";
    settings.combat.autoReplacer = true;
    settings.misc.autoChat = false;

    const sent: Uint8Array[] = [];
    vi.spyOn(api.socket, "isConnected").mockReturnValue(true);
    vi.spyOn(api.socket, "sendRaw").mockImplementation((d) => {
      if (d instanceof Uint8Array) sent.push(d);
      return true;
    });
    const adapter = new SploopProtocolAdapter({
      api, state, getSettings: () => settings, notify: () => {}, onCombatTick: () => {},
    });
    const combat = new CombatEngine({ state, getSettings: () => settings, protocol: adapter, notify: () => {} });

    state.player.alive = true;
    state.player.id = 42;
    state.player.sid = 7;
    state.player.x = 1000;
    state.player.y = 5000;
    state.player.health = 100;
    state.itemBar.primary = 17; // Katana
    state.itemBar.secondary = 15; // Hammer

    // 1) Lovey flank AutoPlacer: places flanking TRAP when enemy is free
    state.nearestEnemy = {
      id: 99, sid: 99, type: RawEntityType.PLAYER, x: 1170, y: 5000, vx: 0, vy: 0, dir: Math.PI,
      weapon: 17, hat: 0, team: 0, health: 100, alive: true,
    };
    combat.tick();
    expect(sent.some((p) => p[0] === ClientPacket.SELECT_ITEM && p[1] === ItemType.TRAP)).toBe(true);

    // 2) AutoBreakWeapon = "primary" forces PRIMARY (17) even when Hammer (15) is owned
    sent.length = 0;
    settings.combat.autoBreakWeapon = "primary";
    state.entities.set(1800, {
      id: 1800, sid: 99, type: RawEntityType.TRAP, x: 1008, y: 5000, vx: 0, vy: 0, dir: 0,
      weapon: 0, hat: 0, team: 0, health: 100, alive: true,
    });
    combat.tick();
    expect(sent.some((p) => p[0] === ClientPacket.SELECT_BY_ID && p[1] === 17)).toBe(true);
    expect(sent.some((p) => p[0] === ClientPacket.SELECT_BY_ID && p[1] === 15)).toBe(false);
    state.entities.delete(1800);
    state.flags.breakingTrap = false;

    // 3) AutoReplacer with Naginata Sync replaces broken trap with SPIKE when enemy is in an ally trap
    sent.length = 0;
    state.entities.set(1801, {
      id: 1801, sid: 7, type: RawEntityType.TRAP, x: 1165, y: 5000, vx: 0, vy: 0, dir: 0,
      weapon: 0, hat: 0, team: 0, health: 100, alive: true,
    });
    state.entities.set(1802, {
      id: 1802, sid: 7, type: RawEntityType.TRAP, x: 1090, y: 5000, vx: 0, vy: 0, dir: 0,
      weapon: 0, hat: 0, team: 0, health: 100, alive: true,
    });
    adapter.handleIncomingRaw(buildMoveUpdatePacket([
      { type: RawEntityType.TRAP, sid: 7, id: 1802, x: 1090, y: 5000, flags: 2 },
    ]));
    expect(sent.some((p) => p[0] === ClientPacket.SELECT_ITEM && p[1] === ItemType.SPIKE)).toBe(true);
  });

  it("v2.10.1: decodes binary ENTITY_CHAT, records outgoing chat, and deduplicates echoes", () => {
    const api = createSploopAPI({ autoMountUi: false });
    const state = createInitialState();
    const settings = cloneSettings(DEFAULT_SETTINGS);
    vi.spyOn(api.socket, "isConnected").mockReturnValue(true);
    vi.spyOn(api.socket, "sendRaw").mockReturnValue(true);

    const adapter = new SploopProtocolAdapter({
      api, state, getSettings: () => settings, notify: () => {}, onCombatTick: () => {},
    });
    state.player.id = 42;
    state.player.name = "Tester";

    // Binary ENTITY_CHAT: [30, idLo=99, idHi=0, ...utf8("hello")]
    const msgBytes = new TextEncoder().encode("hello");
    const binPkt = new Uint8Array([ServerPacket.ENTITY_CHAT, 99, 0, ...msgBytes]);
    adapter.handleIncomingRaw(binPkt);
    expect(state.chatLog.length).toBe(1);
    expect(state.chatLog[0]?.senderId).toBe(99);
    expect(state.chatLog[0]?.text).toBe("hello");

    // Outgoing chat + immediate server echo should deduplicate to 1 entry
    adapter.chat("yo");
    adapter.handleIncomingRaw(JSON.stringify([ServerPacket.ENTITY_CHAT, 42, "yo"]));
    expect(state.chatLog.length).toBe(2);
    expect(state.chatLog[1]?.isSelf).toBe(true);
    expect(state.chatLog[1]?.text).toBe("yo");
  });

  it("v2.11.0: sanitizes corrupted/imported settings (types, ranges, enums)", () => {
    const bad = cloneSettings(DEFAULT_SETTINGS) as unknown as Record<string, Record<string, unknown>>;
    bad.combat!.placementCps = 9999;
    bad.combat!.autoHealDelay = "abc";
    bad.combat!.healMode = "nope";
    bad.combat!.autoHeal = "yes";
    bad.combat!.bullspamTrigger = 7;
    bad.misc!.autoChatMessages = "oops";
    bad.misc!.maxPps = -5;
    (bad as Record<string, Record<string, unknown>>).hud!.status = { scale: "big", pos: { x: "a" } };
    const fixed = sanitizeSettings(bad as unknown as ReturnType<typeof cloneSettings<typeof DEFAULT_SETTINGS>>);
    expect(fixed.combat.placementCps).toBe(60);
    expect(fixed.combat.autoHealDelay).toBe(DEFAULT_SETTINGS.combat.autoHealDelay);
    expect(fixed.combat.healMode).toBe("hybrid");
    expect(fixed.combat.autoHeal).toBe(DEFAULT_SETTINGS.combat.autoHeal);
    expect(fixed.combat.bullspamTrigger).toBe("space");
    expect(Array.isArray(fixed.misc.autoChatMessages)).toBe(true);
    expect(fixed.misc.autoChatMessages.length).toBe(4);
    expect(fixed.misc.maxPps).toBe(60);
    expect(fixed.hud.status).toEqual({ scale: 1, pos: null });
    // Valid settings are left untouched
    const ok = sanitizeSettings(cloneSettings(DEFAULT_SETTINGS));
    expect(ok).toEqual(DEFAULT_SETTINGS);
  });

  it("v2.11.0: UI click detection only treats the game canvas as the game", () => {
    const canvas = document.createElement("canvas");
    canvas.id = "game-canvas";
    const btn = document.createElement("button");
    const shop = document.createElement("div");
    shop.id = "hat-menu";
    const inner = document.createElement("div");
    shop.appendChild(inner);
    const host = document.createElement("div");
    host.id = "thalor-shadow-host";

    expect(isInteractiveUiPath([canvas, document.body])).toBe(false);
    expect(isInteractiveUiPath([btn, document.body])).toBe(true);
    expect(isInteractiveUiPath([inner, shop, document.body])).toBe(true);
    expect(isInteractiveUiPath([host, document.body])).toBe(true);
    expect(isInteractiveUiPath([canvas, shop])).toBe(false);
  });

  it("v2.11.0: bullspam hands the weapon back on stop, stopAllMacros stops it, aimbot is throttled", () => {
    vi.useFakeTimers();
    const api = createSploopAPI({ autoMountUi: false });
    const state = createInitialState();
    const settings = cloneSettings(DEFAULT_SETTINGS);
    applyPreset(settings, "rage");
    settings.combat.autoHeal = false;
    settings.combat.antiSync = false;
    settings.combat.autoPlacer = false;
    settings.combat.autoTurret = false;
    settings.combat.antiBoost = false;
    settings.combat.autoMill = false;
    settings.combat.autoBreakMyObj = false;
    settings.combat.naginataSync = false;
    settings.combat.musketSync = false;
    settings.combat.autoImmunity = false;
    settings.combat.bullspam = true;
    settings.misc.autoChat = false;

    const sent: Uint8Array[] = [];
    vi.spyOn(api.socket, "isConnected").mockReturnValue(true);
    vi.spyOn(api.socket, "sendRaw").mockImplementation((d) => {
      if (d instanceof Uint8Array) sent.push(d);
      return true;
    });
    const adapter = new SploopProtocolAdapter({
      api, state, getSettings: () => settings, notify: () => {}, onCombatTick: () => {},
    });
    const combat = new CombatEngine({ state, getSettings: () => settings, protocol: adapter, notify: () => {} });

    state.player.alive = true;
    state.player.id = 42;
    state.player.sid = 7;
    state.player.x = 1000;
    state.player.y = 5000;
    state.player.health = 100;
    state.itemBar.primary = 17;
    state.itemBar.secondary = 4; // Musket
    state.mainWeapon = ItemType.SECONDARY;

    // Bullspam swings with PRIMARY, then hands the hotbar back to the Musket on stop
    combat.startBullspam();
    vi.advanceTimersByTime(100);
    sent.length = 0;
    combat.stopBullspam();
    expect(sent.some((p) => p[0] === ClientPacket.STOP_ATTACK)).toBe(true);
    expect(sent.some((p) => p[0] === ClientPacket.SELECT_BY_ID && p[1] === 4)).toBe(true);

    // stopAllMacros (blur / tab hidden) fully stops bullspam: no more attacks afterwards
    combat.startBullspam();
    vi.advanceTimersByTime(100);
    combat.stopAllMacros();
    sent.length = 0;
    vi.advanceTimersByTime(400);
    expect(sent.filter((p) => p[0] === ClientPacket.ATTACK).length).toBe(0);

    // Aimbot only re-sends ANGLE when aim actually moved
    settings.combat.bullspam = false;
    settings.combat.aimbot = true;
    state.nearestEnemy = {
      id: 99, sid: 99, type: RawEntityType.PLAYER, x: 1500, y: 5000, vx: 0, vy: 0, dir: 0,
      weapon: 17, hat: 0, team: 0, health: 100, alive: true,
    };
    sent.length = 0;
    combat.tick();
    combat.tick();
    expect(sent.filter((p) => p[0] === ClientPacket.ANGLE).length).toBe(1);
    state.nearestEnemy = { ...state.nearestEnemy, y: 5300 };
    combat.tick();
    expect(sent.filter((p) => p[0] === ClientPacket.ANGLE).length).toBe(2);
    vi.useRealTimers();
  });

  it("v2.12.0: combat keeps working while you hold LMB, resumes your held attack, no Berserker during bullspam", () => {
    vi.useFakeTimers();
    const api = createSploopAPI({ autoMountUi: false });
    const state = createInitialState();
    const settings = cloneSettings(DEFAULT_SETTINGS);
    applyPreset(settings, "rage");
    settings.combat.autoHeal = false;
    settings.combat.antiSync = false;
    settings.combat.autoPlacer = false;
    settings.combat.autoTurret = false;
    settings.combat.antiBoost = false;
    settings.combat.autoMill = false;
    settings.combat.autoBreakMyObj = false;
    settings.combat.musketSync = false;
    settings.combat.autoImmunity = false;
    settings.combat.naginataSync = true;
    settings.combat.aimbot = true;
    settings.combat.bullspam = true;
    settings.misc.autoChat = false;

    const sent: Uint8Array[] = [];
    vi.spyOn(api.socket, "isConnected").mockReturnValue(true);
    vi.spyOn(api.socket, "sendRaw").mockImplementation((d) => {
      if (d instanceof Uint8Array) sent.push(d);
      return true;
    });
    const adapter = new SploopProtocolAdapter({
      api, state, getSettings: () => settings, notify: () => {}, onCombatTick: () => {},
    });
    const combat = new CombatEngine({ state, getSettings: () => settings, protocol: adapter, notify: () => {} });

    state.player.alive = true;
    state.player.id = 42;
    state.player.sid = 7;
    state.player.x = 1000;
    state.player.y = 5000;
    state.player.health = 100;
    state.player.hat = Hats.CRYSTAL;
    state.player.savedHat = Hats.CRYSTAL;
    state.player.lastHatEquipTime = -10000;
    state.itemBar.primary = 17;
    state.player.weapon = 17;
    state.nearestEnemy = {
      id: 99, sid: 99, type: RawEntityType.PLAYER, x: 1120, y: 5000, vx: 0, vy: 0, dir: Math.PI,
      weapon: 17, hat: 0, team: 0, health: 40, alive: true,
    };

    // 1) LMB held: Aimbot + Naginata finisher (with its Berserker swap) still run, then the click is resumed
    state.keysDown.lmb = true;
    combat.tick();
    expect(sent.some((p) => p[0] === ClientPacket.ANGLE)).toBe(true);
    expect(sent.some((p) => p[0] === ClientPacket.HAT && p[1] === Hats.BERSERKER)).toBe(true);
    expect(sent[sent.length - 1]![0]).toBe(ClientPacket.ATTACK);

    // 2) While bullspamming, the finisher still swings but never burns the hat cooldown on Berserker
    vi.advanceTimersByTime(900);
    state.flags.hitSyncCooldown = false;
    state.player.hat = Hats.CRYSTAL;
    state.player.lastHatEquipTime = -10000;
    combat.startBullspam();
    sent.length = 0;
    combat.tick();
    expect(sent.some((p) => p[0] === ClientPacket.HAT)).toBe(false);
    expect(sent.some((p) => p[0] === ClientPacket.ATTACK)).toBe(true);
    combat.stopBullspam();

    // 3) place() puts a held left-click back; with LMB up it does not
    sent.length = 0;
    state.keysDown.lmb = true;
    adapter.place(ItemType.FOOD, 0);
    expect(sent[sent.length - 1]![0]).toBe(ClientPacket.ATTACK);
    sent.length = 0;
    state.keysDown.lmb = false;
    adapter.place(ItemType.FOOD, 0);
    expect(sent[sent.length - 1]![0]).not.toBe(ClientPacket.ATTACK);

    // 4) Anti-Sync's Crystal swap stays out of the Naginata finisher window
    sent.length = 0;
    state.player.hat = Hats.BERSERKER;
    state.player.lastHatEquipTime = -10000;
    state.player.health = 60;
    settings.combat.antiSync = true;
    settings.combat.aimbot = false;
    state.flags.antiSyncCooldown = false;
    combat.tick();
    expect(sent.some((p) => p[0] === ClientPacket.HAT && p[1] === Hats.CRYSTAL)).toBe(false);
    vi.useRealTimers();
  });

  it("v2.12.1: validates Sploop game socket hostnames and blocks outgoing chat commands", () => {
    expect(isSploopGameSocketUrl("wss://sfra2bis.sploop.io:443/ws")).toBe(true);
    expect(isSploopGameSocketUrl("wss://sploop.io/")).toBe(true);
    expect(isSploopGameSocketUrl("wss://analytics.example.com/ws")).toBe(false);
    expect(isSploopGameSocketUrl("ws://localhost:8080/ws")).toBe(false);
    expect(isSploopGameSocketUrl("https://sploop.io/")).toBe(false);
    expect(isSploopGameSocketUrl(undefined)).toBe(false);

    const api = createSploopAPI({ autoMountUi: false });
    const state = createInitialState();
    const settings = cloneSettings(DEFAULT_SETTINGS);
    const adapter = new SploopProtocolAdapter({
      api, state, getSettings: () => settings, notify: () => {}, onCombatTick: () => {},
    });
    const ran: string[] = [];
    adapter.setOutgoingChatCommandHandler((text) => {
      if (text.startsWith("//")) {
        ran.push(text);
        return true;
      }
      return false;
    });

    const cmdPkt = new Uint8Array([ClientPacket.CHAT, ...new TextEncoder().encode("//preset rage")]);
    const normalPkt = new Uint8Array([ClientPacket.CHAT, ...new TextEncoder().encode("gg")]);
    expect(adapter.shouldBlockOutgoingSend(cmdPkt)).toBe(true);
    expect(ran).toEqual(["//preset rage"]);
    expect(adapter.shouldBlockOutgoingSend(normalPkt)).toBe(false);
  });

  it("never shrinks #game-canvas below 100% zoom and resets hat state on SPAWN/DIED", () => {
    const api = createSploopAPI({ autoMountUi: false });
    const state = createInitialState();
    const settings = cloneSettings(DEFAULT_SETTINGS);
    settings.visuals.smoothZoom = true;

    // 1) SPAWN and DIED reset stale hat/currentHat
    const adapter = new SploopProtocolAdapter({
      api, state, getSettings: () => settings, notify: () => {}, onCombatTick: () => {},
    });
    state.player.hat = Hats.BOOST;
    state.player.currentHat = Hats.BOOST;
    adapter.handleIncomingRaw(JSON.stringify([ServerPacket.DIED]));
    expect(state.player.hat).toBe(0);
    expect(state.player.currentHat).toBe(0);

    state.player.hat = Hats.BOOST;
    state.player.currentHat = Hats.BOOST;
    adapter.handleIncomingRaw(JSON.stringify([ServerPacket.SPAWN, 42, "Me", 0, [0]]));
    expect(state.player.hat).toBe(0);
    expect(state.player.currentHat).toBe(0);

    // 2) Overlay zoom must never shrink #game-canvas below scale(1)
    const gameCanvas = document.createElement("canvas");
    gameCanvas.id = "game-canvas";
    document.body.appendChild(gameCanvas);
    try {
      const overlay = new ThalorOverlay(state, () => settings);
      overlay.mount();
      // Stub 2d context if happy-dom returns null
      state.zoom.target = 0.65;
      state.zoom.current = 0.65;
      overlay.render();
      expect(gameCanvas.style.transform).not.toContain("0.65");
      expect(state.zoom.current).toBeGreaterThanOrEqual(1);
    } finally {
      gameCanvas.remove();
      document.getElementById("thalor-overlay-canvas")?.remove();
    }
  });

  it("draws warning rings around nearby enemy spikes and skips ally spikes", () => {
    const state = createInitialState();
    const settings = cloneSettings(DEFAULT_SETTINGS);
    settings.visuals.radar = false;
    settings.visuals.damageVignette = false;
    settings.visuals.killEffect = false;
    state.player.alive = true;
    state.player.id = 42;
    state.player.sid = 7;
    state.player.x = 1000;
    state.player.y = 5000;

    // Enemy spike (close lethal <= 125px), enemy hard spike (mid <= 320px), and ally spike (ignored)
    state.entities.set(901, {
      id: 901, sid: 99, type: RawEntityType.SPIKE, x: 1090, y: 5000,
      vx: 0, vy: 0, dir: 0, weapon: 0, hat: 0, team: 0, health: 100, alive: true,
    });
    state.entities.set(902, {
      id: 902, sid: 99, type: RawEntityType.HARD_SPIKE, x: 1220, y: 5000,
      vx: 0, vy: 0, dir: 0, weapon: 0, hat: 0, team: 0, health: 100, alive: true,
    });
    state.entities.set(903, {
      id: 903, sid: 7, type: RawEntityType.SPIKE, x: 1080, y: 5040,
      vx: 0, vy: 0, dir: 0, weapon: 0, hat: 0, team: 0, health: 100, alive: true,
    });

    // Also add a nearby enemy player with sid 99 to match against enemy spikes
    const enemyPlayer = {
      id: 99, sid: 99, type: RawEntityType.PLAYER, x: 1180, y: 5000,
      vx: 0, vy: 0, dir: 0, weapon: 17, hat: 0, team: 0, health: 100, alive: true,
    };
    state.entities.set(99, enemyPlayer);
    state.enemiesList = [enemyPlayer];

    const drawnArcs: Array<{ x: number; y: number; strokeStyle: string }> = [];
    const drawnTexts: string[] = [];
    const fakeCtx = {
      canvas: { width: 1280, height: 720 },
      clearRect: () => {},
      save: () => {},
      restore: () => {},
      beginPath: () => {},
      arc(this: { strokeStyle: string }, x: number, y: number) {
        drawnArcs.push({ x, y, strokeStyle: String(this.strokeStyle) });
      },
      stroke: () => {},
      fill: () => {},
      setLineDash: () => {},
      measureText: (t: string) => ({ width: t.length * 6 }),
      fillRect: () => {},
      strokeText: () => {},
      fillText: (text: string) => {
        drawnTexts.push(text);
      },
      strokeStyle: "",
      fillStyle: "",
      font: "",
      textAlign: "left",
      textBaseline: "alphabetic",
      lineWidth: 1,
      globalAlpha: 1,
    } as unknown as CanvasRenderingContext2D;

    const getCtxSpy = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(fakeCtx);
    try {
      const overlay = new ThalorOverlay(state, () => settings);
      overlay.mount();
      overlay.render();
      // Should draw 2 enemy spikes (901 lethal red, 902 dashed red) and NOT ally spike 903
      expect(drawnArcs.length).toBe(2);
      expect(drawnArcs.some((a) => a.strokeStyle === "#ff4d6d")).toBe(true);
      expect(drawnArcs.some((a) => a.strokeStyle === "#ef4444")).toBe(true);
      // Should draw SID labels on both enemy/ally buildings and enemy player
      expect(drawnTexts.filter((t) => t === "SID:99").length).toBeGreaterThanOrEqual(3);
      expect(drawnTexts).toContain("SID:7");
    } finally {
      getCtxSpy.mockRestore();
      document.getElementById("thalor-overlay-canvas")?.remove();
    }
  });

  it("v3.3.1: guards SID=0 false allies and resolves player names by SID in chat log", () => {
    const api = createSploopAPI({ autoMountUi: false });
    const state = createInitialState();
    const settings = cloneSettings(DEFAULT_SETTINGS);
    const adapter = new SploopProtocolAdapter({
      api, state, getSettings: () => settings, notify: () => {}, onCombatTick: () => {},
    });

    // Pre-init sid=0 must NOT match a neutral/unowned trap (sid=0) as an ally
    state.player.id = 42;
    state.player.sid = 0;
    const neutralTrap = {
      id: 2001, sid: 0, type: RawEntityType.TRAP, x: 1000, y: 5000, vx: 0, vy: 0, dir: 0,
      weapon: 0, hat: 0, team: 0, health: 100, alive: true,
    };
    expect(isAlly(state, neutralTrap)).toBe(false);

    // Once player.sid > 0 matches entity.sid, own trap IS an ally
    state.player.sid = 12;
    expect(isAlly(state, { ...neutralTrap, sid: 12 })).toBe(true);
    expect(isAlly(state, { ...neutralTrap, sid: 13 })).toBe(false);

    // sidToName resolves chat sender name cleanly
    state.sidToName.set(77, "RivalPro");
    adapter.handleIncomingRaw(JSON.stringify([ServerPacket.ENTITY_CHAT, 77, "gf"]));
    expect(state.chatLog[0]?.senderName).toBe("RivalPro");
  });

  it("v3.4.0: spawns windowless in-tab multibox bot, follows master, auto-heals, mirrors actions, and guards against spike push", () => {
    const api = createSploopAPI({ autoMountUi: false });
    const state = createInitialState();
    const settings = cloneSettings(DEFAULT_SETTINGS);
    settings.multibox.followMaster = true;
    settings.multibox.followDistance = 100;
    settings.multibox.syncHats = true;
    settings.multibox.syncAttack = true;
    state.player.alive = true;
    state.player.id = 42;
    state.player.sid = 7;
    state.player.name = "Master";
    state.player.x = 1400;
    state.player.y = 5000;

    const adapter = new SploopProtocolAdapter({
      api, state, getSettings: () => settings, notify: () => {}, onCombatTick: () => {},
    });
    vi.spyOn(adapter, "getGameServerUrl").mockReturnValue("wss://sfra2bis.sploop.io/ws");
    const regSpy = vi.spyOn(adapter, "registerAuxSocket");

    const mb = new MultiboxManager({
      state, getSettings: () => settings, protocol: adapter, notify: () => {},
    });

    // Fake WebSocket for windowless in-tab bot
    const botSent: unknown[] = [];
    const listeners = new Map<string, Array<(ev: unknown) => void>>();
    let fakeReady = 1;
    const fakeWs = {
      get readyState() { return fakeReady; },
      binaryType: "arraybuffer",
      send: (d: unknown) => { botSent.push(d); },
      close: () => { fakeReady = 3; },
      addEventListener: (ev: string, fn: (e: unknown) => void) => {
        const list = listeners.get(ev) || [];
        list.push(fn);
        listeners.set(ev, list);
      },
    } as unknown as WebSocket;

    const info = mb.spawnBot("BotOne", () => fakeWs);
    expect(info?.name).toBe("BotOne");
    expect(regSpy).toHaveBeenCalledWith(fakeWs);
    expect(mb.getBots().length).toBe(1);

    // Trigger open -> sends LOGIN spawn JSON
    listeners.get("open")?.forEach((fn) => fn({}));
    expect(botSent.some((m) => typeof m === "string" && m.includes("BotOne"))).toBe(true);

    // Server confirms bot SPAWN (id=101)
    listeners.get("message")?.forEach((fn) => fn({ data: JSON.stringify([ServerPacket.SPAWN, 101, "BotOne"]) }));
    expect(mb.getBots()[0]?.status).toBe("alive");

    // Server MOVE_UPDATE with bot at x=1000, HP=50 -> triggers self auto-heal (FOOD)
    botSent.length = 0;
    const botUpdate = buildMoveUpdatePacket([
      { type: RawEntityType.PLAYER, sid: 11, id: 101, x: 1000, y: 5000, hpByte: 128 },
    ]);
    listeners.get("message")?.forEach((fn) => fn({ data: botUpdate }));
    expect(botSent.some((m) => m instanceof Uint8Array && m[0] === ClientPacket.SELECT_ITEM && m[1] === ItemType.FOOD)).toBe(true);

    // tickSlaveFollow moves bot toward master (1400, 5000)
    botSent.length = 0;
    mb.tickSlaveFollow();
    expect(botSent.some((m) => m instanceof Uint8Array && m[0] === ClientPacket.MOVE_ANGLE)).toBe(true);

    // Hat broadcast mirrors to in-tab bot
    botSent.length = 0;
    mb.broadcastHat(Hats.BERSERKER);
    expect(botSent.some((m) => m instanceof Uint8Array && m[0] === ClientPacket.HAT && m[1] === Hats.BERSERKER)).toBe(true);

    // Despawn closes socket and clears bot list
    mb.despawnAllBots();
    expect(mb.getBots().length).toBe(0);
    expect(fakeWs.readyState).toBe(3);

    // DefenseModule Anti-Spike Push drops a defensive trap when an enemy spike is <= 115px away
    const mainSent: Uint8Array[] = [];
    vi.spyOn(api.socket, "isConnected").mockReturnValue(true);
    vi.spyOn(api.socket, "sendRaw").mockImplementation((d) => {
      if (d instanceof Uint8Array) mainSent.push(d);
      return true;
    });
    const combatSettings = cloneSettings(DEFAULT_SETTINGS);
    applyPreset(combatSettings, "rage");
    combatSettings.combat.autoHeal = false;
    combatSettings.combat.antiSync = false;
    combatSettings.combat.autoPlacer = false;
    combatSettings.combat.autoTurret = false;
    combatSettings.combat.naginataSync = false;
    combatSettings.combat.musketSync = false;
    combatSettings.combat.antiBoost = true;
    combatSettings.misc.autoChat = false;
    const combat = new CombatEngine({ state, getSettings: () => combatSettings, protocol: adapter, notify: () => {} });
    state.player.x = 1000;
    state.player.y = 5000;
    state.nearestEnemy = {
      id: 99, sid: 99, type: RawEntityType.PLAYER, x: 1180, y: 5000, vx: 0, vy: 0, dir: Math.PI,
      weapon: 17, hat: 0, team: 0, health: 100, alive: true,
    };
    state.entities.set(2200, {
      id: 2200, sid: 99, type: RawEntityType.SPIKE, x: 930, y: 5000, vx: 0, vy: 0, dir: 0,
      weapon: 0, hat: 0, team: 0, health: 100, alive: true,
    });
    combat.tick();
    expect(mainSent.some((p) => p[0] === ClientPacket.SELECT_ITEM && p[1] === ItemType.TRAP)).toBe(true);

    // Server closing bot before SPAWN sets clear diagnostic notice
    const listeners2 = new Map<string, Array<(ev: unknown) => void>>();
    const closedWs = {
      readyState: 1,
      binaryType: "arraybuffer",
      send: () => {},
      close: () => {},
      addEventListener: (ev: string, fn: (e: unknown) => void) => {
        const list = listeners2.get(ev) || [];
        list.push(fn);
        listeners2.set(ev, list);
      },
    } as unknown as WebSocket;
    mb.spawnBot("BotTwo", () => closedWs);
    listeners2.get("close")?.forEach((fn) => fn({ code: 1006, reason: "" }));
    expect(mb.getLastBotNotice()).toContain("BotTwo");
    expect(mb.getLastBotNotice()).toContain("1006");
  });

  it("clears ownedHats on DIED/SPAWN, respects autoBreakWeapon in restoreWeapon, guards selectSlot on failed send, and updates lastSentAngle + multiboxHooks", () => {
    const api = createSploopAPI();
    const state = createInitialState();
    const settings = cloneSettings(DEFAULT_SETTINGS);
    const sent: Uint8Array[] = [];
    let sendAllowed = true;
    (api.socket as unknown as { isConnected: () => boolean; sendRaw: (b: Uint8Array) => boolean }).isConnected = () => true;
    (api.socket as unknown as { isConnected: () => boolean; sendRaw: (b: Uint8Array) => boolean }).sendRaw = (b: Uint8Array) => {
      if (!sendAllowed) return false;
      sent.push(b);
      return true;
    };

    const adapter = new SploopProtocolAdapter({
      api,
      state,
      getSettings: () => settings,
      notify: () => {},
      onCombatTick: () => {},
    });

    // 1) Confirm hat ownership via MOVE_UPDATE, then DIED -> next equipHat must send 2 packets (buy+equip) again
    state.player.id = 1;
    state.player.sid = 7;
    state.player.alive = true;
    adapter.handleIncomingRaw(buildMoveUpdatePacket([
      { type: RawEntityType.PLAYER, sid: 7, id: 1, x: 1000, y: 5000, hat: Hats.CRYSTAL },
    ]));
    adapter.handleIncomingRaw(new Uint8Array([ServerPacket.DIED]));
    state.player.alive = true;
    state.player.lastHatEquipTime = -5000;
    sent.length = 0;
    adapter.equipHat(Hats.CRYSTAL, true);
    expect(sent.filter((p) => p[0] === ClientPacket.HAT && p[1] === Hats.CRYSTAL).length).toBe(2);

    // 2) selectSlot must NOT mutate state.player.weapon when sendRawBytes returns false
    state.itemBar.primary = 17;
    state.itemBar.secondary = 15;
    state.player.weapon = 17;
    sendAllowed = false;
    adapter.selectSlot(ItemType.SECONDARY, true);
    expect(state.player.weapon).toBe(17);
    sendAllowed = true;

    // 3) restoreWeapon while breakingTrap must respect settings.combat.autoBreakWeapon = "primary"
    sent.length = 0;
    state.flags.breakingTrap = true;
    settings.combat.autoBreakWeapon = "primary";
    adapter.restoreWeapon(true);
    expect(sent.some((p) => p[0] === ClientPacket.SELECT_BY_ID && p[1] === 17)).toBe(true);
    expect(sent.some((p) => p[0] === ClientPacket.SELECT_BY_ID && p[1] === 15)).toBe(false);
    state.flags.breakingTrap = false;

    // 4) attack() updates lastSentAngle and Thalor methods forward to multiboxHooks
    const mbEvents: string[] = [];
    adapter.setMultiboxHooks({
      onMove: (m) => mbEvents.push(`move:${m}`),
      onAim: () => mbEvents.push("aim"),
      onAttack: (_a, active) => mbEvents.push(`atk:${active}`),
    });
    adapter.attack(1.23);
    expect(adapter.getLastSentAngle()).toBeCloseTo(1.23, 5);
    adapter.stopAttack();
    adapter.moveMask(5);
    adapter.sendAngle(0.5);
    expect(mbEvents).toEqual(["atk:true", "atk:false", "move:5", "aim"]);
  });

  it("stops Multibox slave idle moveMask(0) spam and ignores dead Master heartbeats", () => {
    const api = createSploopAPI();
    const state = createInitialState();
    const settings = cloneSettings(DEFAULT_SETTINGS);
    const sent: Uint8Array[] = [];
    (api.socket as unknown as { isConnected: () => boolean; sendRaw: (b: Uint8Array) => boolean }).isConnected = () => true;
    (api.socket as unknown as { isConnected: () => boolean; sendRaw: (b: Uint8Array) => boolean }).sendRaw = (b: Uint8Array) => {
      sent.push(b);
      return true;
    };

    const adapter = new SploopProtocolAdapter({
      api,
      state,
      getSettings: () => settings,
      notify: () => {},
      onCombatTick: () => {},
    });
    const mb = new MultiboxManager({
      state,
      getSettings: () => settings,
      protocol: adapter,
      notify: () => {},
    });

    settings.multibox.enabled = true;
    settings.multibox.role = "slave";
    settings.multibox.followMaster = true;
    settings.multibox.followDistance = 120;
    state.player.alive = true;
    state.player.x = 1000;
    state.player.y = 5000;

    // Dead master at (0, 0) must NOT make slave walk toward origin
    mb.handleMessage({ type: "heartbeat", senderId: "m1", role: "master", x: 0, y: 0, alive: false, ts: Date.now() });
    mb.tickSlaveFollow();
    expect(sent.length).toBe(0);

    // Alive master far away -> slave moves toward master
    mb.handleMessage({ type: "heartbeat", senderId: "m1", role: "master", x: 1400, y: 5000, alive: true, ts: Date.now() });
    mb.tickSlaveFollow();
    expect(sent.some((p) => p[0] === ClientPacket.MOVE_ANGLE)).toBe(true);

    // Master comes within followDistance -> sends moveMask(0) ONCE, then stays silent on subsequent idle ticks
    sent.length = 0;
    mb.handleMessage({ type: "heartbeat", senderId: "m1", role: "master", x: 1050, y: 5000, alive: true, ts: Date.now() });
    mb.tickSlaveFollow();
    mb.tickSlaveFollow();
    mb.tickSlaveFollow();
    expect(sent.filter((p) => p[0] === ClientPacket.MOVE && p[1] === 0).length).toBe(1);
  });

  it("preserves 9-arg drawImage source crop in installSpinningSpikesHook and compares prerelease semver + times out update checks", async () => {
    // 1) Semver prerelease comparison: release > prerelease
    expect(compareSemver("3.1.0", "3.1.0-beta.1")).toBe(1);
    expect(compareSemver("3.1.0-beta.1", "3.1.0")).toBe(-1);
    expect(compareSemver("3.1.0-beta.2", "3.1.0-beta.1")).toBe(1);

    // 2) checkForUpdates passes an AbortSignal and aborts hung fetches
    let sawSignal = false;
    const res = await checkForUpdates(
      "3.1.0",
      ((_url: string, init?: RequestInit) => {
        sawSignal = Boolean(init?.signal);
        return new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("Request timed out")));
        });
      }) as unknown as typeof fetch,
      25,
    );
    expect(sawSignal).toBe(true);
    expect(res.error).toBeTruthy();

    // 3) 9-arg drawImage preserves sx, sy, sw, sh when spinningSpikes is enabled
    const g = globalThis as unknown as { CanvasRenderingContext2D?: { prototype: { drawImage: (...a: unknown[]) => void } } };
    const origCtor = g.CanvasRenderingContext2D;
    const calls: unknown[][] = [];
    const FakeCtx2D = function () {};
    FakeCtx2D.prototype.drawImage = function (...a: unknown[]) {
      calls.push(a);
    };
    g.CanvasRenderingContext2D = FakeCtx2D as unknown as typeof g.CanvasRenderingContext2D;
    try {
      const settings = cloneSettings(DEFAULT_SETTINGS);
      settings.visuals.spinningSpikes = true;
      installSpinningSpikesHook(() => settings);

      const img = document.createElement("img");
      img.src = "https://sploop.io/img/entity/hard_spike.png";
      const fakeCanvas = document.createElement("canvas");
      fakeCanvas.id = "game-canvas";
      const fakeCtx = {
        canvas: fakeCanvas,
        save: () => {},
        translate: () => {},
        rotate: () => {},
        restore: () => {},
      } as unknown as CanvasRenderingContext2D;

      g.CanvasRenderingContext2D!.prototype.drawImage.call(
        fakeCtx,
        img,
        10, 20, 32, 32,
        100, 200, 64, 64,
      );
      expect(calls.length).toBe(1);
      expect(calls[0]!.length).toBe(9);
      expect(calls[0]!.slice(1, 5)).toEqual([10, 20, 32, 32]);
      expect(calls[0]!.slice(5)).toEqual([-32, -32, 64, 64]);
    } finally {
      if (origCtor === undefined) delete g.CanvasRenderingContext2D;
      else g.CanvasRenderingContext2D = origCtor;
    }
  });
});


