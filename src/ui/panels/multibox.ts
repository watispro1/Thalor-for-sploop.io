import type { MultiboxPeer, MultiboxRole } from "../../multibox.js";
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
  supported: boolean;
}): MultiboxStatus {
  const channel = input.channel.trim() || "default";
  if (!input.enabled) return { level: "off", title: "Off", detail: "Enable Multibox below to link this tab." };
  if (!input.supported) return { level: "unsupported", title: "Unavailable", detail: "This browser has no BroadcastChannel support." };
  const n = input.peers.length;
  if (n === 0) return { level: "waiting", title: "Waiting for tabs", detail: `Listening on “${channel}”. Open another tab on the same channel.` };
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
  const role = stat("Role");
  const peers = stat("Linked tabs");
  const peerList = h("div", { class: "th-mb-peers" });
  const ping = button("Send test ping", "secondary");
  ping.addEventListener("click", () => ctx.multibox.sendTestPing());
  const steps = h(
    "ol",
    { class: "th-steps" },
    h("li", { text: "Open two or more Sploop.io tabs in this browser profile and join the same server." }),
    h("li", { text: "Use the same Channel Name in every tab." }),
    h("li", { text: "Set one tab to Master and the others to Follower." }),
  );
  const c = card("Status", head, h("div", { class: "th-stats th-stats-3" }, tab.el, role.el, peers.el), peerList, h("div", { class: "th-actions" }, ping), steps);
  c.el.classList.add("th-card-wide");
  let lastKey = "";
  return {
    el: c.el,
    update: () => {
      const s = ctx.getSettings().multibox;
      const list = s.enabled ? ctx.multibox.getPeers() : [];
      const st = describeMultiboxStatus({
        enabled: s.enabled,
        role: s.role,
        channel: s.channel,
        peers: list,
        supported: typeof BroadcastChannel !== "undefined",
      });
      dot.dataset.level = st.level;
      title.textContent = st.title;
      detail.textContent = st.detail;
      role.value.textContent = s.enabled ? (s.role === "master" ? "Master" : "Follower") : "Off";
      peers.value.textContent = String(list.length);
      ping.disabled = !s.enabled;
      const key = list.map((p) => `${p.id}:${p.role}`).join("|");
      if (key !== lastKey) {
        lastKey = key;
        peerList.textContent = "";
        for (const p of list) {
          peerList.append(h("span", { class: `th-chip th-chip-${p.role}`, text: `${p.id} · ${p.role === "master" ? "Master" : "Follower"}` }));
        }
      }
    },
  };
};
