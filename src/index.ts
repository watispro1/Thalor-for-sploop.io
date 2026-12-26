import { createSploopAPI, type SploopAPI } from "sploop.io-api";
import { CombatEngine } from "./combat/index.js";
import { Hats, ItemType, STORAGE_NAMESPACE, THEMES, VERSION } from "./constants.js";
import { MultiboxManager } from "./multibox.js";
import { installSpinningSpikesHook, ThalorOverlay } from "./overlay.js";
import {
  createInitialState,
  getBiomeName,
  hasSecondaryWeapon,
  SploopProtocolAdapter,
  type ThalorState,
} from "./protocol.js";
import {
  applyPreset,
  loadSettings,
  ProfileStore,
  resetSettings,
  saveSettings,
  type PresetName,
  type ThalorSettings,
} from "./settings/index.js";
import { isInteractiveUiPath } from "./dom-utils.js";
import { ThalorUI } from "./ui/index.js";
import { checkForUpdates } from "./updater.js";

function isTyping(): boolean {
  const el = document.activeElement;
  if (!el) return false;
  if (el.id === "thalor-shadow-host") {
    const shadowActive = el.shadowRoot?.activeElement;
    if (shadowActive && (shadowActive.tagName === "INPUT" || shadowActive.tagName === "TEXTAREA")) {
      return true;
    }
    return false;
  }
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || (el as HTMLElement).isContentEditable;
}

function bootstrap(): void {
  const api: SploopAPI = createSploopAPI({
    namespace: STORAGE_NAMESPACE,
    packetFormat: "binary",
    maxPps: 0,
    commandPrefix: "!",
    autoMountUi: false,
  });

  const state: ThalorState = createInitialState();
  let settings: ThalorSettings = loadSettings(api.storage);
  const getSettings = () => settings;
  const persist = () => saveSettings(api.storage, settings);

  // Sync sploop.io-api v3 PacketDebugger with user settings
  if (settings.debug.logPackets) {
    api.debugger.start();
  }

  const profiles = new ProfileStore(api.storage);

  let ui!: ThalorUI;
  let combat!: CombatEngine;

  const notify = (type: "info" | "warning" | "error", title: string, desc: string, ms?: number) => {
    ui?.notify(type, title, desc, ms);
  };

  // 1. Sploop.io Binary Protocol Adapter
  const protocol = new SploopProtocolAdapter({
    api,
    state,
    getSettings,
    notify,
    onCombatTick: () => combat?.tick(),
  });
  protocol.install();

  // 2. Multibox (BETA) Manager
  const multibox = new MultiboxManager({ state, getSettings, protocol, notify });
  protocol.setMultiboxHooks({
    onMove: (mask) => multibox.broadcastMove(mask),
    onAim: (angle) => multibox.broadcastAim(angle),
    onAttack: (angle, active) => multibox.broadcastAttack(angle, active),
    onPlace: (itemType, angle) => multibox.broadcastPlace(itemType, angle),
    onHat: (hatId) => multibox.broadcastHat(hatId),
    onChat: (text) => multibox.broadcastChat(text),
  });

  // 3. Combat Engine, Overlay Renderer, and Shadow-DOM UI
  combat = new CombatEngine({ state, getSettings, protocol, notify });
  const overlay = new ThalorOverlay(state, getSettings, () => multibox.getBots());
  const runUpdateCheck = () => checkForUpdates(VERSION);

  ui = new ThalorUI({
    api,
    state,
    getSettings,
    replaceSettings: (next) => {
      settings = next;
    },
    persistSettings: persist,
    resetAllSettings: () => resetSettings(api.storage),
    protocol,
    multibox,
    profiles,
    onCheckUpdate: runUpdateCheck,
  });

  // 4. Register Thalor using sploop.io-api v2 fluent ModBuilder
  let slaveFollowAccum = 0;
  api
    .createMod("thalor-core", "Thalor", VERSION)
    .description("Modular Sploop.io utility, combat & modder-debug client")
    .onTick((dt) => {
      state.stats.fps = api.loop.getFps();
      slaveFollowAccum += dt;
      if (slaveFollowAccum >= 0.12) {
        slaveFollowAccum = 0;
        multibox.tickSlaveFollow();
      }
    })
    .onRender(() => {
      try {
        overlay.render();
      } catch (err) {
        console.warn("[Thalor] Overlay render error:", err);
      }
    })
    .register();

  // 5. Anti-AFK periodic subtle look nudge
  setInterval(() => {
    if (!settings.misc.antiAfk || !state.player.alive) return;
    if (Date.now() - state.flags.lastInputTime > 25000) {
      protocol.sendAngle(state.mouse.angle + (Math.random() - 0.5) * 0.25);
    }
  }, 10000);

  // 6. Chat Commands (supports both ! and lowercase // prefixes)
  const runPresetCmd = (raw?: string) => {
    const name = raw?.toLowerCase();
    if (name === "balanced" || name === "rage" || name === "legit") {
      applyPreset(settings, name as PresetName);
      persist();
      ui.syncAllUi();
      notify("info", "Preset", `Switched to ${name} via chat command.`, 2500);
    }
  };
  const runThemeCmd = (raw?: string) => {
    const name = raw?.toLowerCase();
    if (name && name in THEMES) {
      settings.visuals.theme = name;
      persist();
      ui.applyTheme();
      ui.syncAllUi();
      notify("info", "Theme", `Theme changed to ${THEMES[name]!.name}.`, 2500);
    }
  };
  const runMultiboxCmd = (raw?: string) => {
    const arg = raw?.toLowerCase();
    if (arg === "off") {
      settings.multibox.enabled = false;
    } else if (arg === "master" || arg === "slave") {
      settings.multibox.enabled = true;
      settings.multibox.role = arg;
    }
    persist();
    multibox.syncChannel();
    ui.syncAllUi();
    notify("info", "Multibox (BETA)", settings.multibox.enabled ? `Active as ${settings.multibox.role}` : "Disabled", 2500);
  };
  const runUpdateCmd = () => {
    void runUpdateCheck().then((res) => ui.showUpdateStatus(res));
  };
  const runCoordsCmd = () => {
    const b = getBiomeName(state.player.y);
    notify("info", "Location", `x: ${Math.round(state.player.x)}, y: ${Math.round(state.player.y)} (${b})`, 3000);
  };
  const runZoomCmd = (raw?: string) => {
    const val = raw?.toLowerCase();
    if (!val || val === "reset") {
      state.zoom.target = 1;
    } else {
      const n = parseFloat(val);
      if (!Number.isNaN(n)) state.zoom.target = Math.max(1, Math.min(1.8, n));
    }
    notify("info", "Camera Zoom", `Target zoom: ${Math.round(state.zoom.target * 100)}%`, 2000);
  };
  const runDebugCmd = () => {
    const next = !settings.debug.showHitboxes;
    settings.debug.showHitboxes = next;
    settings.debug.showRangeRings = next;
    settings.debug.showEntityLabels = next;
    settings.debug.showVelocityVectors = next;
    persist();
    ui.syncAllUi();
    notify("info", "Debug Overlays", next ? "Enabled all debug overlays." : "Disabled debug overlays.", 2200);
  };
  const runBugCmd = () => {
    ui.openTab("bugs");
  };
  const runProfileCmd = (raw?: string) => {
    const list = profiles.list();
    const arg = (raw ?? "").trim();
    if (!arg) {
      notify("warning", "Profile", list.length ? `Usage: //profile <name | 1-${list.length}>` : "No profiles yet. Create one in Menu > Profiles.", 3000);
      return;
    }
    const idx = Number(arg);
    const target = Number.isInteger(idx) && idx >= 1 && idx <= list.length ? list[idx - 1] : profiles.findByName(arg);
    if (!target) {
      notify("warning", "Profile", `No profile "${arg}".`, 2500);
      return;
    }
    ui.applySettings(profiles.load(target.id, settings));
    notify("info", "Profile Loaded", `Switched to "${target.name}".`, 2200);
  };
  const runStatusCmd = () => {
    const mode = settings.combat.legitMode ? "LEGIT" : "RAGE";
    notify("info", `Thalor v${VERSION} (${mode})`, `FPS: ${state.stats.fps} • Ping: ${state.stats.ping}ms • PPS: ${state.stats.pps}`, 3500);
  };
  const runBotCmd = (raw?: string, name?: string) => {
    const sub = raw?.toLowerCase() || "spawn";
    if (sub === "stop" || sub === "despawn" || sub === "clear") {
      multibox.despawnAllBots();
      notify("info", "Multibox Bot", "Despawned all in-tab bots.", 2000);
      return;
    }
    multibox.spawnBot(sub === "spawn" ? name : raw);
  };
  const runHelpCmd = () => {
    notify("info", "Thalor Commands", "//preset | //profile | //status | //theme | //multibox | //bot | //update | //coords | //zoom | //debug | //bug", 5000);
  };

  api.commands.register({ name: "preset", permission: "self", description: "Switch preset", handler: ([a]) => runPresetCmd(a) });
  api.commands.register({ name: "theme", permission: "self", description: "Switch theme", handler: ([a]) => runThemeCmd(a) });
  api.commands.register({ name: "multibox", permission: "self", description: "Control multibox", handler: ([a]) => runMultiboxCmd(a) });
  api.commands.register({ name: "bot", permission: "self", description: "Spawn/despawn in-tab multibox bot", handler: ([a, b]) => runBotCmd(a, b) });
  api.commands.register({ name: "update", permission: "self", description: "Check updates", handler: () => runUpdateCmd() });
  api.commands.register({ name: "coords", permission: "self", description: "Show coords & biome", handler: () => runCoordsCmd() });
  api.commands.register({ name: "zoom", permission: "self", description: "Set/reset zoom", handler: ([a]) => runZoomCmd(a) });
  api.commands.register({ name: "debug", permission: "self", description: "Toggle debug overlays", handler: () => runDebugCmd() });
  api.commands.register({ name: "bug", permission: "self", description: "Open Bug Report tab", handler: () => runBugCmd() });
  api.commands.register({ name: "profile", permission: "self", description: "Load a profile by name or number", handler: ([a]) => runProfileCmd(a) });
  api.commands.register({ name: "status", permission: "self", description: "Show status summary", handler: () => runStatusCmd() });
  api.commands.register({ name: "help", permission: "self", description: "List commands", handler: () => runHelpCmd() });

  const dispatchThalorCommand = (rawText: string): boolean => {
    const trimmed = rawText.trim();
    const prefix = trimmed.startsWith("//") ? "//" : trimmed.startsWith("!") ? "!" : null;
    if (!prefix) return false;
    const [cmdRaw, ...args] = trimmed.slice(prefix.length).trim().split(/\s+/);
    const cmd = (cmdRaw || "").toLowerCase();
    if (cmd === "preset") { runPresetCmd(args[0]); return true; }
    if (cmd === "theme") { runThemeCmd(args[0]); return true; }
    if (cmd === "multibox") { runMultiboxCmd(args[0]); return true; }
    if (cmd === "bot") { runBotCmd(args[0], args[1]); return true; }
    if (cmd === "update") { runUpdateCmd(); return true; }
    if (cmd === "coords") { runCoordsCmd(); return true; }
    if (cmd === "zoom") { runZoomCmd(args[0]); return true; }
    if (cmd === "debug") { runDebugCmd(); return true; }
    if (cmd === "bug") { runBugCmd(); return true; }
    if (cmd === "profile") { runProfileCmd(args[0]); return true; }
    if (cmd === "status") { runStatusCmd(); return true; }
    if (cmd === "help") { runHelpCmd(); return true; }
    return false;
  };

  // Block outgoing Thalor chat commands before they hit the server so other players never see them
  protocol.setOutgoingChatCommandHandler(dispatchThalorCommand);

  // 7. Start sploop.io-api v2 at document-start
  api.start();
  installSpinningSpikesHook(getSettings);
  multibox.syncChannel();

  // 8. Unified Keyboard, Mouse & Wheel Input Dispatch
  // Bullspam hold-tracking: Space and LMB can both hold it; it only stops when BOTH are released,
  // so tapping LMB while holding Space never cuts the spam.
  const bullspamHeld = new Set<"space" | "lmb">();
  const bullspamPress = (src: "space" | "lmb") => {
    bullspamHeld.add(src);
    combat.startBullspam();
  };
  const bullspamRelease = (src: "space" | "lmb") => {
    if (!bullspamHeld.delete(src)) return;
    if (bullspamHeld.size === 0) combat.stopBullspam();
  };

  const triggerBindDown = (code: string, isRepeat: boolean): boolean => {
    state.flags.lastInputTime = Date.now();
    const kb = settings.keybinds;
    if (code === kb.toggleMenu && !isRepeat) {
      ui.handleToggleMenuKey();
      return true;
    }
    if (state.menuOpen || isTyping()) return false;

    if (code === "Space" && settings.combat.bullspam && !settings.combat.legitMode) {
      const trig = settings.combat.bullspamTrigger || "space";
      if (trig === "space" || trig === "both") {
        bullspamPress("space");
        return true;
      }
    }

    if (code === kb.primary) {
      state.mainWeapon = ItemType.PRIMARY;
      protocol.selectSlot(ItemType.PRIMARY, true);
      // Do NOT stop propagation: let Sploop.io's native hotkey handler stay in sync with the server
      return false;
    }
    if (code === kb.secondary && hasSecondaryWeapon(state)) {
      state.mainWeapon = ItemType.SECONDARY;
      protocol.selectSlot(ItemType.SECONDARY, true);
      // Do NOT stop propagation: let Sploop.io's native hotkey handler stay in sync with the server
      return false;
    }

    let handled = false;
    if (code === kb.spike) { combat.startMacro("spike", () => protocol.place(ItemType.SPIKE), () => combat.getPlacementInterval()); handled = true; }
    if (code === kb.trap) { combat.startMacro("trap", () => protocol.place(ItemType.TRAP), () => combat.getPlacementInterval()); handled = true; }
    if (code === kb.windmill) { combat.startMacro("windmill", () => protocol.place(ItemType.WINDMILL), () => combat.getPlacementInterval()); handled = true; }
    if (code === kb.wall) { combat.startMacro("wall", () => protocol.place(ItemType.WALL), () => combat.getPlacementInterval()); handled = true; }
    if (code === kb.platform) { combat.startMacro("platform", () => protocol.place(ItemType.PLATFORM), () => 80); handled = true; }
    if (code === kb.turret) { combat.startMacro("turret", () => protocol.place(ItemType.TURRET), () => 120); handled = true; }
    if (code === kb.spawn) { combat.startMacro("spawn", () => protocol.place(ItemType.SPAWN), () => 150); handled = true; }
    if (code === kb.heal) { combat.startMacro("heal", () => protocol.place(ItemType.FOOD), () => 75); handled = true; }
    if (handled) return true;

    if (isRepeat) return false;

    if (code === kb.fastBreak && !state.flags.fastBreaking) {
      state.flags.fastBreaking = true;
      protocol.equipHat(Hats.DEMOLIST, true, false);
      // Only switch to secondary if it's actually the Hammer (15); otherwise break with primary
      const breakSlot = state.itemBar.secondary === 15 ? ItemType.SECONDARY : ItemType.PRIMARY;
      protocol.selectSlot(breakSlot, true);
      protocol.attack(state.mouse.angle);
      return true;
    }

    if (code === kb.spikeInsta) {
      combat.executeSpikeInsta();
      return true;
    }
    if (code === kb.spikeCircle) {
      combat.executeSpikeCircle();
      return true;
    }

    if (code === kb.autoAttack) {
      state.flags.autoAttackOn = !state.flags.autoAttackOn;
      protocol.autoAttack(state.flags.autoAttackOn);
      return true;
    }

    const hatMap: Array<[string | undefined, number]> = [
      [kb.hatUnequip, Hats.UNEQUIP],
      [kb.hatBush, Hats.BUSH],
      [kb.hatBerserker, Hats.BERSERKER],
      [kb.hatJungle, Hats.JUNGLE],
      [kb.hatCrystal, Hats.CRYSTAL],
      [kb.hatSpike, Hats.SPIKE_GEAR],
      [kb.hatImmunity, Hats.IMMUNITY],
      [kb.hatBoost, Hats.BOOST],
      [kb.hatApple, Hats.APPLE],
      [kb.hatScuba, Hats.SCUBA],
      [kb.hatHood, Hats.HOOD],
      [kb.hatDemolist, Hats.DEMOLIST],
      [kb.hatPumpkin, Hats.PUMPKIN],
    ];
    for (const [bind, hatId] of hatMap) {
      if (bind && code === bind) {
        combat.notifyManualHatEquip(1600);
        protocol.equipHat(hatId, true);
        return true;
      }
    }
    return false;
  };

  const triggerBindUp = (code: string) => {
    if (code === "Space") {
      bullspamRelease("space");
    }
    const kb = settings.keybinds;
    let placedMacro = false;
    if (code === kb.spike) { combat.stopMacro("spike"); placedMacro = true; }
    if (code === kb.trap) { combat.stopMacro("trap"); placedMacro = true; }
    if (code === kb.windmill) { combat.stopMacro("windmill"); placedMacro = true; }
    if (code === kb.wall) { combat.stopMacro("wall"); placedMacro = true; }
    if (code === kb.platform) { combat.stopMacro("platform"); placedMacro = true; }
    if (code === kb.turret) { combat.stopMacro("turret"); placedMacro = true; }
    if (code === kb.spawn) { combat.stopMacro("spawn"); placedMacro = true; }
    if (code === kb.heal) { combat.stopMacro("heal"); placedMacro = true; }

    if (placedMacro && !state.flags.fastBreaking && !combat.isTrapped()) {
      protocol.restoreWeapon(true);
      protocol.sendAngle(state.mouse.angle);
    }

    if (code === kb.fastBreak && state.flags.fastBreaking) {
      state.flags.fastBreaking = false;
      protocol.stopAttack();
      protocol.restoreWeapon(true);
      protocol.equipHat(state.player.savedHat || state.player.previousHat || Hats.CRYSTAL, true);
    }
  };

  const attachInputs = () => {
    window.addEventListener("mousemove", (e) => {
      state.mouse.x = e.clientX;
      state.mouse.y = e.clientY;
      state.mouse.angle = Math.atan2(e.clientY - window.innerHeight / 2, e.clientX - window.innerWidth / 2);
      state.flags.lastInputTime = Date.now();
    });

    const isScrollableUiTarget = (e: WheelEvent): boolean => {
      const path = typeof e.composedPath === "function" ? e.composedPath() : [];
      if (isInteractiveUiPath(path)) return true;
      for (const node of path) {
        if (!(node instanceof HTMLElement)) continue;
        if (node.id === "game-canvas") return false;
        if (node.scrollHeight > node.clientHeight + 2) {
          const ov = window.getComputedStyle(node).overflowY;
          if (ov === "auto" || ov === "scroll" || ov === "overlay") return true;
        }
      }
      return false;
    };

    window.addEventListener(
      "wheel",
      (e) => {
        if (!settings.visuals.smoothZoom || state.menuOpen || isTyping() || isScrollableUiTarget(e)) return;
        const dir = settings.visuals.reverseZoom ? -1 : 1;
        const delta = (e.deltaY > 0 ? -0.07 : 0.07) * dir;
        state.zoom.target = Math.max(1, Math.min(1.8, state.zoom.target + delta));
      },
      { passive: true },
    );

    const cleanupInputs = () => {
      bullspamHeld.clear();
      combat.stopAllMacros();
      if (state.flags.fastBreaking) {
        state.flags.fastBreaking = false;
        protocol.stopAttack();
        protocol.restoreWeapon(true);
        protocol.equipHat(state.player.savedHat || state.player.previousHat || Hats.CRYSTAL, true);
      }
      state.keysDown = { w: false, a: false, s: false, d: false, lmb: false, rmb: false };
    };
    window.addEventListener("blur", cleanupInputs);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) cleanupInputs();
    });

    // Capture phase so Sploop.io's native listeners never fight or drop Thalor's bound keys
    window.addEventListener("keydown", (e) => {
      if (e.code === "KeyW") state.keysDown.w = true;
      if (e.code === "KeyA") state.keysDown.a = true;
      if (e.code === "KeyS") state.keysDown.s = true;
      if (e.code === "KeyD") state.keysDown.d = true;

      if (ui.isCapturingKey) {
        e.preventDefault();
        e.stopPropagation();
        ui.handleCaptureKey(e.code);
        return;
      }
      if (triggerBindDown(e.code, e.repeat)) {
        e.stopImmediatePropagation();
      }
    }, true);

    window.addEventListener("keyup", (e) => {
      if (e.code === "KeyW") state.keysDown.w = false;
      if (e.code === "KeyA") state.keysDown.a = false;
      if (e.code === "KeyS") state.keysDown.s = false;
      if (e.code === "KeyD") state.keysDown.d = false;
      triggerBindUp(e.code);
    }, true);

    window.addEventListener("mousedown", (e) => {
      if (e.button === 0) state.keysDown.lmb = true;
      if (e.button === 2) state.keysDown.rmb = true;
      if (ui.isCapturingKey) {
        if (ui.handleCaptureMouse(e.button, e.composedPath ? e.composedPath() : [])) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      if (e.button === 0 && !state.menuOpen && !isTyping() && settings.combat.bullspam && !settings.combat.legitMode) {
        // Only start from clicks on the game canvas — never from hat shop / clan / settings / Thalor UI clicks
        const overUi = isInteractiveUiPath(e.composedPath ? e.composedPath() : []);
        const trig = settings.combat.bullspamTrigger || "space";
        if (!overUi && (trig === "lmb" || trig === "both")) {
          bullspamPress("lmb");
        }
      }
      if (e.button !== 0) {
        triggerBindDown(`Mouse${e.button}`, false);
      }
    });

    window.addEventListener("mouseup", (e) => {
      if (e.button === 0) {
        state.keysDown.lmb = false;
        bullspamRelease("lmb");
      }
      if (e.button === 2) state.keysDown.rmb = false;
      if (e.button !== 0) {
        triggerBindUp(`Mouse${e.button}`);
      }
    });
  };

  // 9. Expose DevTools handle
  (window as unknown as Record<string, unknown>).Thalor = {
    version: VERSION,
    api,
    state,
    getSettings,
    protocol,
    combat,
    multibox,
    overlay,
    ui,
    checkForUpdates: runUpdateCheck,
  };

  const mountDom = () => {
    ui.init();
    overlay.mount();
    attachInputs();
    if (settings.misc.autoCheckUpdates) {
      setTimeout(() => {
        void runUpdateCheck().then((res) => ui.showUpdateStatus(res));
      }, 2500);
    }
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mountDom);
  } else {
    mountDom();
  }
}

bootstrap();
