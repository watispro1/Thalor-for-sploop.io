import {
  decodeAngle8,
  decodeAngle16,
  encodeAngle16,
  getBiomeAt,
  isSploopGameSocketUrl,
  type Entity as ApiEntity,
  type SploopAPI,
} from "sploop.io-api";
export { decodeAngle8, decodeAngle16, encodeAngle16, getBiomeAt as getBiomeName, isSploopGameSocketUrl };
import {
  ClientPacket,
  CLIENT_PACKET_NAMES,
  Hats,
  HAT_COOLDOWN_MS,
  ItemType,
  PRIMARY_WEAPON_IDS,
  RawEntityType,
  SECONDARY_WEAPON_IDS,
  ServerPacket,
  SERVER_PACKET_NAMES,
  UPGRADE_PATHS,
} from "./constants.js";
import type { ThalorSettings } from "./settings/index.js";
import type { UpdateCheckResult } from "./updater.js";

export interface TrackedEntity {
  id: number;
  sid: number;
  type: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  dir: number;
  weapon: number;
  hat: number;
  team: number;
  health: number;
  alive: boolean;
  name?: string;
}

export interface PacketLogEntry {
  time: number;
  direction: "in" | "out";
  opcode: number;
  name: string;
  size: number;
  raw: Uint8Array | string;
}

export interface ChatLogEntry {
  time: number;
  senderId: number;
  senderName: string;
  text: string;
  isSelf: boolean;
}

export interface ThalorState {
  entities: Map<number, TrackedEntity>;
  nearestEnemy: TrackedEntity | null;
  enemiesList: TrackedEntity[];
  teammatesList: TrackedEntity[];
  clanMembers: Set<number>;
  sidToName: Map<number, string>;
  mainWeapon: number;
  itemBar: {
    primary: number;
    secondary: number;
  };
  player: {
    id: number;
    sid: number;
    name: string;
    x: number;
    y: number;
    dir: number;
    health: number;
    weapon: number;
    hat: number;
    team: number;
    alive: boolean;
    kills: number;
    deaths: number;
    age: number;
    currentHat: number;
    previousHat: number;
    savedHat: number;
    lastHatEquipTime: number;
  };
  mouse: {
    x: number;
    y: number;
    angle: number;
  };
  keysDown: {
    w: boolean;
    a: boolean;
    s: boolean;
    d: boolean;
    lmb: boolean;
    rmb: boolean;
  };
  zoom: {
    current: number;
    target: number;
  };
  stats: {
    cps: number;
    pps: number;
    ping: number;
    fps: number;
    cpsTimestamps: number[];
    ppsTimestamps: number[];
  };
  flags: {
    breakingTrap: boolean;
    trapId: number | null;
    fastBreaking: boolean;
    autoAttackOn: boolean;
    inRiverScuba: boolean;
    preScubaHat: number;
    inJungleRegen: boolean;
    preJungleHat: number;
    inBoostChase: boolean;
    bedPlacedThisLife: boolean;
    hitSyncCooldown: boolean;
    shotSyncCooldown: boolean;
    healCooldown: boolean;
    antiSyncCooldown: boolean;
    antiTrapRingCooldown: boolean;
    autoPlacerCooldown: boolean;
    autoTurretCooldown: boolean;
    antiFireballCooldown: boolean;
    antiBoostCooldown: boolean;
    autoMillCooldown: boolean;
    autoChatCooldown: boolean;
    autoChatIndex: number;
    healthWarned: boolean;
    ppsWarned: boolean;
    damageFlashUntil: number;
    killFlashUntil: number;
    lastDamageAt: number;
    lastInputTime: number;
    lastMoveX: number;
    lastMoveY: number;
    lastTickTime: number;
  };
  packetLog: PacketLogEntry[];
  packetLogPaused: boolean;
  chatLog: ChatLogEntry[];
  updateStatus: UpdateCheckResult | null;
  menuOpen: boolean;
  hslHue: number;
}

export function createInitialState(): ThalorState {
  return {
    entities: new Map(),
    nearestEnemy: null,
    enemiesList: [],
    teammatesList: [],
    clanMembers: new Set(),
    sidToName: new Map(),
    mainWeapon: ItemType.PRIMARY,
    itemBar: { primary: 0, secondary: -1 },
    player: {
      id: 0,
      sid: 0,
      name: "",
      x: 0,
      y: 0,
      dir: 0,
      health: 100,
      weapon: 0,
      hat: 0,
      team: 0,
      alive: false,
      kills: 0,
      deaths: 0,
      age: 0,
      currentHat: 0,
      previousHat: 0,
      savedHat: 0,
      lastHatEquipTime: 0,
    },
    mouse: {
      x: typeof window !== "undefined" ? window.innerWidth / 2 : 0,
      y: typeof window !== "undefined" ? window.innerHeight / 2 : 0,
      angle: 0,
    },
    keysDown: { w: false, a: false, s: false, d: false, lmb: false, rmb: false },
    zoom: { current: 1, target: 1 },
    stats: {
      cps: 0,
      pps: 0,
      ping: 0,
      fps: 60,
      cpsTimestamps: [],
      ppsTimestamps: [],
    },
    flags: {
      breakingTrap: false,
      trapId: null,
      fastBreaking: false,
      autoAttackOn: false,
      inRiverScuba: false,
      preScubaHat: 0,
      inJungleRegen: false,
      preJungleHat: 0,
      inBoostChase: false,
      bedPlacedThisLife: false,
      hitSyncCooldown: false,
      shotSyncCooldown: false,
      healCooldown: false,
      antiSyncCooldown: false,
      antiTrapRingCooldown: false,
      autoPlacerCooldown: false,
      autoTurretCooldown: false,
      antiFireballCooldown: false,
    antiBoostCooldown: false,
      autoMillCooldown: false,
      autoChatCooldown: false,
      autoChatIndex: 0,
      healthWarned: false,
      ppsWarned: false,
      damageFlashUntil: 0,
    killFlashUntil: 0,
    lastDamageAt: 0,
      lastInputTime: Date.now(),
      lastMoveX: -1,
      lastMoveY: -1,
      lastTickTime: performance.now(),
    },
    packetLog: [],
    packetLogPaused: false,
    chatLog: [],
    updateStatus: null,
    menuOpen: false,
    hslHue: 0,
  };
}

export function pruneTimestamps(arr: number[], windowMs = 1000): number {
  const cutoff = performance.now() - windowMs;
  while (arr.length && arr[0]! < cutoff) arr.shift();
  return arr.length;
}

export function formatHexPreview(raw: Uint8Array | string, maxBytes = 12): string {
  if (typeof raw === "string") {
    return raw.length > 42 ? raw.slice(0, 42) + "..." : raw;
  }
  const slice = raw.subarray(0, maxBytes);
  const hex = Array.from(slice, (b) => b.toString(16).padStart(2, "0")).join(" ");
  return raw.length > maxBytes ? `${hex} ...` : hex;
}

export function recordOwnedWeapon(state: ThalorState, itemId: number): void {
  if (typeof itemId !== "number" || itemId < 0) return;
  if (PRIMARY_WEAPON_IDS.has(itemId)) {
    state.itemBar.primary = itemId;
  } else if (SECONDARY_WEAPON_IDS.has(itemId)) {
    state.itemBar.secondary = itemId;
  }
}

export function hasSecondaryWeapon(state: ThalorState): boolean {
  return state.itemBar.secondary !== -1;
}

export function isAlly(state: ThalorState, entity: TrackedEntity | null | undefined): boolean {
  if (!entity) return false;
  if (entity.id === state.player.id) return true;
  // Buildings carry their owner's SID (1..255). Require sid > 0 so neutral/pre-init sid=0 never false-matches.
  if (
    entity.type !== RawEntityType.PLAYER &&
    state.player.sid > 0 &&
    entity.sid === state.player.sid
  ) {
    return true;
  }
  if (state.player.team && entity.team && entity.team === state.player.team) return true;
  if ((entity.sid > 0 && state.clanMembers.has(entity.sid)) || state.clanMembers.has(entity.id)) return true;
  return false;
}

export function isEnemyInAllyTrap(state: ThalorState, enemy: TrackedEntity | null | undefined): boolean {
  if (!enemy) return false;
  for (const ent of state.entities.values()) {
    if (ent.type === RawEntityType.TRAP && isAlly(state, ent) && Math.hypot(ent.x - enemy.x, ent.y - enemy.y) < 62) {
      return true;
    }
  }
  return false;
}

export interface MultiboxBroadcastHooks {
  onMove?: (mask: number) => void;
  onAim?: (angle: number) => void;
  onAttack?: (angle: number, active: boolean) => void;
  onPlace?: (itemType: number, angle: number) => void;
  onHat?: (hatId: number) => void;
  onChat?: (text: string) => void;
}

export class SploopProtocolAdapter {
  private readonly api: SploopAPI;
  private readonly state: ThalorState;
  private readonly getSettings: () => ThalorSettings;
  private readonly notify: (type: "info" | "warning" | "error", title: string, desc: string, ms?: number) => void;
  private readonly onCombatTick: () => void;
  private readonly encoder = new TextEncoder();
  private readonly decoder = new TextDecoder();
  private readonly ownedHats = new Set<number>();
  private lastSentAngle = Number.NaN;
  private lastPlaceAt = -Infinity;
  private multiboxHooks: MultiboxBroadcastHooks = {};
  private outgoingChatCommandHandler: ((text: string) => boolean) | null = null;
  private entityDestroyedHandler:
    | ((ev: { entity: TrackedEntity; x: number; y: number; prevNearestEnemy: TrackedEntity | null }) => void)
    | null = null;
  private attackAnimationHandler: ((entityId: number) => void) | null = null;
  private manualHatHandler: ((hatId: number) => void) | null = null;
  private gameWs: WebSocket | null = null;
  private nativeSend: ((data: string | ArrayBufferLike | Blob | ArrayBufferView) => void) | null = null;
  private readonly attachedSockets = new WeakSet<WebSocket>();
  private readonly auxSockets = new WeakSet<WebSocket>();
  private wsHooked = false;

  constructor(opts: {
    api: SploopAPI;
    state: ThalorState;
    getSettings: () => ThalorSettings;
    notify: (type: "info" | "warning" | "error", title: string, desc: string, ms?: number) => void;
    onCombatTick: () => void;
  }) {
    this.api = opts.api;
    this.state = opts.state;
    this.getSettings = opts.getSettings;
    this.notify = opts.notify;
    this.onCombatTick = opts.onCombatTick;
  }

  setMultiboxHooks(hooks: MultiboxBroadcastHooks): void {
    this.multiboxHooks = hooks;
  }

  setManualHatHandler(handler: ((hatId: number) => void) | null): void {
    this.manualHatHandler = handler;
  }

  /**
   * Registers a handler invoked whenever MOVE_UPDATE removes an entity (flags & 2).
   * Used by CombatEngine's PlacerModule for AutoReplacer so protocol.ts stays free of combat logic.
   */
  setEntityDestroyedHandler(
    handler:
      | ((ev: { entity: TrackedEntity; x: number; y: number; prevNearestEnemy: TrackedEntity | null }) => void)
      | null,
  ): void {
    this.entityDestroyedHandler = handler;
  }

  /** Registers a handler invoked when the server broadcasts an ATTACK_ANIMATION packet (opcode 29). */
  setAttackAnimationHandler(handler: ((entityId: number) => void) | null): void {
    this.attackAnimationHandler = handler;
  }

  /**
   * Registers a handler for outgoing chat packets (ClientPacket.CHAT = 7).
   * Return true to swallow the packet so commands (//preset, !theme, etc.) are never sent to public chat.
   */
  setOutgoingChatCommandHandler(handler: (text: string) => boolean): void {
    this.outgoingChatCommandHandler = handler;
  }

  /** Returns true if an outgoing WebSocket payload is a Thalor chat command and should be blocked. */
  shouldBlockOutgoingSend(data: string | ArrayBufferLike | Blob | ArrayBufferView): boolean {
    if (!this.outgoingChatCommandHandler) return false;
    let bytes: Uint8Array | null = null;
    if (data instanceof Uint8Array) bytes = data;
    else if (data instanceof ArrayBuffer) bytes = new Uint8Array(data);
    else if (ArrayBuffer.isView(data)) bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    if (!bytes || bytes.length < 2 || bytes[0] !== ClientPacket.CHAT) return false;
    const text = this.decoder.decode(bytes.subarray(1)).replace(/\0+$/g, "").trim();
    if (!text) return false;
    return this.outgoingChatCommandHandler(text);
  }

  isConnected(): boolean {
    if (this.gameWs && this.gameWs.readyState === 1) return true;
    return this.api.socket.isConnected();
  }

  /** Returns the active Sploop.io game WebSocket URL, if connected. */
  getGameServerUrl(): string | null {
    if (this.gameWs && this.gameWs.url && isSploopGameSocketUrl(this.gameWs.url)) {
      return this.gameWs.url;
    }
    return null;
  }

  /** Marks an auxiliary WebSocket (e.g. headless multibox bot) so hookPrototypeSend never hijacks gameWs. */
  registerAuxSocket(ws: WebSocket): void {
    this.auxSockets.add(ws);
  }

  private hookPrototypeSend(): void {
    if (this.wsHooked || typeof WebSocket === "undefined") return;
    this.wsHooked = true;
    const adapter = this;
    const origSend = WebSocket.prototype.send;
    this.nativeSend = origSend;

    WebSocket.prototype.send = function (
      this: WebSocket,
      data: string | ArrayBufferLike | Blob | ArrayBufferView,
    ): void {
      if (adapter.auxSockets.has(this)) {
        return origSend.call(this, data);
      }
      if (this.readyState === 1) {
        const isSploopUrl = isSploopGameSocketUrl(this.url);
        if (isSploopUrl && !adapter.attachedSockets.has(this)) {
          adapter.attachedSockets.add(this);
          this.addEventListener("message", (ev: MessageEvent) => {
            try {
              const raw = ev.data;
              if (raw instanceof ArrayBuffer) {
                adapter.handleIncomingRaw(new Uint8Array(raw));
              } else if (typeof raw === "string") {
                adapter.handleIncomingRaw(raw);
              } else if (typeof Blob !== "undefined" && raw instanceof Blob) {
                void raw.arrayBuffer().then((ab) => adapter.handleIncomingRaw(new Uint8Array(ab)));
              }
            } catch (err) {
              console.warn("[Thalor] WS message handler error:", err);
            }
          });
          this.addEventListener("close", () => {
            if (adapter.gameWs === this) {
              adapter.gameWs = null;
              adapter.ownedHats.clear();
              adapter.state.entities.clear();
              adapter.state.nearestEnemy = null;
              adapter.state.enemiesList = [];
              adapter.state.teammatesList = [];
              adapter.state.player.alive = false;
              adapter.api.world.reset();
            }
          });
        }
        // Only promote to active gameWs when sending actual Sploop gameplay frames
        if (isSploopUrl && (data instanceof Uint8Array || data instanceof ArrayBuffer || ArrayBuffer.isView(data) || typeof data === "string")) {
          if (!adapter.gameWs || adapter.gameWs.readyState !== 1) {
            adapter.gameWs = this;
          } else if (this !== adapter.gameWs && (data instanceof Uint8Array || data instanceof ArrayBuffer || ArrayBuffer.isView(data))) {
            adapter.gameWs = this;
          }
          // Intercept Thalor chat commands before they hit the server so other players never see them
          if (adapter.shouldBlockOutgoingSend(data)) {
            return;
          }
          adapter.observeOutgoingRaw(data);
        }
      }
      return origSend.call(this, data);
    };
  }

  private observeOutgoingRaw(data: string | ArrayBufferLike | Blob | ArrayBufferView): void {
    try {
      let bytes: Uint8Array | null = null;
      if (data instanceof Uint8Array) bytes = data;
      else if (data instanceof ArrayBuffer) bytes = new Uint8Array(data);
      else if (ArrayBuffer.isView(data)) bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
      if (!bytes || bytes.length < 1) return;

      const op = bytes[0]!;
      this.pushLog("out", op, CLIENT_PACKET_NAMES[op] || `OP_${op}`, bytes.length, bytes);
      this.api.events.emit("packet:out", { type: "UNKNOWN", opcode: op, direction: "out", payload: bytes, raw: bytes });

      if (bytes.length >= 2) {
        const val = bytes[1]!;
        if (op === ClientPacket.UPGRADE || op === ClientPacket.SELECT_BY_ID) {
          recordOwnedWeapon(this.state, val);
          if (PRIMARY_WEAPON_IDS.has(val)) this.state.mainWeapon = ItemType.PRIMARY;
          else if (SECONDARY_WEAPON_IDS.has(val)) this.state.mainWeapon = ItemType.SECONDARY;
        } else if (op === ClientPacket.SELECT_ITEM) {
          if (val === ItemType.PRIMARY || val === ItemType.SECONDARY) {
            this.state.mainWeapon = val;
          } else {
            // Non-weapon slot selected (food/wall/spike/trap/etc.) — clear cached weapon ID
            this.state.player.weapon = -1;
          }
        } else if (op === ClientPacket.MOVE) {
          this.multiboxHooks.onMove?.(val);
        } else if (op === ClientPacket.HAT) {
          this.state.player.currentHat = val;
          this.state.player.lastHatEquipTime = performance.now();
          if (
            val !== Hats.UNEQUIP &&
            val !== Hats.DEMOLIST &&
            val !== Hats.SCUBA &&
            val !== Hats.JUNGLE
          ) {
            this.state.player.savedHat = val;
          }
          this.manualHatHandler?.(val);
          this.multiboxHooks.onHat?.(val);
        } else if (op === ClientPacket.CHAT && bytes.length >= 2) {
          const text = this.decoder.decode(bytes.subarray(1)).replace(/\0+$/g, "").trim();
          if (text) {
            this.recordChatMessage(this.state.player.id, text, true);
          }
        } else if (op === ClientPacket.ANGLE && bytes.length >= 3) {
          const wireAngle = decodeAngle16(bytes[1]!, bytes[2]!);
          this.lastSentAngle = wireAngle;
          this.multiboxHooks.onAim?.(wireAngle);
        } else if (op === ClientPacket.ATTACK && bytes.length >= 3) {
          this.multiboxHooks.onAttack?.(decodeAngle16(bytes[1]!, bytes[2]!), true);
        }
      } else if (op === ClientPacket.STOP_ATTACK) {
        this.multiboxHooks.onAttack?.(this.state.mouse.angle, false);
      }
    } catch {
      // Never block outgoing game packets
    }
  }

  install(): void {
    this.hookPrototypeSend();
    this.api.packets.override({
      SELECT_ITEM: ClientPacket.SELECT_ITEM,
      MOVE: ClientPacket.MOVE,
      ANGLE: ClientPacket.ANGLE,
      ATTACK: ClientPacket.ATTACK,
      STOP_ATTACK: ClientPacket.STOP_ATTACK,
      EQUIP_HAT: ClientPacket.HAT,
      CHAT: ClientPacket.CHAT,
      UPGRADE: ClientPacket.UPGRADE,
      CLAN_CREATE: ClientPacket.CREATE_CLAN,
      CLAN_JOIN: ClientPacket.JOIN_CLAN,
      CLAN_LEAVE: ClientPacket.LEAVE_CLAN,
      SPAWN_ACK: ServerPacket.SPAWN,
      DEATH: ServerPacket.DIED,
      UPDATE_ENTITIES: ServerPacket.MOVE_UPDATE,
      LEADERBOARD: ServerPacket.LEADERBOARD,
      CLAN_UPDATE: ServerPacket.UPDATE_CLAN,
      PONG: ServerPacket.PING,
    });

    this.api.codec.registerEncoder("ANGLE", (opcode, payload) => {
      const angle = Number((payload as { angle?: number })?.angle) || 0;
      const [lo, hi] = encodeAngle16(angle);
      return new Uint8Array([opcode, lo, hi]);
    });

    this.api.codec.registerEncoder("ATTACK", (opcode, payload) => {
      const angle = Number((payload as { angle?: number })?.angle) || 0;
      const [lo, hi] = encodeAngle16(angle);
      return new Uint8Array([opcode, lo, hi]);
    });

    this.api.codec.registerEncoder("STOP_ATTACK", (opcode) => new Uint8Array([opcode]));

    this.api.codec.registerEncoder("SELECT_ITEM", (opcode, payload) => {
      const id = Number((payload as { itemId?: number })?.itemId) || 0;
      return new Uint8Array([opcode, id & 0xff]);
    });

    this.api.codec.registerEncoder("EQUIP_HAT", (opcode, payload) => {
      const id = Number((payload as { hatId?: number })?.hatId) || 0;
      return new Uint8Array([opcode, id & 0xff]);
    });

    this.api.codec.registerEncoder("CHAT", (opcode, payload) => {
      const msg = String((payload as { message?: string })?.message ?? "").slice(0, 35);
      const bytes = this.encoder.encode(msg);
      return new Uint8Array([opcode, ...bytes]);
    });
  }

  private pushLog(direction: "in" | "out", opcode: number, name: string, size: number, raw: Uint8Array | string): void {
    const settings = this.getSettings();
    if (!settings.debug.logPackets || this.state.packetLogPaused) return;
    // Lazy hex formatting: store compact slice only so hot packet path stays allocation-light
    const compact = raw instanceof Uint8Array ? raw.slice(0, 12) : raw.slice(0, 48);
    this.state.packetLog.push({
      time: Date.now(),
      direction,
      opcode,
      name,
      size,
      raw: compact,
    });
    if (this.state.packetLog.length > 80) {
      this.state.packetLog.shift();
    }
  }

  sendRawBytes(bytes: number[]): boolean {
    const hasDirect = Boolean(this.gameWs && this.gameWs.readyState === 1 && this.nativeSend);
    const hasApi = !hasDirect && this.api.socket.isConnected();
    if (!hasDirect && !hasApi) return false;

    const settings = this.getSettings();
    const currentPps = pruneTimestamps(this.state.stats.ppsTimestamps);
    if (settings.misc.ppsGuard && currentPps >= settings.misc.maxPps) {
      if (!this.state.flags.ppsWarned) {
        this.state.flags.ppsWarned = true;
        this.notify("warning", "PPS Guard", "Packet rate throttled to prevent server kick.", 2500);
        setTimeout(() => {
          this.state.flags.ppsWarned = false;
        }, 3000);
      }
      return false;
    }
    const payload = new Uint8Array(bytes);
    let ok = false;
    if (hasDirect) {
      try {
        this.nativeSend!.call(this.gameWs!, payload);
        ok = true;
      } catch {
        ok = false;
      }
    } else {
      ok = this.api.socket.sendRaw(payload);
    }
    if (ok) {
      this.state.stats.ppsTimestamps.push(performance.now());
      this.state.stats.pps = this.state.stats.ppsTimestamps.length;
      const op = payload[0]!;
      this.pushLog("out", op, CLIENT_PACKET_NAMES[op] || `OP_${op}`, payload.length, payload);
    }
    return ok;
  }

  moveMask(mask: number): void {
    if (this.sendRawBytes([ClientPacket.MOVE, mask & 0xff])) {
      this.multiboxHooks.onMove?.(mask & 0xff);
    }
  }

  moveAngle(rad: number): void {
    const [lo, hi] = encodeAngle16(rad);
    this.sendRawBytes([ClientPacket.MOVE_ANGLE, lo, hi]);
  }

  sendAngle(rad: number): void {
    const [lo, hi] = encodeAngle16(rad);
    if (this.sendRawBytes([ClientPacket.ANGLE, lo, hi])) {
      this.lastSentAngle = rad;
      this.multiboxHooks.onAim?.(rad);
    }
  }

  /** The aim angle most recently put on the wire (by Thalor or by your own mouse packets). */
  getLastSentAngle(): number {
    return this.lastSentAngle;
  }

  /**
   * Every place()/hit() ends with STOP_ATTACK, which silently cancels a held left-click even though
   * your finger is still down. Call this after an automated action to put the held attack back.
   */
  resumeHeldAttack(): void {
    if (this.state.keysDown.lmb) {
      this.attack(this.state.mouse.angle);
    }
  }

  upgradeItem(itemId: number): void {
    this.sendRawBytes([ClientPacket.UPGRADE, itemId & 0xff]);
    recordOwnedWeapon(this.state, itemId);
  }

  selectSlot(slotType: number, force = false): void {
    if (slotType === ItemType.SECONDARY && !hasSecondaryWeapon(this.state)) {
      slotType = ItemType.PRIMARY;
    }
    if (slotType === ItemType.PRIMARY && this.state.itemBar.primary >= 0) {
      if (!force && this.state.player.weapon === this.state.itemBar.primary) return;
      // Match Dsync Client: send BOTH SELECT_BY_ID ([2, id]) AND SELECT_ITEM ([0, slot])
      // so the active hotbar slot never stays stuck on trap/spike/food after placing.
      const ok1 = this.sendRawBytes([ClientPacket.SELECT_BY_ID, this.state.itemBar.primary]);
      const ok2 = this.sendRawBytes([ClientPacket.SELECT_ITEM, ItemType.PRIMARY]);
      if (ok1 || ok2) {
        this.state.player.weapon = this.state.itemBar.primary;
      }
      return;
    }
    if (slotType === ItemType.SECONDARY && this.state.itemBar.secondary >= 0) {
      if (!force && this.state.player.weapon === this.state.itemBar.secondary) return;
      const ok1 = this.sendRawBytes([ClientPacket.SELECT_BY_ID, this.state.itemBar.secondary]);
      const ok2 = this.sendRawBytes([ClientPacket.SELECT_ITEM, ItemType.SECONDARY]);
      if (ok1 || ok2) {
        this.state.player.weapon = this.state.itemBar.secondary;
      }
      return;
    }
    if (this.sendRawBytes([ClientPacket.SELECT_ITEM, slotType])) {
      this.state.player.weapon = -1;
    }
  }

  restoreWeapon(force = true): void {
    // While breaking a trap, never restore back to Bow/Crossbow/Musket/Pearl — keep break weapon
    if (this.state.flags.breakingTrap) {
      const pref = this.getSettings().combat.autoBreakWeapon || "auto";
      const breakSlot =
        pref === "primary"
          ? ItemType.PRIMARY
          : pref === "secondary"
            ? hasSecondaryWeapon(this.state)
              ? ItemType.SECONDARY
              : ItemType.PRIMARY
            : this.state.itemBar.secondary === 15
              ? ItemType.SECONDARY
              : ItemType.PRIMARY;
      this.selectSlot(breakSlot, force);
      return;
    }
    const slot =
      this.state.mainWeapon === ItemType.SECONDARY && hasSecondaryWeapon(this.state)
        ? ItemType.SECONDARY
        : ItemType.PRIMARY;
    this.selectSlot(slot, force);
  }

  attack(angleRad: number): void {
    const [lo, hi] = encodeAngle16(angleRad);
    if (this.sendRawBytes([ClientPacket.ATTACK, lo, hi])) {
      this.lastSentAngle = angleRad;
      this.multiboxHooks.onAttack?.(angleRad, true);
    }
  }

  stopAttack(): void {
    if (this.sendRawBytes([ClientPacket.STOP_ATTACK])) {
      this.multiboxHooks.onAttack?.(this.state.mouse.angle, false);
    }
  }

  hit(angleRad: number): void {
    this.attack(angleRad);
    this.stopAttack();
  }

  hatReady(): boolean {
    return performance.now() - this.state.player.lastHatEquipTime >= HAT_COOLDOWN_MS;
  }

  hatCooldownProgress(): number {
    const elapsed = performance.now() - this.state.player.lastHatEquipTime;
    return Math.max(0, Math.min(1, elapsed / HAT_COOLDOWN_MS));
  }

  /**
   * @param force    send even if the 1.5s cooldown hasn't elapsed (server may ignore it)
   * @param remember store as `savedHat` so auto-hat systems restore to it later.
   *                 Temporary/situational hats (Berserker sync, Boost chase, Demolist...) pass false.
   */
  equipHat(hatId: number, force = false, remember = true): boolean {
    // Never waste a packet or reset the 1.5s cooldown for a hat we are already wearing
    if (this.state.player.hat === hatId) return false;
    if (!force && !this.hatReady()) return false;
    if (this.state.player.hat !== 0) {
      this.state.player.previousHat = this.state.player.hat;
    }
    if (
      remember &&
      hatId !== Hats.UNEQUIP &&
      hatId !== Hats.DEMOLIST &&
      hatId !== Hats.SCUBA &&
      hatId !== Hats.JUNGLE
    ) {
      this.state.player.savedHat = hatId;
    }
    // Sploop.io requires [5, id] once to buy an unowned hat and a second [5, id] to equip it.
    // Once confirmed owned by MOVE_UPDATE, send it once for snappier swaps.
    const sent1 = this.sendRawBytes([ClientPacket.HAT, hatId]);
    let sent2 = false;
    if (hatId !== Hats.UNEQUIP && !this.ownedHats.has(hatId)) {
      sent2 = this.sendRawBytes([ClientPacket.HAT, hatId]);
    }
    if (!sent1 && !sent2) return false;
    this.state.player.currentHat = hatId;
    this.state.player.lastHatEquipTime = performance.now();
    this.multiboxHooks.onHat?.(hatId);
    return true;
  }

  chat(text: string): void {
    if (!text) return;
    const trimmed = String(text).slice(0, 35);
    const encoded = this.encoder.encode(trimmed);
    if (this.sendRawBytes([ClientPacket.CHAT, ...encoded])) {
      this.recordChatMessage(this.state.player.id, trimmed, true);
    }
    this.multiboxHooks.onChat?.(trimmed);
  }

  private recordChatMessage(senderId: number, text: string, forceSelf = false): void {
    const clean = text.replace(/\0+$/g, "").trim();
    if (!clean) return;
    const now = Date.now();
    const isSelf = forceSelf || (this.state.player.id !== 0 && senderId === this.state.player.id);
    // Deduplicate server echo of our own outgoing chat within 600ms
    const prev = this.state.chatLog[this.state.chatLog.length - 1];
    if (prev && prev.text === clean && prev.isSelf === isSelf && now - prev.time < 600) {
      return;
    }
    const tracked = this.state.entities.get(senderId);
    const resolvedBySid = senderId > 0 ? this.state.sidToName.get(senderId) : undefined;
    const senderName = isSelf
      ? this.state.player.name || "You"
      : tracked?.name || resolvedBySid || (senderId > 0 ? `Player #${senderId}` : "Player");
    this.state.chatLog.push({ time: now, senderId, senderName, text: clean, isSelf });
    if (this.state.chatLog.length > 100) {
      this.state.chatLog.shift();
    }
    this.api.events.emit("chat:message", {
      senderId,
      senderName,
      text: clean,
      timestamp: now,
    });
  }

  autoAttack(enable: boolean): void {
    this.sendRawBytes([ClientPacket.AUTO_ATTACK, enable ? 1 : 0]);
  }

  acceptClanRequest(accept = true): void {
    this.sendRawBytes([ClientPacket.ACCEPT_DECLINE, accept ? 1 : 0]);
  }

  getLastPlaceAt(): number {
    return this.lastPlaceAt;
  }

  place(itemType: number, angleRad?: number): void {
    const settings = this.getSettings();
    let dir = typeof angleRad === "number" ? angleRad : this.state.mouse.angle;
    this.lastPlaceAt = performance.now();

    if (
      typeof angleRad !== "number" &&
      settings.combat.placementMode === "enemy" &&
      !settings.combat.legitMode &&
      this.state.nearestEnemy &&
      itemType !== ItemType.FOOD &&
      itemType !== ItemType.WINDMILL
    ) {
      dir = Math.atan2(
        this.state.nearestEnemy.y - this.state.player.y,
        this.state.nearestEnemy.x - this.state.player.x,
      );
    }

    const recordClick = () => {
      this.state.stats.cpsTimestamps.push(performance.now());
      this.state.stats.cps = pruneTimestamps(this.state.stats.cpsTimestamps);
    };

    if (settings.combat.legitMode && settings.combat.placeAssist) {
      this.selectSlot(itemType, true);
      const jitter = (Math.random() - 0.5) * 0.06;
      const delay = Math.floor(30 + Math.random() * 40);
      setTimeout(() => {
        if (!this.state.player.alive) return;
        this.lastPlaceAt = performance.now();
        this.hit(dir + jitter);
        this.restoreWeapon(true);
        if (Math.abs(dir + jitter - this.state.mouse.angle) > 0.001) {
          this.sendAngle(this.state.mouse.angle);
        }
        this.resumeHeldAttack();
        recordClick();
      }, delay);
      return;
    }

    // Clean Sploop.io insta-place sequence:
    // SELECT_ITEM(slot) -> ATTACK(angle) -> STOP_ATTACK -> force weapon restore
    this.selectSlot(itemType, true);
    this.hit(dir);
    if (
      !settings.combat.legitMode &&
      settings.combat.placementMode === "double" &&
      (itemType === ItemType.SPIKE || itemType === ItemType.TRAP || itemType === ItemType.WALL)
    ) {
      this.hit(dir + 0.52);
      this.hit(dir - 0.52);
    }
    this.restoreWeapon(true);
    // Re-sync cursor angle if placement used a different direction so player doesn't have to wiggle mouse
    if (Math.abs(dir - this.state.mouse.angle) > 0.001) {
      this.sendAngle(this.state.mouse.angle);
    }
    // The sequence above ended with STOP_ATTACK — put a held left-click back so heals/placements
    // during a fight don't silently cancel your swing.
    this.resumeHeldAttack();
    recordClick();
    this.multiboxHooks.onPlace?.(itemType, dir);
  }

  handleIncomingRaw(raw: Uint8Array | string): void {
    let type: number;
    let isString = false;
    let jsonArr: unknown[] | null = null;
    let bytes: Uint8Array | null = null;

    if (typeof raw === "string") {
      try {
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed) || typeof parsed[0] !== "number") return;
        isString = true;
        jsonArr = parsed;
        type = parsed[0];
        this.pushLog("in", type, SERVER_PACKET_NAMES[type] || `JSON_${type}`, raw.length, raw);
      } catch {
        return;
      }
    } else {
      if (raw.length === 0) return;
      bytes = raw;
      type = raw[0]!;
      this.pushLog("in", type, SERVER_PACKET_NAMES[type] || `BIN_${type}`, raw.length, raw);
    }

    const settings = this.getSettings();

    switch (type) {
      case ServerPacket.SPAWN: {
        const data = isString ? jsonArr! : bytes!;
        this.ownedHats.clear();
        this.state.player.alive = true;
        this.state.player.health = 100;
        this.state.player.hat = 0;
        this.state.player.currentHat = 0;
        this.state.player.id = Number(data[1]) || 0;
        this.state.player.sid = 0; // populated on first MOVE_UPDATE
        if (typeof data[2] === "string") this.state.player.name = data[2];

        this.state.itemBar.primary = 0;
        this.state.itemBar.secondary = -1;
        this.state.mainWeapon = ItemType.PRIMARY;
        if (isString && Array.isArray(jsonArr![4])) {
          for (const id of jsonArr![4] as number[]) recordOwnedWeapon(this.state, id);
        }

        this.api.world.setLocalPlayer({
          id: this.state.player.id,
          name: this.state.player.name,
          health: 100,
          alive: true,
        });

        this.state.flags.breakingTrap = false;
        this.state.flags.trapId = null;
        this.state.flags.healthWarned = false;
        this.state.flags.inRiverScuba = false;
        this.state.flags.inJungleRegen = false;
        this.state.flags.inBoostChase = false;
        this.state.flags.bedPlacedThisLife = false;
        this.state.flags.lastMoveX = -1;
        this.state.flags.lastMoveY = -1;

        if (settings.combat.equipLastHat && this.state.player.savedHat) {
          setTimeout(() => {
            if (this.state.player.alive) this.equipHat(this.state.player.savedHat, true);
          }, 300);
        }
        if (settings.combat.autoBed && !settings.combat.legitMode) {
          setTimeout(() => {
            if (this.state.player.alive && !this.state.flags.bedPlacedThisLife) {
              this.state.flags.bedPlacedThisLife = true;
              this.place(ItemType.SPAWN, this.state.mouse.angle + Math.PI);
            }
          }, 600);
        }
        break;
      }

      case ServerPacket.UPGRADE: {
        // Auto Upgrade Path: pick preferred item from offered list, auto-skip single-item bars,
        // and fallback to offered[0] so the upgrade bar never stalls at early ages
        const pathKey = settings.misc.autoUpgradePath;
        if (pathKey !== "none" && !settings.combat.legitMode) {
          const pathIds = UPGRADE_PATHS[pathKey] || [];
          const offered: number[] = [];
          if (isString && Array.isArray(jsonArr![1])) {
            for (const x of jsonArr![1] as number[]) offered.push(Number(x));
          } else if (bytes) {
            for (let i = 1; i < bytes.length; i++) offered.push(bytes[i]!);
          }
          if (offered.length > 0) {
            const match = offered.find((id) => pathIds.includes(id)) ?? offered[0]!;
            const wasAlive = this.state.player.alive;
            setTimeout(() => {
              if (!wasAlive || this.state.player.alive) this.upgradeItem(match);
            }, 90);
          }
        }
        break;
      }

      case ServerPacket.REQUEST_RECEIVED: {
        if (settings.misc.autoAcceptClan) {
          this.acceptClanRequest(true);
          this.notify("info", "Clan", "Auto-accepted incoming clan request.", 2000);
        }
        break;
      }

      case ServerPacket.JOIN_CREATE_CLAN:
      case ServerPacket.UPDATE_CLAN: {
        const data = isString ? jsonArr! : bytes!;
        this.state.clanMembers.clear();
        for (let i = 2; i < data.length; i++) {
          this.state.clanMembers.add(Number(data[i]));
        }
        break;
      }

      case ServerPacket.DELETE_CLAN: {
        this.state.clanMembers.clear();
        break;
      }

      case ServerPacket.DIED: {
        this.ownedHats.clear();
        this.state.player.alive = false;
        this.state.player.sid = 0;
        this.state.player.hat = 0;
        this.state.player.currentHat = 0;
        this.state.player.deaths++;
        this.state.player.kills = 0;
        this.state.player.age = 0;
        this.state.itemBar.primary = 0;
        this.state.itemBar.secondary = -1;
        this.state.mainWeapon = ItemType.PRIMARY;
        this.state.flags.breakingTrap = false;
        this.state.flags.trapId = null;
        this.state.flags.fastBreaking = false;
        this.state.flags.lastDamageAt = 0;
        this.state.flags.inRiverScuba = false;
        this.state.flags.inJungleRegen = false;
        this.state.flags.inBoostChase = false;
        this.state.nearestEnemy = null;
        this.state.enemiesList = [];
        this.state.teammatesList = [];
        this.api.world.setLocalPlayer({ alive: false, health: 0 });
        this.api.stats.recordDeath();
        if (settings.misc.autoSpawn && typeof document !== "undefined") {
          const delay = Math.max(100, Number(settings.misc.autoSpawnDelay) || 350);
          setTimeout(() => {
            document.getElementById("play")?.click();
          }, delay);
        }
        break;
      }

      case ServerPacket.PLAYER_STATS: {
        if (bytes && bytes.length >= 5) {
          const xp = Math.max(0, bytes[1]! | (bytes[2]! << 8) | (bytes[3]! << 16) | (bytes[4]! << 24));
          this.state.player.age = Math.floor(Math.pow(Math.log(1 + xp), 2.4) / 13);
        }
        break;
      }

      case ServerPacket.KILL_UPDATE: {
        if (isString && Array.isArray(jsonArr![1]) && typeof (jsonArr![1] as unknown[])[0] === "number") {
          this.state.player.kills = Number((jsonArr![1] as number[])[0]);
        }
        break;
      }

      case ServerPacket.KILLED: {
        const rawVictim = isString && typeof jsonArr![1] === "string"
          ? jsonArr![1].replace(/^Killed\s+/i, "").trim()
          : "";
        if (!rawVictim) {
          this.state.player.kills++;
        }
        this.state.flags.killFlashUntil = performance.now() + 1800;
        this.api.stats.recordKill();
        if (settings.misc.killChat && !settings.combat.legitMode) {
          const victimName = rawVictim || this.state.nearestEnemy?.name || "player";
          const msg = (settings.misc.killMessage || "{KILL} down!")
            .replace(/\{KILL\}/g, String(this.state.player.kills))
            .replace(/\{NAME\}/g, victimName);
          this.chat(msg);
        }
        break;
      }

      case ServerPacket.ENTITY_CHAT: {
        if (isString && jsonArr) {
          if (typeof jsonArr[2] === "string") {
            this.recordChatMessage(Number(jsonArr[1]) || -1, jsonArr[2]);
          } else if (Array.isArray(jsonArr[1]) && typeof (jsonArr[1] as unknown[])[1] === "string") {
            const inner = jsonArr[1] as unknown[];
            this.recordChatMessage(Number(inner[0]) || -1, String(inner[1]));
          } else if (typeof jsonArr[1] === "string") {
            this.recordChatMessage(-1, jsonArr[1]);
          }
        } else if (bytes && bytes.length >= 3) {
          // Binary ENTITY_CHAT: [30, idLo, idHi, ...utf8] or [30, sid, ...utf8]
          const b2 = bytes[2]!;
          const is16BitId = bytes.length >= 4 && b2 < 32;
          const senderId = is16BitId ? bytes[1]! | (b2 << 8) : bytes[1]!;
          const textBytes = bytes.subarray(is16BitId ? 3 : 2);
          const text = this.decoder.decode(textBytes);
          this.recordChatMessage(senderId, text);
        }
        break;
      }

      case ServerPacket.ATTACK_ANIMATION: {
        if (!this.attackAnimationHandler) break;
        let rawId: number | null = null;
        if (isString && jsonArr && typeof jsonArr[1] === "number") {
          rawId = jsonArr[1];
        } else if (bytes && bytes.length >= 3) {
          rawId = bytes[1]! | (bytes[2]! << 8);
        } else if (bytes && bytes.length === 2) {
          rawId = bytes[1]!;
        }
        if (rawId === null) break;
        // Resolve 8-bit sid to entity id if not directly present in entities map
        let resolvedId = rawId;
        if (!this.state.entities.has(rawId)) {
          for (const ent of this.state.entities.values()) {
            if (ent.type === RawEntityType.PLAYER && ent.sid === rawId) {
              resolvedId = ent.id;
              break;
            }
          }
        }
        this.attackAnimationHandler(resolvedId);
        break;
      }

      case ServerPacket.PING: {
        const val = isString ? Number(jsonArr![1]) : bytes![1];
        if (typeof val === "number" && !Number.isNaN(val)) {
          this.state.stats.ping = val;
          this.api.world.setPing(val);
        }
        break;
      }

      case ServerPacket.MOVE_UPDATE: {
        if (bytes) {
          this.processEntityUpdate(bytes);
        }
        break;
      }
    }
  }

  private processEntityUpdate(bytes: Uint8Array): void {
    const now = performance.now();
    const dtTicks = Math.max(0.5, (now - this.state.flags.lastTickTime) / 100);
    this.state.flags.lastTickTime = now;

    const prevNearest = this.state.nearestEnemy;
    const prevPlayerHp = this.state.player.health;
    this.state.nearestEnemy = null;
    this.state.enemiesList = [];
    this.state.teammatesList = [];

    const settings = this.getSettings();

    for (let i = 1; i + 18 < bytes.length; i += 19) {
      const entityType = bytes[i]!;
      const sid = bytes[i + 1]!;
      const id = bytes[i + 2]! | (bytes[i + 3]! << 8);
      const x = bytes[i + 4]! | (bytes[i + 5]! << 8);
      const y = bytes[i + 6]! | (bytes[i + 7]! << 8);
      const flags = bytes[i + 8]!;
      const dir = decodeAngle8(bytes[i + 9]!);
      const weapon = bytes[i + 10]!;
      const hat = bytes[i + 11]!;
      const team = bytes[i + 12]!;
      const health = (bytes[i + 13]! / 255) * 100;

      if (flags & 2) {
        const oldEntity = this.state.entities.get(id);
        this.state.entities.delete(id);
        this.api.world.removeEntity(id);
        if (id === this.state.flags.trapId) {
          // Trap destroyed — CombatEngine's hat arbiter restores the saved hat (respecting cooldown)
          this.state.flags.trapId = null;
          this.state.flags.breakingTrap = false;
        }
        if (oldEntity && this.entityDestroyedHandler) {
          this.entityDestroyedHandler({ entity: oldEntity, x, y, prevNearestEnemy: prevNearest });
        }
        continue;
      }

      const existing = this.state.entities.get(id);
      const prevX = existing ? existing.x : x;
      const prevY = existing ? existing.y : y;
      const rawVx = (x - prevX) / dtTicks;
      const rawVy = (y - prevY) / dtTicks;
      const vx = existing ? existing.vx * 0.6 + rawVx * 0.4 : rawVx;
      const vy = existing ? existing.vy * 0.6 + rawVy * 0.4 : rawVy;

      const updated: TrackedEntity = {
        id,
        sid,
        type: entityType,
        x,
        y,
        vx,
        vy,
        dir,
        weapon,
        hat,
        team,
        health,
        alive: true,
        name: existing?.name,
      };
      this.state.entities.set(id, updated);

      const apiEntity: ApiEntity = {
        id,
        type: entityType === RawEntityType.PLAYER ? "player" : "building",
        x,
        y,
        vx,
        vy,
        angle: dir,
        health,
        maxHealth: 100,
        clanId: team ? String(team) : null,
        itemId: weapon,
        hatId: hat,
      };
      this.api.world.upsertEntity(apiEntity);

      if (id === this.state.player.id) {
        if (health < prevPlayerHp - 0.5) {
          // Any damage: AutoHeal waits a safe gap after this before eating (Sploop shame/clown rule)
          this.state.flags.lastDamageAt = performance.now();
        }
        if (health < prevPlayerHp - 3) {
          this.state.flags.damageFlashUntil = performance.now() + 260;
        }
        this.state.player.x = x;
        this.state.player.y = y;
        this.state.player.dir = dir;
        this.state.player.weapon = weapon;
        recordOwnedWeapon(this.state, weapon);
        this.state.player.hat = hat;
        this.state.player.currentHat = hat;
        if (hat > 0) this.ownedHats.add(hat);
        this.state.player.team = team;
        this.state.player.health = health;
        this.state.player.sid = sid;
        if (sid > 0 && this.state.player.name) {
          this.state.sidToName.set(sid, this.state.player.name);
        }
        this.api.world.setLocalPlayer({
          x,
          y,
          angle: dir,
          health,
          activeItemId: weapon,
          activeHatId: hat,
          clanId: team ? String(team) : null,
        });
      } else if (entityType === RawEntityType.PLAYER) {
        if (sid > 0 && updated.name) {
          this.state.sidToName.set(sid, updated.name);
        }
        if (isAlly(this.state, updated)) {
          this.state.teammatesList.push(updated);
        } else {
          this.state.enemiesList.push(updated);
        }
      }
    }

    if (this.state.enemiesList.length > 0) {
      const priority = settings.combat.targetPriority;
      let best = this.state.enemiesList[0]!;
      let bestScore = Infinity;
      for (const e of this.state.enemiesList) {
        const d = Math.hypot(e.x - this.state.player.x, e.y - this.state.player.y);
        let score = d;
        if (priority === "lowest-hp") {
          score = e.health * 6 + d * 0.4;
        } else if (priority === "threat") {
          score = d - (e.hat === Hats.BERSERKER ? 120 : 0);
        }
        if (score < bestScore) {
          bestScore = score;
          best = e;
        }
      }
      this.state.nearestEnemy = best;
    }

    // Prune distant stale entities to prevent memory creep during long sessions
    if (this.state.entities.size > 400) {
      for (const [eid, ent] of this.state.entities.entries()) {
        if (eid === this.state.player.id || eid === this.state.flags.trapId) continue;
        if (Math.hypot(ent.x - this.state.player.x, ent.y - this.state.player.y) > 1800) {
          this.state.entities.delete(eid);
          this.api.world.removeEntity(eid);
        }
      }
    }

    try {
      this.onCombatTick();
    } catch (err) {
      console.warn("[Thalor] Combat tick error:", err);
    }
  }
}
