import { VERSION } from "../../constants.js";
import type { ThalorState } from "../../protocol.js";
import type { ThalorSettings } from "../../settings/index.js";
import { h } from "../dom.js";
import { button, card } from "./card.js";
import type { PanelFactory } from "./types.js";

export interface BugReportInput {
  title: string;
  category: string;
  description: string;
  includeDiagnostics: boolean;
  state: ThalorState;
  settings: ThalorSettings;
}

export function buildBugReportMarkdown(input: BugReportInput): string {
  const lines: string[] = [
    `### Category`,
    input.category || "Other",
    "",
    `### Description`,
    input.description.trim() || "_No description provided._",
  ];
  if (input.includeDiagnostics) {
    const s = input.settings.combat;
    const enabledCombat = Object.entries(s)
      .filter(([, v]) => v === true)
      .map(([k]) => k)
      .join(", ");
    const recentPackets = input.state.packetLog
      .slice(-15)
      .map((p) => `${p.direction.toUpperCase()} op=${p.opcode} (${p.name}) len=${p.size}`)
      .join("\n");
    lines.push(
      "",
      `### Diagnostics`,
      `- **Version:** Thalor v${VERSION}`,
      `- **Alive / HP:** ${input.state.player.alive} / ${Math.round(input.state.player.health)}`,
      `- **Weapons:** primary=${input.state.itemBar.primary}, secondary=${input.state.itemBar.secondary}, mainSlot=${input.state.mainWeapon}, hat=${input.state.player.hat}`,
      `- **Stats:** FPS=${input.state.stats.fps}, Ping=${input.state.stats.ping}ms, CPS=${input.state.stats.cps}, PPS=${input.state.stats.pps}`,
      `- **Trapped:** ${input.state.flags.breakingTrap} (trapId=${input.state.flags.trapId ?? "none"})`,
      `- **Enabled Combat Flags:** ${enabledCombat || "none"}`,
      `- **Browser:** ${typeof navigator !== "undefined" ? navigator.userAgent : "unknown"}`,
    );
    if (recentPackets) {
      lines.push("", "```text", recentPackets, "```");
    }
  }
  return lines.join("\n");
}

export function buildGitHubIssueUrl(input: BugReportInput): string {
  const cleanTitle = `[${input.category}] ${input.title.trim() || "Bug report"}`.slice(0, 120);
  const rawBody = buildBugReportMarkdown(input);
  const body = rawBody.length > 3500 ? `${rawBody.slice(0, 3500)}\n\n_(truncated)_` : rawBody;
  return `https://github.com/watispro1/Thalor-for-sploop.io/issues/new?title=${encodeURIComponent(cleanTitle)}&body=${encodeURIComponent(body)}`;
}

const CATEGORIES = ["Combat / Trap", "AutoHeal / Shame", "Weapons / Keybinds", "Visuals / UI", "Menu / Settings", "Performance", "Other"];

export const bugReportPanel: PanelFactory = (ctx) => {
  const title = h("input", { type: "text", class: "th-input th-input-wide", maxlength: "100", placeholder: "e.g. AutoBreak shot an arrow in trap", "aria-label": "Short title" });
  const category = h("select", { class: "th-select", "aria-label": "Category" });
  for (const c of CATEGORIES) category.append(h("option", { value: c, text: c }));
  const desc = h("textarea", { class: "th-textarea", rows: "6", placeholder: "What happened, what you were holding, what you expected…", "aria-label": "Description" });
  const diag = h("input", { type: "checkbox", checked: true, "aria-label": "Attach diagnostics" });
  const gh = button("Open GitHub issue", "primary");
  const copy = button("Copy Markdown", "secondary");
  const field = (label: string, el: HTMLElement) => h("label", { class: "th-field" }, h("span", { class: "th-field-label", text: label }), el);
  const c = card(
    "Report Details",
    h("div", { class: "th-form" },
      field("Short title", title),
      field("Category", h("div", { class: "th-select-wrap th-select-inline" }, category)),
      field("What happened & steps to reproduce", desc),
      h("label", { class: "th-check" }, diag, h("span", { text: "Attach diagnostics (version, enabled flags, weapons, last 15 packet headers)" })),
    ),
    h("div", { class: "th-actions" }, gh, copy),
  );
  c.el.classList.add("th-card-wide");
  for (const el of [title, desc]) el.addEventListener("keydown", (e) => e.stopPropagation());
  const read = (): BugReportInput => ({
    title: title.value,
    category: category.value,
    description: desc.value,
    includeDiagnostics: diag.checked,
    state: ctx.state,
    settings: ctx.getSettings(),
  });
  gh.addEventListener("click", () => {
    window.open(buildGitHubIssueUrl(read()), "_blank", "noopener,noreferrer");
    ctx.notify("info", "Bug Report", "Opened a pre-filled GitHub issue in a new tab.", 2500);
  });
  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(buildBugReportMarkdown(read()));
      ctx.notify("success", "Copied", "Bug report Markdown copied to clipboard.", 2200);
    } catch {
      ctx.notify("warning", "Clipboard Blocked", "Copy failed — use Open GitHub issue instead.", 2600);
    }
  });
  return { el: c.el };
};
