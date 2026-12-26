import type { SploopProtocolAdapter, ThalorState } from "./protocol.js";
import type { ThalorSettings } from "./settings/index.js";

export type MultiboxRole = "master" | "slave";

export type MultiboxMessage =
  | { type: "heartbeat"; senderId: string; role: MultiboxRole; x: number; y: number; ts: number }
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
  private readonly state: ThalorState;
  private readonly getSettings: () => ThalorSettings;
  private readonly protocol: SploopProtocolAdapter;
  private readonly notify: (type: "info" | "warning" | "error", title: string, desc: string, ms?: number) => void;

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
    this.peers.clear();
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
    return mb.enabled && mb.role === "master" && this.channel !== null;
  }

  broadcastMove(mask: number): void {
    if (!this.isMasterActive() || !this.getSettings().multibox.syncMove) return;
    this.post({ type: "move", senderId: this.tabId, mask });
  }

  broadcastAim(angle: number): void {
    if (!this.isMasterActive() || !this.getSettings().multibox.syncAttack) return;
    this.post({ type: "aim", senderId: this.tabId, angle });
  }

  broadcastAttack(angle: number, active: boolean): void {
    if (!this.isMasterActive() || !this.getSettings().multibox.syncAttack) return;
    this.post({ type: "attack", senderId: this.tabId, angle, active });
  }

  broadcastPlace(itemType: number, angle: number): void {
    if (!this.isMasterActive() || !this.getSettings().multibox.syncPlace) return;
    this.post({ type: "place", senderId: this.tabId, itemType, angle });
  }

  broadcastHat(hatId: number): void {
    if (!this.isMasterActive() || !this.getSettings().multibox.syncHats) return;
    this.post({ type: "hat", senderId: this.tabId, hatId });
  }

  broadcastChat(text: string): void {
    if (!this.isMasterActive() || !this.getSettings().multibox.syncChat) return;
    this.post({ type: "chat", senderId: this.tabId, text });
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
    if (!mb.enabled || mb.role !== "slave" || !mb.followMaster || !this.state.player.alive) return;
    const master = this.getMasterPeer();
    if (!master) return;
    const dx = master.x - this.state.player.x;
    const dy = master.y - this.state.player.y;
    const dist = Math.hypot(dx, dy);
    if (dist > mb.followDistance) {
      this.protocol.moveAngle(Math.atan2(dy, dx));
    } else {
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
