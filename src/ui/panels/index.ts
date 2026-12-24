import { changelogPanel, creditsPanel } from "./about.js";
import { bugReportPanel } from "./bugReport.js";
import { presetsPanel, statsPanel } from "./combat.js";
import { inspectorPanel, packetLogPanel } from "./debug.js";
import { chatLogPanel, hudLayoutPanel, shortcutsPanel, updaterPanel } from "./misc.js";
import { multiboxStatusPanel } from "./multibox.js";
import { backupPanel, profilesPanel } from "./profiles.js";
import type { PanelFactory } from "./types.js";

export const PANELS = {
  stats: statsPanel,
  presets: presetsPanel,
  hudLayout: hudLayoutPanel,
  multiboxStatus: multiboxStatusPanel,
  updater: updaterPanel,
  chatLog: chatLogPanel,
  profiles: profilesPanel,
  backup: backupPanel,
  shortcuts: shortcutsPanel,
  inspector: inspectorPanel,
  packetLog: packetLogPanel,
  bugReport: bugReportPanel,
  changelog: changelogPanel,
  credits: creditsPanel,
} satisfies Record<string, PanelFactory>;

export type PanelId = keyof typeof PANELS;
export type { Panel, PanelContext } from "./types.js";
export { buildBugReportMarkdown, buildGitHubIssueUrl, type BugReportInput } from "./bugReport.js";
export { describeMultiboxStatus } from "./multibox.js";
export { describeUpdate } from "./misc.js";
