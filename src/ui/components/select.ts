import { h } from "../dom.js";
import { createRow } from "./row.js";
import type { Control, ControlContext, RowMeta } from "./types.js";

export function createSelect(meta: RowMeta, options: ReadonlyArray<{ value: string; label: string }>, ctx: ControlContext): Control {
  const sel = h("select", { class: "th-select", "aria-label": meta.label, tabindex: "-1" });
  for (const o of options) sel.append(h("option", { value: o.value, text: o.label }));
  const wrap = h("div", { class: "th-select-wrap" }, sel);
  const r = createRow(meta, wrap, ctx);
  sel.addEventListener("change", () => ctx.set(meta.path, sel.value));
  return {
    path: meta.path,
    row: r.row,
    sync: () => {
      sel.value = String(ctx.get(meta.path) ?? "");
      r.syncState();
    },
    activate: () => sel.focus(),
    adjust: (dir) => {
      const idx = options.findIndex((o) => o.value === sel.value);
      const next = options[(idx + dir + options.length) % options.length];
      if (next) ctx.set(meta.path, next.value);
    },
  };
}
