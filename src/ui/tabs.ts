import { SETTING_DEFS, type SettingDef, type SettingTab } from "../settings/index.js";
import { ICONS } from "./icons.js";
import type { PanelId } from "./panels/index.js";

export type TabId = "favorites" | "keybinds" | SettingTab | "profiles" | "bugs" | "changelog" | "credits";

export interface TabDef {
  id: TabId;
  label: string;
  icon: string;
  description: string;
  section: "Settings" | "Manage" | "Tools" | "About";
  badge?: "beta";
  /** Custom panels rendered before / after the schema groups. */
  before?: PanelId[];
  after?: PanelId[];
}

export const TABS: readonly TabDef[] = [
  { id: "favorites", label: "Favorites", icon: ICONS.favorites, section: "Settings", description: "Settings you pinned with the ☆ star. Hover any setting and press P (or click the star) to pin it here." },
  { id: "combat", label: "Combat", icon: ICONS.combat!, section: "Settings", description: "Healing, traps, placement, syncs, hats and presets.", before: ["stats", "presets"] },
  { id: "keybinds", label: "Keybinds", icon: ICONS.keybinds!, section: "Settings", description: "Click a binding and press any key or RMB/MMB/MB4/MB5. Backspace unbinds. Conflicts are outlined in red." },
  { id: "visuals", label: "Visuals", icon: ICONS.visuals!, section: "Settings", description: "Theme, overlays, camera, radar, tracers and atmosphere." },
  { id: "hud", label: "HUD", icon: ICONS.hud, section: "Settings", description: "On-screen panels. Drag them while the menu is open; they snap to edges and to each other.", before: ["hudLayout"] },
  { id: "multibox", label: "Multibox", icon: ICONS.multibox!, section: "Settings", badge: "beta", description: "Link Thalor tabs in this browser over a local channel.", before: ["multiboxStatus"] },
  { id: "misc", label: "Misc", icon: ICONS.misc!, section: "Settings", description: "Updates, automation, privacy and chat.", before: ["updater"], after: ["chatLog"] },
  { id: "profiles", label: "Profiles", icon: ICONS.profiles, section: "Manage", description: "Save, switch and share complete configurations. Interface preferences stay as they are.", before: ["profiles", "backup"] },
  { id: "interface", label: "Interface", icon: ICONS.interface, section: "Manage", description: "Menu size, density and motion.", after: ["shortcuts"] },
  { id: "debug", label: "Debug", icon: ICONS.debug!, section: "Tools", description: "PacketDebugger and OverlayRenderer tools. Console handle: window.Thalor", after: ["inspector", "packetLog"] },
  { id: "bugs", label: "Bug Report", icon: ICONS.bugs, section: "Tools", description: "Report a bug on GitHub with optional diagnostics (no tokens or private chat).", before: ["bugReport"] },
  { id: "changelog", label: "Changelog", icon: ICONS.changelog!, section: "About", description: "Release history.", before: ["changelog"] },
  { id: "credits", label: "Credits", icon: ICONS.credits!, section: "About", description: "Open-source MIT userscript powered by sploop.io-api.", before: ["credits"] },
];

export function getTab(id: string): TabDef | undefined {
  return TABS.find((t) => t.id === id);
}

export function isTabId(id: string): id is TabId {
  return TABS.some((t) => t.id === id);
}

/** Visible schema settings for a tab, grouped in schema order. */
export function groupsForTab(tab: string): Array<{ name: string; defs: SettingDef[] }> {
  const out: Array<{ name: string; defs: SettingDef[] }> = [];
  for (const def of SETTING_DEFS) {
    if (def.tab !== tab || def.hidden) continue;
    let g = out.find((x) => x.name === def.group);
    if (!g) {
      g = { name: def.group, defs: [] };
      out.push(g);
    }
    g.defs.push(def);
  }
  return out;
}

/** Next/previous tab id, wrapping around. */
export function stepTab(current: string, dir: 1 | -1): TabId {
  const idx = Math.max(0, TABS.findIndex((t) => t.id === current));
  return TABS[(idx + dir + TABS.length) % TABS.length]!.id;
}
