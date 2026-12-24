import { h, isFocused } from "../dom.js";
import { createRow } from "./row.js";
import type { Control, ControlContext, RowMeta } from "./types.js";

const HEX = /^#[0-9a-f]{6}$/i;

export function createColor(meta: RowMeta, ctx: ControlContext): Control {
  const picker = h("input", { type: "color", class: "th-color", "aria-label": meta.label, tabindex: "-1" });
  const hex = h("input", { type: "text", class: "th-input th-hex", maxlength: "7", spellcheck: "false", "aria-label": `${meta.label} hex`, tabindex: "-1" });
  const wrap = h("div", { class: "th-color-wrap" }, picker, hex);
  const r = createRow(meta, wrap, ctx);
  picker.addEventListener("input", () => ctx.set(meta.path, picker.value, { transient: true }));
  picker.addEventListener("change", () => ctx.set(meta.path, picker.value));
  hex.addEventListener("change", () => {
    const v = hex.value.trim().startsWith("#") ? hex.value.trim() : `#${hex.value.trim()}`;
    if (HEX.test(v)) ctx.set(meta.path, v.toLowerCase());
    else hex.value = String(ctx.get(meta.path));
  });
  return {
    path: meta.path,
    row: r.row,
    sync: () => {
      const v = String(ctx.get(meta.path) ?? "#ffffff");
      picker.value = HEX.test(v) ? v : "#ffffff";
      if (!isFocused(hex)) hex.value = v;
      r.syncState();
    },
    activate: () => picker.click(),
    adjust: () => {},
  };
}
