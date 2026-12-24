/** Element ids of Sploop.io / Thalor UI that must never be treated as "the game". */
export const UI_ELEMENT_IDS: ReadonlySet<string> = new Set([
  "thalor-shadow-host",
  "hat-menu",
  "hat_menu_content",
  "clan-menu",
  "clan-menu-content",
  "shop",
  "pop-ui",
  "pop-settings",
  "pop-login",
  "chat-wrapper",
  "homepage",
]);

const INTERACTIVE_TAGS: ReadonlySet<string> = new Set(["BUTTON", "INPUT", "SELECT", "TEXTAREA", "A", "LABEL"]);

/**
 * Walks an event's composed path (target first) and returns true when the event happened on
 * UI (menus, buttons, inputs, Thalor's shadow host) rather than on the game canvas.
 * Reaching `#game-canvas` first means the click belongs to the game.
 */
export function isInteractiveUiPath(path: ReadonlyArray<unknown>): boolean {
  for (const node of path) {
    if (typeof HTMLElement === "undefined" || !(node instanceof HTMLElement)) continue;
    if (node.id === "game-canvas") return false;
    if (UI_ELEMENT_IDS.has(node.id)) return true;
    if (INTERACTIVE_TAGS.has(node.tagName)) return true;
  }
  return false;
}
