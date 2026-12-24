import { describe, expect, it, vi } from "vitest";
import { createSploopAPI } from "sploop.io-api";
import { ClientPacket, Hats, ItemType, RawEntityType, ServerPacket } from "../src/constants.js";
import { predictTargetPosition } from "../src/combat.js";
import {
  createInitialState,
  decodeAngle8,
  encodeAngle16,
  hasSecondaryWeapon,
  recordOwnedWeapon,
  SploopProtocolAdapter,
} from "../src/protocol.js";
import {
  applyPreset,
  cloneSettings,
  deepMerge,
  DEFAULT_SETTINGS,
  formatKey,
} from "../src/settings.js";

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

    // Placing a spike must send SELECT_ITEM (0, 4), NOT SELECT_BY_ID (2, 4)
    sent.length = 0;
    state.player.weapon = 17;
    adapter.place(ItemType.SPIKE, 0);
    expect(Array.from(sent[0]!)).toEqual([ClientPacket.SELECT_ITEM, ItemType.SPIKE]);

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
});
