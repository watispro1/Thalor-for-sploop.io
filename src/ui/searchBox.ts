import { h } from "./dom.js";
import { ICONS } from "./icons.js";
import { renderHighlighted, searchSettings, type SearchEntry, type SearchHit } from "./search.js";

export interface SearchBoxOptions {
  entries: () => readonly SearchEntry[];
  /** Current value of a setting, shown as a hint in results. */
  describeValue: (path: string) => string;
  onPick: (entry: SearchEntry) => void;
}

/** Header search field with a keyboard-navigable results dropdown and highlighted matches. */
export class SearchBox {
  readonly el: HTMLDivElement;
  readonly input: HTMLInputElement;
  private readonly results: HTMLDivElement;
  private hits: SearchHit[] = [];
  private selected = 0;

  constructor(private readonly opts: SearchBoxOptions) {
    this.input = h("input", {
      type: "search",
      class: "th-search-input",
      placeholder: "Search settings & keybinds…",
      spellcheck: "false",
      autocomplete: "off",
      "aria-label": "Search settings",
      role: "combobox",
      "aria-expanded": "false",
    });
    this.results = h("div", { class: "th-search-results", role: "listbox" });
    this.el = h(
      "div",
      { class: "th-search" },
      h("span", { class: "th-search-icon", html: ICONS.search }),
      this.input,
      h("kbd", { class: "th-search-kbd", text: "/" }),
      this.results,
    );
    this.input.addEventListener("input", () => this.run());
    this.input.addEventListener("focus", () => this.run());
    this.input.addEventListener("blur", () => setTimeout(() => this.close(), 120));
    this.input.addEventListener("keydown", (e) => this.onKey(e));
  }

  get hasQuery(): boolean {
    return this.input.value.trim().length > 0;
  }

  focus(): void {
    this.input.focus();
    this.input.select();
  }

  clear(): void {
    this.input.value = "";
    this.close();
  }

  private close(): void {
    this.results.classList.remove("open");
    this.input.setAttribute("aria-expanded", "false");
  }

  private run(): void {
    this.hits = searchSettings(this.input.value, this.opts.entries(), 10);
    this.selected = 0;
    this.render();
  }

  private render(): void {
    this.results.textContent = "";
    if (!this.hasQuery) {
      this.close();
      return;
    }
    if (this.hits.length === 0) {
      this.results.append(h("div", { class: "th-search-empty", text: "No settings match." }));
    }
    this.hits.forEach((hit, i) => {
      const name = h("span", { class: "th-sr-name" });
      renderHighlighted(name, hit.entry.label, hit.ranges);
      const item = h(
        "div",
        { class: `th-sr${i === this.selected ? " selected" : ""}`, role: "option", "aria-selected": String(i === this.selected) },
        h("div", { class: "th-sr-main" }, name, h("span", { class: "th-sr-crumb", text: `${hit.entry.tabLabel} › ${hit.entry.group}` })),
        h("span", { class: "th-sr-value", text: this.opts.describeValue(hit.entry.path) }),
      );
      item.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        this.pick(i);
      });
      item.addEventListener("pointerenter", () => {
        this.selected = i;
        this.paintSelection();
      });
      this.results.append(item);
    });
    this.results.classList.add("open");
    this.input.setAttribute("aria-expanded", "true");
  }

  private paintSelection(): void {
    Array.from(this.results.children).forEach((c, i) => {
      c.classList.toggle("selected", i === this.selected);
      c.setAttribute("aria-selected", String(i === this.selected));
    });
    (this.results.children[this.selected] as HTMLElement | undefined)?.scrollIntoView?.({ block: "nearest" });
  }

  private pick(i: number): void {
    const hit = this.hits[i];
    if (!hit) return;
    this.clear();
    this.input.blur();
    this.opts.onPick(hit.entry);
  }

  private onKey(e: KeyboardEvent): void {
    // Keep typing out of the game and out of Thalor's own key handling.
    e.stopPropagation();
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (this.hits.length === 0) return;
      this.selected = (this.selected + (e.key === "ArrowDown" ? 1 : -1) + this.hits.length) % this.hits.length;
      this.paintSelection();
    } else if (e.key === "Enter") {
      e.preventDefault();
      this.pick(this.selected);
    } else if (e.key === "Escape") {
      e.preventDefault();
      if (this.hasQuery) this.clear();
      else this.input.blur();
    }
  }
}
