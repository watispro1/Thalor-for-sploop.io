import type { HeadlessBotInfo, MultiboxPeer, MultiboxRole } from "../../multibox.js";
import { h } from "../dom.js";
import { button, card, stat } from "./card.js";
import type { PanelFactory } from "./types.js";

export type MultiboxLevel = "off" | "unsupported" | "waiting" | "linked" | "no-master";

export interface MultiboxStatus {
  level: MultiboxLevel;
  title: string;
  detail: string;
}

/** Plain-language connection status for the Multibox panel (display only). */
export function describeMultiboxStatus(input: {
  enabled: boolean;
  role: MultiboxRole;
  channel: string;
  peers: ReadonlyArray<Pick<MultiboxPeer, "role">>;
  bots?: ReadonlyArray<Pick<HeadlessBotInfo, "status">>;
  lastBotNotice?: string;
  supported: boolean;
}): MultiboxStatus {
  const channel = input.channel.trim() || "default";
  const botCount = input.bots?.length ?? 0;
  if (botCount > 0) {
    const alive = input.bots!.filter((b) => b.status === "alive").length;
    return {
      level: "linked",
      title: `In-Tab Bots · ${alive}/${botCount} active`,
      detail: `Running ${botCount} windowless bot${botCount === 1 ? "" : "s"} directly inside this tab.`,
    };
  }
  if (!input.enabled && input.lastBotNotice) {
    return { level: "waiting", title: "Bot closed by server", detail: input.lastBotNotice };
  }
  if (!input.enabled) return { level: "off", title: "Off", detail: "Spawn an in-tab bot or enable Multibox below to link tabs." };
  if (!input.supported) return { level: "unsupported", title: "Unavailable", detail: "This browser has no BroadcastChannel support." };
  const n = input.peers.length;
  if (n === 0) return { level: "waiting", title: "Waiting for tabs", detail: `Listening on “${channel}”. Spawn an in-tab bot or open another tab.` };
  const masters = input.peers.filter((p) => p.role === "master").length;
  if (input.role === "slave" && masters === 0) {
    return { level: "no-master", title: "No master", detail: `${n} tab${n === 1 ? "" : "s"} on “${channel}”, but none is set to Master.` };
  }
  return { level: "linked", title: `Linked · ${n} tab${n === 1 ? "" : "s"}`, detail: `Connected on “${channel}” as ${input.role === "master" ? "Master" : "Follower"}.` };
}

export const multiboxStatusPanel: PanelFactory = (ctx) => {
  const dot = h("span", { class: "th-mb-dot" });
  const title = h("div", { class: "th-mb-title" });
  const detail = h("div", { class: "th-mb-detail" });
  const head = h("div", { class: "th-mb-status" }, dot, h("div", {}, title, detail));
  const tab = stat("This tab");
  tab.value.textContent = ctx.multibox.tabId;
  const role = stat("In-tab bots");
  const peers = stat("Linked tabs");
  const peerList = h("div", { class: "th-mb-peers" });

  const spawnBtn = button("Spawn Bot (No Window)", "primary");
  spawnBtn.addEventListener("click", () => ctx.multibox.spawnBot());
  const despawnBtn = button("Despawn Bots", "danger");
  despawnBtn.addEventListener("click", () => ctx.multibox.despawnAllBots());
  const ping = button("Send test ping", "secondary");
  ping.addEventListener("click", () => ctx.multibox.sendTestPing());

  const steps = h(
    "ol",
    { class: "th-steps" },
    h("li", { text: "Join a Sploop.io server and click Spawn Bot — no extra browser window required." }),
    h("li", { text: "The bot connects in-tab, follows you, auto-heals, and mirrors your actions (based on Sync Modules below)." }),
    h("li", { text: "Or open multiple tabs on the same Channel Name to link full tabs via BroadcastChannel." }),
  );
  const c = card(
    "Status",
    head,
    h("div", { class: "th-stats th-stats-3" }, tab.el, role.el, peers.el),
    peerList,
    h("div", { class: "th-actions" }, spawnBtn, despawnBtn, ping),
    steps,
  );
  c.el.classList.add("th-card-wide");
  let lastKey = "";
  return {
    el: c.el,
    update: () => {
      const s = ctx.getSettings().multibox;
      const list = s.enabled ? ctx.multibox.getPeers() : [];
      const bots = ctx.multibox.getBots();
      const st = describeMultiboxStatus({
        enabled: s.enabled,
        role: s.role,
        channel: s.channel,
        peers: list,
        bots,
        lastBotNotice: ctx.multibox.getLastBotNotice(),
        supported: typeof BroadcastChannel !== "undefined",
      });
      dot.dataset.level = st.level;
      title.textContent = st.title;
      detail.textContent = st.detail;
      role.value.textContent = String(bots.length);
      peers.value.textContent = String(list.length);
      despawnBtn.disabled = bots.length === 0;
      ping.disabled = !s.enabled;
      const key =
        bots.map((b) => `${b.id}:${b.status}:${Math.round(b.health)}`).join(",") +
        "|" +
        list.map((p) => `${p.id}:${p.role}`).join("|");
      if (key !== lastKey) {
        lastKey = key;
        peerList.textContent = "";
        for (const b of bots) {
          const dist = Math.round(Math.hypot(b.x - ctx.state.player.x, b.y - ctx.state.player.y));
          peerList.append(
            h("span", {
              class: "th-chip th-chip-active",
              text: `${b.name} · ${b.status}${b.status === "alive" ? ` · ${Math.round(b.health)}HP · ${dist}px` : ""}`,
            }),
          );
        }
        for (const p of list) {
          peerList.append(h("span", { class: `th-chip th-chip-${p.role}`, text: `${p.id} · ${p.role === "master" ? "Master" : "Follower"}` }));
        }
      }
    },
  };
};
