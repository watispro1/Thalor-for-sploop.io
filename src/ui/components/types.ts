import type { KeyCapture } from "./keybind.js";

/** What a control needs from the menu. */
export interface ControlContext {
  get(path: string): unknown;
  /** `transient: true` while a slider is being dragged (persist is debounced). */
  set(path: string, value: unknown, opts?: { transient?: boolean }): void;
  getDefault(path: string): unknown;
  isFavorite(path: string): boolean;
  toggleFavorite(path: string): void;
  /** Returns other keybind labels using the same code (for conflict warnings). */
  keybindConflicts(id: string): string[];
  readonly keys: KeyCapture;
}

/** A rendered setting row. */
export interface Control {
  path: string;
  row: HTMLElement;
  /** Re-reads the value from settings. */
  sync(): void;
  /** Enter/Space on the focused row. */
  activate(): void;
  /** Arrow left/right on the focused row. */
  adjust(dir: 1 | -1): void;
}

export interface RowMeta {
  path: string;
  label: string;
  description: string;
  badge?: "beta" | "new";
  requires?: string;
}
