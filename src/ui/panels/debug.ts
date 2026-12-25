import { WEAPON_NAMES } from "../../constants.js";
import { encodeAngle16, formatHexPreview } from "../../protocol.js";
import { escapeHtml, h } from "../dom.js";
import { button, card, stat } from "./card.js";
import type { PanelFactory } from "./types.js";

export const inspectorPanel: PanelFactory = (ctx) => {
  const pos = stat("Player ID / Pos");
  const wep = stat("Active Weapon");
  const bar = stat("ItemBar (Pri / Sec)");
  const ents = stat("Entities / Enemies");
  const vel = stat("Nearest Enemy Vel");
  const pkts = stat("PacketDebugger I/O");
  const c = card("Live State Inspector", h("div", { class: "th-stats th-stats-3 th-mono" }, pos.el, wep.el, bar.el, ents.el, vel.el, pkts.el));
  c.el.classList.add("th-card-wide");
  return {
    el: c.el,
    update: () => {
      const st = ctx.state;
      pos.value.textContent = `#${st.player.id} sid=${st.player.sid} (${Math.round(st.player.x)}, ${Math.round(st.player.y)})`;
      wep.value.textContent = `${WEAPON_NAMES[st.player.weapon] || st.player.weapon} (id=${st.player.weapon})`;
      const pName = WEAPON_NAMES[st.itemBar.primary] || String(st.itemBar.primary);
      const sName = st.itemBar.secondary === -1 ? "None" : WEAPON_NAMES[st.itemBar.secondary] || String(st.itemBar.secondary);
      bar.value.textContent = `${pName} / ${sName}`;
      ents.value.textContent = `${st.entities.size} / ${st.enemiesList.length}`;
      const ne = st.nearestEnemy;
      vel.value.textContent = ne ? `(${ne.vx.toFixed(1)}, ${ne.vy.toFixed(1)})` : "None";
      const d = ctx.api.debugger.getStats();
      pkts.value.textContent = `${d.totalIn} in / ${d.totalOut} out`;
    },
  };
};

export const packetLogPanel: PanelFactory = (ctx) => {
  let filter: "all" | "in" | "out" = "all";
  let lastKey = "";
  const log = h("div", { class: "th-log th-log-tall", text: "Waiting for WebSocket traffic…" });
  const filterBtn = button("Filter: ALL", "ghost");
  const pause = button("Pause", "ghost");
  const clear = button("Clear", "ghost");
  const exp = button("Export", "ghost");
  const self = button("Self-test", "secondary");
  const c = card("WebSocket Packet Logger", log);
  c.head.append(h("div", { class: "th-actions" }, filterBtn, pause, clear, exp, self));
  c.el.classList.add("th-card-wide");

  filterBtn.addEventListener("click", () => {
    const order: Array<typeof filter> = ["all", "in", "out"];
    filter = order[(order.indexOf(filter) + 1) % order.length]!;
    filterBtn.textContent = `Filter: ${filter.toUpperCase()}`;
    lastKey = "";
  });
  pause.addEventListener("click", () => {
    ctx.state.packetLogPaused = !ctx.state.packetLogPaused;
    pause.textContent = ctx.state.packetLogPaused ? "Resume" : "Pause";
  });
  clear.addEventListener("click", () => {
    ctx.state.packetLog = [];
    ctx.api.debugger.clear();
    lastKey = "";
    log.textContent = "Log cleared.";
  });
  exp.addEventListener("click", () => {
    const blob = new Blob([ctx.api.debugger.exportJSON()], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "thalor-packet-dump.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    ctx.notify("success", "Packet Dump", "Exported thalor-packet-dump.json", 2200);
  });
  self.addEventListener("click", () => {
    const [lo, hi] = encodeAngle16(Math.PI / 2);
    const decoded = (((hi << 8) | lo) / 65535) * Math.PI * 2 - Math.PI;
    const angleOk = Math.abs(decoded - Math.PI / 2) < 0.01;
    const report = ctx.api.selfTest();
    const apiOk = Boolean(report && ctx.api.stats && ctx.api.debugger && ctx.api.theme);
    const results = [
      `Angle16: ${angleOk ? "PASS" : "FAIL"}`,
      `API v${report.version}: ${apiOk ? "PASS" : "FAIL"}`,
      `WS: ${ctx.protocol.isConnected() ? "CONNECTED" : "WAITING"}`,
      `ItemBar: ${ctx.state.itemBar.primary}/${ctx.state.itemBar.secondary}`,
    ];
    ctx.notify(angleOk && apiOk ? "success" : "error", "Self-Test Complete", results.join(" | "), 4500);
  });

  return {
    el: c.el,
    update: () => {
      const all = ctx.state.packetLog;
      const filtered = filter === "all" ? all : all.filter((p) => p.direction === filter);
      const last = filtered[filtered.length - 1];
      const key = `${filter}:${filtered.length}:${last?.time ?? 0}`;
      if (filtered.length === 0 || key === lastKey) return;
      lastKey = key;
      log.innerHTML = filtered
        .slice(-30)
        .reverse()
        .map(
          (p) =>
            `<div class="th-log-line"><span class="th-pkt-${p.direction}">${p.direction.toUpperCase()}</span> op=${p.opcode} <b>${escapeHtml(p.name)}</b> (${p.size}B) <span class="th-log-time">${escapeHtml(formatHexPreview(p.raw))}</span></div>`,
        )
        .join("");
    },
  };
};
