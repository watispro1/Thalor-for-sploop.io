import { VERSION } from "../../constants.js";
import type { UpdateCheckResult } from "../../updater.js";
import { escapeHtml, h } from "../dom.js";
import { button, card } from "./card.js";
import type { PanelFactory } from "./types.js";

export function describeUpdate(res: UpdateCheckResult | null): { text: string; tone: "muted" | "ok" | "warn" | "new" } {
  if (!res) return { text: `Current: v${VERSION}`, tone: "muted" };
  if (res.updateAvailable && res.remoteVersion) return { text: `v${res.remoteVersion} available (you have v${res.currentVersion})`, tone: "new" };
  if (res.error) return { text: `Check failed (${res.error})`, tone: "warn" };
  return { text: `Up to date (v${res.currentVersion})`, tone: "ok" };
}

export const updaterPanel: PanelFactory = (ctx) => {
  const status = h("span", { class: "th-update-status" });
  const check = button("Check now", "secondary");
  const install = h("a", { class: "th-btn th-btn-success", target: "_blank", rel: "noopener", text: "Install update", href: "#" });
  const c = card("Version", h("div", { class: "th-update-row" }, status, h("div", { class: "th-actions" }, check, install)));
  c.el.classList.add("th-card-wide");
  const render = () => {
    const d = describeUpdate(ctx.state.updateStatus);
    status.textContent = d.text;
    status.dataset.tone = d.tone;
    const res = ctx.state.updateStatus;
    install.hidden = !(res?.updateAvailable && res.downloadUrl);
    if (res?.downloadUrl) install.href = res.downloadUrl;
  };
  check.addEventListener("click", async () => {
    status.textContent = "Checking GitHub…";
    check.disabled = true;
    try {
      await ctx.checkForUpdate();
    } finally {
      check.disabled = false;
      render();
    }
  });
  render();
  return { el: c.el, update: render };
};

export const chatLogPanel: PanelFactory = (ctx) => {
  const log = h("div", { class: "th-log", text: "No chat messages yet…" });
  const copy = button("Copy", "ghost");
  const clear = button("Clear", "ghost");
  const c = card("Live Chat Log", log);
  c.head.append(h("div", { class: "th-actions" }, copy, clear));
  c.el.classList.add("th-card-wide");
  let lastKey = "";
  clear.addEventListener("click", () => {
    ctx.state.chatLog = [];
    lastKey = "";
    log.textContent = "Chat log cleared.";
  });
  copy.addEventListener("click", async () => {
    if (ctx.state.chatLog.length === 0) {
      ctx.notify("warning", "Chat Log", "No messages to copy yet.", 1800);
      return;
    }
    const lines = ctx.state.chatLog.map((m) => `[${new Date(m.time).toLocaleTimeString()}] ${m.senderName}: ${m.text}`).join("\n");
    try {
      await navigator.clipboard.writeText(lines);
      ctx.notify("success", "Chat Log", `Copied ${ctx.state.chatLog.length} messages.`, 2000);
    } catch {
      ctx.notify("warning", "Clipboard Blocked", "Could not copy the chat log.", 2200);
    }
  });
  return {
    el: c.el,
    update: () => {
      const chat = ctx.state.chatLog;
      if (chat.length === 0) return;
      const last = chat[chat.length - 1]!;
      const key = `${chat.length}:${last.time}`;
      if (key === lastKey) return;
      lastKey = key;
      log.innerHTML = chat
        .slice(-50)
        .reverse()
        .map((m) => {
          const t = new Date(m.time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
          return `<div class="th-log-line"><span class="th-log-time">${escapeHtml(t)}</span> <b class="${m.isSelf ? "th-log-self" : "th-log-name"}">${escapeHtml(m.senderName)}</b> ${escapeHtml(m.text)}</div>`;
        })
        .join("");
    },
  };
};

export const hudLayoutPanel: PanelFactory = (ctx) => {
  const reset = button("Reset all positions", "secondary");
  reset.addEventListener("click", () => {
    ctx.resetHudPositions();
    ctx.notify("info", "HUD Reset", "Restored default HUD positions.", 2000);
  });
  const c = card(
    "Layout Editor",
    h(
      "ul",
      { class: "th-tips" },
      h("li", { text: "While this menu is open, every visible HUD panel can be dragged." }),
      h("li", { text: "Panels snap to screen edges, the centre lines and each other (toggle below)." }),
      h("li", { text: "Double-click a panel to put it back in its default spot." }),
      h("li", { text: "The ArrayList right-aligns itself when placed on the right half of the screen." }),
    ),
    h("div", { class: "th-actions" }, reset),
  );
  c.el.classList.add("th-card-wide");
  return { el: c.el };
};

const SHORTCUTS: Array<[string, string]> = [
  ["Esc (Toggle Menu bind)", "Open / close the menu (clears the search first)"],
  ["/  or  Ctrl + F", "Search every setting and keybind"],
  ["↑ ↓", "Move between settings (or tabs when the sidebar is focused)"],
  ["← →", "Adjust the focused setting (slider step, next option, on/off)"],
  ["Enter / Space", "Toggle or edit the focused setting"],
  ["P", "Pin / unpin the focused setting to Favorites"],
  ["PgUp / PgDn", "Previous / next tab"],
  ["Alt + 1…9", "Jump to tab"],
];

export const shortcutsPanel: PanelFactory = () => {
  const list = h("div", { class: "th-shortcuts" });
  for (const [k, d] of SHORTCUTS) list.append(h("kbd", { text: k }), h("span", { text: d }));
  const c = card("Keyboard Shortcuts", list);
  c.el.classList.add("th-card-wide");
  return { el: c.el };
};
