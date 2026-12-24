import { h } from "../dom.js";
import { createRow } from "./row.js";
import type { Control, ControlContext, RowMeta } from "./types.js";

export function createToggle(meta: RowMeta, ctx: ControlContext): Control {
  const input = h("input", { type: "checkbox", role: "switch", "aria-label": meta.label, tabindex: "-1" });
  const sw = h("label", { class: "th-switch" }, input, h("span", { class: "th-switch-track" }, h("span", { class: "th-switch-thumb" })));
  const r = createRow(meta, sw, ctx);
  input.addEventListener("change", () => ctx.set(meta.path, input.checked));
  // Clicking anywhere on the row text toggles too (big hit target).
  r.row.querySelector(".th-row-text")?.addEventListener("click", () => ctx.set(meta.path, !ctx.get(meta.path)));
  return {
    path: meta.path,
    row: r.row,
    sync: () => {
      input.checked = Boolean(ctx.get(meta.path));
      r.syncState();
    },
    activate: () => ctx.set(meta.path, !ctx.get(meta.path)),
    adjust: (dir) => ctx.set(meta.path, dir > 0),
  };
}
