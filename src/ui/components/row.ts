import { h } from "../dom.js";
import { ICONS } from "../icons.js";
import type { ControlContext, RowMeta } from "./types.js";

function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export interface Row {
  row: HTMLElement;
  /** Updates favorite star, reset button and dependency dimming. */
  syncState(): void;
}

/**
 * The shared row chrome every setting uses: pin star, label + badge, description (or tooltip in
 * compact mode), the control itself and a reset-to-default button.
 */
export function createRow(meta: RowMeta, control: HTMLElement, ctx: ControlContext): Row {
  const fav = h("button", { class: "th-fav", type: "button", "aria-label": `Pin ${meta.label}`, "data-tip": "Pin to Favorites (P)", html: ICONS.star });
  const reset = h("button", { class: "th-reset", type: "button", "aria-label": `Reset ${meta.label}`, "data-tip": "Reset to default", html: ICONS.reset });
  const label = h(
    "div",
    { class: "th-row-label" },
    h("span", { class: "th-row-name", text: meta.label }),
    meta.badge ? h("span", { class: `th-badge th-badge-${meta.badge}`, text: meta.badge.toUpperCase() }) : null,
  );
  const info = meta.description
    ? h("span", { class: "th-row-info", "data-tip": meta.description, html: ICONS.info, "aria-hidden": "true" })
    : null;
  if (info) label.append(info);
  const row = h(
    "div",
    { class: "th-row", tabindex: "0", "data-path": meta.path, role: "group", "aria-label": meta.label },
    fav,
    h("div", { class: "th-row-text" }, label, meta.description ? h("div", { class: "th-row-desc", text: meta.description }) : null),
    h("div", { class: "th-row-ctrl" }, control, reset),
  );

  fav.addEventListener("click", (e) => {
    e.stopPropagation();
    ctx.toggleFavorite(meta.path);
  });
  reset.addEventListener("click", (e) => {
    e.stopPropagation();
    ctx.set(meta.path, JSON.parse(JSON.stringify(ctx.getDefault(meta.path))));
  });

  return {
    row,
    syncState: () => {
      const isFav = ctx.isFavorite(meta.path);
      fav.classList.toggle("on", isFav);
      fav.setAttribute("aria-pressed", String(isFav));
      const modified = !sameValue(ctx.get(meta.path), ctx.getDefault(meta.path));
      row.classList.toggle("modified", modified);
      if (meta.requires) row.classList.toggle("inactive", !ctx.get(meta.requires));
    },
  };
}
