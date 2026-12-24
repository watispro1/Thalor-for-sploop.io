import { CHANGELOG, VERSION } from "../../constants.js";
import { h } from "../dom.js";
import { card } from "./card.js";
import type { PanelFactory } from "./types.js";

export const changelogPanel: PanelFactory = () => {
  const wrap = h("div", { class: "th-changelog" });
  CHANGELOG.forEach((entry, i) => {
    const details = h(
      "details",
      { class: "th-release", open: i < 2 },
      h("summary", {}, h("span", { class: "th-release-v", text: `v${entry.version}` }), h("span", { class: "th-release-d", text: entry.date })),
      h("ul", {}, ...entry.changes.map((c) => h("li", { text: c }))),
    );
    wrap.append(details);
  });
  const c = card("Releases", wrap);
  c.el.classList.add("th-card-wide");
  return { el: c.el };
};

export const creditsPanel: PanelFactory = () => {
  const link = (href: string, text: string) => h("a", { href, target: "_blank", rel: "noopener", class: "th-link", text });
  const kv = (k: string, v: Node | string) => h("div", { class: "th-kv" }, h("span", { text: k }), typeof v === "string" ? h("span", { text: v }) : v);
  const project = card(
    "Project",
    kv("Mod", "Thalor [Sploop.io]"),
    kv("Version", `v${VERSION}`),
    kv("SDK", link("https://github.com/watispro1/sploop.io-api", "watispro1/sploop.io-api")),
    kv("GitHub", link("https://github.com/watispro1/Thalor-for-sploop.io", "watispro1/Thalor-for-sploop.io")),
  );
  const attribution = card("Inspirations & Attribution", kv("Dsync Client", "Murka007 (MIT)"), kv("Lovey Mod", "Ilyax, Bianos, Emre (MIT)"));
  const wrap = h("div", { class: "th-card-pair" }, project.el, attribution.el);
  return { el: wrap };
};
