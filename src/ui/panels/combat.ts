import { applyPreset, type PresetName } from "../../settings/index.js";
import { h } from "../dom.js";
import { button, card, stat } from "./card.js";
import type { PanelFactory } from "./types.js";

export const statsPanel: PanelFactory = (ctx) => {
  const kd = stat("Kills / Deaths");
  const ratio = stat("K/D Ratio");
  const streak = stat("Streak / Best");
  const allTime = stat("All-Time Kills");
  const reset = button("Reset session", "ghost");
  const c = card("Session Stats", h("div", { class: "th-stats th-stats-4" }, kd.el, ratio.el, streak.el, allTime.el));
  c.head.append(reset);
  c.el.classList.add("th-card-wide");
  reset.addEventListener("click", () => {
    ctx.api.stats.resetSession();
    ctx.notify("info", "Session Stats", "Reset session kills, deaths and streaks.", 2000);
  });
  return {
    el: c.el,
    update: () => {
      const s = ctx.api.stats.getSnapshot();
      kd.value.textContent = `${s.kills} / ${s.deaths}`;
      ratio.value.textContent = s.kdRatio.toFixed(2);
      streak.value.textContent = `${s.currentStreak} / ${s.bestStreak}`;
      allTime.value.textContent = String(s.allTimeKills);
    },
  };
};

const PRESETS: Array<{ id: PresetName; label: string; desc: string; variant: "primary" | "danger" | "secondary" }> = [
  { id: "balanced", label: "Balanced", desc: "Sensible defaults for everyday play.", variant: "primary" },
  { id: "rage", label: "Full Rage PvP", desc: "Enables most combat modules.", variant: "danger" },
  { id: "legit", label: "Legit", desc: "Humanized assists only.", variant: "secondary" },
];

export const presetsPanel: PanelFactory = (ctx) => {
  const grid = h("div", { class: "th-presets" });
  for (const p of PRESETS) {
    const b = h("button", { class: `th-preset th-preset-${p.variant}`, type: "button" }, h("strong", { text: p.label }), h("span", { text: p.desc }));
    b.addEventListener("click", () => {
      applyPreset(ctx.getSettings(), p.id);
      ctx.commit();
      ctx.notify("success", "Preset Applied", `Switched to the ${p.label} preset.`, 2200);
    });
    grid.append(b);
  }
  const c = card("Quick Presets", grid);
  c.el.classList.add("th-card-wide");
  return { el: c.el };
};
