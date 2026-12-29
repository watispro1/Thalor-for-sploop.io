import { ClientPacket, ItemType, ServerPacket } from "./constants.js";
import { encodeAngle16, type SploopProtocolAdapter, type ThalorState } from "./protocol.js";
import type { ThalorSettings } from "./settings/index.js";

export type MultiboxRole = "master" | "slave";

export type HeadlessBotStatus = "connecting" | "alive" | "dead" | "closed";

export interface HeadlessBotInfo {
  id: string;
  name: string;
  status: HeadlessBotStatus;
  entityId: number;
  x: number;
  y: number;
  health: number;
  closeReason?: string;
}

interface InternalHeadlessBot extends HeadlessBotInfo {
  ws: WebSocket;
  lastHealAt: number;
}

export type MultiboxMessage =
  | { type: "heartbeat"; senderId: string; role: MultiboxRole; x: number; y: number; alive?: boolean; ts: number }
  | { type: "move"; senderId: string; mask: number }
  | { type: "aim"; senderId: string; angle: number }
  | { type: "attack"; senderId: string; angle: number; active: boolean }
  | { type: "place"; senderId: string; itemType: number; angle: number }
  | { type: "hat"; senderId: string; hatId: number }
  | { type: "chat"; senderId: string; text: string }
  | { type: "ping"; senderId: string; ts: number };

export interface MultiboxPeer {
  id: string;
  role: MultiboxRole;
  x: number;
  y: number;
  alive: boolean;
  lastSeen: number;
}

/** Treat BroadcastChannel input as untrusted: any same-origin page can post to it. */
export function isMultiboxMessage(value: unknown): value is MultiboxMessage {
  if (!value || typeof value !== "object") return false;
  const msg = value as Record<string, unknown>;
  if (typeof msg.type !== "string" || typeof msg.senderId !== "string" || msg.senderId.length === 0 || msg.senderId.length > 80) return false;
  const finite = (key: string) => typeof msg[key] === "number" && Number.isFinite(msg[key]);
  switch (msg.type) {
    case "heartbeat":
      return (msg.role === "master" || msg.role === "slave") && finite("x") && finite("y") && finite("ts");
    case "move":
      return finite("mask") && Number.isInteger(msg.mask);
    case "aim":
      return finite("angle");
    case "attack":
      return finite("angle") && typeof msg.active === "boolean";
    case "place":
      return finite("itemType") && Number.isInteger(msg.itemType) && finite("angle");
    case "hat":
      return finite("hatId") && Number.isInteger(msg.hatId);
    case "chat":
      return typeof msg.text === "string" && msg.text.length <= 280;
    case "ping":
      return finite("ts");
    default:
      return false;
  }
}

export class MultiboxManager {
  public readonly tabId: string;
  private channel: BroadcastChannel | null = null;
  private channelName = "";
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private readonly peers = new Map<string, MultiboxPeer>();
  private readonly bots = new Map<string, InternalHeadlessBot>();
  private readonly encoder = new TextEncoder();
  private botCounter = 0;
  private lastBotNotice = "";
  private readonly state: ThalorState;
  private readonly getSettings: () => ThalorSettings;
  private readonly protocol: SploopProtocolAdapter;
  private readonly notify: (type: "info" | "warning" | "error", title: string, desc: string, ms?: number) => void;
  private followingMoving = false;

  constructor(opts: {
    state: ThalorState;
    getSettings: () => ThalorSettings;
    protocol: SploopProtocolAdapter;
    notify: (type: "info" | "warning" | "error", title: string, desc: string, ms?: number) => void;
  }) {
    this.tabId = `tab_${Math.random().toString(36).slice(2, 8)}`;
    this.state = opts.state;
    this.getSettings = opts.getSettings;
    this.protocol = opts.protocol;
    this.notify = opts.notify;
  }

  syncChannel(): void {
    const mb = this.getSettings().multibox;
    if (!mb.enabled) {
      this.disconnect();
      return;
    }
    const desired = `thalor-sploop-mb:${(mb.channel || "default").trim()}`;
    if (this.channel && this.channelName === desired) return;

    this.disconnect();
    if (typeof BroadcastChannel === "undefined") return;

    this.channelName = desired;
    this.channel = new BroadcastChannel(desired);
    this.channel.onmessage = (ev: MessageEvent<unknown>) => {
      this.handleMessage(ev.data);
    };

    this.heartbeatTimer = setInterval(() => {
      this.prunePeers();
      if (!this.getSettings().multibox.enabled) return;
      this.post({
        type: "heartbeat",
        senderId: this.tabId,
        role: this.getSettings().multibox.role,
        x: this.state.player.x,
        y: this.state.player.y,
        alive: this.state.player.alive,
        ts: Date.now(),
      });
    }, 1000);
  }

  disconnect(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.channel) {
      this.channel.close();
      this.channel = null;
    }
    this.channelName = "";
    this.followingMoving = false;
    this.peers.clear();
    this.despawnAllBots();
  }

  /** Spawns a headless in-tab bot on the same Sploop.io server without opening a second window. */
  spawnBot(
    customName?: string,
    wsFactory?: (url: string) => WebSocket,
  ): HeadlessBotInfo | null {
    const url = this.protocol.getGameServerUrl();
    if (!url) {
      this.notify("warning", "Multibox Bot", "Join a Sploop.io game server first before spawning a bot.", 2600);
      return null;
    }
    if (this.bots.size >= 3) {
      this.notify("warning", "Multibox Bot", "Max 3 in-tab bots active at once.", 2400);
      return null;
    }
    const id = `bot_${++this.botCounter}`;
    const name = (customName || `${this.state.player.name || "Thalor"}_${this.botCounter}`).slice(0, 15);
    let ws: WebSocket;
    try {
      ws = wsFactory ? wsFactory(url) : new WebSocket(url);
      ws.binaryType = "arraybuffer";
      this.protocol.registerAuxSocket(ws);
    } catch {
      this.notify("error", "Multibox Bot", "Failed to open bot WebSocket connection.", 2600);
      return null;
    }

    const bot: InternalHeadlessBot = {
      id,
      name,
      status: "connecting",
      entityId: 0,
      x: this.state.player.x,
      y: this.state.player.y,
      health: 100,
      ws,
      lastHealAt: 0,
    };
    this.bots.set(id, bot);
    this.lastBotNotice = "";

    const sendSpawn = () => {
      if (ws.readyState !== 1) return;
      try {
        ws.send(JSON.stringify([ClientPacket.LOGIN, bot.name, 0, 0, 0]));
      } catch {
        // Ignore send errors on closing socket
      }
    };

    const spawnTimeout = setTimeout(() => {
      if (bot.status === "connecting") {
        this.lastBotNotice = `${bot.name} did not receive SPAWN — this server may require human verification per tab (use 2-tab BroadcastChannel mode).`;
        this.notify("warning", "Multibox Bot", this.lastBotNotice, 4500);
        this.despawnBot(id);
      }
    }, 5000);

    ws.addEventListener("open", () => {
      sendSpawn();
      this.notify("info", "Multibox Bot", `${bot.name} connected — waiting for server spawn...`, 2200);
    });

    ws.addEventListener("message", (ev: MessageEvent) => {
      this.handleBotMessage(bot, ev.data);
      if (bot.status === "alive") clearTimeout(spawnTimeout);
    });

    ws.addEventListener("error", () => {
      clearTimeout(spawnTimeout);
      this.lastBotNotice = `${bot.name} connection error — server rejected secondary WebSocket.`;
      this.notify("warning", "Multibox Bot", this.lastBotNotice, 4000);
    });

    ws.addEventListener("close", (ev: CloseEvent) => {
      clearTimeout(spawnTimeout);
      const wasNeverAlive = bot.status === "connecting";
      bot.status = "closed";
      bot.closeReason = ev.reason || (ev.code ? `code ${ev.code}` : "disconnected");
      this.bots.delete(id);
      if (wasNeverAlive) {
        this.lastBotNotice = `${bot.name} closed (${bot.closeReason}) — official Sploop.io servers require human verification per tab; use 2-tab mode instead.`;
        this.notify("warning", "Multibox Bot Rejected", this.lastBotNotice, 5000);
      }
    });

    return this.toBotInfo(bot);
  }

  getLastBotNotice(): string {
    return this.lastBotNotice;
  }

  despawnBot(botId: string): void {
    const bot = this.bots.get(botId);
    if (!bot) return;
    this.bots.delete(botId);
    try {
      if (bot.ws.readyState === 0 || bot.ws.readyState === 1) bot.ws.close();
    } catch {
      // Ignore close errors
    }
  }

  despawnAllBots(): void {
    for (const id of Array.from(this.bots.keys())) {
      this.despawnBot(id);
    }
  }

  getBots(): HeadlessBotInfo[] {
    return Array.from(this.bots.values(), (b) => this.toBotInfo(b));
  }

  private toBotInfo(b: InternalHeadlessBot): HeadlessBotInfo {
    return {
      id: b.id,
      name: b.name,
      status: b.status,
      entityId: b.entityId,
      x: b.x,
      y: b.y,
      health: b.health,
      closeReason: b.closeReason,
    };
  }

  private sendBotBytes(bot: InternalHeadlessBot, bytes: number[]): void {
    if (bot.ws.readyState !== 1) return;
    try {
      bot.ws.send(new Uint8Array(bytes));
    } catch {
      // Ignore closed socket errors
    }
  }

  private handleBotMessage(bot: InternalHeadlessBot, raw: unknown): void {
    if (typeof raw === "string") {
      try {
        const arr = JSON.parse(raw);
        if (!Array.isArray(arr) || typeof arr[0] !== "number") return;
        if (arr[0] === ServerPacket.SPAWN) {
          bot.entityId = Number(arr[1]) || 0;
          bot.status = "alive";
          bot.health = 100;
        } else if (arr[0] === ServerPacket.DIED) {
          bot.status = "dead";
          bot.health = 0;
        }
      } catch {
        // Ignore non-JSON strings
      }
      return;
    }

    const bytes =
      raw instanceof Uint8Array
        ? raw
        : raw instanceof ArrayBuffer
          ? new Uint8Array(raw)
          : null;
    if (!bytes || bytes.length < 1) return;

    const op = bytes[0]!;
    if (op === ServerPacket.DIED) {
      bot.status = "dead";
      bot.health = 0;
      return;
    }
    if (op === ServerPacket.MOVE_UPDATE && bot.entityId > 0) {
      for (let i = 1; i + 18 < bytes.length; i += 19) {
        const id = bytes[i + 2]! | (bytes[i + 3]! << 8);
        if (id !== bot.entityId) continue;
        bot.x = bytes[i + 4]! | (bytes[i + 5]! << 8);
        bot.y = bytes[i + 6]! | (bytes[i + 7]! << 8);
        bot.health = (bytes[i + 13]! / 255) * 100;
        bot.status = "alive";
        // Self-preservation auto-heal for headless bots
        const now = performance.now();
        if (bot.health <= 75 && now - bot.lastHealAt >= 150) {
          bot.lastHealAt = now;
          const [lo, hi] = encodeAngle16(this.state.mouse.angle);
          this.sendBotBytes(bot, [ClientPacket.SELECT_ITEM, ItemType.FOOD]);
          this.sendBotBytes(bot, [ClientPacket.ATTACK, lo, hi]);
          this.sendBotBytes(bot, [ClientPacket.STOP_ATTACK]);
          this.sendBotBytes(bot, [ClientPacket.SELECT_ITEM, ItemType.PRIMARY]);
        }
        break;
      }
    }
  }

  private post(msg: MultiboxMessage): void {
    try {
      this.channel?.postMessage(msg);
    } catch {
      // Ignore closed channel errors
    }
  }

  private prunePeers(): void {
    const cutoff = Date.now() - 3500;
    for (const [id, peer] of this.peers.entries()) {
      if (peer.lastSeen < cutoff) this.peers.delete(id);
    }
  }

  getPeers(): MultiboxPeer[] {
    this.prunePeers();
    return Array.from(this.peers.values());
  }

  getMasterPeer(): MultiboxPeer | null {
    for (const p of this.getPeers()) {
      if (p.role === "master") return p;
    }
    return null;
  }

  isMasterActive(): boolean {
    const mb = this.getSettings().multibox;
    return (mb.enabled && mb.role === "master" && this.channel !== null) || this.bots.size > 0;
  }

  broadcastMove(mask: number): void {
    const mb = this.getSettings().multibox;
    if (mb.syncMove) {
      if (mb.enabled && mb.role === "master" && this.channel) {
        this.post({ type: "move", senderId: this.tabId, mask });
      }
      if (!mb.followMaster) {
        for (const bot of this.bots.values()) {
          if (bot.status === "alive") this.sendBotBytes(bot, [ClientPacket.MOVE, mask & 0xff]);
        }
      }
    }
  }

  broadcastAim(angle: number): void {
    const mb = this.getSettings().multibox;
    if (!mb.syncAttack) return;
    if (mb.enabled && mb.role === "master" && this.channel) {
      this.post({ type: "aim", senderId: this.tabId, angle });
    }
    const [lo, hi] = encodeAngle16(angle);
    for (const bot of this.bots.values()) {
      if (bot.status === "alive") this.sendBotBytes(bot, [ClientPacket.ANGLE, lo, hi]);
    }
  }

  broadcastAttack(angle: number, active: boolean): void {
    const mb = this.getSettings().multibox;
    if (!mb.syncAttack) return;
    if (mb.enabled && mb.role === "master" && this.channel) {
      this.post({ type: "attack", senderId: this.tabId, angle, active });
    }
    const [lo, hi] = encodeAngle16(angle);
    for (const bot of this.bots.values()) {
      if (bot.status !== "alive") continue;
      if (active) this.sendBotBytes(bot, [ClientPacket.ATTACK, lo, hi]);
      else this.sendBotBytes(bot, [ClientPacket.STOP_ATTACK]);
    }
  }

  broadcastPlace(itemType: number, angle: number): void {
    const mb = this.getSettings().multibox;
    if (!mb.syncPlace) return;
    if (mb.enabled && mb.role === "master" && this.channel) {
      this.post({ type: "place", senderId: this.tabId, itemType, angle });
    }
    const [lo, hi] = encodeAngle16(angle);
    for (const bot of this.bots.values()) {
      if (bot.status !== "alive") continue;
      this.sendBotBytes(bot, [ClientPacket.SELECT_ITEM, itemType]);
      this.sendBotBytes(bot, [ClientPacket.ATTACK, lo, hi]);
      this.sendBotBytes(bot, [ClientPacket.STOP_ATTACK]);
      this.sendBotBytes(bot, [ClientPacket.SELECT_ITEM, ItemType.PRIMARY]);
    }
  }

  broadcastHat(hatId: number): void {
    const mb = this.getSettings().multibox;
    if (!mb.syncHats) return;
    if (mb.enabled && mb.role === "master" && this.channel) {
      this.post({ type: "hat", senderId: this.tabId, hatId });
    }
    for (const bot of this.bots.values()) {
      if (bot.status !== "alive") continue;
      this.sendBotBytes(bot, [ClientPacket.HAT, hatId]);
      this.sendBotBytes(bot, [ClientPacket.HAT, hatId]);
    }
  }

  broadcastChat(text: string): void {
    const mb = this.getSettings().multibox;
    if (!mb.syncChat) return;
    if (mb.enabled && mb.role === "master" && this.channel) {
      this.post({ type: "chat", senderId: this.tabId, text });
    }
    const encoded = this.encoder.encode(String(text).slice(0, 35));
    for (const bot of this.bots.values()) {
      if (bot.status === "alive") this.sendBotBytes(bot, [ClientPacket.CHAT, ...encoded]);
    }
  }

  sendTestPing(): void {
    this.syncChannel();
    if (!this.channel) {
      this.notify("warning", "Multibox (BETA)", "Enable Multibox first to test sync.", 2200);
      return;
    }
    this.post({ type: "ping", senderId: this.tabId, ts: Date.now() });
    this.notify("info", "Multibox Ping", `Sent sync ping on "${this.getSettings().multibox.channel}" (${this.getPeers().length} peers).`, 2500);
  }

  tickSlaveFollow(): void {
    const mb = this.getSettings().multibox;
    // Drive headless in-tab bots to follow our main player when followMaster is enabled
    if (this.bots.size > 0 && mb.followMaster && this.state.player.alive) {
      for (const bot of this.bots.values()) {
        if (bot.status !== "alive") continue;
        const dx = this.state.player.x - bot.x;
        const dy = this.state.player.y - bot.y;
        const dist = Math.hypot(dx, dy);
        if (dist > mb.followDistance) {
          const [lo, hi] = encodeAngle16(Math.atan2(dy, dx));
          this.sendBotBytes(bot, [ClientPacket.MOVE_ANGLE, lo, hi]);
        } else {
          this.sendBotBytes(bot, [ClientPacket.MOVE, 0]);
        }
      }
    }

    if (!mb.enabled || mb.role !== "slave" || !mb.followMaster || !this.state.player.alive) {
      this.followingMoving = false;
      return;
    }
    const master = this.getMasterPeer();
    if (!master || !master.alive) {
      if (this.followingMoving) {
        this.followingMoving = false;
        this.protocol.moveMask(0);
      }
      return;
    }
    const dx = master.x - this.state.player.x;
    const dy = master.y - this.state.player.y;
    const dist = Math.hypot(dx, dy);
    if (dist > mb.followDistance) {
      this.followingMoving = true;
      this.protocol.moveAngle(Math.atan2(dy, dx));
    } else if (this.followingMoving) {
      this.followingMoving = false;
      this.protocol.moveMask(0);
    }
  }

  // Exposed for unit testing
  handleMessage(msg: unknown): void {
    if (!isMultiboxMessage(msg) || msg.senderId === this.tabId) return;
    const mb = this.getSettings().multibox;
    if (!mb.enabled) return;

    if (msg.type === "heartbeat") {
      this.peers.set(msg.senderId, {
        id: msg.senderId,
        role: msg.role,
        x: msg.x,
        y: msg.y,
        alive: msg.alive !== false,
        lastSeen: Date.now(),
      });
      return;
    }

    if (msg.type === "ping") {
      this.notify("info", "Multibox Sync", `Received sync ping from ${msg.senderId}.`, 2000);
      return;
    }

    if (mb.role !== "slave" || !this.state.player.alive) return;

    switch (msg.type) {
      case "move":
        if (mb.syncMove && !mb.followMaster) {
          this.protocol.moveMask(msg.mask);
        }
        break;
      case "aim":
        if (mb.syncAttack) {
          this.protocol.sendAngle(msg.angle);
        }
        break;
      case "attack":
        if (mb.syncAttack) {
          if (msg.active) this.protocol.attack(msg.angle);
          else this.protocol.stopAttack();
        }
        break;
      case "place":
        if (mb.syncPlace) {
          this.protocol.place(msg.itemType, msg.angle);
        }
        break;
      case "hat":
        if (mb.syncHats) {
          this.protocol.equipHat(msg.hatId, true);
        }
        break;
      case "chat":
        if (mb.syncChat) {
          this.protocol.chat(msg.text);
        }
        break;
    }
  }
}
