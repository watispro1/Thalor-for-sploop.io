// ==UserScript==
// @name         Thalor [Sploop.io]
// @namespace    https://github.com/watispro1/Thalor-for-sploop.io
// @version      3.4.2
// @description  Thalor client for Sploop.io (combat, HUD, multibox, and debug tools)
// @author       watispro1
// @match        *://sploop.io/*
// @icon         https://sploop.io/img/ui/favicon.png
// @run-at       document-start
// @grant        none
// @license      MIT
// @downloadURL  https://raw.githubusercontent.com/watispro1/Thalor-for-sploop.io/main/thalor.user.js
// @updateURL    https://raw.githubusercontent.com/watispro1/Thalor-for-sploop.io/main/thalor.user.js
// ==/UserScript==

"use strict";
(() => {
  // node_modules/sploop.io-api/dist/chunk-RH3EGHFD.mjs
  var EventBus = class {
    constructor() {
      this.listeners = /* @__PURE__ */ new Map();
    }
    on(event, listener) {
      let set = this.listeners.get(event);
      if (!set) {
        set = /* @__PURE__ */ new Set();
        this.listeners.set(event, set);
      }
      const wrapped = listener;
      set.add(wrapped);
      return () => this.off(event, listener);
    }
    once(event, listener) {
      const off = this.on(event, (payload) => {
        off();
        listener(payload);
      });
      return off;
    }
    off(event, listener) {
      const set = this.listeners.get(event);
      if (!set) return;
      set.delete(listener);
      if (set.size === 0) {
        this.listeners.delete(event);
      }
    }
    emit(event, payload) {
      const set = this.listeners.get(event);
      if (!set) return;
      for (const listener of [...set]) {
        listener(payload);
      }
    }
    listenerCount(event) {
      return this.listeners.get(event)?.size ?? 0;
    }
    clear(event) {
      if (event !== void 0) {
        this.listeners.delete(event);
      } else {
        this.listeners.clear();
      }
    }
  };
  var MemoryStorageBackend = class {
    constructor() {
      this.map = /* @__PURE__ */ new Map();
    }
    get length() {
      return this.map.size;
    }
    getItem(key) {
      return this.map.has(key) ? this.map.get(key) : null;
    }
    setItem(key, value) {
      this.map.set(key, value);
    }
    removeItem(key) {
      this.map.delete(key);
    }
    key(index) {
      return Array.from(this.map.keys())[index] ?? null;
    }
  };
  function resolveDefaultBackend() {
    try {
      if (typeof globalThis !== "undefined" && "localStorage" in globalThis && globalThis.localStorage) {
        const probe = "__sploop_api_probe__";
        globalThis.localStorage.setItem(probe, "1");
        globalThis.localStorage.removeItem(probe);
        return globalThis.localStorage;
      }
    } catch {
    }
    return new MemoryStorageBackend();
  }
  var StorageManager = class {
    constructor(namespace = "sploop-api", backend) {
      this.listeners = /* @__PURE__ */ new Map();
      this.prefix = `${namespace}:`;
      this.backend = backend ?? resolveDefaultBackend();
    }
    fullKey(key) {
      return `${this.prefix}${key}`;
    }
    get(key, fallback) {
      const raw = this.backend.getItem(this.fullKey(key));
      if (raw === null) return fallback;
      try {
        return JSON.parse(raw);
      } catch {
        return fallback;
      }
    }
    set(key, value) {
      this.backend.setItem(this.fullKey(key), JSON.stringify(value));
      const set = this.listeners.get(key);
      if (set) {
        for (const cb of [...set]) {
          cb(value, key);
        }
      }
    }
    remove(key) {
      this.backend.removeItem(this.fullKey(key));
    }
    keys() {
      const result = [];
      for (let i = 0; i < this.backend.length; i++) {
        const k = this.backend.key(i);
        if (k && k.startsWith(this.prefix)) {
          result.push(k.slice(this.prefix.length));
        }
      }
      return result;
    }
    reset() {
      for (const k of this.keys()) {
        this.backend.removeItem(this.fullKey(k));
      }
    }
    onChange(key, listener) {
      let set = this.listeners.get(key);
      if (!set) {
        set = /* @__PURE__ */ new Set();
        this.listeners.set(key, set);
      }
      const wrapped = listener;
      set.add(wrapped);
      return () => {
        set?.delete(wrapped);
        if (set && set.size === 0) {
          this.listeners.delete(key);
        }
      };
    }
    exportJSON() {
      const data = {};
      for (const k of this.keys()) {
        const raw = this.backend.getItem(this.fullKey(k));
        if (raw !== null) {
          try {
            data[k] = JSON.parse(raw);
          } catch {
            data[k] = raw;
          }
        }
      }
      return JSON.stringify(data, null, 2);
    }
    importJSON(json) {
      const parsed = JSON.parse(json);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("Invalid storage JSON snapshot");
      }
      for (const [k, v] of Object.entries(parsed)) {
        this.set(k, v);
      }
    }
  };
  var LoopManager = class {
    constructor() {
      this.running = false;
      this.paused = false;
      this.rafId = null;
      this.timerId = null;
      this.lastTime = 0;
      this.fps = 0;
      this.frameTimestamps = [];
      this.tickCallbacks = /* @__PURE__ */ new Set();
      this.renderCallbacks = /* @__PURE__ */ new Set();
    }
    now() {
      return typeof performance !== "undefined" ? performance.now() : Date.now();
    }
    start() {
      if (this.running) return;
      this.running = true;
      this.paused = false;
      this.lastTime = this.now();
      this.scheduleNext();
    }
    stop() {
      this.running = false;
      this.paused = false;
      if (this.rafId !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
      if (this.timerId !== null) {
        clearTimeout(this.timerId);
        this.timerId = null;
      }
    }
    pause() {
      this.paused = true;
    }
    resume() {
      if (!this.running) return;
      this.paused = false;
      this.lastTime = this.now();
    }
    isRunning() {
      return this.running;
    }
    isPaused() {
      return this.paused;
    }
    getFps() {
      return this.fps;
    }
    onTick(cb) {
      this.tickCallbacks.add(cb);
      return () => this.tickCallbacks.delete(cb);
    }
    onRender(cb) {
      this.renderCallbacks.add(cb);
      return () => this.renderCallbacks.delete(cb);
    }
    scheduleNext() {
      if (!this.running) return;
      if (typeof requestAnimationFrame === "function") {
        this.rafId = requestAnimationFrame(() => this.step());
      } else {
        this.timerId = setTimeout(() => this.step(), 16);
      }
    }
    step() {
      if (!this.running) return;
      const current = this.now();
      const dt = Math.max(0, current - this.lastTime);
      this.lastTime = current;
      this.frameTimestamps.push(current);
      const cutoff = current - 1e3;
      while (this.frameTimestamps.length > 0 && this.frameTimestamps[0] < cutoff) {
        this.frameTimestamps.shift();
      }
      this.fps = this.frameTimestamps.length;
      if (!this.paused) {
        for (const cb of [...this.tickCallbacks]) {
          cb(dt, current);
        }
        for (const cb of [...this.renderCallbacks]) {
          cb(dt, current);
        }
      }
      this.scheduleNext();
    }
  };
  var ModManager = class {
    constructor(options) {
      this.mods = /* @__PURE__ */ new Map();
      this.events = options.events;
      this.storage = options.storage;
    }
    register(definition) {
      if (this.mods.has(definition.id)) {
        throw new Error(`Mod "${definition.id}" is already registered`);
      }
      const defaults = definition.defaultSettings ?? {};
      const prefix = `mod:${definition.id}:`;
      const settings = {
        get: (key) => this.storage.get(`${prefix}${String(key)}`, defaults[key]),
        set: (key, value) => {
          this.storage.set(`${prefix}${String(key)}`, value);
        },
        getAll: () => {
          const result = { ...defaults };
          for (const key of Object.keys(defaults)) {
            result[key] = this.storage.get(`${prefix}${String(key)}`, defaults[key]);
          }
          return result;
        },
        reset: () => {
          for (const key of Object.keys(defaults)) {
            this.storage.remove(`${prefix}${key}`);
          }
        }
      };
      const context = {
        id: definition.id,
        events: this.events,
        settings
      };
      const entry = {
        definition,
        context,
        enabled: false
      };
      this.mods.set(definition.id, entry);
      this.safeCall(entry, "onInit", () => entry.definition.onInit?.(entry.context));
      this.events.emit("mod:registered", { id: definition.id });
      if (definition.enabledByDefault !== false) {
        this.enable(definition.id);
      }
    }
    unregister(id) {
      const entry = this.mods.get(id);
      if (!entry) return;
      if (entry.enabled) {
        this.disable(id);
      }
      this.safeCall(entry, "onDestroy", () => entry.definition.onDestroy?.(entry.context));
      this.mods.delete(id);
      this.events.emit("mod:unregistered", { id });
    }
    enable(id) {
      const entry = this.mods.get(id);
      if (!entry || entry.enabled) return;
      entry.enabled = true;
      this.safeCall(entry, "onEnable", () => entry.definition.onEnable?.(entry.context));
      this.events.emit("mod:enabled", { id });
    }
    disable(id) {
      const entry = this.mods.get(id);
      if (!entry || !entry.enabled) return;
      entry.enabled = false;
      this.safeCall(entry, "onDisable", () => entry.definition.onDisable?.(entry.context));
      this.events.emit("mod:disabled", { id });
    }
    isEnabled(id) {
      return this.mods.get(id)?.enabled ?? false;
    }
    getMod(id) {
      return this.mods.get(id)?.definition;
    }
    listMods() {
      return Array.from(this.mods.values()).map(({ definition, enabled }) => ({
        id: definition.id,
        name: definition.name,
        version: definition.version,
        description: definition.description,
        enabled
      }));
    }
    tick(dt) {
      for (const entry of this.mods.values()) {
        if (!entry.enabled || !entry.definition.onTick) continue;
        this.safeCall(entry, "onTick", () => entry.definition.onTick?.(dt, entry.context));
      }
    }
    render(dt) {
      for (const entry of this.mods.values()) {
        if (!entry.enabled || !entry.definition.onRender) continue;
        this.safeCall(entry, "onRender", () => entry.definition.onRender?.(dt, entry.context));
      }
    }
    destroyAll() {
      for (const id of [...this.mods.keys()]) {
        this.unregister(id);
      }
    }
    safeCall(entry, hook, fn) {
      try {
        fn();
      } catch (error) {
        this.events.emit("mod:error", { id: entry.definition.id, hook, error });
      }
    }
  };
  var StatsTracker = class {
    constructor(options) {
      this.kills = 0;
      this.deaths = 0;
      this.currentStreak = 0;
      this.bestStreak = 0;
      this.damageDealt = 0;
      this.damageTaken = 0;
      this.peakGold = 0;
      this.sessionStartedAt = Date.now();
      this.unsubs = [];
      this.events = options.events;
      this.storage = options.storage;
      this.attach();
    }
    attach() {
      if (this.unsubs.length > 0) return;
      this.unsubs.push(
        this.events.on("player:death", () => {
          this.recordDeath();
        }),
        this.events.on("player:damage", (payload) => {
          const delta = payload?.delta;
          if (typeof delta === "number" && delta > 0) {
            this.damageTaken += delta;
          }
        }),
        this.events.on("player:resources", (payload) => {
          const gold = payload?.gold;
          if (typeof gold === "number" && gold > this.peakGold) {
            this.peakGold = gold;
            const prevBest = this.storage.get("stats:allTimePeakGold", 0);
            if (gold > prevBest) {
              this.storage.set("stats:allTimePeakGold", gold);
            }
          }
        }),
        this.events.on("stats:kill", () => {
          this.recordKill();
        })
      );
    }
    destroy() {
      for (const off of this.unsubs) off();
      this.unsubs = [];
    }
    recordKill() {
      this.kills++;
      this.currentStreak++;
      if (this.currentStreak > this.bestStreak) {
        this.bestStreak = this.currentStreak;
      }
      const allTimeKills = this.storage.get("stats:allTimeKills", 0) + 1;
      this.storage.set("stats:allTimeKills", allTimeKills);
      const allTimeBest = this.storage.get("stats:allTimeBestStreak", 0);
      if (this.currentStreak > allTimeBest) {
        this.storage.set("stats:allTimeBestStreak", this.currentStreak);
      }
      this.events.emit("stats:update", this.getSnapshot());
    }
    recordDeath() {
      this.deaths++;
      this.currentStreak = 0;
      this.events.emit("stats:update", this.getSnapshot());
    }
    recordDamageDealt(amount) {
      if (amount > 0) {
        this.damageDealt += amount;
      }
    }
    getSnapshot() {
      const kdRatio = this.deaths === 0 ? this.kills : Number((this.kills / this.deaths).toFixed(2));
      return {
        kills: this.kills,
        deaths: this.deaths,
        kdRatio,
        currentStreak: this.currentStreak,
        bestStreak: this.bestStreak,
        damageDealt: this.damageDealt,
        damageTaken: this.damageTaken,
        peakGold: this.peakGold,
        sessionStartedAt: this.sessionStartedAt,
        sessionDurationMs: Date.now() - this.sessionStartedAt,
        allTimeKills: this.storage.get("stats:allTimeKills", 0),
        allTimeBestStreak: this.storage.get("stats:allTimeBestStreak", 0),
        allTimePeakGold: this.storage.get("stats:allTimePeakGold", 0)
      };
    }
    resetSession() {
      this.kills = 0;
      this.deaths = 0;
      this.currentStreak = 0;
      this.bestStreak = 0;
      this.damageDealt = 0;
      this.damageTaken = 0;
      this.peakGold = 0;
      this.sessionStartedAt = Date.now();
    }
    resetAllTime() {
      this.storage.remove("stats:allTimeKills");
      this.storage.remove("stats:allTimeBestStreak");
      this.storage.remove("stats:allTimePeakGold");
    }
  };
  var ModBuilder = class {
    constructor(host, id, name, version = "1.0.0") {
      this.enabledByDefault = true;
      this.defaultSettings = {};
      this.menuControls = [];
      this.keybinds = [];
      this.macros = [];
      this.hudWidgets = [];
      this.commands = [];
      this.host = host;
      this.id = id;
      this.name = name;
      this.version = version;
    }
    description(text2) {
      this.desc = text2;
      return this;
    }
    startDisabled() {
      this.enabledByDefault = false;
      return this;
    }
    withSetting(key, defaultValue, menuControl) {
      this.defaultSettings[key] = defaultValue;
      if (menuControl) {
        this.menuControls.push(menuControl);
      }
      return this;
    }
    withKeybind(id, combo, onTrigger, options = {}) {
      this.keybinds.push({ id: `${this.id}:${id}`, combo, onTrigger, ...options });
      return this;
    }
    withMacro(name, buildFn, options) {
      this.macros.push({ name, fn: buildFn, options });
      return this;
    }
    withHud(...widgets) {
      this.hudWidgets.push(...widgets);
      return this;
    }
    withCommand(def) {
      this.commands.push(def);
      return this;
    }
    onInit(cb) {
      this.initCb = cb;
      return this;
    }
    onEnable(cb) {
      this.enableCb = cb;
      return this;
    }
    onDisable(cb) {
      this.disableCb = cb;
      return this;
    }
    onTick(cb) {
      this.tickCb = cb;
      return this;
    }
    onRender(cb) {
      this.renderCb = cb;
      return this;
    }
    onDestroy(cb) {
      this.destroyCb = cb;
      return this;
    }
    register() {
      if (this.menuControls.length > 0) {
        this.host.menu.addSection({
          id: this.id,
          title: this.name,
          controls: [...this.menuControls]
        });
      }
      const definition = {
        id: this.id,
        name: this.name,
        version: this.version,
        description: this.desc,
        enabledByDefault: this.enabledByDefault,
        defaultSettings: { ...this.defaultSettings },
        onInit: (ctx) => {
          for (const m of this.macros) {
            this.host.macros.define(m.name, m.fn, m.options);
          }
          this.initCb?.(ctx);
        },
        onEnable: (ctx) => {
          for (const kb2 of this.keybinds) {
            this.host.keybinds.register(kb2);
          }
          for (const w of this.hudWidgets) {
            this.host.hud.enableWidget(w);
          }
          for (const cmd of this.commands) {
            this.host.commands.register(cmd);
          }
          this.enableCb?.(ctx);
        },
        onDisable: (ctx) => {
          for (const kb2 of this.keybinds) {
            this.host.keybinds.unregister(kb2.id);
          }
          for (const w of this.hudWidgets) {
            this.host.hud.disableWidget(w);
          }
          for (const cmd of this.commands) {
            this.host.commands.unregister(cmd.name);
          }
          this.disableCb?.(ctx);
        },
        onTick: this.tickCb,
        onRender: this.renderCb,
        onDestroy: (ctx) => {
          for (const m of this.macros) {
            this.host.macros.undefine(m.name);
          }
          this.destroyCb?.(ctx);
        }
      };
      this.host.mods.register(definition);
      return {
        id: this.id,
        unregister: () => this.host.mods.unregister(this.id)
      };
    }
  };

  // node_modules/sploop.io-api/dist/chunk-IMFDTHDS.mjs
  var DEFAULT_OUTGOING_OPCODES = {
    SELECT_ITEM: 0,
    MOVE_ANGLE: 1,
    SELECT_BY_ID: 2,
    EQUIP_HAT: 5,
    BUY_HAT: 5,
    MOVE: 6,
    CHAT: 7,
    SPAWN: 10,
    ANGLE: 13,
    UPGRADE: 14,
    PING: 15,
    ACCEPT_DECLINE: 17,
    STOP_ATTACK: 18,
    ATTACK: 19,
    PLACE: 19,
    SCYTHE: 20,
    CLAN_JOIN: 21,
    CLAN_CREATE: 22,
    AUTO_ATTACK: 23,
    CLAN_LEAVE: 24,
    KICK: 25
  };
  var DEFAULT_INCOMING_OPCODES = {
    LEADERBOARD: 3,
    UPDATE_HEALTH: 6,
    PLAYER_STATS: 8,
    CONNECT: 12,
    UPGRADE_OFFER: 14,
    PONG: 15,
    CLAN_UPDATE: 16,
    CLAN_REQUEST: 17,
    DEATH: 19,
    UPDATE_ENTITIES: 20,
    KILL_UPDATE: 22,
    CLAN_JOIN_CREATE: 24,
    CLAN_DELETE: 27,
    KILLED: 28,
    ATTACK_ANIMATION: 29,
    CHAT_BROADCAST: 30,
    PLAYER_SPAWNED: 32,
    UPDATE_RESOURCES: 33,
    SPAWN_ACK: 35,
    REMOVE_ENTITY: 104
  };
  var OUTGOING_KEYS = new Set(Object.keys(DEFAULT_OUTGOING_OPCODES));
  var PacketRegistry = class {
    constructor(initialOverrides) {
      this.outMap = /* @__PURE__ */ new Map();
      this.inMap = /* @__PURE__ */ new Map();
      this.reset();
      if (initialOverrides) {
        this.override(initialOverrides);
      }
    }
    reset() {
      this.outMap.clear();
      this.inMap.clear();
      for (const [k, v] of Object.entries(DEFAULT_OUTGOING_OPCODES)) {
        this.outMap.set(k, v);
      }
      for (const [k, v] of Object.entries(DEFAULT_INCOMING_OPCODES)) {
        this.inMap.set(k, v);
      }
    }
    override(overrides) {
      for (const [k, v] of Object.entries(overrides)) {
        if (typeof v !== "number") continue;
        if (OUTGOING_KEYS.has(k)) {
          this.outMap.set(k, v);
        } else {
          this.inMap.set(k, v);
        }
      }
    }
    getOpcode(type) {
      if (OUTGOING_KEYS.has(type)) {
        const op2 = this.outMap.get(type);
        if (op2 === void 0) throw new Error(`Unknown outgoing packet type: ${type}`);
        return op2;
      }
      const op = this.inMap.get(type);
      if (op === void 0) throw new Error(`Unknown incoming packet type: ${type}`);
      return op;
    }
    getType(opcode, direction) {
      if (!direction || direction === "out") {
        for (const [type, op] of this.outMap.entries()) {
          if (op === opcode) return type;
        }
      }
      if (!direction || direction === "in") {
        for (const [type, op] of this.inMap.entries()) {
          if (op === opcode) return type;
        }
      }
      return void 0;
    }
    entries() {
      const out = {};
      for (const [k, v] of this.outMap.entries()) out[k] = v;
      for (const [k, v] of this.inMap.entries()) out[k] = v;
      return out;
    }
  };

  // node_modules/sploop.io-api/dist/chunk-NQO32IPO.mjs
  var ItemSlot = {
    PRIMARY: 0,
    SECONDARY: 1,
    FOOD: 2,
    WALL: 3,
    SPIKE: 4,
    WINDMILL: 5,
    FARM: 6,
    TRAP: 7,
    PLATFORM: 8,
    SPAWN: 9,
    TURRET: 10
  };
  var Hats = {
    UNEQUIP: 0,
    BUSH: 1,
    BERSERKER: 2,
    JUNGLE: 3,
    CRYSTAL: 4,
    SPIKE_GEAR: 5,
    IMMUNITY: 6,
    BOOST: 7,
    APPLE: 8,
    SCUBA: 9,
    HOOD: 10,
    DEMOLIST: 11,
    PUMPKIN: 12
  };
  var HAT_COOLDOWN_MS = 1500;
  var RawEntityType = {
    PLAYER: 0,
    SPIKE: 2,
    TRAP: 6,
    HARD_SPIKE: 7,
    WOOD_SPIKE: 17,
    FIREBALL: 29
  };
  var PRIMARY_WEAPON_IDS = /* @__PURE__ */ new Set([0, 1, 2, 3, 13, 17, 28, 30, 31, 57]);
  var SECONDARY_WEAPON_IDS = /* @__PURE__ */ new Set([4, 11, 15, 26, 27, 50]);
  var UPGRADE_PATHS = {
    none: [],
    katana_musket: [1, 17, 26, 27, 4, 9, 19, 8, 16],
    katana_hammer: [1, 17, 15, 9, 19, 8, 16],
    naginata_musket: [2, 28, 26, 27, 4, 9, 19, 8, 16],
    stick_shield: [3, 13, 11, 6, 19, 8, 16]
  };
  function getBiomeAt(y) {
    if (y < 2e3) return "snow";
    if (y > 8e3 && y < 9e3) return "river";
    if (y >= 9e3) return "desert";
    return "plains";
  }
  var DEFAULT_ITEMS = [
    // Primary Weapons (exact Sploop.io wire IDs)
    { id: 0, name: "Tool Hammer", category: "weapon", damage: 25, range: 65, speed: 300, slot: ItemSlot.PRIMARY },
    { id: 1, name: "Stone Sword", aliases: ["Sword"], category: "weapon", damage: 35, range: 95, speed: 300, slot: ItemSlot.PRIMARY },
    { id: 2, name: "Stone Spear", aliases: ["Spear"], category: "weapon", damage: 44, range: 135, speed: 420, slot: ItemSlot.PRIMARY },
    { id: 3, name: "Stone Axe", aliases: ["Axe"], category: "weapon", damage: 30, range: 80, speed: 320, slot: ItemSlot.PRIMARY },
    { id: 13, name: "Stick", category: "weapon", damage: 10, range: 70, speed: 300, slot: ItemSlot.PRIMARY },
    { id: 17, name: "Katana", category: "weapon", damage: 40, range: 115, speed: 280, slot: ItemSlot.PRIMARY },
    { id: 28, name: "Naginata", category: "weapon", damage: 46, range: 140, speed: 390, slot: ItemSlot.PRIMARY },
    { id: 30, name: "Great Axe", category: "weapon", damage: 35, range: 85, speed: 340, slot: ItemSlot.PRIMARY },
    { id: 31, name: "Bat", category: "weapon", damage: 32, range: 90, speed: 310, slot: ItemSlot.PRIMARY },
    { id: 57, name: "Scythe", category: "weapon", damage: 48, range: 120, speed: 360, slot: ItemSlot.PRIMARY },
    // Secondary Weapons & Utilities (exact Sploop.io wire IDs)
    { id: 4, name: "Musket", category: "weapon", damage: 50, range: 600, speed: 1200, slot: ItemSlot.SECONDARY, cost: { stone: 10 } },
    { id: 11, name: "Shield", category: "utility", damage: 0, range: 60, speed: 200, slot: ItemSlot.SECONDARY },
    { id: 15, name: "Hammer", aliases: ["Great Hammer"], category: "weapon", damage: 25, range: 75, speed: 320, slot: ItemSlot.SECONDARY },
    { id: 26, name: "Bow", category: "weapon", damage: 25, range: 450, speed: 500, slot: ItemSlot.SECONDARY, cost: { wood: 4 } },
    { id: 27, name: "Crossbow", category: "weapon", damage: 35, range: 520, speed: 650, slot: ItemSlot.SECONDARY, cost: { wood: 5 } },
    { id: 50, name: "Pearl", category: "utility", damage: 0, range: 500, speed: 800, slot: ItemSlot.SECONDARY },
    // Food & Placeables (carry exact hotbar `slot` for SELECT_ITEM)
    { id: 10, name: "Apple", category: "food", heal: 20, slot: ItemSlot.FOOD, cost: { food: 10 } },
    { id: 12, name: "Cookie", category: "food", heal: 40, slot: ItemSlot.FOOD, cost: { food: 15 } },
    { id: 5, name: "Wood Wall", aliases: ["Wall"], category: "building", slot: ItemSlot.WALL, cost: { wood: 10 } },
    { id: 7, name: "Castle Wall", category: "building", slot: ItemSlot.WALL, cost: { stone: 25 } },
    { id: 18, name: "Spike", category: "building", damage: 20, slot: ItemSlot.SPIKE, cost: { wood: 20, stone: 5 } },
    { id: 20, name: "Hard Spike", category: "building", damage: 35, slot: ItemSlot.SPIKE, cost: { wood: 30, stone: 10 } },
    { id: 14, name: "Windmill", category: "building", slot: ItemSlot.WINDMILL, cost: { wood: 50, stone: 10 } },
    { id: 19, name: "Power Mill", aliases: ["Powermill"], category: "building", slot: ItemSlot.WINDMILL, cost: { wood: 100, stone: 20 } },
    { id: 9, name: "Trap", category: "building", slot: ItemSlot.TRAP, cost: { wood: 30, stone: 30 } },
    { id: 6, name: "Boost Pad", aliases: ["Boost"], category: "building", slot: ItemSlot.TRAP, cost: { wood: 5, stone: 20 } },
    { id: 8, name: "Platform", category: "building", slot: ItemSlot.PLATFORM, cost: { wood: 20 } },
    { id: 16, name: "Cosy Bed", aliases: ["Bed", "Spawn Pad"], category: "building", slot: ItemSlot.SPAWN, cost: { wood: 50, stone: 50 } },
    { id: 22, name: "Turret", category: "building", damage: 25, slot: ItemSlot.TURRET, cost: { wood: 200, stone: 150 } },
    { id: 48, name: "Roof", category: "building", slot: ItemSlot.PLATFORM, cost: { wood: 30, stone: 15 } }
  ];
  var DEFAULT_HATS = [
    { id: Hats.UNEQUIP, name: "None", aliases: ["Unequip"], cost: 0, effects: [] },
    { id: Hats.BUSH, name: "Bush Hat", aliases: ["Bush"], cost: 1e3, effects: ["camouflage"] },
    { id: Hats.BERSERKER, name: "Berserker", aliases: ["Bull", "Bull Helmet"], cost: 5e3, effects: ["damage_boost", "self_damage"] },
    { id: Hats.JUNGLE, name: "Jungle Gear", aliases: ["Jungle"], cost: 3e3, effects: ["water_speed", "regen"] },
    { id: Hats.CRYSTAL, name: "Crystal Gear", aliases: ["Crystal"], cost: 8e3, effects: ["armor", "damage_reduction"] },
    { id: Hats.SPIKE_GEAR, name: "Spike Gear", aliases: ["Spike"], cost: 4e3, effects: ["reflect_damage"] },
    { id: Hats.IMMUNITY, name: "Immunity Gear", aliases: ["Immunity"], cost: 6e3, effects: ["poison_immune", "trap_resist"] },
    { id: Hats.BOOST, name: "Boost Hat", aliases: ["Boost"], cost: 4500, effects: ["move_speed"] },
    { id: Hats.APPLE, name: "Apple Hat", aliases: ["Apple"], cost: 2e3, effects: ["passive_heal"] },
    { id: Hats.SCUBA, name: "Scuba Gear", aliases: ["Scuba"], cost: 3500, effects: ["river_speed"] },
    { id: Hats.HOOD, name: "Hood", aliases: ["Shadow Hat"], cost: 6500, effects: ["stealth", "speed"] },
    { id: Hats.DEMOLIST, name: "Demolist", aliases: ["Tank", "Demolisher"], cost: 7e3, effects: ["building_damage"] },
    { id: Hats.PUMPKIN, name: "Pumpkin Hat", aliases: ["Pumpkin"], cost: 5e3, effects: ["seasonal"] }
  ];
  var DEFAULT_MOBS = [
    { id: 0, name: "Cow", health: 120, damage: 0, hostile: false, goldReward: 50 },
    { id: 1, name: "Duck", health: 80, damage: 0, hostile: false, goldReward: 40 },
    { id: 2, name: "Wolf", health: 160, damage: 20, hostile: true, goldReward: 120 },
    { id: 3, name: "Shark", health: 260, damage: 30, hostile: true, goldReward: 250 },
    { id: 4, name: "Mammoth", health: 1200, damage: 45, hostile: true, boss: true, goldReward: 2e3 },
    { id: 5, name: "Dragon", health: 2e3, damage: 55, hostile: true, boss: true, goldReward: 4e3 }
  ];
  var DEFAULT_BIOMES = [
    { id: "plains", name: "Plains", color: "#788f57", speedMultiplier: 1 },
    { id: "snow", name: "Snow", color: "#ece5db", speedMultiplier: 0.85 },
    { id: "desert", name: "Desert", color: "#b38354", speedMultiplier: 0.95 },
    { id: "river", name: "River", color: "#2a8b9b", speedMultiplier: 0.7 },
    { id: "beach", name: "Beach", color: "#fcefbb", speedMultiplier: 0.95 }
  ];
  var DEFAULT_RANKS = [
    { name: "Bronze", minGold: 0, color: "#cd7f32" },
    { name: "Silver", minGold: 1e3, color: "#c0c0c0" },
    { name: "Gold", minGold: 5e3, color: "#ffd700" },
    { name: "Platinum", minGold: 15e3, color: "#66e0ff" },
    { name: "Diamond", minGold: 35e3, color: "#4da6ff" },
    { name: "Master", minGold: 75e3, color: "#c066ff" },
    { name: "Legend", minGold: 15e4, color: "#ff4d6d" }
  ];
  var GameData = class {
    constructor() {
      this.items = /* @__PURE__ */ new Map();
      this.hats = /* @__PURE__ */ new Map();
      this.mobs = /* @__PURE__ */ new Map();
      this.biomes = /* @__PURE__ */ new Map();
      for (const item of DEFAULT_ITEMS) {
        this.items.set(item.id, { ...item, aliases: item.aliases ? [...item.aliases] : void 0 });
      }
      for (const hat of DEFAULT_HATS) {
        this.hats.set(hat.id, {
          ...hat,
          effects: [...hat.effects],
          aliases: hat.aliases ? [...hat.aliases] : void 0
        });
      }
      for (const mob of DEFAULT_MOBS) this.mobs.set(mob.id, { ...mob });
      for (const biome of DEFAULT_BIOMES) this.biomes.set(biome.id, { ...biome });
      this.ranks = DEFAULT_RANKS.map((r) => ({ ...r })).sort((a, b) => a.minGold - b.minGold);
    }
    getItemById(id) {
      return this.items.get(id);
    }
    getItemByName(name) {
      const needle = name.trim().toLowerCase();
      for (const item of this.items.values()) {
        if (item.name.toLowerCase() === needle) return item;
        if (item.aliases?.some((a) => a.toLowerCase() === needle)) return item;
      }
      return void 0;
    }
    getItemsByCategory(category) {
      return Array.from(this.items.values()).filter((i) => i.category === category);
    }
    registerItem(item) {
      this.items.set(item.id, { ...item, aliases: item.aliases ? [...item.aliases] : void 0 });
    }
    listItems() {
      return Array.from(this.items.values());
    }
    getHatById(id) {
      return this.hats.get(id);
    }
    getHatByName(name) {
      const needle = name.trim().toLowerCase();
      for (const hat of this.hats.values()) {
        if (hat.name.toLowerCase() === needle) return hat;
        if (hat.aliases?.some((a) => a.toLowerCase() === needle)) return hat;
      }
      return void 0;
    }
    registerHat(hat) {
      this.hats.set(hat.id, {
        ...hat,
        effects: [...hat.effects],
        aliases: hat.aliases ? [...hat.aliases] : void 0
      });
    }
    listHats() {
      return Array.from(this.hats.values());
    }
    getMobById(id) {
      return this.mobs.get(id);
    }
    listMobs() {
      return Array.from(this.mobs.values());
    }
    getBiomeById(id) {
      return this.biomes.get(id);
    }
    getBiomeAt(y) {
      return getBiomeAt(y);
    }
    listBiomes() {
      return Array.from(this.biomes.values());
    }
    getRankForGold(gold) {
      let matched = this.ranks[0];
      for (const rank of this.ranks) {
        if (gold >= rank.minGold) {
          matched = rank;
        }
      }
      return matched;
    }
    listRanks() {
      return this.ranks.map((r) => ({ ...r }));
    }
  };

  // node_modules/sploop.io-api/dist/chunk-3QLQZNXL.mjs
  function encodeAngle16(rad) {
    const norm = (rad + Math.PI) * 65535 / (Math.PI * 2);
    const val = Math.round(norm) & 65535;
    return [val & 255, val >> 8 & 255];
  }
  function decodeAngle16(lo, hi) {
    const val = lo & 255 | (hi & 255) << 8;
    return val / 65535 * (Math.PI * 2) - Math.PI;
  }
  function decodeAngle8(byte) {
    return (byte & 255) / 255 * (Math.PI * 2) - Math.PI;
  }
  function mapRawEntityType(rawType) {
    if (rawType === 0) return "player";
    if (rawType === 29) return "projectile";
    return "building";
  }
  var PacketCodec = class {
    constructor(packets) {
      this.encoders = /* @__PURE__ */ new Map();
      this.decoders = /* @__PURE__ */ new Map();
      this.textEncoder = new TextEncoder();
      this.textDecoder = new TextDecoder();
      this.packets = packets;
    }
    registerEncoder(type, encoder) {
      this.encoders.set(type, encoder);
    }
    registerDecoder(type, decoder) {
      this.decoders.set(type, decoder);
    }
    encode(type, payload = {}, format = "binary") {
      const opcode = this.packets.getOpcode(type);
      const custom = this.encoders.get(type);
      if (custom) {
        return custom(opcode, payload);
      }
      if (format === "json") {
        return JSON.stringify([opcode, payload]);
      }
      return this.encodeBinaryDefault(type, opcode, payload);
    }
    decode(raw, direction) {
      if (typeof raw === "string") {
        try {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && typeof parsed[0] === "number") {
            const opcode2 = parsed[0];
            const type2 = this.packets.getType(opcode2, direction) ?? "UNKNOWN";
            const custom2 = type2 !== "UNKNOWN" ? this.decoders.get(type2) : void 0;
            const payload = custom2 ? custom2(raw, opcode2) : parsed.length > 2 ? parsed.slice(1) : parsed[1];
            return { type: type2, opcode: opcode2, direction, payload, raw };
          }
        } catch {
        }
        return { type: "UNKNOWN", opcode: -1, direction, payload: raw, raw };
      }
      const bytes = this.toUint8Array(raw);
      if (!bytes || bytes.byteLength === 0) {
        return { type: "UNKNOWN", opcode: -1, direction, payload: raw, raw: new Uint8Array(0) };
      }
      const opcode = bytes[0];
      const type = this.packets.getType(opcode, direction) ?? "UNKNOWN";
      const custom = type !== "UNKNOWN" ? this.decoders.get(type) : void 0;
      try {
        const payload = custom ? custom(bytes, opcode) : direction === "out" ? this.decodeBinaryOutgoing(type, bytes) : this.decodeBinaryIncoming(type, bytes);
        return { type, opcode, direction, payload, raw: bytes };
      } catch {
        return { type: "UNKNOWN", opcode, direction, payload: bytes, raw: bytes };
      }
    }
    encodeBinaryDefault(type, opcode, payload) {
      const p = payload && typeof payload === "object" ? payload : {};
      switch (type) {
        case "ANGLE":
        case "ATTACK":
        case "PLACE":
        case "MOVE_ANGLE": {
          const angle = Number(p.angle ?? p.direction) || 0;
          const [lo, hi] = encodeAngle16(angle);
          return new Uint8Array([opcode & 255, lo, hi]);
        }
        case "STOP_ATTACK":
        case "CLAN_LEAVE":
          return new Uint8Array([opcode & 255]);
        case "SELECT_ITEM":
        case "SELECT_BY_ID":
        case "UPGRADE": {
          const id = Number(p.itemId ?? p.slot ?? 0) || 0;
          return new Uint8Array([opcode & 255, id & 255]);
        }
        case "EQUIP_HAT":
        case "BUY_HAT": {
          const id = Number(p.hatId ?? 0) || 0;
          return new Uint8Array([opcode & 255, id & 255]);
        }
        case "MOVE": {
          const dir = p.direction === null || p.direction === void 0 ? 0 : Number(p.direction) || 0;
          return new Uint8Array([opcode & 255, dir & 255]);
        }
        case "AUTO_ATTACK":
        case "ACCEPT_DECLINE": {
          const flag = Boolean(p.active ?? p.enable ?? p.accept) ? 1 : 0;
          return new Uint8Array([opcode & 255, flag]);
        }
        case "KICK": {
          const id = Number(p.id ?? p.playerId ?? 0) || 0;
          return new Uint8Array([opcode & 255, id & 255]);
        }
        case "CHAT": {
          const msg = String(p.message ?? "").slice(0, 35);
          const encoded = this.textEncoder.encode(msg);
          const out = new Uint8Array(1 + encoded.byteLength);
          out[0] = opcode & 255;
          out.set(encoded, 1);
          return out;
        }
        case "CLAN_CREATE":
        case "CLAN_JOIN": {
          const text2 = String(p.name ?? p.clanId ?? "");
          const encoded = this.textEncoder.encode(text2);
          const out = new Uint8Array(1 + encoded.byteLength);
          out[0] = opcode & 255;
          out.set(encoded, 1);
          return out;
        }
        default: {
          const jsonBytes = this.textEncoder.encode(JSON.stringify(payload ?? {}));
          const out = new Uint8Array(1 + jsonBytes.byteLength);
          out[0] = opcode & 255;
          out.set(jsonBytes, 1);
          return out;
        }
      }
    }
    decodeBinaryOutgoing(type, bytes) {
      switch (type) {
        case "ANGLE":
        case "ATTACK":
        case "PLACE":
        case "MOVE_ANGLE":
          return bytes.byteLength >= 3 ? { angle: decodeAngle16(bytes[1], bytes[2]) } : { angle: 0 };
        case "STOP_ATTACK":
        case "CLAN_LEAVE":
          return {};
        case "SELECT_ITEM":
        case "SELECT_BY_ID":
        case "UPGRADE":
          return { itemId: bytes[1] ?? 0 };
        case "EQUIP_HAT":
        case "BUY_HAT":
          return { hatId: bytes[1] ?? 0 };
        case "MOVE":
          return { direction: bytes[1] ?? 0 };
        case "AUTO_ATTACK":
          return { active: (bytes[1] ?? 0) !== 0 };
        case "ACCEPT_DECLINE":
          return { accept: (bytes[1] ?? 0) !== 0 };
        case "KICK":
          return { id: bytes[1] ?? 0 };
        case "CHAT": {
          const message = this.textDecoder.decode(bytes.subarray(1)).replace(/\0+$/g, "");
          return { message };
        }
        case "CLAN_CREATE":
          return { name: this.textDecoder.decode(bytes.subarray(1)).replace(/\0+$/g, "") };
        case "CLAN_JOIN":
          return { clanId: this.textDecoder.decode(bytes.subarray(1)).replace(/\0+$/g, "") };
        default:
          return this.decodeFallbackBinary(bytes);
      }
    }
    decodeBinaryIncoming(type, bytes) {
      switch (type) {
        case "UPDATE_ENTITIES": {
          const entities = [];
          for (let i = 1; i + 18 < bytes.byteLength; i += 19) {
            const rawType = bytes[i];
            const sid = bytes[i + 1];
            const id = bytes[i + 2] | bytes[i + 3] << 8;
            const x = bytes[i + 4] | bytes[i + 5] << 8;
            const y = bytes[i + 6] | bytes[i + 7] << 8;
            const flags = bytes[i + 8];
            const angle = decodeAngle8(bytes[i + 9]);
            const itemId = bytes[i + 10];
            const hatId = bytes[i + 11];
            const team = bytes[i + 12];
            const health = bytes[i + 13] / 255 * 100;
            entities.push({
              id,
              sid,
              rawType,
              type: mapRawEntityType(rawType),
              x,
              y,
              flags,
              removed: (flags & 2) !== 0,
              angle,
              itemId,
              hatId,
              team,
              clanId: team ? String(team) : null,
              health,
              maxHealth: 100
            });
          }
          return entities;
        }
        case "PONG": {
          if (bytes.byteLength >= 3) {
            return { rtt: bytes[1] | bytes[2] << 8 };
          }
          if (bytes.byteLength >= 2) {
            return { rtt: bytes[1] };
          }
          return {};
        }
        case "DEATH":
          return {};
        case "SPAWN_ACK": {
          if (bytes.byteLength >= 2) {
            return { id: bytes[1] };
          }
          return {};
        }
        case "PLAYER_STATS": {
          if (bytes.byteLength >= 5) {
            const xp = Math.max(
              0,
              (bytes[1] | bytes[2] << 8 | bytes[3] << 16 | bytes[4] << 24) >>> 0
            );
            const age = Math.floor(Math.pow(Math.log(1 + xp), 2.4) / 13);
            return { xp, age };
          }
          return {};
        }
        case "CHAT_BROADCAST": {
          if (bytes.byteLength >= 3) {
            const b2 = bytes[2];
            const is16BitId = bytes.byteLength >= 4 && b2 < 32;
            const senderId = is16BitId ? bytes[1] | b2 << 8 : bytes[1];
            const text2 = this.textDecoder.decode(bytes.subarray(is16BitId ? 3 : 2)).replace(/\0+$/g, "");
            return { senderId, text: text2 };
          }
          return { senderId: -1, text: "" };
        }
        case "CLAN_UPDATE":
        case "CLAN_JOIN_CREATE": {
          const clanId = bytes.byteLength >= 2 ? String(bytes[1]) : null;
          const members = [];
          for (let i = 2; i < bytes.byteLength; i++) {
            members.push(bytes[i]);
          }
          return { clanId, members };
        }
        case "CLAN_DELETE":
          return { clanId: null, members: [] };
        case "UPGRADE_OFFER": {
          const items = [];
          for (let i = 1; i < bytes.byteLength; i++) {
            items.push(bytes[i]);
          }
          return { items };
        }
        case "UPDATE_HEALTH": {
          if (bytes.byteLength >= 4) {
            const id = bytes[1] | bytes[2] << 8;
            const health = bytes[3] / 255 * 100;
            return { id, health, maxHealth: 100 };
          }
          if (bytes.byteLength >= 2) {
            return { health: bytes[1] / 255 * 100, maxHealth: 100 };
          }
          return {};
        }
        default:
          return this.decodeFallbackBinary(bytes);
      }
    }
    decodeFallbackBinary(bytes) {
      if (bytes.byteLength <= 1) return {};
      try {
        const text2 = this.textDecoder.decode(bytes.subarray(1));
        return JSON.parse(text2);
      } catch {
        return bytes.subarray(1);
      }
    }
    toUint8Array(raw) {
      if (raw instanceof Uint8Array) return raw;
      if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
      if (ArrayBuffer.isView(raw)) {
        return new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
      }
      return null;
    }
  };
  function isSploopGameSocketUrl(url) {
    if (!url) return false;
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== "ws:" && parsed.protocol !== "wss:") return false;
      const host = parsed.hostname.toLowerCase();
      return host === "sploop.io" || host.endsWith(".sploop.io");
    } catch {
      return false;
    }
  }
  var SocketHook = class {
    constructor(options) {
      this.incomingInterceptors = /* @__PURE__ */ new Set();
      this.outgoingInterceptors = /* @__PURE__ */ new Set();
      this.ppsTimestamps = [];
      this.originalWebSocket = null;
      this.originalProtoSend = null;
      this.activeSocket = null;
      this.attachedSockets = /* @__PURE__ */ new Map();
      this.hooked = false;
      this.lastPingSentAt = 0;
      this.events = options.events;
      this.codec = options.codec;
      this.globalObject = options.globalObject ?? globalThis;
      this.defaultFormat = options.defaultFormat ?? "binary";
      this.urlFilter = options.urlFilter ?? isSploopGameSocketUrl;
      this.maxPps = options.maxPps ?? 60;
    }
    hook() {
      if (this.hooked) return;
      const NativeWS = this.globalObject.WebSocket;
      if (typeof NativeWS !== "function") return;
      this.originalWebSocket = NativeWS;
      const proto = NativeWS.prototype;
      const origProtoSend = proto?.send ?? null;
      this.originalProtoSend = origProtoSend;
      const self = this;
      if (proto && origProtoSend) {
        proto.send = function(data) {
          if (!self.urlFilter(this.url)) {
            return origProtoSend.call(this, data);
          }
          self.ensureAttached(this);
          if (this.readyState === 1) {
            self.activeSocket = this;
          }
          const outData = self.processOutgoing(data);
          if (outData === null) return;
          return origProtoSend.call(this, outData);
        };
      }
      const ProxiedWebSocket = new Proxy(NativeWS, {
        construct(target, args, newTarget) {
          const instance = Reflect.construct(target, args, newTarget);
          if (self.urlFilter(instance.url)) {
            self.ensureAttached(instance);
            if (instance.readyState === 1) {
              self.activeSocket = instance;
            }
          }
          return instance;
        }
      });
      this.globalObject.WebSocket = ProxiedWebSocket;
      this.hooked = true;
    }
    unhook() {
      if (!this.hooked) return;
      for (const detach of this.attachedSockets.values()) {
        detach();
      }
      this.attachedSockets.clear();
      if (this.originalWebSocket) {
        if (this.originalProtoSend && this.originalWebSocket.prototype) {
          this.originalWebSocket.prototype.send = this.originalProtoSend;
        }
        this.globalObject.WebSocket = this.originalWebSocket;
        this.originalWebSocket = null;
        this.originalProtoSend = null;
      }
      this.activeSocket = null;
      this.hooked = false;
    }
    isHooked() {
      return this.hooked;
    }
    isConnected() {
      return this.activeSocket !== null && this.activeSocket.readyState === 1;
    }
    getServerUrl() {
      return this.activeSocket?.url ?? null;
    }
    getActiveSocket() {
      return this.activeSocket;
    }
    setMaxPps(maxPps) {
      this.maxPps = Math.max(0, maxPps);
    }
    getPps() {
      this.prunePps();
      return this.ppsTimestamps.length;
    }
    isRateLimited() {
      return this.maxPps > 0 && this.getPps() >= this.maxPps;
    }
    addIncomingInterceptor(interceptor) {
      this.incomingInterceptors.add(interceptor);
      return () => this.incomingInterceptors.delete(interceptor);
    }
    addOutgoingInterceptor(interceptor) {
      this.outgoingInterceptors.add(interceptor);
      return () => this.outgoingInterceptors.delete(interceptor);
    }
    sendPacket(type, payload = {}, format = this.defaultFormat) {
      if (!this.activeSocket || this.activeSocket.readyState !== 1) return false;
      if (!this.checkAndRecordPps()) return false;
      if (type === "PING") {
        this.lastPingSentAt = Date.now();
      }
      const raw = this.codec.encode(type, payload, format);
      this.activeSocket.send(raw);
      return true;
    }
    sendRaw(data) {
      if (!this.activeSocket || this.activeSocket.readyState !== 1) return false;
      if (!this.checkAndRecordPps()) return false;
      this.activeSocket.send(data);
      return true;
    }
    getLastPingSentAt() {
      return this.lastPingSentAt;
    }
    prunePps() {
      const cutoff = Date.now() - 1e3;
      while (this.ppsTimestamps.length > 0 && this.ppsTimestamps[0] < cutoff) {
        this.ppsTimestamps.shift();
      }
    }
    checkAndRecordPps() {
      if (this.maxPps <= 0) return true;
      this.prunePps();
      if (this.ppsTimestamps.length >= this.maxPps) {
        this.events.emit("socket:rate-limited", { pps: this.ppsTimestamps.length, maxPps: this.maxPps });
        return false;
      }
      this.ppsTimestamps.push(Date.now());
      return true;
    }
    processOutgoing(data) {
      let modified = false;
      let decoded = this.codec.decode(data, "out");
      try {
        for (const interceptor of [...this.outgoingInterceptors]) {
          const result = interceptor(decoded);
          if (result === null) {
            return null;
          }
          if (result !== void 0 && result !== decoded) {
            decoded = result;
            modified = true;
          }
        }
        this.events.emit("packet:out", decoded);
      } catch {
      }
      if (modified && decoded.type !== "UNKNOWN") {
        return this.codec.encode(
          decoded.type,
          decoded.payload,
          typeof data === "string" ? "json" : "binary"
        );
      }
      return data;
    }
    handleIncomingData(data) {
      try {
        let decoded = this.codec.decode(data, "in");
        for (const interceptor of [...this.incomingInterceptors]) {
          const result = interceptor(decoded);
          if (result === null) {
            return;
          }
          if (result !== void 0) {
            decoded = result;
          }
        }
        this.events.emit("packet:in", decoded);
      } catch {
      }
    }
    ensureAttached(socket) {
      if (this.attachedSockets.has(socket)) return;
      const onOpen = () => {
        this.activeSocket = socket;
        this.events.emit("socket:open", { url: socket.url });
      };
      const onClose = (ev) => {
        if (this.activeSocket === socket) {
          this.activeSocket = null;
        }
        this.events.emit("socket:close", { url: socket.url, event: ev });
      };
      const onMessage = (ev) => {
        const data = ev?.data;
        if (typeof Blob !== "undefined" && data instanceof Blob) {
          void data.arrayBuffer().then((ab) => this.handleIncomingData(new Uint8Array(ab)));
          return;
        }
        this.handleIncomingData(data);
      };
      socket.addEventListener("open", onOpen);
      socket.addEventListener("close", onClose);
      socket.addEventListener("message", onMessage);
      this.attachedSockets.set(socket, () => {
        socket.removeEventListener?.("open", onOpen);
        socket.removeEventListener?.("close", onClose);
        socket.removeEventListener?.("message", onMessage);
      });
    }
  };
  function createInitialPlayer() {
    return {
      id: null,
      sid: 0,
      name: "",
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      angle: 0,
      health: 100,
      maxHealth: 100,
      alive: false,
      resources: { food: 0, wood: 0, stone: 0, gold: 0 },
      activeItemId: 0,
      activeHatId: 0,
      clanId: null,
      kills: 0,
      age: 0
    };
  }
  var WorldState = class {
    constructor(events, optionsOrMaxChat = 100) {
      this.entities = /* @__PURE__ */ new Map();
      this.clanMembers = /* @__PURE__ */ new Set();
      this.ownedHats = /* @__PURE__ */ new Set();
      this.itemBar = { primary: 0, secondary: -1 };
      this.mainWeapon = ItemSlot.PRIMARY;
      this.localPlayer = createInitialPlayer();
      this.leaderboard = [];
      this.chatHistory = [];
      this.ping = 0;
      this.connected = false;
      this.serverUrl = null;
      this.lastUpdateAt = 0;
      this.unsubs = [];
      this.events = events;
      if (typeof optionsOrMaxChat === "number") {
        this.maxChatHistory = optionsOrMaxChat;
      } else {
        this.maxChatHistory = optionsOrMaxChat.maxChatHistory ?? 100;
        this.getLastPingSentAt = optionsOrMaxChat.getLastPingSentAt;
      }
      this.attach();
    }
    attach() {
      if (this.unsubs.length > 0) return;
      this.unsubs.push(
        this.events.on("packet:in", (pkt) => {
          if (pkt && typeof pkt === "object" && "type" in pkt) {
            this.applyPacket(pkt);
          }
        }),
        this.events.on("packet:out", (pkt) => {
          if (!pkt || typeof pkt !== "object" || !("type" in pkt)) return;
          const p = pkt;
          const payload = p.payload;
          if ((p.type === "UPGRADE" || p.type === "SELECT_BY_ID") && typeof payload?.itemId === "number") {
            this.recordOwnedWeapon(payload.itemId);
            if (PRIMARY_WEAPON_IDS.has(payload.itemId)) this.mainWeapon = ItemSlot.PRIMARY;
            else if (SECONDARY_WEAPON_IDS.has(payload.itemId)) this.mainWeapon = ItemSlot.SECONDARY;
          } else if (p.type === "SELECT_ITEM" && typeof payload?.itemId === "number") {
            if (payload.itemId === ItemSlot.PRIMARY || payload.itemId === ItemSlot.SECONDARY) {
              this.mainWeapon = payload.itemId;
            }
          }
        }),
        this.events.on("socket:open", (info) => {
          this.connected = true;
          this.serverUrl = info?.url ?? null;
        }),
        this.events.on("socket:close", () => {
          this.connected = false;
        })
      );
    }
    destroy() {
      for (const off of this.unsubs) off();
      this.unsubs = [];
    }
    reset() {
      this.entities.clear();
      this.clanMembers.clear();
      this.itemBar = { primary: 0, secondary: -1 };
      this.mainWeapon = ItemSlot.PRIMARY;
      this.localPlayer = createInitialPlayer();
      this.leaderboard = [];
      this.chatHistory = [];
      this.ping = 0;
    }
    isConnected() {
      return this.connected;
    }
    getServerUrl() {
      return this.serverUrl;
    }
    getPing() {
      return this.ping;
    }
    setPing(ms) {
      this.ping = Math.max(0, Math.round(ms));
    }
    getBiome() {
      return getBiomeAt(this.localPlayer.y);
    }
    getItemBar() {
      return { ...this.itemBar };
    }
    getMainWeapon() {
      return this.mainWeapon;
    }
    setMainWeapon(slot) {
      this.mainWeapon = slot;
    }
    recordOwnedWeapon(itemId) {
      if (typeof itemId !== "number" || itemId < 0) return;
      if (PRIMARY_WEAPON_IDS.has(itemId)) {
        this.itemBar.primary = itemId;
      } else if (SECONDARY_WEAPON_IDS.has(itemId)) {
        this.itemBar.secondary = itemId;
      }
    }
    isOwnedHat(hatId) {
      return hatId === 0 || this.ownedHats.has(hatId);
    }
    markHatOwned(hatId) {
      if (hatId > 0) this.ownedHats.add(hatId);
    }
    getClanMembers() {
      return Array.from(this.clanMembers);
    }
    /**
     * Returns true if `entity` is the local player, a building owned by the local
     * player (`sid` match), shares the local player's clan ID, or is in `clanMembers`.
     */
    isAlly(entity) {
      if (!entity) return false;
      if (this.localPlayer.id !== null && entity.id === this.localPlayer.id) return true;
      if (entity.type !== "player" && this.localPlayer.sid !== 0 && entity.sid !== void 0 && entity.sid === this.localPlayer.sid) {
        return true;
      }
      if (this.localPlayer.clanId && entity.clanId && entity.clanId === this.localPlayer.clanId) {
        return true;
      }
      if (this.clanMembers.has(entity.id) || entity.sid !== void 0 && this.clanMembers.has(entity.sid)) {
        return true;
      }
      return false;
    }
    getLocalPlayer() {
      return {
        ...this.localPlayer,
        resources: { ...this.localPlayer.resources }
      };
    }
    setLocalPlayer(patch) {
      this.localPlayer = {
        ...this.localPlayer,
        ...patch,
        resources: patch.resources ? { ...this.localPlayer.resources, ...patch.resources } : this.localPlayer.resources
      };
    }
    upsertEntity(entity, dtTicks) {
      const isNew = !this.entities.has(entity.id);
      const prev = this.entities.get(entity.id);
      const cleaned = {};
      for (const [k, v] of Object.entries(entity)) {
        if (v !== void 0) {
          cleaned[k] = v;
        }
      }
      let vx = cleaned.vx ?? prev?.vx;
      let vy = cleaned.vy ?? prev?.vy;
      if (cleaned.vx === void 0 && cleaned.vy === void 0 && prev && dtTicks && dtTicks > 0) {
        const rawVx = (entity.x - prev.x) / dtTicks;
        const rawVy = (entity.y - prev.y) / dtTicks;
        vx = prev.vx !== void 0 ? prev.vx * 0.6 + rawVx * 0.4 : rawVx;
        vy = prev.vy !== void 0 ? prev.vy * 0.6 + rawVy * 0.4 : rawVy;
      }
      const merged = prev ? { ...prev, ...cleaned, id: entity.id, x: entity.x, y: entity.y, vx, vy } : { ...cleaned, id: entity.id, type: entity.type ?? "unknown", x: entity.x, y: entity.y, vx, vy };
      this.entities.set(entity.id, merged);
      if (this.localPlayer.id !== null && entity.id === this.localPlayer.id) {
        const prevHp = this.localPlayer.health;
        this.localPlayer.x = merged.x;
        this.localPlayer.y = merged.y;
        if (merged.sid !== void 0) this.localPlayer.sid = merged.sid;
        if (merged.vx !== void 0) this.localPlayer.vx = merged.vx;
        if (merged.vy !== void 0) this.localPlayer.vy = merged.vy;
        if (merged.angle !== void 0) this.localPlayer.angle = merged.angle;
        if (merged.health !== void 0) {
          this.localPlayer.health = merged.health;
          if (this.localPlayer.alive && merged.health < prevHp - 0.5) {
            this.events.emit("player:damage", {
              previous: prevHp,
              current: merged.health,
              delta: prevHp - merged.health
            });
          }
        }
        if (merged.maxHealth !== void 0) this.localPlayer.maxHealth = merged.maxHealth;
        if (merged.clanId !== void 0) this.localPlayer.clanId = merged.clanId;
        if (merged.itemId !== void 0) {
          this.localPlayer.activeItemId = merged.itemId;
          this.recordOwnedWeapon(merged.itemId);
        }
        if (merged.hatId !== void 0) {
          this.localPlayer.activeHatId = merged.hatId;
          if (merged.hatId > 0) this.ownedHats.add(merged.hatId);
        }
      }
      if (isNew) {
        this.events.emit("entity:add", merged);
      }
    }
    removeEntity(id) {
      const existing = this.entities.get(id);
      if (!existing) return;
      this.entities.delete(id);
      this.events.emit("entity:remove", existing);
    }
    getEntity(id) {
      return this.entities.get(id);
    }
    getEntities() {
      return Array.from(this.entities.values());
    }
    getPlayers() {
      return this.getEntities().filter((e) => e.type === "player");
    }
    getEnemies() {
      return this.getPlayers().filter((e) => !this.isAlly(e));
    }
    getBuildings() {
      return this.getEntities().filter((e) => e.type === "building");
    }
    getTeammates() {
      return this.getPlayers().filter(
        (e) => e.id !== this.localPlayer.id && this.isAlly(e)
      );
    }
    getMobs() {
      return this.getEntities().filter((e) => e.type === "mob");
    }
    getProjectiles() {
      return this.getEntities().filter((e) => e.type === "projectile");
    }
    getDistanceTo(target) {
      return Math.hypot(target.x - this.localPlayer.x, target.y - this.localPlayer.y);
    }
    getAngleTo(target) {
      return Math.atan2(target.y - this.localPlayer.y, target.x - this.localPlayer.x);
    }
    getNearestEntity(filter) {
      let best;
      let bestDistSq = Infinity;
      for (const entity of this.entities.values()) {
        if (filter && !filter(entity)) continue;
        const dx = entity.x - this.localPlayer.x;
        const dy = entity.y - this.localPlayer.y;
        const dSq = dx * dx + dy * dy;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          best = entity;
        }
      }
      return best;
    }
    getLeaderboard() {
      return this.leaderboard.map((e) => ({ ...e }));
    }
    getChatHistory() {
      return this.chatHistory.map((m) => ({ ...m }));
    }
    applyPacket(packet) {
      const payload = packet.payload;
      switch (packet.type) {
        case "SPAWN_ACK": {
          this.itemBar = { primary: 0, secondary: -1 };
          this.mainWeapon = ItemSlot.PRIMARY;
          if (Array.isArray(payload)) {
            const id = Number(payload[0]);
            if (!Number.isNaN(id)) this.localPlayer.id = id;
            if (typeof payload[1] === "string") this.localPlayer.name = payload[1];
            if (Array.isArray(payload[3])) {
              for (const itemId of payload[3]) this.recordOwnedWeapon(Number(itemId));
            }
            this.localPlayer.health = 100;
            this.localPlayer.maxHealth = 100;
            this.localPlayer.alive = true;
            this.events.emit("player:spawn", this.getLocalPlayer());
            break;
          }
          if (!payload || typeof payload !== "object") return;
          const p = payload;
          this.localPlayer.id = typeof p.id === "number" ? p.id : this.localPlayer.id;
          this.localPlayer.name = typeof p.name === "string" ? p.name : this.localPlayer.name;
          this.localPlayer.x = typeof p.x === "number" ? p.x : this.localPlayer.x;
          this.localPlayer.y = typeof p.y === "number" ? p.y : this.localPlayer.y;
          this.localPlayer.health = 100;
          this.localPlayer.alive = true;
          this.events.emit("player:spawn", this.getLocalPlayer());
          break;
        }
        case "DEATH": {
          this.localPlayer.alive = false;
          this.localPlayer.health = 0;
          this.localPlayer.age = 0;
          this.itemBar = { primary: 0, secondary: -1 };
          this.mainWeapon = ItemSlot.PRIMARY;
          this.events.emit("player:death", this.getLocalPlayer());
          break;
        }
        case "UPDATE_ENTITIES": {
          if (!Array.isArray(payload)) return;
          const now = typeof performance !== "undefined" ? performance.now() : Date.now();
          const dtTicks = this.lastUpdateAt > 0 ? Math.max(0.5, (now - this.lastUpdateAt) / 100) : 1;
          this.lastUpdateAt = now;
          for (const raw of payload) {
            if (!raw || typeof raw !== "object") continue;
            const e = raw;
            if (typeof e.id !== "number") continue;
            if (e.removed === true) {
              this.removeEntity(e.id);
              continue;
            }
            if (typeof e.x !== "number" || typeof e.y !== "number") continue;
            const existing = this.entities.get(e.id);
            const rawType = typeof e.rawType === "number" ? e.rawType : existing?.rawType;
            const resolvedType = typeof e.type === "string" ? e.type : rawType === RawEntityType.PLAYER ? "player" : rawType === RawEntityType.FIREBALL ? "projectile" : existing?.type ?? "unknown";
            this.upsertEntity(
              {
                id: e.id,
                sid: typeof e.sid === "number" ? e.sid : void 0,
                rawType,
                type: resolvedType,
                name: typeof e.name === "string" ? e.name : void 0,
                x: e.x,
                y: e.y,
                vx: typeof e.vx === "number" ? e.vx : void 0,
                vy: typeof e.vy === "number" ? e.vy : void 0,
                angle: typeof e.angle === "number" ? e.angle : void 0,
                radius: typeof e.radius === "number" ? e.radius : void 0,
                health: typeof e.health === "number" ? e.health : void 0,
                maxHealth: typeof e.maxHealth === "number" ? e.maxHealth : void 0,
                clanId: typeof e.clanId === "string" || e.clanId === null ? e.clanId : void 0,
                itemId: typeof e.itemId === "number" ? e.itemId : void 0,
                hatId: typeof e.hatId === "number" ? e.hatId : void 0,
                ownerId: typeof e.ownerId === "number" ? e.ownerId : void 0
              },
              dtTicks
            );
          }
          break;
        }
        case "REMOVE_ENTITY": {
          const id = typeof payload === "number" ? payload : payload && typeof payload === "object" && typeof payload.id === "number" ? payload.id : null;
          if (id !== null) this.removeEntity(id);
          break;
        }
        case "UPDATE_HEALTH": {
          if (!payload || typeof payload !== "object") return;
          const p = payload;
          const targetId = typeof p.id === "number" ? p.id : this.localPlayer.id;
          const nextHp = typeof p.health === "number" ? p.health : null;
          if (nextHp === null) return;
          if (targetId === this.localPlayer.id) {
            const prevHp = this.localPlayer.health;
            this.localPlayer.health = nextHp;
            if (typeof p.maxHealth === "number") this.localPlayer.maxHealth = p.maxHealth;
            if (nextHp < prevHp) {
              this.events.emit("player:damage", {
                previous: prevHp,
                current: nextHp,
                delta: prevHp - nextHp
              });
            }
          }
          if (targetId !== null && this.entities.has(targetId)) {
            this.entities.get(targetId).health = nextHp;
          }
          break;
        }
        case "PLAYER_STATS": {
          if (payload && typeof payload === "object" && typeof payload.age === "number") {
            this.localPlayer.age = payload.age;
          }
          break;
        }
        case "UPDATE_RESOURCES": {
          if (!payload || typeof payload !== "object") return;
          const r = payload;
          if (typeof r.food === "number") this.localPlayer.resources.food = r.food;
          if (typeof r.wood === "number") this.localPlayer.resources.wood = r.wood;
          if (typeof r.stone === "number") this.localPlayer.resources.stone = r.stone;
          if (typeof r.gold === "number") this.localPlayer.resources.gold = r.gold;
          this.events.emit("player:resources", { ...this.localPlayer.resources });
          break;
        }
        case "LEADERBOARD": {
          if (!Array.isArray(payload)) return;
          this.leaderboard = payload.filter((item) => Boolean(item && typeof item === "object")).map((item, idx) => ({
            id: typeof item.id === "number" ? item.id : idx,
            name: typeof item.name === "string" ? item.name : "Unknown",
            score: typeof item.score === "number" ? item.score : 0,
            rank: typeof item.rank === "number" ? item.rank : idx + 1
          }));
          this.events.emit("leaderboard:update", this.getLeaderboard());
          break;
        }
        case "CHAT_BROADCAST": {
          let senderId = -1;
          let senderName;
          let text2;
          let timestamp = Date.now();
          if (Array.isArray(payload)) {
            if (typeof payload[1] === "string") {
              senderId = Number(payload[0]) || -1;
              text2 = payload[1];
            } else if (Array.isArray(payload[0]) && typeof payload[0][1] === "string") {
              senderId = Number(payload[0][0]) || -1;
              text2 = String(payload[0][1]);
            } else if (typeof payload[0] === "string") {
              text2 = payload[0];
            }
          } else if (typeof payload === "string") {
            text2 = payload;
          } else if (payload && typeof payload === "object") {
            const m = payload;
            if (typeof m.text === "string") text2 = m.text;
            if (typeof m.senderId === "number") senderId = m.senderId;
            if (typeof m.senderName === "string") senderName = m.senderName;
            if (typeof m.timestamp === "number") timestamp = m.timestamp;
          }
          if (!text2) return;
          const resolvedName = senderName ?? (senderId === this.localPlayer.id && this.localPlayer.name ? this.localPlayer.name : this.entities.get(senderId)?.name ?? "Unknown");
          const msg = { senderId, senderName: resolvedName, text: text2, timestamp };
          this.chatHistory.push(msg);
          if (this.chatHistory.length > this.maxChatHistory) {
            this.chatHistory.shift();
          }
          this.events.emit("chat:message", msg);
          break;
        }
        case "CLAN_UPDATE":
        case "CLAN_JOIN_CREATE": {
          if (!payload || typeof payload !== "object") return;
          const c = payload;
          if (typeof c.clanId === "string" || c.clanId === null) {
            this.localPlayer.clanId = c.clanId;
          }
          if (Array.isArray(c.members)) {
            this.clanMembers.clear();
            for (const id of c.members) {
              if (typeof id === "number") this.clanMembers.add(id);
            }
          }
          break;
        }
        case "CLAN_DELETE": {
          this.localPlayer.clanId = null;
          this.clanMembers.clear();
          break;
        }
        case "KILL_UPDATE": {
          if (Array.isArray(payload) && typeof payload[0] === "number") {
            this.localPlayer.kills = payload[0];
          } else if (payload && typeof payload === "object" && typeof payload.kills === "number") {
            this.localPlayer.kills = payload.kills;
          }
          break;
        }
        case "KILLED": {
          this.localPlayer.kills++;
          this.events.emit("stats:kill", { victim: typeof payload === "string" ? payload : void 0 });
          break;
        }
        case "PONG": {
          if (typeof payload === "number" && !Number.isNaN(payload)) {
            this.setPing(payload);
          } else if (payload && typeof payload === "object" && typeof payload.rtt === "number") {
            this.setPing(payload.rtt);
          } else if (this.getLastPingSentAt) {
            const sentAt = this.getLastPingSentAt();
            if (sentAt > 0) {
              this.setPing(Date.now() - sentAt);
            }
          }
          break;
        }
        default:
          break;
      }
    }
  };
  var GameActions = class {
    constructor(socket, _packets, world) {
      this.lastHatEquipAt = -HAT_COOLDOWN_MS;
      this.socket = socket;
      this.world = world;
    }
    spawn(name, skin = 0) {
      return this.socket.sendPacket("SPAWN", { name, skin });
    }
    move(angleOrMask) {
      return this.socket.sendPacket("MOVE", { direction: angleOrMask });
    }
    moveAngle(angle) {
      return this.socket.sendPacket("MOVE_ANGLE", { angle });
    }
    stopMove() {
      return this.socket.sendPacket("MOVE", { direction: 0 });
    }
    aim(angle) {
      return this.socket.sendPacket("ANGLE", { angle });
    }
    attack(angle) {
      if (angle !== void 0) {
        return this.socket.sendPacket("ATTACK", { active: true, angle });
      }
      const fallbackAngle = this.world?.getLocalPlayer().angle ?? 0;
      return this.socket.sendPacket("ATTACK", { active: true, angle: fallbackAngle });
    }
    stopAttack() {
      return this.socket.sendPacket("STOP_ATTACK", { active: false });
    }
    hit(angle) {
      const a = this.attack(angle);
      const b = this.stopAttack();
      return a && b;
    }
    autoAttack(active) {
      return this.socket.sendPacket("AUTO_ATTACK", { active });
    }
    selectItem(itemId) {
      return this.socket.sendPacket("SELECT_ITEM", { itemId });
    }
    selectById(itemId) {
      return this.socket.sendPacket("SELECT_BY_ID", { itemId });
    }
    /**
     * Selects a hotbar slot (`ItemSlot.PRIMARY`, `ItemSlot.SPIKE`, etc.).
     * For weapons, sends both `SELECT_BY_ID` and `SELECT_ITEM` so the active slot never desyncs.
     */
    selectSlot(slot) {
      if (this.world) {
        const bar = this.world.getItemBar();
        if (slot === ItemSlot.SECONDARY && bar.secondary < 0) {
          slot = ItemSlot.PRIMARY;
        }
        if (slot === ItemSlot.PRIMARY && bar.primary >= 0) {
          this.selectById(bar.primary);
          return this.selectItem(ItemSlot.PRIMARY);
        }
        if (slot === ItemSlot.SECONDARY && bar.secondary >= 0) {
          this.selectById(bar.secondary);
          return this.selectItem(ItemSlot.SECONDARY);
        }
      }
      return this.selectItem(slot);
    }
    /** Restores the player's main weapon slot after placing a structure or eating food. */
    restoreWeapon() {
      const slot = this.world?.getMainWeapon() ?? ItemSlot.PRIMARY;
      return this.selectSlot(slot);
    }
    /**
     * Clean Sploop.io insta-place sequence for a hotbar slot (`ItemSlot.SPIKE`, `ItemSlot.TRAP`, `ItemSlot.FOOD`, etc.):
     * `SELECT_ITEM(slot) -> ATTACK(angle) -> STOP_ATTACK -> restoreWeapon()`.
     */
    placeSlot(slot, angle) {
      const ok1 = this.selectItem(slot);
      const ok2 = this.hit(angle);
      this.restoreWeapon();
      return ok1 && ok2;
    }
    placeItem(itemId, angle) {
      this.selectItem(itemId);
      if (angle !== void 0) {
        this.aim(angle);
      }
      return this.socket.sendPacket("PLACE", { itemId, angle });
    }
    /** Returns true when Sploop.io's 1.5s hat equip cooldown has elapsed. */
    hatReady() {
      return Date.now() - this.lastHatEquipAt >= HAT_COOLDOWN_MS;
    }
    /** Returns `0..1` progress toward the 1.5s hat equip cooldown completing. */
    hatCooldownProgress() {
      const elapsed = Date.now() - this.lastHatEquipAt;
      return Math.max(0, Math.min(1, elapsed / HAT_COOLDOWN_MS));
    }
    equipHat(hatId, options = {}) {
      if (options.respectCooldown && !options.force && !this.hatReady()) {
        return false;
      }
      if (this.world && !options.force && this.world.getLocalPlayer().activeHatId === hatId && hatId !== 0) {
        return false;
      }
      const sent1 = this.socket.sendPacket("EQUIP_HAT", { hatId });
      let sent2 = false;
      if (options.buyIfUnowned && hatId !== 0 && (!this.world || !this.world.isOwnedHat(hatId))) {
        sent2 = this.socket.sendPacket("EQUIP_HAT", { hatId });
      }
      if (!sent1 && !sent2) return false;
      this.lastHatEquipAt = Date.now();
      return true;
    }
    buyHat(hatId) {
      return this.socket.sendPacket("BUY_HAT", { hatId });
    }
    upgrade(itemId) {
      this.world?.recordOwnedWeapon(itemId);
      return this.socket.sendPacket("UPGRADE", { itemId });
    }
    sendChat(message) {
      return this.socket.sendPacket("CHAT", { message });
    }
    createClan(name) {
      return this.socket.sendPacket("CLAN_CREATE", { name });
    }
    joinClan(clanId) {
      return this.socket.sendPacket("CLAN_JOIN", { clanId });
    }
    leaveClan() {
      return this.socket.sendPacket("CLAN_LEAVE", {});
    }
    acceptClanRequest(accept = true) {
      return this.socket.sendPacket("ACCEPT_DECLINE", { accept });
    }
    ping() {
      return this.socket.sendPacket("PING", { t: Date.now() });
    }
  };
  var PacketDebugger = class {
    constructor(options) {
      this.entries = [];
      this.totalIn = 0;
      this.totalOut = 0;
      this.byOpcode = /* @__PURE__ */ new Map();
      this.unsubs = [];
      this.consoleFilter = null;
      this.events = options.events;
      this.maxEntries = options.maxEntries ?? 300;
    }
    start() {
      if (this.unsubs.length > 0) return;
      this.unsubs.push(
        this.events.on("packet:in", (pkt) => this.record(pkt, "in")),
        this.events.on("packet:out", (pkt) => this.record(pkt, "out"))
      );
    }
    stop() {
      for (const off of this.unsubs) off();
      this.unsubs = [];
      this.consoleFilter = null;
    }
    isRunning() {
      return this.unsubs.length > 0;
    }
    enableConsoleLog(filter = {}) {
      this.consoleFilter = filter;
      this.start();
    }
    disableConsoleLog() {
      this.consoleFilter = null;
    }
    getHistory(filter = {}) {
      let result = this.entries.filter((entry) => this.matches(entry, filter));
      if (filter.limit !== void 0 && filter.limit > 0) {
        result = result.slice(-filter.limit);
      }
      return result.map((e) => ({ ...e }));
    }
    getStats() {
      const byOpcode = {};
      for (const [op, count] of this.byOpcode.entries()) {
        byOpcode[op] = count;
      }
      return {
        totalIn: this.totalIn,
        totalOut: this.totalOut,
        byOpcode
      };
    }
    exportJSON(filter = {}) {
      return JSON.stringify(this.getHistory(filter), null, 2);
    }
    clear() {
      this.entries.length = 0;
      this.totalIn = 0;
      this.totalOut = 0;
      this.byOpcode.clear();
    }
    record(pkt, fallbackDirection) {
      if (!pkt || typeof pkt !== "object") return;
      const entry = {
        timestamp: Date.now(),
        direction: pkt.direction ?? fallbackDirection,
        type: pkt.type ?? "UNKNOWN",
        opcode: typeof pkt.opcode === "number" ? pkt.opcode : -1,
        payload: pkt.payload
      };
      if (entry.direction === "in") this.totalIn++;
      else this.totalOut++;
      this.byOpcode.set(entry.opcode, (this.byOpcode.get(entry.opcode) ?? 0) + 1);
      this.entries.push(entry);
      if (this.entries.length > this.maxEntries) {
        this.entries.shift();
      }
      if (this.consoleFilter && this.matches(entry, this.consoleFilter)) {
        console.log(`[SploopAPI:${entry.direction}] #${entry.opcode} ${entry.type}`, entry.payload);
      }
    }
    matches(entry, filter) {
      if (filter.direction && entry.direction !== filter.direction) return false;
      if (filter.types && !filter.types.includes(entry.type)) return false;
      if (filter.opcodes && !filter.opcodes.includes(entry.opcode)) return false;
      return true;
    }
  };

  // node_modules/sploop.io-api/dist/chunk-7EWYEFGI.mjs
  var InputManager = class {
    constructor(options = {}) {
      this.keysDown = /* @__PURE__ */ new Set();
      this.mouseDown = /* @__PURE__ */ new Set();
      this.clickTimestamps = /* @__PURE__ */ new Map();
      this.mousePos = { x: 0, y: 0 };
      this.attached = false;
      this.handleKeyDown = (ev) => {
        this.keysDown.add(ev.code);
      };
      this.handleKeyUp = (ev) => {
        this.keysDown.delete(ev.code);
      };
      this.handleMouseDown = (ev) => {
        this.mouseDown.add(ev.button);
        const now = Date.now();
        let list = this.clickTimestamps.get(ev.button);
        if (!list) {
          list = [];
          this.clickTimestamps.set(ev.button, list);
        }
        list.push(now);
        this.pruneClicks(ev.button, now);
      };
      this.handleMouseUp = (ev) => {
        this.mouseDown.delete(ev.button);
      };
      this.handleMouseMove = (ev) => {
        this.mousePos = { x: ev.clientX, y: ev.clientY };
      };
      this.handleBlur = () => {
        this.keysDown.clear();
        this.mouseDown.clear();
      };
      this.chatSelectors = options.chatSelectors ?? ["#chat", "#chat-wrapper input", "input[data-sploop-chat]"];
      this.target = options.target ?? (typeof window !== "undefined" ? window : null);
    }
    attach() {
      if (this.attached || !this.target) return;
      this.target.addEventListener("keydown", this.handleKeyDown);
      this.target.addEventListener("keyup", this.handleKeyUp);
      this.target.addEventListener("mousedown", this.handleMouseDown);
      this.target.addEventListener("mouseup", this.handleMouseUp);
      this.target.addEventListener("mousemove", this.handleMouseMove);
      this.target.addEventListener("blur", this.handleBlur);
      this.attached = true;
    }
    detach() {
      if (!this.attached || !this.target) return;
      this.target.removeEventListener("keydown", this.handleKeyDown);
      this.target.removeEventListener("keyup", this.handleKeyUp);
      this.target.removeEventListener("mousedown", this.handleMouseDown);
      this.target.removeEventListener("mouseup", this.handleMouseUp);
      this.target.removeEventListener("mousemove", this.handleMouseMove);
      this.target.removeEventListener("blur", this.handleBlur);
      this.keysDown.clear();
      this.mouseDown.clear();
      this.attached = false;
    }
    isKeyDown(code) {
      return this.keysDown.has(code);
    }
    isMouseDown(button2 = 0) {
      return this.mouseDown.has(button2);
    }
    getMousePos() {
      return { ...this.mousePos };
    }
    getCps(button2 = 0) {
      const now = Date.now();
      this.pruneClicks(button2, now);
      return this.clickTimestamps.get(button2)?.length ?? 0;
    }
    isTypingInInput() {
      if (typeof document === "undefined") return false;
      const active = document.activeElement;
      if (!active) return false;
      const tag = active.tagName?.toUpperCase();
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
      if (active.isContentEditable) return true;
      for (const selector of this.chatSelectors) {
        try {
          if (active.matches?.(selector) || active.closest?.(selector)) return true;
        } catch {
        }
      }
      return false;
    }
    pruneClicks(button2, now) {
      const list = this.clickTimestamps.get(button2);
      if (!list) return;
      const cutoff = now - 1e3;
      while (list.length > 0 && list[0] < cutoff) {
        list.shift();
      }
    }
  };
  function parseCombo(combo) {
    const parts = combo.split("+").map((p) => p.trim()).filter(Boolean);
    let ctrl = false;
    let shift = false;
    let alt = false;
    let meta = false;
    let code = "";
    let mouseButton = null;
    for (const part of parts) {
      const lower = part.toLowerCase();
      if (lower === "ctrl" || lower === "control") ctrl = true;
      else if (lower === "shift") shift = true;
      else if (lower === "alt") alt = true;
      else if (lower === "meta" || lower === "cmd" || lower === "super") meta = true;
      else if (lower.startsWith("mouse")) {
        const btn = Number(lower.slice(5));
        mouseButton = Number.isNaN(btn) ? 0 : btn;
      } else {
        code = part;
      }
    }
    return { ctrl, shift, alt, meta, code, mouseButton };
  }
  function normalizeComboString(combo) {
    const p = parseCombo(combo);
    const parts = [];
    if (p.ctrl) parts.push("Ctrl");
    if (p.shift) parts.push("Shift");
    if (p.alt) parts.push("Alt");
    if (p.meta) parts.push("Meta");
    if (p.mouseButton !== null) parts.push(`Mouse${p.mouseButton}`);
    else if (p.code) parts.push(p.code);
    return parts.join("+");
  }
  var KeybindManager = class {
    constructor(options) {
      this.binds = /* @__PURE__ */ new Map();
      this.attached = false;
      this.handleKeyDown = (ev) => {
        if (ev.repeat) return;
        const typing = this.input.isTypingInInput();
        for (const bind of this.binds.values()) {
          if (!bind.enabled) continue;
          if (typing && !bind.allowWhileTyping) continue;
          if (bind.parsed.mouseButton !== null) continue;
          if (!this.matchesKeyboard(bind.parsed, ev)) continue;
          this.triggerDown(bind);
        }
      };
      this.handleKeyUp = (ev) => {
        for (const bind of this.binds.values()) {
          if (!bind.enabled || !bind.held) continue;
          if (bind.parsed.code === ev.code) {
            bind.held = false;
            bind.onRelease?.();
          }
        }
      };
      this.handleMouseDown = (ev) => {
        const typing = this.input.isTypingInInput();
        for (const bind of this.binds.values()) {
          if (!bind.enabled) continue;
          if (typing && !bind.allowWhileTyping) continue;
          if (bind.parsed.mouseButton === null) continue;
          if (bind.parsed.mouseButton === ev.button && bind.parsed.ctrl === ev.ctrlKey && bind.parsed.shift === ev.shiftKey && bind.parsed.alt === ev.altKey && bind.parsed.meta === ev.metaKey) {
            this.triggerDown(bind);
          }
        }
      };
      this.handleMouseUp = (ev) => {
        for (const bind of this.binds.values()) {
          if (!bind.enabled || !bind.held) continue;
          if (bind.parsed.mouseButton === ev.button) {
            bind.held = false;
            bind.onRelease?.();
          }
        }
      };
      this.input = options.input;
      this.storage = options.storage;
      this.events = options.events;
      this.target = options.target ?? (typeof window !== "undefined" ? window : null);
    }
    attach() {
      if (this.attached || !this.target) return;
      this.target.addEventListener("keydown", this.handleKeyDown);
      this.target.addEventListener("keyup", this.handleKeyUp);
      this.target.addEventListener("mousedown", this.handleMouseDown);
      this.target.addEventListener("mouseup", this.handleMouseUp);
      this.attached = true;
    }
    detach() {
      if (!this.attached || !this.target) return;
      this.target.removeEventListener("keydown", this.handleKeyDown);
      this.target.removeEventListener("keyup", this.handleKeyUp);
      this.target.removeEventListener("mousedown", this.handleMouseDown);
      this.target.removeEventListener("mouseup", this.handleMouseUp);
      this.attached = false;
    }
    register(config) {
      const savedCombo = this.storage.get(`keybind:${config.id}`, null);
      const combo = normalizeComboString(savedCombo ?? config.combo);
      this.binds.set(config.id, {
        ...config,
        combo,
        mode: config.mode ?? "press",
        enabled: config.enabled ?? true,
        parsed: parseCombo(combo),
        toggled: false,
        held: false
      });
    }
    unregister(id) {
      this.binds.delete(id);
    }
    rebind(id, newCombo) {
      const bind = this.binds.get(id);
      if (!bind) return;
      const normalized = normalizeComboString(newCombo);
      bind.combo = normalized;
      bind.parsed = parseCombo(normalized);
      this.storage.set(`keybind:${id}`, normalized);
      this.events.emit("keybind:rebound", { id, combo: normalized });
    }
    setEnabled(id, enabled) {
      const bind = this.binds.get(id);
      if (bind) bind.enabled = enabled;
    }
    getBind(id) {
      const b = this.binds.get(id);
      if (!b) return void 0;
      return { id: b.id, combo: b.combo, mode: b.mode, enabled: b.enabled, description: b.description };
    }
    listBinds() {
      return Array.from(this.binds.values()).map((b) => ({
        id: b.id,
        combo: b.combo,
        mode: b.mode,
        enabled: b.enabled,
        description: b.description
      }));
    }
    findConflicts(combo, ignoreId) {
      const norm = normalizeComboString(combo);
      const out = [];
      for (const bind of this.binds.values()) {
        if (bind.id !== ignoreId && bind.combo === norm) {
          out.push(bind.id);
        }
      }
      return out;
    }
    matchesKeyboard(parsed, ev) {
      const codeLower = parsed.code.toLowerCase();
      if (codeLower !== ev.code.toLowerCase()) return false;
      const isShiftKey = codeLower === "shiftleft" || codeLower === "shiftright";
      const isCtrlKey = codeLower === "controlleft" || codeLower === "controlright";
      const isAltKey = codeLower === "altleft" || codeLower === "altright";
      const isMetaKey = codeLower === "metaleft" || codeLower === "metaright";
      return (isCtrlKey || parsed.ctrl === ev.ctrlKey) && (isShiftKey || parsed.shift === ev.shiftKey) && (isAltKey || parsed.alt === ev.altKey) && (isMetaKey || parsed.meta === ev.metaKey);
    }
    triggerDown(bind) {
      if (bind.mode === "toggle") {
        bind.toggled = !bind.toggled;
        bind.onTrigger(bind.toggled);
        this.events.emit("keybind:trigger", { id: bind.id, active: bind.toggled });
        return;
      }
      if (bind.mode === "hold") {
        bind.held = true;
        bind.onTrigger(true);
        this.events.emit("keybind:trigger", { id: bind.id, active: true });
        return;
      }
      bind.onTrigger(true);
      this.events.emit("keybind:trigger", { id: bind.id, active: true });
    }
  };
  function abortableDelay(ms, signal) {
    if (signal.aborted) return Promise.resolve();
    return new Promise((resolve) => {
      const onAbort = () => {
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => {
        signal.removeEventListener("abort", onAbort);
        resolve();
      }, ms);
      signal.addEventListener("abort", onAbort, { once: true });
    });
  }
  var MacroBuilder = class _MacroBuilder {
    constructor() {
      this.steps = [];
    }
    action(fn) {
      this.steps.push(fn);
      return this;
    }
    delay(ms) {
      this.steps.push((ctx) => abortableDelay(ms, ctx.signal));
      return this;
    }
    repeat(count, fn) {
      for (let i = 0; i < count; i++) {
        const sub = new _MacroBuilder();
        fn(sub, i);
        this.steps.push(...sub.build());
      }
      return this;
    }
    waitUntil(predicate, timeoutMs = 5e3, pollMs = 15) {
      this.steps.push(async (ctx) => {
        const deadline = Date.now() + timeoutMs;
        while (!ctx.signal.aborted && !predicate() && Date.now() < deadline) {
          await abortableDelay(pollMs, ctx.signal);
        }
      });
      return this;
    }
    selectItem(itemId) {
      return this.action((ctx) => {
        ctx.actions.selectItem(itemId);
      });
    }
    equipHat(hatId) {
      return this.action((ctx) => {
        ctx.actions.equipHat(hatId);
      });
    }
    attack(angle) {
      return this.action((ctx) => {
        ctx.actions.attack(angle);
      });
    }
    stopAttack() {
      return this.action((ctx) => {
        ctx.actions.stopAttack();
      });
    }
    place(itemId, angle) {
      return this.action((ctx) => {
        ctx.actions.placeItem(itemId, angle);
      });
    }
    aim(angle) {
      return this.action((ctx) => {
        ctx.actions.aim(angle);
      });
    }
    chat(message) {
      return this.action((ctx) => {
        ctx.actions.sendChat(message);
      });
    }
    build() {
      return [...this.steps];
    }
  };
  var MacroEngine = class {
    constructor(options) {
      this.macros = /* @__PURE__ */ new Map();
      this.events = options.events;
      this.actions = options.actions;
    }
    define(name, buildFn, options = {}) {
      const builder = new MacroBuilder();
      buildFn(builder);
      this.macros.set(name, {
        name,
        steps: builder.build(),
        cooldownMs: options.cooldownMs ?? 0,
        concurrency: options.concurrency ?? "ignore",
        lastRunAt: 0,
        controller: null,
        queue: Promise.resolve(),
        generation: 0
      });
    }
    undefine(name) {
      this.cancel(name);
      this.macros.delete(name);
    }
    async run(name, data) {
      const entry = this.macros.get(name);
      if (!entry) throw new Error(`Macro "${name}" is not defined`);
      const now = Date.now();
      if (entry.cooldownMs > 0 && now - entry.lastRunAt < entry.cooldownMs) {
        return;
      }
      if (entry.concurrency === "queue") {
        const gen = entry.generation;
        const chained = entry.queue.then(() => {
          if (entry.generation !== gen) return;
          return this.execute(entry, data);
        });
        entry.queue = chained.catch(() => {
        });
        return chained;
      }
      if (entry.controller) {
        if (entry.concurrency === "ignore") return;
        if (entry.concurrency === "restart") {
          entry.controller.abort();
          entry.controller = null;
        }
      }
      return this.execute(entry, data);
    }
    cancel(name) {
      const entry = this.macros.get(name);
      if (!entry) return;
      entry.generation++;
      if (!entry.controller) return;
      entry.controller.abort();
      entry.controller = null;
      this.events.emit("macro:cancel", { name });
    }
    cancelAll() {
      for (const name of this.macros.keys()) {
        this.cancel(name);
      }
    }
    isRunning(name) {
      return Boolean(this.macros.get(name)?.controller);
    }
    listMacros() {
      return Array.from(this.macros.keys());
    }
    async execute(entry, data) {
      const controller = new AbortController();
      entry.controller = controller;
      entry.lastRunAt = Date.now();
      this.events.emit("macro:start", { name: entry.name });
      const ctx = {
        signal: controller.signal,
        actions: this.actions,
        data
      };
      try {
        for (const step of entry.steps) {
          if (controller.signal.aborted) break;
          await step(ctx);
        }
      } finally {
        if (entry.controller === controller) {
          entry.controller = null;
        }
        this.events.emit("macro:end", { name: entry.name, aborted: controller.signal.aborted });
      }
    }
  };

  // node_modules/sploop.io-api/dist/chunk-OUKL4RUK.mjs
  var OverlayRenderer = class {
    constructor(ctx) {
      this.ctx = ctx;
    }
    clear() {
      this.ctx.clearRect(0, 0, this.ctx.canvas.width, this.ctx.canvas.height);
    }
    worldToScreen(wx, wy, cam) {
      const cx = this.ctx.canvas.width / 2;
      const cy = this.ctx.canvas.height / 2;
      return {
        x: cx + (wx - cam.x) * cam.zoom,
        y: cy + (wy - cam.y) * cam.zoom
      };
    }
    screenToWorld(sx, sy, cam) {
      const cx = this.ctx.canvas.width / 2;
      const cy = this.ctx.canvas.height / 2;
      const zoom = cam.zoom || 1;
      return {
        x: cam.x + (sx - cx) / zoom,
        y: cam.y + (sy - cy) / zoom
      };
    }
    drawLine(x1, y1, x2, y2, style = {}) {
      this.ctx.save();
      this.applyStyle(style);
      this.ctx.beginPath();
      this.ctx.moveTo(x1, y1);
      this.ctx.lineTo(x2, y2);
      this.ctx.stroke();
      this.ctx.restore();
    }
    drawTracer(fromX, fromY, toX, toY, color2 = "#ff4d6d", lineWidth = 2) {
      this.drawLine(fromX, fromY, toX, toY, { color: color2, lineWidth, alpha: 0.85 });
    }
    drawCircle(x, y, radius, style = {}) {
      this.ctx.save();
      this.applyStyle(style);
      this.ctx.beginPath();
      this.ctx.arc(x, y, radius, 0, Math.PI * 2);
      if (style.fill) {
        this.ctx.fillStyle = style.fill;
        this.ctx.fill();
      }
      this.ctx.stroke();
      this.ctx.restore();
    }
    drawRangeRing(x, y, radius, color2 = "rgba(102, 224, 255, 0.7)") {
      this.drawCircle(x, y, radius, { color: color2, lineWidth: 1.5, dash: [6, 4] });
    }
    drawRect(x, y, w, h2, style = {}) {
      this.ctx.save();
      this.applyStyle(style);
      if (style.fill) {
        this.ctx.fillStyle = style.fill;
        this.ctx.fillRect(x, y, w, h2);
      }
      this.ctx.strokeRect(x, y, w, h2);
      this.ctx.restore();
    }
    drawHitbox(x, y, radius, color2 = "#ffd166") {
      this.drawCircle(x, y, radius, { color: color2, lineWidth: 2, alpha: 0.9 });
    }
    drawHealthBar(x, y, width, height, health, maxHealth, fillColor = "#52d17a") {
      const ratio = maxHealth > 0 ? Math.max(0, Math.min(1, health / maxHealth)) : 0;
      this.ctx.save();
      this.ctx.fillStyle = "rgba(0, 0, 0, 0.55)";
      this.ctx.fillRect(x - width / 2, y, width, height);
      this.ctx.fillStyle = fillColor;
      this.ctx.fillRect(x - width / 2, y, width * ratio, height);
      this.ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
      this.ctx.lineWidth = 1;
      this.ctx.strokeRect(x - width / 2, y, width, height);
      this.ctx.restore();
    }
    drawLabel(x, y, text2, options = {}) {
      this.ctx.save();
      this.ctx.font = options.font ?? "600 13px Inter, system-ui, sans-serif";
      this.ctx.textAlign = options.align ?? "center";
      this.ctx.strokeStyle = options.outline ?? "rgba(0, 0, 0, 0.85)";
      this.ctx.lineWidth = 3;
      this.ctx.strokeText(text2, x, y);
      this.ctx.fillStyle = options.color ?? "#ffffff";
      this.ctx.fillText(text2, x, y);
      this.ctx.restore();
    }
    drawCrosshair(x, y, size = 10, color2 = "#ffffff", gap = 3) {
      this.drawLine(x - size, y, x - gap, y, { color: color2, lineWidth: 2 });
      this.drawLine(x + gap, y, x + size, y, { color: color2, lineWidth: 2 });
      this.drawLine(x, y - size, x, y - gap, { color: color2, lineWidth: 2 });
      this.drawLine(x, y + gap, x, y + size, { color: color2, lineWidth: 2 });
    }
    applyStyle(style) {
      if (style.color) this.ctx.strokeStyle = style.color;
      if (style.lineWidth !== void 0) this.ctx.lineWidth = style.lineWidth;
      if (style.alpha !== void 0) this.ctx.globalAlpha = style.alpha;
      if (style.dash && typeof this.ctx.setLineDash === "function") {
        this.ctx.setLineDash(style.dash);
      }
    }
  };
  var CanvasHook = class {
    constructor(options = {}) {
      this.targetCanvas = null;
      this.overlayCanvas = null;
      this.renderer = null;
      this.resizeListener = null;
      this.selector = options.selector ?? "#game-canvas, canvas";
      this.zIndex = options.zIndex ?? 9990;
    }
    attach(selectorOrCanvas) {
      if (typeof document === "undefined") return null;
      if (this.overlayCanvas) return this.renderer;
      let target = null;
      if (typeof selectorOrCanvas === "string") {
        target = document.querySelector(selectorOrCanvas);
      } else if (selectorOrCanvas) {
        target = selectorOrCanvas;
      } else {
        target = document.querySelector(this.selector);
      }
      this.targetCanvas = target;
      const overlay = document.createElement("canvas");
      overlay.setAttribute("data-sploop-overlay", "true");
      overlay.style.position = "fixed";
      overlay.style.top = "0";
      overlay.style.left = "0";
      overlay.style.width = "100vw";
      overlay.style.height = "100vh";
      overlay.style.pointerEvents = "none";
      overlay.style.zIndex = String(this.zIndex);
      document.body.appendChild(overlay);
      this.overlayCanvas = overlay;
      this.syncSize();
      if (typeof window !== "undefined") {
        this.resizeListener = () => this.syncSize();
        window.addEventListener("resize", this.resizeListener);
      }
      const ctx = overlay.getContext("2d");
      this.renderer = ctx ? new OverlayRenderer(ctx) : null;
      return this.renderer;
    }
    detach() {
      if (this.resizeListener && typeof window !== "undefined") {
        window.removeEventListener("resize", this.resizeListener);
        this.resizeListener = null;
      }
      this.overlayCanvas?.remove();
      this.overlayCanvas = null;
      this.targetCanvas = null;
      this.renderer = null;
    }
    syncSize() {
      if (!this.overlayCanvas) return;
      if (this.targetCanvas && this.targetCanvas.width > 0 && this.targetCanvas.height > 0) {
        this.overlayCanvas.width = this.targetCanvas.width;
        this.overlayCanvas.height = this.targetCanvas.height;
      } else if (typeof window !== "undefined") {
        this.overlayCanvas.width = window.innerWidth || 1280;
        this.overlayCanvas.height = window.innerHeight || 720;
      }
    }
    getOverlayCanvas() {
      return this.overlayCanvas;
    }
    getContext() {
      return this.overlayCanvas?.getContext("2d") ?? null;
    }
    getRenderer() {
      return this.renderer;
    }
  };
  var THEME_STYLES = {
    dark: { bg: "rgba(18, 20, 28, 0.88)", fg: "#f3f4f6", border: "rgba(255,255,255,0.12)" },
    light: { bg: "rgba(255, 255, 255, 0.92)", fg: "#111827", border: "rgba(0,0,0,0.12)" },
    glass: { bg: "rgba(15, 23, 42, 0.45)", fg: "#ffffff", border: "rgba(255,255,255,0.22)" }
  };
  var HudManager = class {
    constructor(options) {
      this.host = null;
      this.root = null;
      this.toastContainer = null;
      this.widgets = /* @__PURE__ */ new Map();
      this.widgetCleanups = /* @__PURE__ */ new Map();
      this.toastTimers = /* @__PURE__ */ new Set();
      this.enabled = /* @__PURE__ */ new Set();
      this.storage = options.storage;
      this.useShadowDom = options.useShadowDom ?? true;
      this.theme = options.theme ?? this.storage.get("hud:theme", "glass");
    }
    getRoot() {
      return this.root;
    }
    mount() {
      if (typeof document === "undefined" || this.host) return;
      const host = document.createElement("div");
      host.setAttribute("data-sploop-hud", "true");
      host.style.position = "fixed";
      host.style.inset = "0";
      host.style.pointerEvents = "none";
      host.style.zIndex = "9995";
      document.body.appendChild(host);
      this.host = host;
      const root = this.useShadowDom && typeof host.attachShadow === "function" ? host.attachShadow({ mode: "open" }) : host;
      this.root = root;
      const style = document.createElement("style");
      style.textContent = `:host, * { box-sizing: border-box; font-family: Inter, system-ui, sans-serif; }`;
      root.appendChild(style);
      const toasts = document.createElement("div");
      toasts.setAttribute("data-sploop-toasts", "true");
      toasts.style.position = "fixed";
      toasts.style.top = "16px";
      toasts.style.right = "16px";
      toasts.style.display = "flex";
      toasts.style.flexDirection = "column";
      toasts.style.gap = "8px";
      root.appendChild(toasts);
      this.toastContainer = toasts;
      for (const id of this.enabled) {
        this.createWidgetElement(id);
      }
    }
    unmount() {
      for (const timer of this.toastTimers) {
        clearTimeout(timer);
      }
      this.toastTimers.clear();
      for (const cleanup of this.widgetCleanups.values()) {
        cleanup();
      }
      this.widgetCleanups.clear();
      this.host?.remove();
      this.host = null;
      this.root = null;
      this.toastContainer = null;
      this.widgets.clear();
    }
    setTheme(theme) {
      this.theme = theme;
      this.storage.set("hud:theme", theme);
      for (const el of this.widgets.values()) {
        this.applyTheme(el);
      }
    }
    enableWidget(id) {
      this.enabled.add(id);
      if (this.root && !this.widgets.has(id)) {
        this.createWidgetElement(id);
      }
    }
    disableWidget(id) {
      this.enabled.delete(id);
      const cleanup = this.widgetCleanups.get(id);
      if (cleanup) {
        cleanup();
        this.widgetCleanups.delete(id);
      }
      const el = this.widgets.get(id);
      if (el) {
        el.remove();
        this.widgets.delete(id);
      }
    }
    setWidgetPosition(id, x, y) {
      this.storage.set(`hud:pos:${id}`, { x, y });
      const el = this.widgets.get(id);
      if (el) {
        el.style.left = `${x}px`;
        el.style.top = `${y}px`;
      }
    }
    resetPositions() {
      let idx = 0;
      for (const id of this.widgets.keys()) {
        const y = 16 + idx * 38;
        this.storage.remove(`hud:pos:${id}`);
        const el = this.widgets.get(id);
        if (el) {
          el.style.left = "16px";
          el.style.top = `${y}px`;
        }
        idx++;
      }
    }
    update(metrics) {
      const fpsEl = this.widgets.get("fps");
      if (fpsEl && metrics.fps !== void 0) {
        fpsEl.textContent = `FPS: ${Math.round(metrics.fps)}`;
      }
      const pingEl = this.widgets.get("ping");
      if (pingEl && metrics.ping !== void 0) {
        pingEl.textContent = `Ping: ${Math.round(metrics.ping)} ms`;
      }
      const cpsEl = this.widgets.get("cps");
      if (cpsEl && (metrics.cpsLeft !== void 0 || metrics.cpsRight !== void 0)) {
        cpsEl.textContent = `CPS: ${metrics.cpsLeft ?? 0} | ${metrics.cpsRight ?? 0}`;
      }
      const ksEl = this.widgets.get("keystrokes");
      if (ksEl && metrics.keysDown) {
        const k = metrics.keysDown;
        ksEl.textContent = `[${k.w ? "W" : "w"}] [${k.a ? "A" : "a"}] [${k.s ? "S" : "s"}] [${k.d ? "D" : "d"}] ${k.space ? "[SPACE]" : ""}`;
      }
      const resEl = this.widgets.get("resources");
      if (resEl && metrics.resources) {
        const r = metrics.resources;
        resEl.textContent = `Food ${r.food} | Wood ${r.wood} | Stone ${r.stone} | Gold ${r.gold}`;
      }
      const statsEl = this.widgets.get("stats");
      if (statsEl && metrics.stats) {
        const s = metrics.stats;
        statsEl.textContent = `K/D: ${s.kills}/${s.deaths} (${s.kdRatio.toFixed(1)}) \xB7 Streak: ${s.currentStreak}`;
      }
      const coordsEl = this.widgets.get("coords");
      if (coordsEl && metrics.coords) {
        const c = metrics.coords;
        const nearby = c.nearbyCount !== void 0 ? ` \xB7 Nearby: ${c.nearbyCount}` : "";
        coordsEl.textContent = `Pos: ${Math.round(c.x)}, ${Math.round(c.y)}${nearby}`;
      }
    }
    toast(message, options = {}) {
      if (typeof document === "undefined" || !this.toastContainer) return;
      const item = document.createElement("div");
      item.textContent = message;
      item.style.padding = "8px 14px";
      item.style.borderRadius = "8px";
      item.style.fontSize = "13px";
      item.style.fontWeight = "600";
      this.applyTheme(item);
      this.toastContainer.appendChild(item);
      const duration = options.durationMs ?? 2500;
      const timer = setTimeout(() => {
        this.toastTimers.delete(timer);
        item.remove();
      }, duration);
      this.toastTimers.add(timer);
    }
    createWidgetElement(id) {
      if (!this.root || typeof document === "undefined") return;
      const el = document.createElement("div");
      el.setAttribute("data-sploop-widget", id);
      el.style.position = "fixed";
      el.style.pointerEvents = "auto";
      el.style.cursor = "move";
      el.style.padding = "6px 10px";
      el.style.borderRadius = "8px";
      el.style.fontSize = "12px";
      el.style.fontWeight = "600";
      el.style.userSelect = "none";
      const index = this.widgets.size;
      const savedPos = this.storage.get(`hud:pos:${id}`, {
        x: 16,
        y: 16 + index * 38
      });
      el.style.left = `${savedPos.x}px`;
      el.style.top = `${savedPos.y}px`;
      this.applyTheme(el);
      const cleanup = this.makeDraggable(el, id);
      this.widgetCleanups.set(id, cleanup);
      this.root.appendChild(el);
      this.widgets.set(id, el);
    }
    applyTheme(el) {
      const t = THEME_STYLES[this.theme];
      el.style.background = t.bg;
      el.style.color = t.fg;
      el.style.border = `1px solid ${t.border}`;
    }
    makeDraggable(el, id) {
      let dragging = false;
      let offsetX = 0;
      let offsetY = 0;
      const onMouseDown = (ev) => {
        dragging = true;
        offsetX = ev.clientX - el.offsetLeft;
        offsetY = ev.clientY - el.offsetTop;
      };
      const onMouseMove = (ev) => {
        if (!dragging) return;
        const x = Math.max(0, ev.clientX - offsetX);
        const y = Math.max(0, ev.clientY - offsetY);
        el.style.left = `${x}px`;
        el.style.top = `${y}px`;
      };
      const onMouseUp = () => {
        if (!dragging) return;
        dragging = false;
        this.storage.set(`hud:pos:${id}`, {
          x: parseInt(el.style.left, 10) || 0,
          y: parseInt(el.style.top, 10) || 0
        });
      };
      el.addEventListener("mousedown", onMouseDown);
      if (typeof window !== "undefined") {
        window.addEventListener("mousemove", onMouseMove);
        window.addEventListener("mouseup", onMouseUp);
      }
      return () => {
        el.removeEventListener("mousedown", onMouseDown);
        if (typeof window !== "undefined") {
          window.removeEventListener("mousemove", onMouseMove);
          window.removeEventListener("mouseup", onMouseUp);
        }
      };
    }
  };
  var MenuBuilder = class {
    constructor(options) {
      this.sections = [];
      this.host = null;
      this.panel = null;
      this.shadow = null;
      this.openState = false;
      this.activeCaptureCleanup = null;
      this.storage = options.storage;
      this.title = options.title ?? "SploopAPI Settings";
      this.useShadowDom = options.useShadowDom ?? true;
    }
    getRoot() {
      return this.shadow ?? this.panel;
    }
    addSection(section) {
      this.sections.push(section);
      if (this.panel) {
        this.render();
      }
    }
    mount() {
      if (typeof document === "undefined" || this.host) return;
      const host = document.createElement("div");
      host.setAttribute("data-sploop-menu", "true");
      document.body.appendChild(host);
      this.host = host;
      const container = this.useShadowDom && typeof host.attachShadow === "function" ? this.shadow = host.attachShadow({ mode: "open" }) : host;
      const panel = document.createElement("div");
      panel.style.position = "fixed";
      panel.style.top = "50%";
      panel.style.left = "50%";
      panel.style.transform = "translate(-50%, -50%)";
      panel.style.width = "360px";
      panel.style.maxHeight = "75vh";
      panel.style.overflowY = "auto";
      panel.style.background = "rgba(18, 20, 28, 0.94)";
      panel.style.color = "#f3f4f6";
      panel.style.border = "1px solid rgba(255,255,255,0.14)";
      panel.style.borderRadius = "12px";
      panel.style.padding = "16px";
      panel.style.zIndex = "9999";
      panel.style.fontFamily = "Inter, system-ui, sans-serif";
      panel.style.display = this.openState ? "block" : "none";
      container.appendChild(panel);
      this.panel = panel;
      this.render();
    }
    unmount() {
      this.clearCapture();
      this.host?.remove();
      this.host = null;
      this.panel = null;
      this.shadow = null;
      this.openState = false;
    }
    open() {
      this.openState = true;
      if (this.panel) this.panel.style.display = "block";
    }
    close() {
      this.openState = false;
      if (this.panel) this.panel.style.display = "none";
    }
    toggle() {
      if (this.openState) this.close();
      else this.open();
    }
    isOpen() {
      return this.openState;
    }
    clearCapture() {
      this.activeCaptureCleanup?.();
      this.activeCaptureCleanup = null;
    }
    render() {
      if (!this.panel || typeof document === "undefined") return;
      this.clearCapture();
      this.panel.innerHTML = "";
      const header = document.createElement("div");
      header.style.fontWeight = "700";
      header.style.fontSize = "15px";
      header.style.marginBottom = "12px";
      header.textContent = this.title;
      this.panel.appendChild(header);
      for (const section of this.sections) {
        const secEl = document.createElement("div");
        secEl.style.marginBottom = "14px";
        const secTitle = document.createElement("div");
        secTitle.textContent = section.title;
        secTitle.style.fontSize = "12px";
        secTitle.style.textTransform = "uppercase";
        secTitle.style.opacity = "0.7";
        secTitle.style.marginBottom = "8px";
        secEl.appendChild(secTitle);
        for (const ctrl of section.controls) {
          secEl.appendChild(this.renderControl(ctrl));
        }
        this.panel.appendChild(secEl);
      }
    }
    renderControl(ctrl) {
      const row = document.createElement("div");
      row.style.display = "flex";
      row.style.alignItems = "center";
      row.style.justifyContent = "space-between";
      row.style.marginBottom = "8px";
      row.style.fontSize = "13px";
      if (ctrl.type === "divider") {
        row.style.borderTop = "1px solid rgba(255,255,255,0.1)";
        row.style.paddingTop = "6px";
        if (ctrl.label) row.textContent = ctrl.label;
        return row;
      }
      if (ctrl.type === "button") {
        const btn = document.createElement("button");
        btn.textContent = ctrl.label;
        btn.style.width = "100%";
        btn.style.padding = "6px 10px";
        btn.style.borderRadius = "6px";
        btn.style.cursor = "pointer";
        btn.addEventListener("click", () => ctrl.onClick());
        row.appendChild(btn);
        return row;
      }
      const label = document.createElement("label");
      label.textContent = ctrl.label;
      row.appendChild(label);
      const storageKey = `menu:${ctrl.key}`;
      if (ctrl.type === "toggle") {
        const input = document.createElement("input");
        input.type = "checkbox";
        input.setAttribute("data-sploop-control", ctrl.key);
        input.checked = this.storage.get(storageKey, ctrl.defaultValue);
        input.addEventListener("change", () => {
          this.storage.set(storageKey, input.checked);
          ctrl.onChange?.(input.checked);
        });
        row.appendChild(input);
      } else if (ctrl.type === "slider") {
        const input = document.createElement("input");
        input.type = "range";
        input.setAttribute("data-sploop-control", ctrl.key);
        input.min = String(ctrl.min);
        input.max = String(ctrl.max);
        input.step = String(ctrl.step ?? 1);
        input.value = String(this.storage.get(storageKey, ctrl.defaultValue));
        input.addEventListener("input", () => {
          const val = Number(input.value);
          this.storage.set(storageKey, val);
          ctrl.onChange?.(val);
        });
        row.appendChild(input);
      } else if (ctrl.type === "select") {
        const select2 = document.createElement("select");
        select2.setAttribute("data-sploop-control", ctrl.key);
        const current = this.storage.get(storageKey, ctrl.defaultValue);
        for (const opt of ctrl.options) {
          const o = document.createElement("option");
          o.value = opt;
          o.textContent = opt;
          o.selected = opt === current;
          select2.appendChild(o);
        }
        select2.addEventListener("change", () => {
          this.storage.set(storageKey, select2.value);
          ctrl.onChange?.(select2.value);
        });
        row.appendChild(select2);
      } else if (ctrl.type === "color" || ctrl.type === "text") {
        const input = document.createElement("input");
        input.type = ctrl.type;
        input.setAttribute("data-sploop-control", ctrl.key);
        input.value = this.storage.get(storageKey, ctrl.defaultValue);
        input.addEventListener("change", () => {
          this.storage.set(storageKey, input.value);
          ctrl.onChange?.(input.value);
        });
        row.appendChild(input);
      } else if (ctrl.type === "keybind") {
        const btn = document.createElement("button");
        btn.setAttribute("data-sploop-control", ctrl.key);
        btn.textContent = this.storage.get(storageKey, ctrl.defaultValue);
        btn.addEventListener("click", () => {
          this.clearCapture();
          btn.textContent = "Press key...";
          const capture = (ev) => {
            ev.preventDefault();
            const parts = [];
            if (ev.ctrlKey) parts.push("Ctrl");
            if (ev.shiftKey) parts.push("Shift");
            if (ev.altKey) parts.push("Alt");
            parts.push(ev.code);
            const combo = parts.join("+");
            btn.textContent = combo;
            this.storage.set(storageKey, combo);
            ctrl.onChange?.(combo);
            this.clearCapture();
          };
          window.addEventListener("keydown", capture, true);
          this.activeCaptureCleanup = () => window.removeEventListener("keydown", capture, true);
        });
        row.appendChild(btn);
      }
      return row;
    }
  };
  var PRESET_TONES = {
    kill: { freq: 880, durationMs: 110, wave: "triangle" },
    hit: { freq: 320, durationMs: 60, wave: "square" },
    lowHealth: { freq: 220, durationMs: 180, wave: "sawtooth" },
    toggle: { freq: 520, durationMs: 55, wave: "sine" },
    success: { freq: 720, durationMs: 120, wave: "sine" },
    error: { freq: 180, durationMs: 150, wave: "sawtooth" }
  };
  var SoundManager = class {
    constructor(options) {
      this.ctx = null;
      this.storage = options.storage;
      this.volume = options.volume ?? this.storage.get("sound:volume", 0.5);
      this.muted = this.storage.get("sound:muted", false);
    }
    setVolume(volume) {
      this.volume = Math.max(0, Math.min(1, volume));
      this.storage.set("sound:volume", this.volume);
    }
    getVolume() {
      return this.volume;
    }
    setMuted(muted) {
      this.muted = muted;
      this.storage.set("sound:muted", muted);
    }
    isMuted() {
      return this.muted;
    }
    play(preset) {
      const tone = PRESET_TONES[preset];
      this.playBeep(tone.freq, tone.durationMs, tone.wave);
    }
    playBeep(frequency = 440, durationMs = 100, type = "sine") {
      if (this.muted || this.volume <= 0) return;
      if (typeof window === "undefined") return;
      const AudioCtx = window.AudioContext ?? window.webkitAudioContext;
      if (!AudioCtx) return;
      try {
        if (!this.ctx) {
          this.ctx = new AudioCtx();
        }
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = type;
        osc.frequency.value = frequency;
        gain.gain.value = this.volume * 0.25;
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start();
        osc.stop(this.ctx.currentTime + durationMs / 1e3);
      } catch {
      }
    }
    playUrl(url) {
      if (this.muted || this.volume <= 0 || typeof Audio === "undefined") return;
      try {
        const audio = new Audio(url);
        audio.volume = this.volume;
        void audio.play();
      } catch {
      }
    }
    destroy() {
      if (this.ctx && typeof this.ctx.close === "function") {
        void this.ctx.close();
      }
      this.ctx = null;
    }
  };
  var ThemeManager = class {
    constructor(options) {
      this.styleEl = null;
      this.storage = options.storage;
      this.transparentUi = this.storage.get("theme:transparentUi", false);
      this.hideClutter = this.storage.get("theme:hideClutter", false);
      this.customCss = this.storage.get("theme:customCss", "");
      this.gameZoom = this.storage.get("theme:gameZoom", 1);
      this.crosshair = this.storage.get("theme:crosshair", {
        style: "none",
        color: "#ffffff",
        size: 10
      });
    }
    setTransparentUi(enabled) {
      this.transparentUi = enabled;
      this.storage.set("theme:transparentUi", enabled);
      this.applyStyles();
    }
    setHideClutter(enabled) {
      this.hideClutter = enabled;
      this.storage.set("theme:hideClutter", enabled);
      this.applyStyles();
    }
    setGameZoom(scale) {
      this.gameZoom = Math.max(0.5, Math.min(2, scale));
      this.storage.set("theme:gameZoom", this.gameZoom);
      this.applyStyles();
    }
    setCustomCrosshair(style, color2 = "#ffffff", size = 10) {
      this.crosshair = { style, color: color2, size };
      this.storage.set("theme:crosshair", this.crosshair);
    }
    getCrosshairConfig() {
      return { ...this.crosshair };
    }
    setCustomCss(css) {
      this.customCss = css;
      this.storage.set("theme:customCss", css);
      this.applyStyles();
    }
    applyStyles() {
      if (typeof document === "undefined") return;
      const chunks = [];
      if (this.transparentUi) {
        chunks.push(
          `#hat-menu, #clan-menu, #homepage, .menu-panel { background: rgba(15, 20, 18, 0.55) !important; backdrop-filter: blur(8px); }`
        );
      }
      if (this.hideClutter) {
        chunks.push(
          `#promo-banner, .ad-container, .adsbygoogle { display: none !important; } body { overflow: hidden; }`
        );
      }
      if (this.gameZoom !== 1) {
        chunks.push(`#game-canvas { transform: scale(${this.gameZoom}); transform-origin: center center; }`);
      }
      if (this.customCss.trim()) {
        chunks.push(this.customCss);
      }
      if (chunks.length === 0) {
        this.styleEl?.remove();
        this.styleEl = null;
        return;
      }
      if (!this.styleEl) {
        this.styleEl = document.createElement("style");
        this.styleEl.setAttribute("data-sploop-theme", "true");
        (document.head ?? document.body).appendChild(this.styleEl);
      }
      this.styleEl.textContent = chunks.join("\n");
    }
    destroy() {
      this.styleEl?.remove();
      this.styleEl = null;
    }
  };

  // node_modules/sploop.io-api/dist/chunk-3Y3LDA3D.mjs
  var TargetSelector = class {
    constructor(world) {
      this.world = world;
    }
    selectAll(filter = {}) {
      const me = this.world.getLocalPlayer();
      const excludeSelf = filter.excludeSelf ?? true;
      const excludeClan = filter.excludeClan ?? true;
      const allowedTypes = filter.types ? new Set(filter.types) : null;
      const candidates = this.world.getEntities().filter((e) => {
        if (excludeSelf && me.id !== null && e.id === me.id) return false;
        if (excludeClan && me.clanId && e.clanId && e.clanId === me.clanId) return false;
        if (allowedTypes && !allowedTypes.has(e.type)) return false;
        if (filter.maxRange !== void 0) {
          const dist = Math.hypot(e.x - me.x, e.y - me.y);
          if (dist > filter.maxRange) return false;
        }
        if (filter.predicate && !filter.predicate(e)) return false;
        return true;
      });
      const scored = candidates.map((entity) => {
        const dist = Math.hypot(entity.x - me.x, entity.y - me.y);
        let score;
        if (filter.scorer) {
          score = filter.scorer(entity, dist);
        } else if (filter.sortBy === "lowestHealth") {
          score = entity.health ?? Infinity;
        } else if (filter.sortBy === "highestHealth") {
          score = -(entity.health ?? 0);
        } else {
          score = dist;
        }
        return { entity, score };
      });
      scored.sort((a, b) => a.score - b.score);
      return scored.map((s) => s.entity);
    }
    select(filter = {}) {
      return this.selectAll(filter)[0];
    }
  };
  var CommandRouter = class {
    constructor(options = {}) {
      this.commands = /* @__PURE__ */ new Map();
      this.aliases = /* @__PURE__ */ new Map();
      this.lastUsed = /* @__PURE__ */ new Map();
      this.prefix = options.prefix ?? "!";
      this.getLocalPlayerId = options.getLocalPlayerId ?? (() => null);
      this.isClanMate = options.isClanMate ?? (() => false);
      this.whitelist = new Set(options.whitelistIds ?? []);
    }
    register(def) {
      const key = def.name.toLowerCase();
      this.commands.set(key, def);
      for (const alias of def.aliases ?? []) {
        this.aliases.set(alias.toLowerCase(), key);
      }
    }
    unregister(name) {
      const key = name.toLowerCase();
      const existing = this.commands.get(key);
      if (!existing) return;
      this.commands.delete(key);
      for (const alias of existing.aliases ?? []) {
        this.aliases.delete(alias.toLowerCase());
      }
    }
    addToWhitelist(playerId) {
      this.whitelist.add(playerId);
    }
    handleMessage(message) {
      const text2 = message.text.trim();
      if (!text2.startsWith(this.prefix)) return false;
      const parts = text2.slice(this.prefix.length).trim().split(/\s+/).filter(Boolean);
      if (parts.length === 0) return false;
      const rawCmd = parts[0].toLowerCase();
      const resolved = this.commands.has(rawCmd) ? rawCmd : this.aliases.get(rawCmd);
      if (!resolved) return false;
      const def = this.commands.get(resolved);
      if (!this.isAuthorized(def.permission ?? "all", message.senderId)) {
        return false;
      }
      const now = Date.now();
      const cooldown = def.cooldownMs ?? 0;
      const prev = this.lastUsed.get(resolved) ?? 0;
      if (cooldown > 0 && now - prev < cooldown) {
        return false;
      }
      this.lastUsed.set(resolved, now);
      def.handler(parts.slice(1), message);
      return true;
    }
    getHelpText() {
      return Array.from(this.commands.values()).map((c) => `${this.prefix}${c.name}${c.description ? ` - ${c.description}` : ""}`).join("\n");
    }
    isAuthorized(permission, senderId) {
      if (permission === "all") return true;
      const localId = this.getLocalPlayerId();
      if (permission === "self") return localId !== null && senderId === localId;
      if (permission === "clan") {
        return localId !== null && senderId === localId || this.isClanMate(senderId);
      }
      if (permission === "whitelist") {
        return localId !== null && senderId === localId || this.whitelist.has(senderId);
      }
      return false;
    }
  };

  // node_modules/sploop.io-api/dist/chunk-RX6QLQIZ.mjs
  var Vec2 = class _Vec2 {
    constructor(x = 0, y = 0) {
      this.x = x;
      this.y = y;
    }
    static fromAngle(radians, length = 1) {
      return new _Vec2(Math.cos(radians) * length, Math.sin(radians) * length);
    }
    add(other) {
      return new _Vec2(this.x + other.x, this.y + other.y);
    }
    sub(other) {
      return new _Vec2(this.x - other.x, this.y - other.y);
    }
    scale(scalar) {
      return new _Vec2(this.x * scalar, this.y * scalar);
    }
    length() {
      return Math.hypot(this.x, this.y);
    }
    normalize() {
      const len = this.length();
      return len === 0 ? new _Vec2(0, 0) : new _Vec2(this.x / len, this.y / len);
    }
    distanceTo(other) {
      return Math.hypot(other.x - this.x, other.y - this.y);
    }
    angleTo(other) {
      return Math.atan2(other.y - this.y, other.x - this.x);
    }
    dot(other) {
      return this.x * other.x + this.y * other.y;
    }
    lerp(other, t) {
      return new _Vec2(this.x + (other.x - this.x) * t, this.y + (other.y - this.y) * t);
    }
    clone() {
      return new _Vec2(this.x, this.y);
    }
  };
  var GameMath = {
    normalizeAngle(angle) {
      let a = angle % (Math.PI * 2);
      if (a > Math.PI) a -= Math.PI * 2;
      if (a <= -Math.PI) a += Math.PI * 2;
      return a;
    },
    angleDiff(from, to) {
      return GameMath.normalizeAngle(to - from);
    },
    predictPosition(targetPos, targetVel, projectileSpeed, origin) {
      if (projectileSpeed <= 0) return targetPos.clone();
      const dist = origin.distanceTo(targetPos);
      const travelTime = dist / projectileSpeed;
      return targetPos.add(targetVel.scale(travelTime));
    },
    circlesOverlap(a, b) {
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      return dist < a.radius + b.radius;
    },
    computeAvoidanceVector(position, obstacles, selfRadius = 25, margin = 20) {
      let avoidX = 0;
      let avoidY = 0;
      for (const obs of obstacles) {
        const dx = position.x - obs.x;
        const dy = position.y - obs.y;
        const dist = Math.hypot(dx, dy);
        const minClearance = obs.radius + selfRadius + margin;
        if (dist < minClearance) {
          const push = (minClearance - dist) / Math.max(minClearance, 1);
          const nx = dist === 0 ? 1 : dx / dist;
          const ny = dist === 0 ? 0 : dy / dist;
          avoidX += nx * push;
          avoidY += ny * push;
        }
      }
      return new Vec2(avoidX, avoidY);
    }
  };
  var StateMachine = class {
    constructor() {
      this.states = /* @__PURE__ */ new Map();
      this.current = null;
    }
    addState(config) {
      this.states.set(config.name, config);
      return this;
    }
    setState(name, ctx) {
      const next = this.states.get(name);
      if (!next) {
        throw new Error(`State "${name}" is not registered`);
      }
      if (this.current?.name === next.name) return;
      this.current?.onExit?.(ctx);
      this.current = next;
      this.current.onEnter?.(ctx);
    }
    getCurrentState() {
      return this.current?.name ?? null;
    }
    tick(dt, ctx) {
      if (!this.current) return;
      const nextState = this.current.onTick(dt, ctx);
      if (typeof nextState === "string" && nextState !== this.current.name) {
        this.setState(nextState, ctx);
      }
    }
    stop(ctx) {
      if (this.current && ctx !== void 0) {
        this.current.onExit?.(ctx);
      }
      this.current = null;
    }
  };

  // node_modules/sploop.io-api/dist/chunk-2PO5ZFDA.mjs
  var Presets = class {
    constructor(host) {
      this.counter = 0;
      this.host = host;
    }
    /**
     * Enables a complete legit HUD with sensible default widgets and theme.
     *
     * @example
     * ```ts
     * api.presets.legitHud({ theme: "glass", widgets: ["fps", "ping", "cps", "stats"] });
     * ```
     */
    legitHud(options = {}) {
      const widgets = options.widgets ?? [
        "fps",
        "ping",
        "cps",
        "keystrokes",
        "resources",
        "stats"
      ];
      let enabled = true;
      if (options.theme) this.host.hud.setTheme(options.theme);
      for (const w of widgets) this.host.hud.enableWidget(w);
      if (options.toastMessage) this.host.hud.toast(options.toastMessage);
      return {
        enable: () => {
          enabled = true;
          for (const w of widgets) this.host.hud.enableWidget(w);
        },
        disable: () => {
          enabled = false;
          for (const w of widgets) this.host.hud.disableWidget(w);
        },
        isEnabled: () => enabled,
        destroy: () => {
          enabled = false;
          for (const w of widgets) this.host.hud.disableWidget(w);
        }
      };
    }
    /**
     * Automatically uses food whenever local player health drops below `threshold`.
     *
     * @example
     * ```ts
     * const heal = api.presets.autoHeal({ threshold: 70, itemName: "Cookie" });
     * ```
     */
    autoHeal(options = {}) {
      const threshold = options.threshold ?? 75;
      const itemName = options.itemName ?? "Apple";
      const cooldownMs = options.cooldownMs ?? 120;
      const item = this.host.data.getItemByName(itemName);
      if (!item) throw new Error(`Unknown food item "${itemName}"`);
      let enabled = true;
      let lastHeal = 0;
      const tryHeal = () => {
        if (!enabled) return;
        const player = this.host.world.getLocalPlayer();
        if (!player.alive || player.health >= threshold) return;
        const now = Date.now();
        if (cooldownMs > 0 && now - lastHeal < cooldownMs) return;
        lastHeal = now;
        this.host.actions.placeItem(item.id);
        if (options.soundAlert) this.host.sound.play("lowHealth");
      };
      const offDamage = this.host.events.on("player:damage", tryHeal);
      const offTick = this.host.events.on("tick", tryHeal);
      return {
        enable: () => {
          enabled = true;
        },
        disable: () => {
          enabled = false;
        },
        isEnabled: () => enabled,
        destroy: () => {
          enabled = false;
          offDamage();
          offTick();
        }
      };
    }
    /**
     * Binds a single key to place an item (Spike, Trap, Boost Pad, etc.) and
     * optionally switch back to your main weapon after a short delay.
     *
     * @example
     * ```ts
     * api.presets.quickPlace({ key: "KeyV", itemName: "Spike", switchBackTo: "Katana" });
     * ```
     */
    quickPlace(options) {
      const item = this.host.data.getItemByName(options.itemName);
      if (!item) throw new Error(`Unknown item "${options.itemName}"`);
      const backWeapon = options.switchBackTo ? this.host.data.getItemByName(options.switchBackTo) : void 0;
      const delayMs = options.delayMs ?? 45;
      const cooldownMs = options.cooldownMs ?? 120;
      const id = `preset:quickplace:${++this.counter}`;
      this.host.macros.define(
        id,
        (b) => {
          b.place(item.id);
          if (backWeapon) {
            b.delay(delayMs).selectItem(backWeapon.id);
          }
        },
        { cooldownMs, concurrency: "ignore" }
      );
      let enabled = true;
      this.host.keybinds.register({
        id,
        combo: options.key,
        mode: "press",
        description: `Quick place ${item.name}`,
        onTrigger: () => {
          if (enabled) void this.host.macros.run(id);
        }
      });
      return {
        enable: () => {
          enabled = true;
          this.host.keybinds.setEnabled(id, true);
        },
        disable: () => {
          enabled = false;
          this.host.keybinds.setEnabled(id, false);
        },
        isEnabled: () => enabled,
        destroy: () => {
          enabled = false;
          this.host.keybinds.unregister(id);
          this.host.macros.undefine(id);
        }
      };
    }
    /**
     * Registers hotkeys to swap between hats instantaneously.
     *
     * @example
     * ```ts
     * api.presets.hatSwapper({ binds: { KeyB: "Berserker", KeyC: "Crystal Gear" }, toast: true });
     * ```
     */
    hatSwapper(options) {
      const bindIds = [];
      let enabled = true;
      for (const [combo, hatName] of Object.entries(options.binds)) {
        const hat = this.host.data.getHatByName(hatName);
        if (!hat) throw new Error(`Unknown hat "${hatName}"`);
        const id = `preset:hat:${++this.counter}`;
        bindIds.push(id);
        this.host.keybinds.register({
          id,
          combo,
          mode: "press",
          description: `Equip ${hat.name}`,
          onTrigger: () => {
            if (!enabled) return;
            this.host.actions.equipHat(hat.id);
            if (options.toast) this.host.hud.toast(`Equipped ${hat.name}`);
          }
        });
      }
      return {
        enable: () => {
          enabled = true;
          for (const id of bindIds) this.host.keybinds.setEnabled(id, true);
        },
        disable: () => {
          enabled = false;
          for (const id of bindIds) this.host.keybinds.setEnabled(id, false);
        },
        isEnabled: () => enabled,
        destroy: () => {
          enabled = false;
          for (const id of bindIds) this.host.keybinds.unregister(id);
        }
      };
    }
    /**
     * Draws tracers, hitboxes, health bars, names, and an optional weapon range
     * ring on the transparent overlay canvas every frame.
     */
    espOverlay(options = {}) {
      const tracers = options.tracers ?? true;
      const hitboxes = options.hitboxes ?? true;
      const healthBars = options.healthBars ?? true;
      const showNames = options.showNames ?? true;
      const enemyColor = options.enemyColor ?? "#ff4d6d";
      const allyColor = options.allyColor ?? "#52c47d";
      const zoom = options.zoom ?? 1;
      let enabled = true;
      const offRender = this.host.events.on("render", () => {
        if (!enabled) return;
        const renderer = this.host.canvas.getRenderer();
        if (!renderer) return;
        const me = this.host.world.getLocalPlayer();
        const cam = { x: me.x, y: me.y, zoom };
        const center = renderer.worldToScreen(me.x, me.y, cam);
        if (options.rangeRing) {
          renderer.drawRangeRing(center.x, center.y, options.rangeRing * zoom);
        }
        for (const entity of this.host.world.getPlayers()) {
          if (entity.id === me.id) continue;
          const isAlly2 = Boolean(me.clanId && entity.clanId === me.clanId);
          const color2 = isAlly2 ? allyColor : enemyColor;
          const pos = renderer.worldToScreen(entity.x, entity.y, cam);
          if (tracers) renderer.drawTracer(center.x, center.y, pos.x, pos.y, color2);
          if (hitboxes) renderer.drawHitbox(pos.x, pos.y, (entity.radius ?? 28) * zoom, color2);
          if (healthBars && entity.health !== void 0 && entity.maxHealth) {
            renderer.drawHealthBar(pos.x, pos.y - 42, 56, 6, entity.health, entity.maxHealth, color2);
          }
          if (showNames && entity.name) {
            renderer.drawLabel(pos.x, pos.y - 48, entity.name, { color: color2 });
          }
        }
      });
      return {
        enable: () => {
          enabled = true;
        },
        disable: () => {
          enabled = false;
        },
        isEnabled: () => enabled,
        destroy: () => {
          enabled = false;
          offRender();
        }
      };
    }
    /**
     * Automatically respawns with the configured nickname after death.
     */
    autoRespawn(options) {
      const delayMs = options.delayMs ?? 350;
      const skin = options.skin ?? 0;
      let enabled = true;
      let timer = null;
      const offDeath = this.host.events.on("player:death", () => {
        if (!enabled) return;
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          timer = null;
          if (enabled) this.host.actions.spawn(options.name, skin);
        }, delayMs);
      });
      return {
        enable: () => {
          enabled = true;
        },
        disable: () => {
          enabled = false;
          if (timer) {
            clearTimeout(timer);
            timer = null;
          }
        },
        isEnabled: () => enabled,
        destroy: () => {
          enabled = false;
          if (timer) {
            clearTimeout(timer);
            timer = null;
          }
          offDeath();
        }
      };
    }
    /**
     * Sets up a finite-state-machine combat & healing assistant toggled via chat command.
     */
    combatBot(options = {}) {
      const cmdName = options.triggerCommand ?? "bot";
      const attackRange = options.attackRange ?? 420;
      const healThreshold = options.healThreshold ?? 55;
      const food = this.host.data.getItemByName(options.foodItem ?? "Apple");
      let enabled = options.startEnabled ?? false;
      const fsm = new StateMachine().addState({
        name: "idle",
        onTick(_dt, ctx) {
          const target = ctx.targets.select({ types: ["player"], excludeClan: true, maxRange: attackRange });
          if (target) return "engage";
        }
      }).addState({
        name: "engage",
        onTick(_dt, ctx) {
          const me = ctx.world.getLocalPlayer();
          if (food && me.health < healThreshold) return "heal";
          const target = ctx.targets.select({ types: ["player"], excludeClan: true, maxRange: attackRange });
          if (!target) return "idle";
          const angle = new Vec2(me.x, me.y).angleTo(target);
          ctx.actions.aim(angle);
          ctx.actions.move(angle);
          ctx.actions.attack(angle);
        }
      }).addState({
        name: "heal",
        onEnter(ctx) {
          if (food) ctx.actions.placeItem(food.id);
        },
        onTick(_dt, ctx) {
          if (ctx.world.getLocalPlayer().health >= Math.min(95, healThreshold + 25)) {
            return "idle";
          }
        }
      });
      fsm.setState("idle", this.host);
      this.host.commands.register({
        name: cmdName,
        permission: "self",
        description: "Toggle combat bot assistant (on/off)",
        handler: ([arg]) => {
          enabled = arg === "off" ? false : arg === "on" ? true : !enabled;
          this.host.hud.toast(`Combat Bot ${enabled ? "ON" : "OFF"}`);
        }
      });
      const offTick = this.host.events.on("tick", (payload) => {
        if (!enabled) return;
        const dt = payload?.dt ?? 16;
        fsm.tick(dt, this.host);
      });
      return {
        enable: () => {
          enabled = true;
        },
        disable: () => {
          enabled = false;
        },
        isEnabled: () => enabled,
        destroy: () => {
          enabled = false;
          offTick();
          this.host.commands.unregister(cmdName);
          fsm.stop(this.host);
        }
      };
    }
  };

  // node_modules/sploop.io-api/dist/index.mjs
  var _SploopAPI = class _SploopAPI2 {
    constructor(options = {}) {
      this.version = _SploopAPI2.VERSION;
      this.started = false;
      this.unsubs = [];
      this.autoMountUi = options.autoMountUi ?? true;
      this.menuToggleKey = options.menuToggleKey ?? "ShiftRight";
      this.events = new EventBus();
      this.storage = new StorageManager(options.namespace ?? "sploop-api");
      this.loop = new LoopManager();
      this.mods = new ModManager({ events: this.events, storage: this.storage });
      this.stats = new StatsTracker({ events: this.events, storage: this.storage });
      this.data = new GameData();
      this.packets = new PacketRegistry(options.packetOverrides);
      this.codec = new PacketCodec(this.packets);
      this.socket = new SocketHook({
        events: this.events,
        codec: this.codec,
        packets: this.packets,
        defaultFormat: options.packetFormat ?? "binary",
        maxPps: options.maxPps ?? 60,
        urlFilter: options.socketUrlFilter
      });
      this.world = new WorldState(this.events, {
        getLastPingSentAt: () => this.socket.getLastPingSentAt()
      });
      this.actions = new GameActions(this.socket, this.packets, this.world);
      this.debugger = new PacketDebugger({ events: this.events });
      this.input = new InputManager({ chatSelectors: options.selectors?.chat });
      this.keybinds = new KeybindManager({
        input: this.input,
        storage: this.storage,
        events: this.events
      });
      this.macros = new MacroEngine({ events: this.events, actions: this.actions });
      this.canvas = new CanvasHook({ selector: options.selectors?.canvas });
      this.hud = new HudManager({
        storage: this.storage,
        theme: options.hudTheme,
        useShadowDom: options.useShadowDom ?? true
      });
      this.menu = new MenuBuilder({
        storage: this.storage,
        useShadowDom: options.useShadowDom ?? true
      });
      this.sound = new SoundManager({ storage: this.storage });
      this.theme = new ThemeManager({ storage: this.storage });
      this.targets = new TargetSelector(this.world);
      this.commands = new CommandRouter({
        prefix: options.commandPrefix ?? "!",
        getLocalPlayerId: () => this.world.getLocalPlayer().id,
        isClanMate: (senderId) => {
          const entity = this.world.getEntity(senderId);
          return this.world.isAlly(entity);
        }
      });
      this.presets = new Presets(this);
    }
    /**
     * Runs a quick live health/diagnostic check on the SDK instance (useful from DevTools console).
     */
    selfTest() {
      return {
        version: this.version,
        started: this.started,
        socketHooked: this.socket.isHooked(),
        socketConnected: this.socket.isConnected(),
        serverUrl: this.socket.getServerUrl(),
        pps: this.socket.getPps(),
        entitiesTracked: this.world.getEntities().length,
        biome: this.world.getBiome(),
        ping: this.world.getPing(),
        fps: this.loop.getFps(),
        modsCount: this.mods.listMods().length,
        keybindsCount: this.keybinds.listBinds().length,
        macrosCount: this.macros.listMacros().length
      };
    }
    /**
     * Creates a fluent `ModBuilder` to define settings, keybinds, macros,
     * HUD widgets, commands, and tick/render hooks in one chain.
     */
    createMod(id, name, version = "1.0.0") {
      return new ModBuilder(this, id, name, version);
    }
    start() {
      if (this.started) return this;
      this.started = true;
      this.world.attach();
      this.stats.attach();
      this.socket.hook();
      this.input.attach();
      this.keybinds.attach();
      if (this.autoMountUi && typeof document !== "undefined") {
        this.canvas.attach();
        this.hud.mount();
        this.menu.mount();
        this.theme.applyStyles();
      }
      this.keybinds.register({
        id: "__sploop_menu_toggle__",
        combo: this.menuToggleKey,
        mode: "press",
        description: "Toggle SploopAPI Settings Menu",
        onTrigger: () => this.menu.toggle()
      });
      this.unsubs.push(
        this.loop.onTick((dt, now) => {
          this.events.emit("tick", { dt, now });
          this.mods.tick(dt);
          const me = this.world.getLocalPlayer();
          const statsSnap = this.stats.getSnapshot();
          this.hud.update({
            fps: this.loop.getFps(),
            ping: this.world.getPing(),
            cpsLeft: this.input.getCps(0),
            cpsRight: this.input.getCps(2),
            keysDown: {
              w: this.input.isKeyDown("KeyW"),
              a: this.input.isKeyDown("KeyA"),
              s: this.input.isKeyDown("KeyS"),
              d: this.input.isKeyDown("KeyD"),
              space: this.input.isKeyDown("Space")
            },
            resources: me.resources,
            stats: {
              kills: statsSnap.kills,
              deaths: statsSnap.deaths,
              kdRatio: statsSnap.kdRatio,
              currentStreak: statsSnap.currentStreak
            },
            coords: {
              x: me.x,
              y: me.y,
              nearbyCount: this.world.getEnemies().length
            }
          });
        }),
        this.loop.onRender((dt, now) => {
          const renderer = this.canvas.getRenderer();
          renderer?.clear();
          const ch = this.theme.getCrosshairConfig();
          if (renderer && ch.style !== "none") {
            const mouse = this.input.getMousePos();
            if (ch.style === "dot") {
              renderer.drawCircle(mouse.x, mouse.y, Math.max(2, ch.size / 3), { color: ch.color, fill: ch.color });
            } else if (ch.style === "circle") {
              renderer.drawCircle(mouse.x, mouse.y, ch.size, { color: ch.color, lineWidth: 2 });
            } else {
              renderer.drawCrosshair(mouse.x, mouse.y, ch.size, ch.color, ch.style === "tactical" ? 4 : 2);
            }
          }
          this.events.emit("render", { dt, now });
          this.mods.render(dt);
        }),
        this.events.on("chat:message", (msg) => {
          if (msg && typeof msg === "object" && "text" in msg) {
            this.commands.handleMessage(msg);
          }
        })
      );
      this.loop.start();
      this.events.emit("ready", void 0);
      return this;
    }
    destroy() {
      if (!this.started) return;
      this.started = false;
      this.loop.stop();
      for (const off of this.unsubs) off();
      this.unsubs = [];
      this.macros.cancelAll();
      this.mods.destroyAll();
      this.debugger.stop();
      this.stats.destroy();
      this.keybinds.unregister("__sploop_menu_toggle__");
      this.keybinds.detach();
      this.input.detach();
      this.socket.unhook();
      this.world.destroy();
      this.canvas.detach();
      this.hud.unmount();
      this.menu.unmount();
      this.sound.destroy();
      this.theme.destroy();
    }
    isStarted() {
      return this.started;
    }
  };
  _SploopAPI.VERSION = "3.0.0";
  var SploopAPI = _SploopAPI;
  function createSploopAPI(options) {
    return new SploopAPI(options);
  }

  // src/combat/aim.ts
  function predictTargetPosition(player, target, projectileSpeed = 28) {
    const origin = new Vec2(player.x, player.y);
    const pos = new Vec2(target.x, target.y);
    const vel = new Vec2(target.vx || 0, target.vy || 0);
    const predicted = GameMath.predictPosition(pos, vel, projectileSpeed, origin);
    const delta = predicted.sub(pos);
    const maxLead = 180;
    if (delta.length() > maxLead) {
      return pos.add(delta.normalize().scale(maxLead));
    }
    return predicted;
  }
  function computeAimAngle(state, settings, target, projectileSpeed = 28) {
    if (!target) return state.mouse.angle;
    const origin = new Vec2(state.player.x, state.player.y);
    if (!settings.combat.predictiveAim) {
      return origin.angleTo(target);
    }
    const pred = predictTargetPosition(state.player, target, projectileSpeed);
    return origin.angleTo(pred);
  }
  var AimbotModule = class {
    state;
    protocol;
    lastAimSentAt = 0;
    constructor(deps) {
      this.state = deps.state;
      this.protocol = deps.protocol;
    }
    tick(tick, trapped) {
      const { now, settings, enemy, nearDist, isLegit } = tick;
      if (isLegit || !settings.combat.aimbot || !enemy || nearDist > 800 || trapped || this.state.flags.fastBreaking) {
        return;
      }
      const aim = computeAimAngle(this.state, settings, enemy, 28);
      const wire = this.protocol.getLastSentAngle();
      const diff = Number.isFinite(wire) ? Math.abs(Math.atan2(Math.sin(aim - wire), Math.cos(aim - wire))) : Infinity;
      if (diff > 0.035 || now - this.lastAimSentAt > 400) {
        this.lastAimSentAt = now;
        this.protocol.sendAngle(aim);
      }
    }
    reset() {
      this.lastAimSentAt = 0;
    }
  };

  // src/combat/constants.ts
  var RIVER_Y_MIN = 8050;
  var RIVER_Y_MAX = 8950;
  var TRAP_ENTER_DIST = 60;
  var TRAP_EXIT_DIST = 95;
  var TRAP_SPIKE_DIST = 100;
  var TRAP_SWING_MS = 200;
  var TRAP_RING_MAX = 3;
  var PLACE_OFFSET = 85;
  var PLACE_BLOCK_DIST = 72;
  var PLACE_PLAYER_BLOCK_DIST = 62;
  var MAP_MARGIN = 30;
  var MAP_SIZE = 1e4;
  var SHAME_GAP_MS = 140;
  var TICK_SHAME_MS = 115;
  var HIT_SPAM_WINDOW_MS = 900;
  var SHAME_DECAY_MS = 3e3;

  // src/combat/context.ts
  var ActionLock = class {
    busyUntil = 0;
    isLocked(now) {
      return now < this.busyUntil;
    }
    lock(ms) {
      this.busyUntil = Math.max(this.busyUntil, performance.now() + ms);
    }
    reset() {
      this.busyUntil = 0;
    }
  };
  function buildCombatTick(state, settings, now = performance.now()) {
    const candidate = state.nearestEnemy;
    const enemy = candidate && candidate.alive !== false && candidate.health > 0 && Number.isFinite(candidate.x) && Number.isFinite(candidate.y) ? candidate : null;
    const origin = new Vec2(state.player.x, state.player.y);
    const nearDist = enemy ? origin.distanceTo(enemy) : Infinity;
    const nearAngle = enemy ? origin.angleTo(enemy) : state.mouse.angle;
    return {
      now,
      settings,
      origin,
      enemy,
      nearDist,
      nearAngle,
      hp: state.player.health,
      isLegit: settings.combat.legitMode
    };
  }

  // src/combat/damage.ts
  var DamageTracker = class {
    state;
    shameEstimate = 0;
    lastShameDecayAt = 0;
    lastRecordedDmgAt = 0;
    recentDamageTimes = [];
    constructor(state) {
      this.state = state;
    }
    recordDamageIfNew(now) {
      const dmgAt = this.state.flags.lastDamageAt;
      if (dmgAt > this.lastRecordedDmgAt) {
        this.lastRecordedDmgAt = dmgAt;
        this.recentDamageTimes.push(dmgAt);
      }
      const cutoff = now - HIT_SPAM_WINDOW_MS;
      while (this.recentDamageTimes.length && this.recentDamageTimes[0] < cutoff) {
        this.recentDamageTimes.shift();
      }
    }
    isUnderHitSpam(now) {
      this.recordDamageIfNew(now);
      return this.recentDamageTimes.length >= 2;
    }
    getShameEstimate() {
      return this.shameEstimate;
    }
    decayShame(now) {
      if (this.shameEstimate > 0 && now - this.lastShameDecayAt > SHAME_DECAY_MS) {
        this.shameEstimate--;
        this.lastShameDecayAt = now;
      }
    }
    noteHeal(now) {
      if (now - this.state.flags.lastDamageAt < SHAME_GAP_MS) {
        this.shameEstimate++;
        this.lastShameDecayAt = now;
      } else if (this.shameEstimate > 0) {
        this.shameEstimate--;
      }
    }
    reset() {
      this.shameEstimate = 0;
      this.lastShameDecayAt = 0;
      this.lastRecordedDmgAt = 0;
      this.recentDamageTimes.length = 0;
    }
  };

  // src/constants.ts
  var VERSION = "3.4.2";
  var STORAGE_NAMESPACE = "thalor_sploop_v2";
  var CHANGELOG = [
    {
      version: "3.4.2",
      date: "2026-12-29",
      changes: [
        "Fixed duplicate heal loops after dying/respawning and fixed High-Ping mode pacing on the first heal",
        "Fixed Anti-Sync dropping heals in Hybrid/Safe modes when Anti-Clown is on",
        "Cleared tracked hat ownership on death, spawn, and disconnect so hats buy and equip reliably on the next life",
        "Synced manual hat-shop clicks with the cooldown and hat lock, and stopped finishers/placers from overriding Scuba, Immunity, or manual hats",
        "Limited Musket Sync and Double Musket Sync to ranged secondaries (Musket, Bow, Crossbow) and stopped food/building placements from triggering fake reload lockouts",
        "Fixed Fast Break and trap weapon restore to follow your Auto Break Weapon setting, and stopped Bullspam from cutting a held left click",
        "Fixed Multibox slaves spamming stop packets when idle or chasing a dead Master, and fixed multi-word names in //profile",
        "Fixed spinning spikes sprite cropping, live Clean UI toggling, hidden-tab UI polling, and stale PPS/CPS stats"
      ]
    },
    {
      version: "3.3.0",
      date: "2026-12-25",
      changes: [
        "Combat ticks now reject dead, despawned, and malformed targets before aim, finisher, or placement automation can use them",
        "Anti-Fireball now ignores projectiles travelling away from you, reducing wasted defensive platform placements",
        "Combat death/reset clears outstanding defense and finisher cooldowns immediately instead of letting delayed callbacks leak into the next life"
      ]
    },
    {
      version: "3.2.0",
      date: "2026-12-25",
      changes: [
        "Hardened Multibox message handling: malformed cross-tab messages are now ignored before they can reach game actions",
        "Made the updater SemVer 2.0 compliant, including correct prerelease ordering and build metadata support",
        "Added an 8-second updater timeout so a stalled network request cannot leave the update check hanging"
      ]
    },
    {
      version: "3.1.0",
      date: "2026-12-25",
      changes: [
        "Split all combat code into separate files under src/combat/ and moved Auto Replacer out of protocol.ts",
        "Upgraded to sploop.io-api v3 (shared wire constants, angle/biome/socket helpers, and built-in self-test)",
        "Added weapon reload tracking and enemy swing detection so finishers don't fire mid-reload",
        "Double Musket Sync now does an actual Primary + Berserker + Musket combo in melee range",
        "Auto Immunity now swaps in before a nearby heavy or Berserker swing lands",
        "Trap-kill spikes now target spots right around the trapped enemy instead of fixed player offsets, and trap intercept skips spots already covered by your traps",
        "Auto Heal now adjusts slightly for ping in Hybrid/Lovey modes and speeds up when trapped next to a hostile spike",
        "Trap escape now matches your weapon's break speed, and dying immediately clears trap flags and stops active macros"
      ]
    },
    {
      version: "3.0.0",
      date: "2026-12-24",
      changes: [
        "Rebuilt the menu: draggable/resizable window with saved size, sidebar tabs, grouped cards, search jump, and favorites",
        "Added an Interface tab with menu scale, compact mode, tooltips, animations toggle, and shortcut list",
        "Full keyboard navigation in the menu and conflict warnings on keybinds",
        "Reworked Status HUD, Target HUD, ArrayList, and Keystrokes with drag-and-snap layout editing",
        "Replaced the 3 fixed profile slots with unlimited named profiles and per-profile import/export",
        "Added schema-based settings with automatic upgrades from v2 configs",
        "Cleaned up the Multibox panel and matched radar/trap indicator colors to the active theme"
      ]
    },
    {
      version: "2.12.1",
      date: "2026-12-24",
      changes: [
        "Fixed WebSocket detection so unrelated page sockets can't hijack the game connection",
        "Blocked Thalor chat commands (// and !) from leaking into public game chat",
        "Switched sploop.io-api to npm and updated dev dependencies"
      ]
    },
    {
      version: "2.12.0",
      date: "2026-12-24",
      changes: [
        "Holding left click no longer pauses Aimbot, finishers, Auto Placer, or Auto Turret",
        "Heals, placements, and finishers now resume your held left click after firing",
        "Aimbot now tracks your actual sent angle and stays active during Bullspam",
        "Stopped Berserker/Crystal swaps from fighting Bullspam, manual hat keys, or Scuba/Immunity"
      ]
    },
    {
      version: "2.11.0",
      date: "2026-12-24",
      changes: [
        "Fixed Left-Click Bullspam triggering when clicking game or menu UI buttons",
        "Tracked Space and LMB Bullspam holds separately so releasing one doesn't cut the other",
        "Restored your real main weapon (Musket/Bow) after stopping Bullspam or alt-tabbing",
        "Added settings validation so bad saved configs or imports can't crash combat",
        "Cut Aimbot packet rate by only resending when aim moves ~2 degrees or every 400ms"
      ]
    },
    {
      version: "2.10.1",
      date: "2026-12-24",
      changes: [
        "Fixed Live Chat Log missing binary chat packets and outgoing messages"
      ]
    },
    {
      version: "2.10.0",
      date: "2026-12-24",
      changes: [
        "Added Auto Place Style selector (Dsync+ vs Lovey Flank)",
        "Added Auto Break Spike First, Trap After Break, and Auto Break Weapon options",
        "Bumped Anti-Trap Ring cap to 3 flanking traps with clearance checks",
        "Auto Replacer places spikes when a trapped enemy breaks a building with Naginata Sync on",
        "Anti-Sync equips Crystal Gear when off cooldown"
      ]
    },
    {
      version: "2.9.0",
      date: "2026-12-24",
      changes: [
        "Added Aimbot, Double Musket Sync, High-Ping AutoHeal mode, and Pumpkin Hat keybind",
        "Added flanking fallbacks to Anti-Trap when the front angle is blocked",
        "Added Winter Snow, kill border glow, low-HP vignette, and Target HUD Tie status"
      ]
    },
    {
      version: "2.8.0",
      date: "2026-12-24",
      changes: [
        "Added Bullspam / Hitspam (Space, LMB, or Both) without hat swapping",
        "Added Auto Immunity for close-range Berserker/Spike fights and hit-spam"
      ]
    },
    {
      version: "2.7.2",
      date: "2026-12-24",
      changes: [
        "Fixed getting stuck holding a trap or spike after placing during a fight"
      ]
    },
    {
      version: "2.7.1",
      date: "2026-12-24",
      changes: [
        "Fixed same-tick healing causing shame/Clown Hat",
        "Added lead prediction to Auto Turret and blocked Spike Insta/Circle while trapped"
      ]
    },
    {
      version: "2.7.0",
      date: "2026-12-24",
      changes: [
        "Faster Anti-Trap response with spike fallback when the trap arc is blocked",
        "Added big-hit burst heal and cleaner heal state resets on death"
      ]
    },
    {
      version: "2.6.1",
      date: "2026-12-24",
      changes: [
        "Added Live Chat Log in Misc -> Chat and Katana + Hammer auto-upgrade path"
      ]
    },
    {
      version: "2.6.0",
      date: "2026-12-24",
      changes: [
        "Added Heal Mode selector (Hybrid, Lovey Fast, Safe) and 2-tier Anti-Sync healing",
        "Upgraded Auto Place to stagger up to 3 spikes around trapped enemies"
      ]
    },
    {
      version: "2.5.1",
      date: "2026-12-24",
      changes: [
        "Fixed dying to hit-spam by tracking recent hits and speeding up emergency heals"
      ]
    },
    {
      version: "2.5.0",
      date: "2026-12-24",
      changes: [
        "Added 3-slot config profiles, //profile, and //status commands",
        "Added Berserker swap on trapped kills, trap warning rings, and stale entity cleanup"
      ]
    },
    {
      version: "2.4.5",
      date: "2026-12-24",
      changes: [
        "Stopped re-sending hat packets for hats you already wear and tracked owned hats for faster swaps",
        "Allowed trap Demolist to override manual hat lock"
      ]
    },
    {
      version: "2.4.0",
      date: "2026-12-24",
      changes: [
        "Added Anti-Boost Trap, improved Auto Replace type matching, and fixed break weapon selection"
      ]
    },
    {
      version: "2.3.0",
      date: "2026-12-24",
      changes: [
        "Fixed WebSocket capture, insta-placing across all presets, and hotbar sync",
        "Added Anti-Clown Heal Guard, hat priority handling, and sticky trap breaking"
      ]
    },
    {
      version: "2.2.0",
      date: "2026-12-24",
      changes: [
        "Upgraded to sploop.io-api v2, added StatsTracker, and cut HUD/overlay CPU usage"
      ]
    },
    {
      version: "2.1.0",
      date: "2026-12-24",
      changes: [
        "Added Auto Updater, Multibox (BETA), Auto Jungle/Boost/Turret, Anti-Fireball, Keystrokes HUD, and smooth zoom"
      ]
    },
    {
      version: "2.0.0",
      date: "2026-12-23",
      changes: [
        "Rebuilt Thalor in modular TypeScript with Packet Inspector, debug overlays, and Vitest tests"
      ]
    },
    {
      version: "1.0.0",
      date: "2026-12-23",
      changes: [
        "Initial release of Thalor for Sploop.io"
      ]
    }
  ];
  var THEMES = {
    violet: { name: "Obsidian Violet", accent: "#8b5cf6", hi: "#c4b5fd", border: "rgba(167, 139, 250, 0.30)" },
    crimson: { name: "Crimson Blood", accent: "#ef4444", hi: "#fca5a5", border: "rgba(248, 113, 113, 0.30)" },
    cyan: { name: "Cyber Cyan", accent: "#06b6d4", hi: "#67e8f9", border: "rgba(34, 211, 238, 0.30)" },
    emerald: { name: "Emerald Matrix", accent: "#10b981", hi: "#6ee7b7", border: "rgba(52, 211, 153, 0.30)" },
    gold: { name: "Solar Gold", accent: "#f59e0b", hi: "#fcd34d", border: "rgba(251, 191, 36, 0.30)" },
    sakura: { name: "Midnight Sakura", accent: "#ec4899", hi: "#f9a8d4", border: "rgba(244, 114, 182, 0.30)" },
    frost: { name: "Arctic Frost", accent: "#38bdf8", hi: "#bae6fd", border: "rgba(125, 211, 252, 0.30)" }
  };
  var ServerPacket = {
    LEADERBOARD: 3,
    DAMAGE: 6,
    PLAYER_STATS: 8,
    CONNECT: 12,
    UPGRADE: 14,
    PING: 15,
    UPDATE_CLAN: 16,
    REQUEST_RECEIVED: 17,
    DIED: 19,
    MOVE_UPDATE: 20,
    KILL_UPDATE: 22,
    JOIN_CREATE_CLAN: 24,
    DELETE_CLAN: 27,
    KILLED: 28,
    ATTACK_ANIMATION: 29,
    ENTITY_CHAT: 30,
    PLAYER_SPAWNED: 32,
    DEFAULT: 33,
    SPAWN: 35
  };
  var ClientPacket = {
    SELECT_ITEM: 0,
    MOVE_ANGLE: 1,
    SELECT_BY_ID: 2,
    HAT: 5,
    MOVE: 6,
    CHAT: 7,
    LOGIN: 10,
    ANGLE: 13,
    UPGRADE: 14,
    ACCEPT_DECLINE: 17,
    STOP_ATTACK: 18,
    ATTACK: 19,
    SCYTHE: 20,
    JOIN_CLAN: 21,
    CREATE_CLAN: 22,
    AUTO_ATTACK: 23,
    LEAVE_CLAN: 24,
    KICK: 25
  };
  var SERVER_PACKET_NAMES = Object.fromEntries(
    Object.entries(ServerPacket).map(([k, v]) => [v, k])
  );
  var CLIENT_PACKET_NAMES = Object.fromEntries(
    Object.entries(ClientPacket).map(([k, v]) => [v, k])
  );
  var HAT_NAMES = {
    0: "None",
    1: "Bush Hat",
    2: "Berserker",
    3: "Jungle Gear",
    4: "Crystal Gear",
    5: "Spike Gear",
    6: "Immunity",
    7: "Boost Hat",
    8: "Apple Hat",
    9: "Scuba Gear",
    10: "Hood",
    11: "Demolist",
    12: "Pumpkin Hat"
  };
  var WEAPON_NAMES = {
    0: "Tool Hammer",
    1: "Stone Sword",
    2: "Stone Spear",
    3: "Stone Axe",
    4: "Musket",
    11: "Shield",
    13: "Stick",
    15: "Hammer",
    17: "Katana",
    26: "Bow",
    27: "Crossbow",
    28: "Naginata",
    30: "Great Axe",
    31: "Bat",
    50: "Pearl",
    57: "Scythe"
  };

  // src/protocol.ts
  function createInitialState() {
    return {
      entities: /* @__PURE__ */ new Map(),
      nearestEnemy: null,
      enemiesList: [],
      teammatesList: [],
      clanMembers: /* @__PURE__ */ new Set(),
      sidToName: /* @__PURE__ */ new Map(),
      mainWeapon: ItemSlot.PRIMARY,
      itemBar: { primary: 0, secondary: -1 },
      player: {
        id: 0,
        sid: 0,
        name: "",
        x: 0,
        y: 0,
        dir: 0,
        health: 100,
        weapon: 0,
        hat: 0,
        team: 0,
        alive: false,
        kills: 0,
        deaths: 0,
        age: 0,
        currentHat: 0,
        previousHat: 0,
        savedHat: 0,
        lastHatEquipTime: 0
      },
      mouse: {
        x: typeof window !== "undefined" ? window.innerWidth / 2 : 0,
        y: typeof window !== "undefined" ? window.innerHeight / 2 : 0,
        angle: 0
      },
      keysDown: { w: false, a: false, s: false, d: false, lmb: false, rmb: false },
      zoom: { current: 1, target: 1 },
      stats: {
        cps: 0,
        pps: 0,
        ping: 0,
        fps: 60,
        cpsTimestamps: [],
        ppsTimestamps: []
      },
      flags: {
        breakingTrap: false,
        trapId: null,
        fastBreaking: false,
        autoAttackOn: false,
        inRiverScuba: false,
        preScubaHat: 0,
        inJungleRegen: false,
        preJungleHat: 0,
        inBoostChase: false,
        bedPlacedThisLife: false,
        hitSyncCooldown: false,
        shotSyncCooldown: false,
        healCooldown: false,
        antiSyncCooldown: false,
        antiTrapRingCooldown: false,
        autoPlacerCooldown: false,
        autoTurretCooldown: false,
        antiFireballCooldown: false,
        antiBoostCooldown: false,
        autoMillCooldown: false,
        autoChatCooldown: false,
        autoChatIndex: 0,
        healthWarned: false,
        ppsWarned: false,
        damageFlashUntil: 0,
        killFlashUntil: 0,
        lastDamageAt: 0,
        lastInputTime: Date.now(),
        lastMoveX: -1,
        lastMoveY: -1,
        lastTickTime: performance.now()
      },
      packetLog: [],
      packetLogPaused: false,
      chatLog: [],
      updateStatus: null,
      menuOpen: false,
      hslHue: 0
    };
  }
  function pruneTimestamps(arr, windowMs = 1e3) {
    const cutoff = performance.now() - windowMs;
    while (arr.length && arr[0] < cutoff) arr.shift();
    return arr.length;
  }
  function formatHexPreview(raw, maxBytes = 12) {
    if (typeof raw === "string") {
      return raw.length > 42 ? raw.slice(0, 42) + "..." : raw;
    }
    const slice = raw.subarray(0, maxBytes);
    const hex = Array.from(slice, (b) => b.toString(16).padStart(2, "0")).join(" ");
    return raw.length > maxBytes ? `${hex} ...` : hex;
  }
  function recordOwnedWeapon(state, itemId) {
    if (typeof itemId !== "number" || itemId < 0) return;
    if (PRIMARY_WEAPON_IDS.has(itemId)) {
      state.itemBar.primary = itemId;
    } else if (SECONDARY_WEAPON_IDS.has(itemId)) {
      state.itemBar.secondary = itemId;
    }
  }
  function hasSecondaryWeapon(state) {
    return state.itemBar.secondary !== -1;
  }
  function isAlly(state, entity) {
    if (!entity) return false;
    if (entity.id === state.player.id) return true;
    if (entity.type !== RawEntityType.PLAYER && state.player.sid > 0 && entity.sid === state.player.sid) {
      return true;
    }
    if (state.player.team && entity.team && entity.team === state.player.team) return true;
    if (entity.sid > 0 && state.clanMembers.has(entity.sid) || state.clanMembers.has(entity.id)) return true;
    return false;
  }
  function isEnemyInAllyTrap(state, enemy) {
    if (!enemy) return false;
    for (const ent of state.entities.values()) {
      if (ent.type === RawEntityType.TRAP && isAlly(state, ent) && Math.hypot(ent.x - enemy.x, ent.y - enemy.y) < 62) {
        return true;
      }
    }
    return false;
  }
  var SploopProtocolAdapter = class {
    api;
    state;
    getSettings;
    notify;
    onCombatTick;
    encoder = new TextEncoder();
    decoder = new TextDecoder();
    ownedHats = /* @__PURE__ */ new Set();
    lastSentAngle = Number.NaN;
    lastPlaceAt = -Infinity;
    multiboxHooks = {};
    outgoingChatCommandHandler = null;
    entityDestroyedHandler = null;
    attackAnimationHandler = null;
    manualHatHandler = null;
    gameWs = null;
    nativeSend = null;
    attachedSockets = /* @__PURE__ */ new WeakSet();
    auxSockets = /* @__PURE__ */ new WeakSet();
    wsHooked = false;
    constructor(opts) {
      this.api = opts.api;
      this.state = opts.state;
      this.getSettings = opts.getSettings;
      this.notify = opts.notify;
      this.onCombatTick = opts.onCombatTick;
    }
    setMultiboxHooks(hooks) {
      this.multiboxHooks = hooks;
    }
    setManualHatHandler(handler) {
      this.manualHatHandler = handler;
    }
    /**
     * Registers a handler invoked whenever MOVE_UPDATE removes an entity (flags & 2).
     * Used by CombatEngine's PlacerModule for AutoReplacer so protocol.ts stays free of combat logic.
     */
    setEntityDestroyedHandler(handler) {
      this.entityDestroyedHandler = handler;
    }
    /** Registers a handler invoked when the server broadcasts an ATTACK_ANIMATION packet (opcode 29). */
    setAttackAnimationHandler(handler) {
      this.attackAnimationHandler = handler;
    }
    /**
     * Registers a handler for outgoing chat packets (ClientPacket.CHAT = 7).
     * Return true to swallow the packet so commands (//preset, !theme, etc.) are never sent to public chat.
     */
    setOutgoingChatCommandHandler(handler) {
      this.outgoingChatCommandHandler = handler;
    }
    /** Returns true if an outgoing WebSocket payload is a Thalor chat command and should be blocked. */
    shouldBlockOutgoingSend(data) {
      if (!this.outgoingChatCommandHandler) return false;
      let bytes = null;
      if (data instanceof Uint8Array) bytes = data;
      else if (data instanceof ArrayBuffer) bytes = new Uint8Array(data);
      else if (ArrayBuffer.isView(data)) bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
      if (!bytes || bytes.length < 2 || bytes[0] !== ClientPacket.CHAT) return false;
      const text2 = this.decoder.decode(bytes.subarray(1)).replace(/\0+$/g, "").trim();
      if (!text2) return false;
      return this.outgoingChatCommandHandler(text2);
    }
    isConnected() {
      if (this.gameWs && this.gameWs.readyState === 1) return true;
      return this.api.socket.isConnected();
    }
    /** Returns the active Sploop.io game WebSocket URL, if connected. */
    getGameServerUrl() {
      if (this.gameWs && this.gameWs.url && isSploopGameSocketUrl(this.gameWs.url)) {
        return this.gameWs.url;
      }
      return null;
    }
    /** Marks an auxiliary WebSocket (e.g. headless multibox bot) so hookPrototypeSend never hijacks gameWs. */
    registerAuxSocket(ws) {
      this.auxSockets.add(ws);
    }
    hookPrototypeSend() {
      if (this.wsHooked || typeof WebSocket === "undefined") return;
      this.wsHooked = true;
      const adapter = this;
      const origSend = WebSocket.prototype.send;
      this.nativeSend = origSend;
      WebSocket.prototype.send = function(data) {
        if (adapter.auxSockets.has(this)) {
          return origSend.call(this, data);
        }
        if (this.readyState === 1) {
          const isSploopUrl = isSploopGameSocketUrl(this.url);
          if (isSploopUrl && !adapter.attachedSockets.has(this)) {
            adapter.attachedSockets.add(this);
            this.addEventListener("message", (ev) => {
              try {
                const raw = ev.data;
                if (raw instanceof ArrayBuffer) {
                  adapter.handleIncomingRaw(new Uint8Array(raw));
                } else if (typeof raw === "string") {
                  adapter.handleIncomingRaw(raw);
                } else if (typeof Blob !== "undefined" && raw instanceof Blob) {
                  void raw.arrayBuffer().then((ab) => adapter.handleIncomingRaw(new Uint8Array(ab)));
                }
              } catch (err) {
                console.warn("[Thalor] WS message handler error:", err);
              }
            });
            this.addEventListener("close", () => {
              if (adapter.gameWs === this) {
                adapter.gameWs = null;
                adapter.ownedHats.clear();
                adapter.state.entities.clear();
                adapter.state.nearestEnemy = null;
                adapter.state.enemiesList = [];
                adapter.state.teammatesList = [];
                adapter.state.player.alive = false;
                adapter.api.world.reset();
              }
            });
          }
          if (isSploopUrl && (data instanceof Uint8Array || data instanceof ArrayBuffer || ArrayBuffer.isView(data) || typeof data === "string")) {
            if (!adapter.gameWs || adapter.gameWs.readyState !== 1) {
              adapter.gameWs = this;
            } else if (this !== adapter.gameWs && (data instanceof Uint8Array || data instanceof ArrayBuffer || ArrayBuffer.isView(data))) {
              adapter.gameWs = this;
            }
            if (adapter.shouldBlockOutgoingSend(data)) {
              return;
            }
            adapter.observeOutgoingRaw(data);
          }
        }
        return origSend.call(this, data);
      };
    }
    observeOutgoingRaw(data) {
      try {
        let bytes = null;
        if (data instanceof Uint8Array) bytes = data;
        else if (data instanceof ArrayBuffer) bytes = new Uint8Array(data);
        else if (ArrayBuffer.isView(data)) bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
        if (!bytes || bytes.length < 1) return;
        const op = bytes[0];
        this.pushLog("out", op, CLIENT_PACKET_NAMES[op] || `OP_${op}`, bytes.length, bytes);
        this.api.events.emit("packet:out", { type: "UNKNOWN", opcode: op, direction: "out", payload: bytes, raw: bytes });
        if (bytes.length >= 2) {
          const val = bytes[1];
          if (op === ClientPacket.UPGRADE || op === ClientPacket.SELECT_BY_ID) {
            recordOwnedWeapon(this.state, val);
            if (PRIMARY_WEAPON_IDS.has(val)) this.state.mainWeapon = ItemSlot.PRIMARY;
            else if (SECONDARY_WEAPON_IDS.has(val)) this.state.mainWeapon = ItemSlot.SECONDARY;
          } else if (op === ClientPacket.SELECT_ITEM) {
            if (val === ItemSlot.PRIMARY || val === ItemSlot.SECONDARY) {
              this.state.mainWeapon = val;
            } else {
              this.state.player.weapon = -1;
            }
          } else if (op === ClientPacket.MOVE) {
            this.multiboxHooks.onMove?.(val);
          } else if (op === ClientPacket.HAT) {
            this.state.player.currentHat = val;
            this.state.player.lastHatEquipTime = performance.now();
            if (val !== Hats.UNEQUIP && val !== Hats.DEMOLIST && val !== Hats.SCUBA && val !== Hats.JUNGLE) {
              this.state.player.savedHat = val;
            }
            this.manualHatHandler?.(val);
            this.multiboxHooks.onHat?.(val);
          } else if (op === ClientPacket.CHAT && bytes.length >= 2) {
            const text2 = this.decoder.decode(bytes.subarray(1)).replace(/\0+$/g, "").trim();
            if (text2) {
              this.recordChatMessage(this.state.player.id, text2, true);
            }
          } else if (op === ClientPacket.ANGLE && bytes.length >= 3) {
            const wireAngle = decodeAngle16(bytes[1], bytes[2]);
            this.lastSentAngle = wireAngle;
            this.multiboxHooks.onAim?.(wireAngle);
          } else if (op === ClientPacket.ATTACK && bytes.length >= 3) {
            this.multiboxHooks.onAttack?.(decodeAngle16(bytes[1], bytes[2]), true);
          }
        } else if (op === ClientPacket.STOP_ATTACK) {
          this.multiboxHooks.onAttack?.(this.state.mouse.angle, false);
        }
      } catch {
      }
    }
    install() {
      this.hookPrototypeSend();
      this.api.packets.override({
        SELECT_ITEM: ClientPacket.SELECT_ITEM,
        MOVE: ClientPacket.MOVE,
        ANGLE: ClientPacket.ANGLE,
        ATTACK: ClientPacket.ATTACK,
        STOP_ATTACK: ClientPacket.STOP_ATTACK,
        EQUIP_HAT: ClientPacket.HAT,
        CHAT: ClientPacket.CHAT,
        UPGRADE: ClientPacket.UPGRADE,
        CLAN_CREATE: ClientPacket.CREATE_CLAN,
        CLAN_JOIN: ClientPacket.JOIN_CLAN,
        CLAN_LEAVE: ClientPacket.LEAVE_CLAN,
        SPAWN_ACK: ServerPacket.SPAWN,
        DEATH: ServerPacket.DIED,
        UPDATE_ENTITIES: ServerPacket.MOVE_UPDATE,
        LEADERBOARD: ServerPacket.LEADERBOARD,
        CLAN_UPDATE: ServerPacket.UPDATE_CLAN,
        PONG: ServerPacket.PING
      });
      this.api.codec.registerEncoder("ANGLE", (opcode, payload) => {
        const angle = Number(payload?.angle) || 0;
        const [lo, hi] = encodeAngle16(angle);
        return new Uint8Array([opcode, lo, hi]);
      });
      this.api.codec.registerEncoder("ATTACK", (opcode, payload) => {
        const angle = Number(payload?.angle) || 0;
        const [lo, hi] = encodeAngle16(angle);
        return new Uint8Array([opcode, lo, hi]);
      });
      this.api.codec.registerEncoder("STOP_ATTACK", (opcode) => new Uint8Array([opcode]));
      this.api.codec.registerEncoder("SELECT_ITEM", (opcode, payload) => {
        const id = Number(payload?.itemId) || 0;
        return new Uint8Array([opcode, id & 255]);
      });
      this.api.codec.registerEncoder("EQUIP_HAT", (opcode, payload) => {
        const id = Number(payload?.hatId) || 0;
        return new Uint8Array([opcode, id & 255]);
      });
      this.api.codec.registerEncoder("CHAT", (opcode, payload) => {
        const msg = String(payload?.message ?? "").slice(0, 35);
        const bytes = this.encoder.encode(msg);
        return new Uint8Array([opcode, ...bytes]);
      });
    }
    pushLog(direction, opcode, name, size, raw) {
      const settings = this.getSettings();
      if (!settings.debug.logPackets || this.state.packetLogPaused) return;
      const compact = raw instanceof Uint8Array ? raw.slice(0, 12) : raw.slice(0, 48);
      this.state.packetLog.push({
        time: Date.now(),
        direction,
        opcode,
        name,
        size,
        raw: compact
      });
      if (this.state.packetLog.length > 80) {
        this.state.packetLog.shift();
      }
    }
    sendRawBytes(bytes) {
      const hasDirect = Boolean(this.gameWs && this.gameWs.readyState === 1 && this.nativeSend);
      const hasApi = !hasDirect && this.api.socket.isConnected();
      if (!hasDirect && !hasApi) return false;
      const settings = this.getSettings();
      const currentPps = pruneTimestamps(this.state.stats.ppsTimestamps);
      if (settings.misc.ppsGuard && currentPps >= settings.misc.maxPps) {
        if (!this.state.flags.ppsWarned) {
          this.state.flags.ppsWarned = true;
          this.notify("warning", "PPS Guard", "Packet rate throttled to prevent server kick.", 2500);
          setTimeout(() => {
            this.state.flags.ppsWarned = false;
          }, 3e3);
        }
        return false;
      }
      const payload = new Uint8Array(bytes);
      let ok = false;
      if (hasDirect) {
        try {
          this.nativeSend.call(this.gameWs, payload);
          ok = true;
        } catch {
          ok = false;
        }
      } else {
        ok = this.api.socket.sendRaw(payload);
      }
      if (ok) {
        this.state.stats.ppsTimestamps.push(performance.now());
        this.state.stats.pps = this.state.stats.ppsTimestamps.length;
        const op = payload[0];
        this.pushLog("out", op, CLIENT_PACKET_NAMES[op] || `OP_${op}`, payload.length, payload);
      }
      return ok;
    }
    moveMask(mask) {
      if (this.sendRawBytes([ClientPacket.MOVE, mask & 255])) {
        this.multiboxHooks.onMove?.(mask & 255);
      }
    }
    moveAngle(rad) {
      const [lo, hi] = encodeAngle16(rad);
      this.sendRawBytes([ClientPacket.MOVE_ANGLE, lo, hi]);
    }
    sendAngle(rad) {
      const [lo, hi] = encodeAngle16(rad);
      if (this.sendRawBytes([ClientPacket.ANGLE, lo, hi])) {
        this.lastSentAngle = rad;
        this.multiboxHooks.onAim?.(rad);
      }
    }
    /** The aim angle most recently put on the wire (by Thalor or by your own mouse packets). */
    getLastSentAngle() {
      return this.lastSentAngle;
    }
    /**
     * Every place()/hit() ends with STOP_ATTACK, which silently cancels a held left-click even though
     * your finger is still down. Call this after an automated action to put the held attack back.
     */
    resumeHeldAttack() {
      if (this.state.keysDown.lmb) {
        this.attack(this.state.mouse.angle);
      }
    }
    upgradeItem(itemId) {
      this.sendRawBytes([ClientPacket.UPGRADE, itemId & 255]);
      recordOwnedWeapon(this.state, itemId);
    }
    selectSlot(slotType, force = false) {
      if (slotType === ItemSlot.SECONDARY && !hasSecondaryWeapon(this.state)) {
        slotType = ItemSlot.PRIMARY;
      }
      if (slotType === ItemSlot.PRIMARY && this.state.itemBar.primary >= 0) {
        if (!force && this.state.player.weapon === this.state.itemBar.primary) return;
        const ok1 = this.sendRawBytes([ClientPacket.SELECT_BY_ID, this.state.itemBar.primary]);
        const ok2 = this.sendRawBytes([ClientPacket.SELECT_ITEM, ItemSlot.PRIMARY]);
        if (ok1 || ok2) {
          this.state.player.weapon = this.state.itemBar.primary;
        }
        return;
      }
      if (slotType === ItemSlot.SECONDARY && this.state.itemBar.secondary >= 0) {
        if (!force && this.state.player.weapon === this.state.itemBar.secondary) return;
        const ok1 = this.sendRawBytes([ClientPacket.SELECT_BY_ID, this.state.itemBar.secondary]);
        const ok2 = this.sendRawBytes([ClientPacket.SELECT_ITEM, ItemSlot.SECONDARY]);
        if (ok1 || ok2) {
          this.state.player.weapon = this.state.itemBar.secondary;
        }
        return;
      }
      if (this.sendRawBytes([ClientPacket.SELECT_ITEM, slotType])) {
        this.state.player.weapon = -1;
      }
    }
    restoreWeapon(force = true) {
      if (this.state.flags.breakingTrap) {
        const pref = this.getSettings().combat.autoBreakWeapon || "auto";
        const breakSlot = pref === "primary" ? ItemSlot.PRIMARY : pref === "secondary" ? hasSecondaryWeapon(this.state) ? ItemSlot.SECONDARY : ItemSlot.PRIMARY : this.state.itemBar.secondary === 15 ? ItemSlot.SECONDARY : ItemSlot.PRIMARY;
        this.selectSlot(breakSlot, force);
        return;
      }
      const slot = this.state.mainWeapon === ItemSlot.SECONDARY && hasSecondaryWeapon(this.state) ? ItemSlot.SECONDARY : ItemSlot.PRIMARY;
      this.selectSlot(slot, force);
    }
    attack(angleRad) {
      const [lo, hi] = encodeAngle16(angleRad);
      if (this.sendRawBytes([ClientPacket.ATTACK, lo, hi])) {
        this.lastSentAngle = angleRad;
        this.multiboxHooks.onAttack?.(angleRad, true);
      }
    }
    stopAttack() {
      if (this.sendRawBytes([ClientPacket.STOP_ATTACK])) {
        this.multiboxHooks.onAttack?.(this.state.mouse.angle, false);
      }
    }
    hit(angleRad) {
      this.attack(angleRad);
      this.stopAttack();
    }
    hatReady() {
      return performance.now() - this.state.player.lastHatEquipTime >= HAT_COOLDOWN_MS;
    }
    hatCooldownProgress() {
      const elapsed = performance.now() - this.state.player.lastHatEquipTime;
      return Math.max(0, Math.min(1, elapsed / HAT_COOLDOWN_MS));
    }
    /**
     * @param force    send even if the 1.5s cooldown hasn't elapsed (server may ignore it)
     * @param remember store as `savedHat` so auto-hat systems restore to it later.
     *                 Temporary/situational hats (Berserker sync, Boost chase, Demolist...) pass false.
     */
    equipHat(hatId, force = false, remember = true) {
      if (this.state.player.hat === hatId) return false;
      if (!force && !this.hatReady()) return false;
      if (this.state.player.hat !== 0) {
        this.state.player.previousHat = this.state.player.hat;
      }
      if (remember && hatId !== Hats.UNEQUIP && hatId !== Hats.DEMOLIST && hatId !== Hats.SCUBA && hatId !== Hats.JUNGLE) {
        this.state.player.savedHat = hatId;
      }
      const sent1 = this.sendRawBytes([ClientPacket.HAT, hatId]);
      let sent2 = false;
      if (hatId !== Hats.UNEQUIP && !this.ownedHats.has(hatId)) {
        sent2 = this.sendRawBytes([ClientPacket.HAT, hatId]);
      }
      if (!sent1 && !sent2) return false;
      this.state.player.currentHat = hatId;
      this.state.player.lastHatEquipTime = performance.now();
      this.multiboxHooks.onHat?.(hatId);
      return true;
    }
    chat(text2) {
      if (!text2) return;
      const trimmed = String(text2).slice(0, 35);
      const encoded = this.encoder.encode(trimmed);
      if (this.sendRawBytes([ClientPacket.CHAT, ...encoded])) {
        this.recordChatMessage(this.state.player.id, trimmed, true);
      }
      this.multiboxHooks.onChat?.(trimmed);
    }
    recordChatMessage(senderId, text2, forceSelf = false) {
      const clean = text2.replace(/\0+$/g, "").trim();
      if (!clean) return;
      const now = Date.now();
      const isSelf = forceSelf || this.state.player.id !== 0 && senderId === this.state.player.id;
      const prev = this.state.chatLog[this.state.chatLog.length - 1];
      if (prev && prev.text === clean && prev.isSelf === isSelf && now - prev.time < 600) {
        return;
      }
      const tracked = this.state.entities.get(senderId);
      const resolvedBySid = senderId > 0 ? this.state.sidToName.get(senderId) : void 0;
      const senderName = isSelf ? this.state.player.name || "You" : tracked?.name || resolvedBySid || (senderId > 0 ? `Player #${senderId}` : "Player");
      this.state.chatLog.push({ time: now, senderId, senderName, text: clean, isSelf });
      if (this.state.chatLog.length > 100) {
        this.state.chatLog.shift();
      }
      this.api.events.emit("chat:message", {
        senderId,
        senderName,
        text: clean,
        timestamp: now
      });
    }
    autoAttack(enable) {
      this.sendRawBytes([ClientPacket.AUTO_ATTACK, enable ? 1 : 0]);
    }
    acceptClanRequest(accept = true) {
      this.sendRawBytes([ClientPacket.ACCEPT_DECLINE, accept ? 1 : 0]);
    }
    getLastPlaceAt() {
      return this.lastPlaceAt;
    }
    place(itemType, angleRad) {
      const settings = this.getSettings();
      let dir = typeof angleRad === "number" ? angleRad : this.state.mouse.angle;
      this.lastPlaceAt = performance.now();
      if (typeof angleRad !== "number" && settings.combat.placementMode === "enemy" && !settings.combat.legitMode && this.state.nearestEnemy && itemType !== ItemSlot.FOOD && itemType !== ItemSlot.WINDMILL) {
        dir = Math.atan2(
          this.state.nearestEnemy.y - this.state.player.y,
          this.state.nearestEnemy.x - this.state.player.x
        );
      }
      const recordClick = () => {
        this.state.stats.cpsTimestamps.push(performance.now());
        this.state.stats.cps = pruneTimestamps(this.state.stats.cpsTimestamps);
      };
      if (settings.combat.legitMode && settings.combat.placeAssist) {
        this.selectSlot(itemType, true);
        const jitter = (Math.random() - 0.5) * 0.06;
        const delay = Math.floor(30 + Math.random() * 40);
        setTimeout(() => {
          if (!this.state.player.alive) return;
          this.lastPlaceAt = performance.now();
          this.hit(dir + jitter);
          this.restoreWeapon(true);
          if (Math.abs(dir + jitter - this.state.mouse.angle) > 1e-3) {
            this.sendAngle(this.state.mouse.angle);
          }
          this.resumeHeldAttack();
          recordClick();
        }, delay);
        return;
      }
      this.selectSlot(itemType, true);
      this.hit(dir);
      if (!settings.combat.legitMode && settings.combat.placementMode === "double" && (itemType === ItemSlot.SPIKE || itemType === ItemSlot.TRAP || itemType === ItemSlot.WALL)) {
        this.hit(dir + 0.52);
        this.hit(dir - 0.52);
      }
      this.restoreWeapon(true);
      if (Math.abs(dir - this.state.mouse.angle) > 1e-3) {
        this.sendAngle(this.state.mouse.angle);
      }
      this.resumeHeldAttack();
      recordClick();
      this.multiboxHooks.onPlace?.(itemType, dir);
    }
    handleIncomingRaw(raw) {
      let type;
      let isString = false;
      let jsonArr = null;
      let bytes = null;
      if (typeof raw === "string") {
        try {
          const parsed = JSON.parse(raw);
          if (!Array.isArray(parsed) || typeof parsed[0] !== "number") return;
          isString = true;
          jsonArr = parsed;
          type = parsed[0];
          this.pushLog("in", type, SERVER_PACKET_NAMES[type] || `JSON_${type}`, raw.length, raw);
        } catch {
          return;
        }
      } else {
        if (raw.length === 0) return;
        bytes = raw;
        type = raw[0];
        this.pushLog("in", type, SERVER_PACKET_NAMES[type] || `BIN_${type}`, raw.length, raw);
      }
      const settings = this.getSettings();
      switch (type) {
        case ServerPacket.SPAWN: {
          const data = isString ? jsonArr : bytes;
          this.ownedHats.clear();
          this.state.player.alive = true;
          this.state.player.health = 100;
          this.state.player.hat = 0;
          this.state.player.currentHat = 0;
          this.state.player.id = Number(data[1]) || 0;
          this.state.player.sid = 0;
          if (typeof data[2] === "string") this.state.player.name = data[2];
          this.state.itemBar.primary = 0;
          this.state.itemBar.secondary = -1;
          this.state.mainWeapon = ItemSlot.PRIMARY;
          if (isString && Array.isArray(jsonArr[4])) {
            for (const id of jsonArr[4]) recordOwnedWeapon(this.state, id);
          }
          this.api.world.setLocalPlayer({
            id: this.state.player.id,
            name: this.state.player.name,
            health: 100,
            alive: true
          });
          this.state.flags.breakingTrap = false;
          this.state.flags.trapId = null;
          this.state.flags.healthWarned = false;
          this.state.flags.inRiverScuba = false;
          this.state.flags.inJungleRegen = false;
          this.state.flags.inBoostChase = false;
          this.state.flags.bedPlacedThisLife = false;
          this.state.flags.lastMoveX = -1;
          this.state.flags.lastMoveY = -1;
          if (settings.combat.equipLastHat && this.state.player.savedHat) {
            setTimeout(() => {
              if (this.state.player.alive) this.equipHat(this.state.player.savedHat, true);
            }, 300);
          }
          if (settings.combat.autoBed && !settings.combat.legitMode) {
            setTimeout(() => {
              if (this.state.player.alive && !this.state.flags.bedPlacedThisLife) {
                this.state.flags.bedPlacedThisLife = true;
                this.place(ItemSlot.SPAWN, this.state.mouse.angle + Math.PI);
              }
            }, 600);
          }
          break;
        }
        case ServerPacket.UPGRADE: {
          const pathKey = settings.misc.autoUpgradePath;
          if (pathKey !== "none" && !settings.combat.legitMode) {
            const pathIds = UPGRADE_PATHS[pathKey] || [];
            const offered = [];
            if (isString && Array.isArray(jsonArr[1])) {
              for (const x of jsonArr[1]) offered.push(Number(x));
            } else if (bytes) {
              for (let i = 1; i < bytes.length; i++) offered.push(bytes[i]);
            }
            if (offered.length > 0) {
              const match = offered.find((id) => pathIds.includes(id)) ?? offered[0];
              const wasAlive = this.state.player.alive;
              setTimeout(() => {
                if (!wasAlive || this.state.player.alive) this.upgradeItem(match);
              }, 90);
            }
          }
          break;
        }
        case ServerPacket.REQUEST_RECEIVED: {
          if (settings.misc.autoAcceptClan) {
            this.acceptClanRequest(true);
            this.notify("info", "Clan", "Auto-accepted incoming clan request.", 2e3);
          }
          break;
        }
        case ServerPacket.JOIN_CREATE_CLAN:
        case ServerPacket.UPDATE_CLAN: {
          const data = isString ? jsonArr : bytes;
          this.state.clanMembers.clear();
          for (let i = 2; i < data.length; i++) {
            this.state.clanMembers.add(Number(data[i]));
          }
          break;
        }
        case ServerPacket.DELETE_CLAN: {
          this.state.clanMembers.clear();
          break;
        }
        case ServerPacket.DIED: {
          this.ownedHats.clear();
          this.state.player.alive = false;
          this.state.player.sid = 0;
          this.state.player.hat = 0;
          this.state.player.currentHat = 0;
          this.state.player.deaths++;
          this.state.player.kills = 0;
          this.state.player.age = 0;
          this.state.itemBar.primary = 0;
          this.state.itemBar.secondary = -1;
          this.state.mainWeapon = ItemSlot.PRIMARY;
          this.state.flags.breakingTrap = false;
          this.state.flags.trapId = null;
          this.state.flags.fastBreaking = false;
          this.state.flags.lastDamageAt = 0;
          this.state.flags.inRiverScuba = false;
          this.state.flags.inJungleRegen = false;
          this.state.flags.inBoostChase = false;
          this.state.nearestEnemy = null;
          this.state.enemiesList = [];
          this.state.teammatesList = [];
          this.api.world.setLocalPlayer({ alive: false, health: 0 });
          this.api.stats.recordDeath();
          if (settings.misc.autoSpawn && typeof document !== "undefined") {
            const delay = Math.max(100, Number(settings.misc.autoSpawnDelay) || 350);
            setTimeout(() => {
              document.getElementById("play")?.click();
            }, delay);
          }
          break;
        }
        case ServerPacket.PLAYER_STATS: {
          if (bytes && bytes.length >= 5) {
            const xp = Math.max(0, bytes[1] | bytes[2] << 8 | bytes[3] << 16 | bytes[4] << 24);
            this.state.player.age = Math.floor(Math.pow(Math.log(1 + xp), 2.4) / 13);
          }
          break;
        }
        case ServerPacket.KILL_UPDATE: {
          if (isString && Array.isArray(jsonArr[1]) && typeof jsonArr[1][0] === "number") {
            this.state.player.kills = Number(jsonArr[1][0]);
          }
          break;
        }
        case ServerPacket.KILLED: {
          const rawVictim = isString && typeof jsonArr[1] === "string" ? jsonArr[1].replace(/^Killed\s+/i, "").trim() : "";
          if (!rawVictim) {
            this.state.player.kills++;
          }
          this.state.flags.killFlashUntil = performance.now() + 1800;
          this.api.stats.recordKill();
          if (settings.misc.killChat && !settings.combat.legitMode) {
            const victimName = rawVictim || this.state.nearestEnemy?.name || "player";
            const msg = (settings.misc.killMessage || "{KILL} down!").replace(/\{KILL\}/g, String(this.state.player.kills)).replace(/\{NAME\}/g, victimName);
            this.chat(msg);
          }
          break;
        }
        case ServerPacket.ENTITY_CHAT: {
          if (isString && jsonArr) {
            if (typeof jsonArr[2] === "string") {
              this.recordChatMessage(Number(jsonArr[1]) || -1, jsonArr[2]);
            } else if (Array.isArray(jsonArr[1]) && typeof jsonArr[1][1] === "string") {
              const inner = jsonArr[1];
              this.recordChatMessage(Number(inner[0]) || -1, String(inner[1]));
            } else if (typeof jsonArr[1] === "string") {
              this.recordChatMessage(-1, jsonArr[1]);
            }
          } else if (bytes && bytes.length >= 3) {
            const b2 = bytes[2];
            const is16BitId = bytes.length >= 4 && b2 < 32;
            const senderId = is16BitId ? bytes[1] | b2 << 8 : bytes[1];
            const textBytes = bytes.subarray(is16BitId ? 3 : 2);
            const text2 = this.decoder.decode(textBytes);
            this.recordChatMessage(senderId, text2);
          }
          break;
        }
        case ServerPacket.ATTACK_ANIMATION: {
          if (!this.attackAnimationHandler) break;
          let rawId = null;
          if (isString && jsonArr && typeof jsonArr[1] === "number") {
            rawId = jsonArr[1];
          } else if (bytes && bytes.length >= 3) {
            rawId = bytes[1] | bytes[2] << 8;
          } else if (bytes && bytes.length === 2) {
            rawId = bytes[1];
          }
          if (rawId === null) break;
          let resolvedId = rawId;
          if (!this.state.entities.has(rawId)) {
            for (const ent of this.state.entities.values()) {
              if (ent.type === RawEntityType.PLAYER && ent.sid === rawId) {
                resolvedId = ent.id;
                break;
              }
            }
          }
          this.attackAnimationHandler(resolvedId);
          break;
        }
        case ServerPacket.PING: {
          const val = isString ? Number(jsonArr[1]) : bytes[1];
          if (typeof val === "number" && !Number.isNaN(val)) {
            this.state.stats.ping = val;
            this.api.world.setPing(val);
          }
          break;
        }
        case ServerPacket.MOVE_UPDATE: {
          if (bytes) {
            this.processEntityUpdate(bytes);
          }
          break;
        }
      }
    }
    processEntityUpdate(bytes) {
      const now = performance.now();
      const dtTicks = Math.max(0.5, (now - this.state.flags.lastTickTime) / 100);
      this.state.flags.lastTickTime = now;
      const prevNearest = this.state.nearestEnemy;
      const prevPlayerHp = this.state.player.health;
      this.state.nearestEnemy = null;
      this.state.enemiesList = [];
      this.state.teammatesList = [];
      const settings = this.getSettings();
      for (let i = 1; i + 18 < bytes.length; i += 19) {
        const entityType = bytes[i];
        const sid = bytes[i + 1];
        const id = bytes[i + 2] | bytes[i + 3] << 8;
        const x = bytes[i + 4] | bytes[i + 5] << 8;
        const y = bytes[i + 6] | bytes[i + 7] << 8;
        const flags = bytes[i + 8];
        const dir = decodeAngle8(bytes[i + 9]);
        const weapon = bytes[i + 10];
        const hat = bytes[i + 11];
        const team = bytes[i + 12];
        const health = bytes[i + 13] / 255 * 100;
        if (flags & 2) {
          const oldEntity = this.state.entities.get(id);
          this.state.entities.delete(id);
          this.api.world.removeEntity(id);
          if (id === this.state.flags.trapId) {
            this.state.flags.trapId = null;
            this.state.flags.breakingTrap = false;
          }
          if (oldEntity && this.entityDestroyedHandler) {
            this.entityDestroyedHandler({ entity: oldEntity, x, y, prevNearestEnemy: prevNearest });
          }
          continue;
        }
        const existing = this.state.entities.get(id);
        const prevX = existing ? existing.x : x;
        const prevY = existing ? existing.y : y;
        const rawVx = (x - prevX) / dtTicks;
        const rawVy = (y - prevY) / dtTicks;
        const vx = existing ? existing.vx * 0.6 + rawVx * 0.4 : rawVx;
        const vy = existing ? existing.vy * 0.6 + rawVy * 0.4 : rawVy;
        const updated = {
          id,
          sid,
          type: entityType,
          x,
          y,
          vx,
          vy,
          dir,
          weapon,
          hat,
          team,
          health,
          alive: true,
          name: existing?.name
        };
        this.state.entities.set(id, updated);
        const apiEntity = {
          id,
          type: entityType === RawEntityType.PLAYER ? "player" : "building",
          x,
          y,
          vx,
          vy,
          angle: dir,
          health,
          maxHealth: 100,
          clanId: team ? String(team) : null,
          itemId: weapon,
          hatId: hat
        };
        this.api.world.upsertEntity(apiEntity);
        if (id === this.state.player.id) {
          if (health < prevPlayerHp - 0.5) {
            this.state.flags.lastDamageAt = performance.now();
          }
          if (health < prevPlayerHp - 3) {
            this.state.flags.damageFlashUntil = performance.now() + 260;
          }
          this.state.player.x = x;
          this.state.player.y = y;
          this.state.player.dir = dir;
          this.state.player.weapon = weapon;
          recordOwnedWeapon(this.state, weapon);
          this.state.player.hat = hat;
          this.state.player.currentHat = hat;
          if (hat > 0) this.ownedHats.add(hat);
          this.state.player.team = team;
          this.state.player.health = health;
          this.state.player.sid = sid;
          if (sid > 0 && this.state.player.name) {
            this.state.sidToName.set(sid, this.state.player.name);
          }
          this.api.world.setLocalPlayer({
            x,
            y,
            angle: dir,
            health,
            activeItemId: weapon,
            activeHatId: hat,
            clanId: team ? String(team) : null
          });
        } else if (entityType === RawEntityType.PLAYER) {
          if (sid > 0 && updated.name) {
            this.state.sidToName.set(sid, updated.name);
          }
          if (isAlly(this.state, updated)) {
            this.state.teammatesList.push(updated);
          } else {
            this.state.enemiesList.push(updated);
          }
        }
      }
      if (this.state.enemiesList.length > 0) {
        const priority = settings.combat.targetPriority;
        let best = this.state.enemiesList[0];
        let bestScore = Infinity;
        for (const e of this.state.enemiesList) {
          const d = Math.hypot(e.x - this.state.player.x, e.y - this.state.player.y);
          let score = d;
          if (priority === "lowest-hp") {
            score = e.health * 6 + d * 0.4;
          } else if (priority === "threat") {
            score = d - (e.hat === Hats.BERSERKER ? 120 : 0);
          }
          if (score < bestScore) {
            bestScore = score;
            best = e;
          }
        }
        this.state.nearestEnemy = best;
      }
      if (this.state.entities.size > 400) {
        for (const [eid, ent] of this.state.entities.entries()) {
          if (eid === this.state.player.id || eid === this.state.flags.trapId) continue;
          if (Math.hypot(ent.x - this.state.player.x, ent.y - this.state.player.y) > 1800) {
            this.state.entities.delete(eid);
            this.api.world.removeEntity(eid);
          }
        }
      }
      try {
        this.onCombatTick();
      } catch (err) {
        console.warn("[Thalor] Combat tick error:", err);
      }
    }
  };

  // src/combat/geometry.ts
  function isInRiver(y) {
    return y > RIVER_Y_MIN && y < RIVER_Y_MAX;
  }
  function isPlacementFree(state, origin, angle) {
    const tx = origin.x + Math.cos(angle) * PLACE_OFFSET;
    const ty = origin.y + Math.sin(angle) * PLACE_OFFSET;
    if (tx < MAP_MARGIN || ty < MAP_MARGIN || tx > MAP_SIZE - MAP_MARGIN || ty > MAP_SIZE - MAP_MARGIN) {
      return false;
    }
    for (const ent of state.entities.values()) {
      if (ent.id === state.player.id) continue;
      if (ent.type === RawEntityType.FIREBALL) continue;
      const block = ent.type === RawEntityType.PLAYER ? PLACE_PLAYER_BLOCK_DIST : PLACE_BLOCK_DIST;
      if (Math.hypot(ent.x - tx, ent.y - ty) < block) return false;
    }
    return true;
  }
  function findFreePlacementAngle(state, origin, base, maxSpread = Math.PI) {
    const steps = [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05, 1.4, -1.4, 1.9, -1.9, 2.5, -2.5, Math.PI];
    for (const off of steps) {
      if (Math.abs(off) > maxSpread) continue;
      if (isPlacementFree(state, origin, base + off)) return base + off;
    }
    return null;
  }
  function findFreePlacementAngles(state, origin, base, count, maxSpread = 1.4, minSep = 0.45) {
    const steps = [0, 0.48, -0.48, 0.96, -0.96, 1.38, -1.38, 1.85, -1.85, Math.PI];
    const picked = [];
    for (const off of steps) {
      if (picked.length >= count) break;
      if (Math.abs(off) > maxSpread) continue;
      const cand = base + off;
      if (!isPlacementFree(state, origin, cand)) continue;
      const tooClose = picked.some((p) => {
        const d = Math.abs(Math.atan2(Math.sin(cand - p), Math.cos(cand - p)));
        return d < minSep;
      });
      if (!tooClose) picked.push(cand);
    }
    return picked;
  }
  function findSpikeAnglesAroundTarget(state, origin, target, count, minSep = 0.45) {
    const base = Math.atan2(target.y - origin.y, target.x - origin.x);
    const candidates = [];
    const samples = 16;
    for (let i = 0; i < samples; i++) {
      const angle = base + i * Math.PI * 2 / samples;
      if (!isPlacementFree(state, origin, angle)) continue;
      const sx = origin.x + Math.cos(angle) * PLACE_OFFSET;
      const sy = origin.y + Math.sin(angle) * PLACE_OFFSET;
      const distToTarget = Math.hypot(sx - target.x, sy - target.y);
      if (distToTarget <= 155) {
        candidates.push({ angle, distToTarget });
      }
    }
    candidates.sort((a, b) => a.distToTarget - b.distToTarget);
    const picked = [];
    for (const c of candidates) {
      if (picked.length >= count) break;
      const tooClose = picked.some((p) => {
        const d = Math.abs(Math.atan2(Math.sin(c.angle - p), Math.cos(c.angle - p)));
        return d < minSep;
      });
      if (!tooClose) picked.push(c.angle);
    }
    return picked;
  }
  function hasAllyTrapNear(state, x, y, radius = 95) {
    for (const ent of state.entities.values()) {
      if (ent.type === RawEntityType.TRAP && isAlly(state, ent) && Math.hypot(ent.x - x, ent.y - y) <= radius) {
        return true;
      }
    }
    return false;
  }
  function getBreakSlot(state, settings) {
    const pref = settings.combat.autoBreakWeapon || "auto";
    if (pref === "primary") return ItemSlot.PRIMARY;
    if (pref === "secondary" && hasSecondaryWeapon(state)) return ItemSlot.SECONDARY;
    const sec = state.itemBar.secondary;
    return sec === 15 ? ItemSlot.SECONDARY : ItemSlot.PRIMARY;
  }

  // src/combat/defense.ts
  var DefenseModule = class {
    deps;
    actionLock;
    fireballCooldownTimer = null;
    boostCooldownTimer = null;
    spikePushCooldownUntil = 0;
    constructor(deps, actionLock) {
      this.deps = deps;
      this.actionLock = actionLock;
    }
    /** Returns true if a defensive counter acted on this tick. */
    tick(tick) {
      const { state, protocol } = this.deps;
      const { now, settings, origin, enemy, nearDist, nearAngle } = tick;
      if (settings.combat.antiFireball && !state.flags.antiFireballCooldown) {
        for (const ent of state.entities.values()) {
          if (ent.type === RawEntityType.FIREBALL && this.isIncomingFireball(origin, ent)) {
            const fireballAngle = origin.angleTo(ent);
            const angle = findFreePlacementAngle(state, origin, fireballAngle, 0.85);
            if (angle === null) break;
            state.flags.antiFireballCooldown = true;
            this.actionLock.lock(115);
            protocol.place(ItemSlot.PLATFORM, angle);
            this.fireballCooldownTimer = setTimeout(() => {
              state.flags.antiFireballCooldown = false;
            }, 400);
            return true;
          }
        }
      }
      if (settings.combat.antiBoost && enemy && nearDist <= 340 && nearDist >= 75 && !state.flags.antiBoostCooldown) {
        const toMeX = (origin.x - enemy.x) / nearDist;
        const toMeY = (origin.y - enemy.y) / nearDist;
        const closingSpeed = (enemy.vx || 0) * toMeX + (enemy.vy || 0) * toMeY;
        const isBoostRushing = closingSpeed >= 12 || closingSpeed >= 10 && nearDist <= 260 || enemy.hat === Hats.BOOST && nearDist <= 280;
        if (isBoostRushing && !this.hasAllyTrapToward(origin, nearAngle)) {
          const pred = predictTargetPosition(state.player, enemy, 24);
          const interceptAngle = origin.angleTo(pred);
          const freeTrapAngle = findFreePlacementAngle(state, origin, interceptAngle, 0.9);
          if (freeTrapAngle !== null) {
            state.flags.antiBoostCooldown = true;
            this.actionLock.lock(125);
            protocol.place(ItemSlot.TRAP, freeTrapAngle);
            this.boostCooldownTimer = setTimeout(() => {
              state.flags.antiBoostCooldown = false;
            }, 500);
            return true;
          }
          if (nearDist <= 165) {
            const spikeAngle = findFreePlacementAngle(state, origin, interceptAngle, 1.3);
            if (spikeAngle !== null) {
              state.flags.antiBoostCooldown = true;
              this.actionLock.lock(120);
              protocol.place(ItemSlot.SPIKE, spikeAngle);
              this.boostCooldownTimer = setTimeout(() => {
                state.flags.antiBoostCooldown = false;
              }, 500);
              return true;
            }
          }
        }
      }
      if (settings.combat.antiBoost && enemy && nearDist <= 220 && nearDist >= 75 && now >= this.spikePushCooldownUntil && !this.hasAllyTrapToward(origin, nearAngle)) {
        let dangerSpike = false;
        for (const ent of state.entities.values()) {
          if (ent.type !== RawEntityType.SPIKE && ent.type !== RawEntityType.HARD_SPIKE && ent.type !== RawEntityType.WOOD_SPIKE) continue;
          if (isAlly(state, ent)) continue;
          if (origin.distanceTo(ent) <= 115) {
            dangerSpike = true;
            break;
          }
        }
        if (dangerSpike) {
          const coverAngle = findFreePlacementAngle(state, origin, nearAngle, 0.85);
          if (coverAngle !== null) {
            this.spikePushCooldownUntil = now + 550;
            this.actionLock.lock(115);
            protocol.place(ItemSlot.TRAP, coverAngle);
            return true;
          }
        }
      }
      return false;
    }
    hasAllyTrapToward(origin, targetAngle) {
      const { state } = this.deps;
      for (const ent of state.entities.values()) {
        if (ent.type !== RawEntityType.TRAP || !isAlly(state, ent)) continue;
        if (origin.distanceTo(ent) > 145) continue;
        const diff = Math.abs(
          Math.atan2(Math.sin(origin.angleTo(ent) - targetAngle), Math.cos(origin.angleTo(ent) - targetAngle))
        );
        if (diff < 0.65) return true;
      }
      return false;
    }
    /** Only spend a platform on a nearby projectile that is actually closing on us. */
    isIncomingFireball(origin, ent) {
      const dx = origin.x - ent.x;
      const dy = origin.y - ent.y;
      const distance = Math.hypot(dx, dy);
      const speed = Math.hypot(ent.vx || 0, ent.vy || 0);
      const maxRange = speed > 5 ? 195 : 170;
      if (distance >= maxRange) return false;
      if (speed < 0.5) return distance < 105;
      return ((ent.vx || 0) * dx + (ent.vy || 0) * dy) / distance > 1;
    }
    reset() {
      if (this.fireballCooldownTimer) clearTimeout(this.fireballCooldownTimer);
      if (this.boostCooldownTimer) clearTimeout(this.boostCooldownTimer);
      this.fireballCooldownTimer = null;
      this.boostCooldownTimer = null;
      this.spikePushCooldownUntil = 0;
      this.deps.state.flags.antiFireballCooldown = false;
      this.deps.state.flags.antiBoostCooldown = false;
    }
  };

  // src/combat/weapons.ts
  var WEAPON_STATS = {
    0: { reloadMs: 350, range: 100 },
    // Tool Hammer
    1: { reloadMs: 300, range: 120 },
    // Stone Sword
    2: { reloadMs: 380, range: 145 },
    // Stone Spear
    3: { reloadMs: 340, range: 115 },
    // Stone Axe
    4: { reloadMs: 1250, range: 950, heavy: true },
    // Musket
    11: { reloadMs: 400, range: 90 },
    // Shield
    13: { reloadMs: 240, range: 115 },
    // Stick
    15: { reloadMs: 350, range: 110 },
    // Hammer
    17: { reloadMs: 300, range: 130, heavy: true },
    // Katana
    26: { reloadMs: 600, range: 700 },
    // Bow
    27: { reloadMs: 700, range: 800 },
    // Crossbow
    28: { reloadMs: 400, range: 165, heavy: true },
    // Naginata
    30: { reloadMs: 360, range: 120, heavy: true },
    // Great Axe
    31: { reloadMs: 320, range: 115 },
    // Bat
    50: { reloadMs: 500, range: 500 },
    // Pearl
    57: { reloadMs: 350, range: 135, heavy: true }
    // Scythe
  };
  function getWeaponReloadMs(weaponId) {
    return WEAPON_STATS[weaponId]?.reloadMs ?? 320;
  }
  function isHeavyWeapon(weaponId) {
    return Boolean(WEAPON_STATS[weaponId]?.heavy);
  }
  function isRangedSecondary(weaponId) {
    return weaponId === 4 || weaponId === 26 || weaponId === 27;
  }
  var WeaponTracker = class {
    lastLocalSwingBySlot = /* @__PURE__ */ new Map();
    lastEnemySwingById = /* @__PURE__ */ new Map();
    recordLocalSwing(slot, now = performance.now()) {
      this.lastLocalSwingBySlot.set(slot, now);
    }
    /** Uses an 85% reload threshold so high-ping players don't stall waiting for the exact ms. */
    isSlotReady(slot, weaponId, now = performance.now()) {
      const last = this.lastLocalSwingBySlot.get(slot);
      if (last === void 0) return true;
      return now - last >= getWeaponReloadMs(weaponId) * 0.85;
    }
    recordEnemySwing(entityId, now = performance.now()) {
      this.lastEnemySwingById.set(entityId, now);
      if (this.lastEnemySwingById.size > 64) {
        for (const [id, ts] of this.lastEnemySwingById) {
          if (now - ts > 1500) this.lastEnemySwingById.delete(id);
        }
      }
    }
    isEnemySwinging(entityId, now = performance.now(), windowMs = 280) {
      const last = this.lastEnemySwingById.get(entityId);
      return last !== void 0 && now - last <= windowMs;
    }
    reset() {
      this.lastLocalSwingBySlot.clear();
      this.lastEnemySwingById.clear();
    }
  };

  // src/combat/finishers.ts
  var FinishersModule = class {
    deps;
    services;
    cooldownTimers = /* @__PURE__ */ new Map();
    constructor(deps, services) {
      this.deps = deps;
      this.services = services;
    }
    /** Returns true if a finisher fired on this tick. */
    tick(tick) {
      const { state, protocol } = this.deps;
      const { now, settings, enemy, hp, nearDist, nearAngle } = tick;
      const weapons = this.services.weapons;
      const primaryReady = !weapons || weapons.isSlotReady(ItemSlot.PRIMARY, state.itemBar.primary, now);
      const secondaryReady = !weapons || weapons.isSlotReady(ItemSlot.SECONDARY, state.itemBar.secondary, now);
      const hasRangedSec = hasSecondaryWeapon(state) && isRangedSecondary(state.itemBar.secondary);
      const canBerserk = protocol.hatReady() && !this.services.isBullspamming() && !this.services.hats.isProtected(now) && state.player.hat !== Hats.BERSERKER;
      if (settings.combat.musketSync && settings.combat.doubleMusketSync && hasRangedSec && enemy && hp >= 55 && enemy.health <= 70 && nearDist <= 165 && !state.flags.shotSyncCooldown && primaryReady && secondaryReady) {
        state.flags.shotSyncCooldown = true;
        this.services.actionLock.lock(200);
        if (canBerserk) {
          protocol.equipHat(Hats.BERSERKER, true, false);
          this.services.hats.markTempSource("sync");
        }
        protocol.selectSlot(ItemSlot.PRIMARY, true);
        protocol.hit(nearAngle);
        weapons?.recordLocalSwing(ItemSlot.PRIMARY, now);
        const aimDir = computeAimAngle(state, settings, enemy, 28);
        protocol.selectSlot(ItemSlot.SECONDARY, true);
        protocol.hit(aimDir);
        weapons?.recordLocalSwing(ItemSlot.SECONDARY, now);
        protocol.restoreWeapon(true);
        protocol.resumeHeldAttack();
        this.clearCooldown("shot", 1400);
        return true;
      }
      if (settings.combat.naginataSync && enemy && hp >= 55 && enemy.health <= 65 && nearDist <= 165 && !state.flags.hitSyncCooldown && primaryReady) {
        state.flags.hitSyncCooldown = true;
        this.services.actionLock.lock(180);
        protocol.selectSlot(ItemSlot.PRIMARY, true);
        if (canBerserk) {
          protocol.equipHat(Hats.BERSERKER, true, false);
          this.services.hats.markTempSource("sync");
        }
        protocol.hit(nearAngle);
        weapons?.recordLocalSwing(ItemSlot.PRIMARY, now);
        protocol.restoreWeapon(true);
        protocol.resumeHeldAttack();
        this.clearCooldown("hit", 750);
        return true;
      }
      if (settings.combat.musketSync && hasRangedSec && enemy && hp >= 55 && enemy.health <= (settings.combat.doubleMusketSync ? 70 : 49) && nearDist <= 950 && !state.flags.shotSyncCooldown && secondaryReady) {
        state.flags.shotSyncCooldown = true;
        this.services.actionLock.lock(160);
        const aimDir = computeAimAngle(state, settings, enemy, 28);
        protocol.selectSlot(ItemSlot.SECONDARY, true);
        protocol.hit(aimDir);
        weapons?.recordLocalSwing(ItemSlot.SECONDARY, now);
        protocol.restoreWeapon(true);
        protocol.resumeHeldAttack();
        this.clearCooldown("shot", 1400);
        return true;
      }
      return false;
    }
    clearCooldown(kind, delay) {
      const existing = this.cooldownTimers.get(kind);
      if (existing) clearTimeout(existing);
      this.cooldownTimers.set(kind, setTimeout(() => {
        if (kind === "hit") this.deps.state.flags.hitSyncCooldown = false;
        else this.deps.state.flags.shotSyncCooldown = false;
        this.cooldownTimers.delete(kind);
      }, delay));
    }
    reset() {
      for (const timer of this.cooldownTimers.values()) clearTimeout(timer);
      this.cooldownTimers.clear();
      this.deps.state.flags.hitSyncCooldown = false;
      this.deps.state.flags.shotSyncCooldown = false;
    }
  };

  // src/combat/hats.ts
  var HatArbiter = class {
    state;
    protocol;
    damage;
    weapons;
    manualHatLockUntil = 0;
    activeAutoHatSource = "none";
    autoHatRestoreSince = 0;
    constructor(deps, damage, weapons) {
      this.state = deps.state;
      this.protocol = deps.protocol;
      this.damage = damage;
      this.weapons = weapons;
    }
    /** Call when user manually equips a hat so AutoHats don't immediately overwrite it. */
    notifyManualEquip(lockMs = 1600) {
      this.manualHatLockUntil = performance.now() + lockMs;
      this.activeAutoHatSource = "none";
    }
    isManualLocked(now) {
      return now < this.manualHatLockUntil;
    }
    /** True when a manual hat lock, Scuba, or Immunity owns the hat slot. */
    isProtected(now) {
      return this.isManualLocked(now) || this.activeAutoHatSource === "scuba" || this.activeAutoHatSource === "immunity";
    }
    getActiveSource() {
      return this.activeAutoHatSource;
    }
    markTempSource(source) {
      this.activeAutoHatSource = source;
    }
    evaluate(tick, trapNeedsDemolist) {
      if (this.state.flags.fastBreaking) return;
      const { now, settings, enemy, nearDist, hp } = tick;
      if (!trapNeedsDemolist && now < this.manualHatLockUntil) return;
      let desiredSource = "none";
      let desiredHat = null;
      const incomingHeavySwing = Boolean(
        enemy && nearDist <= 240 && this.weapons?.isEnemySwinging(enemy.id, now) && (isHeavyWeapon(enemy.weapon) || enemy.hat === Hats.BERSERKER)
      );
      if (trapNeedsDemolist) {
        desiredSource = "trap";
        desiredHat = Hats.DEMOLIST;
      } else if (settings.combat.autoScuba && isInRiver(this.state.player.y)) {
        desiredSource = "scuba";
        desiredHat = Hats.SCUBA;
      } else if (!settings.combat.legitMode && settings.combat.autoImmunity && enemy && nearDist <= 260 && (enemy.hat === Hats.BERSERKER || enemy.hat === Hats.SPIKE_GEAR || hp <= 70 || this.damage.isUnderHitSpam(now) || incomingHeavySwing)) {
        desiredSource = "immunity";
        desiredHat = Hats.IMMUNITY;
      } else if (settings.combat.autoJungle && hp <= 60 && nearDist > 165) {
        desiredSource = "jungle";
        desiredHat = Hats.JUNGLE;
      } else if (!settings.combat.legitMode && settings.combat.autoBoostChase && enemy && nearDist > 290 && nearDist < 650 && hp >= 80) {
        desiredSource = "boost";
        desiredHat = Hats.BOOST;
      }
      if (desiredHat !== null) {
        this.autoHatRestoreSince = 0;
        if (this.state.player.hat === desiredHat) {
          this.activeAutoHatSource = desiredSource;
        } else if (this.protocol.hatReady()) {
          this.protocol.equipHat(desiredHat, true, false);
          this.activeAutoHatSource = desiredSource;
        }
        return;
      }
      if (this.activeAutoHatSource !== "none") {
        const restoreHat = this.state.player.savedHat || Hats.CRYSTAL;
        if (this.state.player.hat === restoreHat) {
          this.activeAutoHatSource = "none";
          this.autoHatRestoreSince = 0;
          return;
        }
        if (!this.autoHatRestoreSince) this.autoHatRestoreSince = now;
        if (now - this.autoHatRestoreSince > 4e3) {
          this.activeAutoHatSource = "none";
          this.autoHatRestoreSince = 0;
          return;
        }
        if (this.protocol.hatReady()) {
          this.protocol.equipHat(restoreHat, true);
        }
      }
    }
    reset() {
      this.activeAutoHatSource = "none";
      this.autoHatRestoreSince = 0;
    }
  };

  // src/combat/healing.ts
  function getLoveyHealDelay(hp) {
    const dmgTaken = Math.max(0, 100 - hp);
    if (dmgTaken >= 70) return Math.max(20, 100 - dmgTaken);
    if (dmgTaken >= 40) return 77;
    return 110;
  }
  function applyPingAdjustment(delayMs, ping, minFloor) {
    if (!Number.isFinite(ping) || ping <= 40 || delayMs <= minFloor) return delayMs;
    const trim = Math.min(25, Math.round((ping - 40) * 0.35));
    return Math.max(minFloor, delayMs - trim);
  }
  var HealingModule = class {
    deps;
    services;
    healLoopActive = false;
    healLoopTimer = null;
    loopGeneration = 0;
    lifeGeneration = 0;
    recentHealTimes = [];
    lastHealAt = -Infinity;
    lastTickHp = 100;
    constructor(deps, services) {
      this.deps = deps;
      this.services = services;
    }
    /** ms until eating is safe (0 = safe now). */
    msUntilSafeEat(now, settings) {
      const mode = settings.combat.healMode || "hybrid";
      if (!settings.combat.antiClownHeal || mode === "lovey") return 0;
      this.services.damage.recordDamageIfNew(now);
      const cutoff = now - 1050;
      while (this.recentHealTimes.length && this.recentHealTimes[0] < cutoff) {
        this.recentHealTimes.shift();
      }
      this.services.damage.decayShame(now);
      const baseCfg = Number(settings.combat.autoHealDelay) || 145;
      const minSpacing = mode === "hybrid" ? Math.max(70, Math.min(110, baseCfg - 45)) : Math.max(95, baseCfg - 25);
      let wait = Math.max(0, this.lastHealAt + minSpacing - now);
      if (this.recentHealTimes.length >= 4) {
        wait = Math.max(wait, this.recentHealTimes[0] + 1050 - now);
      }
      const sinceDmg = now - this.deps.state.flags.lastDamageAt;
      const hardFloor = mode === "hybrid" ? TICK_SHAME_MS : SHAME_GAP_MS;
      const criticalEmergency = this.deps.state.player.health <= 25 && this.services.damage.getShameEstimate() < 3;
      if (sinceDmg < hardFloor && !criticalEmergency) {
        wait = Math.max(wait, hardFloor - sinceDmg);
      }
      return wait;
    }
    performSafeHeal() {
      const now = performance.now();
      const settings = this.deps.getSettings();
      if (this.msUntilSafeEat(now, settings) > 0) return false;
      this.services.damage.noteHeal(now);
      this.lastHealAt = now;
      this.recentHealTimes.push(now);
      this.services.actionLock.lock(85);
      this.services.onHealPlaced();
      this.deps.protocol.place(ItemSlot.FOOD, this.deps.state.mouse.angle);
      return true;
    }
    startHealLoop() {
      if (this.healLoopActive) return;
      this.healLoopActive = true;
      const gen = ++this.loopGeneration;
      const settings0 = this.deps.getSettings();
      const hp0 = this.deps.state.player.health;
      const now0 = performance.now();
      const ping0 = this.deps.state.stats.ping;
      const mode0 = settings0.combat.healMode || "hybrid";
      const baseDelay = Math.max(95, Math.min(260, Number(settings0.combat.autoHealDelay) || 145));
      const urgentHitSpam = hp0 <= 42 && this.services.damage.isUnderHitSpam(now0) && !settings0.combat.legitMode;
      const rawInitial = settings0.combat.legitMode ? Math.floor(130 + Math.random() * 80) : mode0 === "lovey" && !settings0.combat.antiClownHeal ? getLoveyHealDelay(hp0) : mode0 === "high_ping" ? ping0 >= 80 ? 195 : Math.max(
        settings0.combat.antiClownHeal ? TICK_SHAME_MS : 65,
        getLoveyHealDelay(hp0) + Math.floor(Math.random() * 20)
      ) : urgentHitSpam && !settings0.combat.antiClownHeal ? Math.floor(25 + Math.random() * 25) : mode0 === "hybrid" ? Math.max(TICK_SHAME_MS, getLoveyHealDelay(hp0) + Math.floor(Math.random() * 22)) : settings0.combat.antiClownHeal ? Math.floor(
        (hp0 < 40 ? Math.max(TICK_SHAME_MS, baseDelay - 25) : baseDelay - 15) + Math.random() * 28
      ) : Math.floor(70 + Math.random() * 25);
      const initialFloor = settings0.combat.antiClownHeal && mode0 !== "lovey" ? TICK_SHAME_MS : 20;
      const initialDelay = !settings0.combat.legitMode && (mode0 === "hybrid" || mode0 === "lovey") ? applyPingAdjustment(rawInitial, ping0, initialFloor) : rawInitial;
      const step = () => {
        this.healLoopTimer = null;
        if (gen !== this.loopGeneration || !this.healLoopActive) return;
        try {
          const settings = this.deps.getSettings();
          const hp = this.deps.state.player.health;
          if (!this.deps.state.player.alive) {
            this.healLoopActive = false;
            return;
          }
          const isLegit = settings.combat.legitMode;
          const shouldHeal = isLegit ? settings.combat.legitAutoHeal && hp <= 65 : settings.combat.autoHeal && hp <= 95;
          if (!shouldHeal) {
            this.healLoopActive = false;
            return;
          }
          if (!this.performSafeHeal()) {
            const wait = this.msUntilSafeEat(performance.now(), settings);
            this.healLoopTimer = setTimeout(step, Math.max(15, wait + 4 + Math.floor(Math.random() * 12)));
            return;
          }
          const cfgDelay = Math.max(95, Math.min(260, Number(settings.combat.autoHealDelay) || 145));
          const healMode = settings.combat.healMode || "hybrid";
          const ping = this.deps.state.stats.ping;
          const jitter = Math.floor((Math.random() - 0.5) * 36);
          let nextDelay = cfgDelay + jitter;
          const nearest = this.deps.state.nearestEnemy;
          const nearClose = nearest && Math.hypot(nearest.x - this.deps.state.player.x, nearest.y - this.deps.state.player.y) <= 165;
          const trappedWithSpike = this.services.isTrapped() && Boolean(this.services.hasLethalSpike?.()) && hp <= 75;
          if (isLegit) {
            nextDelay = Math.floor(150 + Math.random() * 90);
          } else if (healMode === "lovey") {
            nextDelay = applyPingAdjustment(getLoveyHealDelay(hp), ping, 20);
          } else if (healMode === "high_ping") {
            nextDelay = ping >= 80 ? 195 : Math.max(65, getLoveyHealDelay(hp) + Math.floor(Math.random() * 20));
          } else if (healMode === "hybrid") {
            const base = trappedWithSpike ? Math.min(getLoveyHealDelay(hp), 77) : getLoveyHealDelay(hp);
            nextDelay = applyPingAdjustment(
              Math.max(65, base + Math.floor(Math.random() * 20)),
              ping,
              settings.combat.antiClownHeal ? TICK_SHAME_MS : 65
            );
          } else if (trappedWithSpike || hp <= 35 && (this.services.isTrapped() || nearClose)) {
            nextDelay = Math.max(95, cfgDelay - 30) + Math.floor(Math.random() * 18);
          } else if (hp < 40) {
            nextDelay = Math.max(105, cfgDelay - 25) + Math.floor(Math.random() * 24);
          } else if (hp < 75) {
            nextDelay = Math.max(125, cfgDelay - 10) + Math.floor(Math.random() * 28);
          } else {
            nextDelay = Math.max(155, cfgDelay + 25) + Math.floor(Math.random() * 35);
          }
          this.healLoopTimer = setTimeout(step, Math.max(healMode === "lovey" ? 20 : 65, nextDelay));
        } catch {
          this.healLoopActive = false;
          this.healLoopTimer = null;
        }
      };
      this.healLoopTimer = setTimeout(step, initialDelay);
    }
    /** Returns true when Anti-Sync fired on this tick. */
    tick(tick) {
      const { now, settings, enemy, nearDist, hp, isLegit } = tick;
      const { state, protocol, notify } = this.deps;
      const bigHit = this.lastTickHp - hp >= 30;
      this.lastTickHp = hp;
      let antiSyncFired = false;
      const isCrystal = state.player.hat === Hats.CRYSTAL;
      if (!isLegit && settings.combat.antiSync && enemy && nearDist <= 185 && (hp <= 65 || hp <= 50 && isCrystal) && !state.flags.antiSyncCooldown) {
        antiSyncFired = true;
        state.flags.antiSyncCooldown = true;
        const lifeGen = this.lifeGeneration;
        const finisherWindow = settings.combat.naginataSync && enemy.health <= 65 && hp >= 55;
        const hatSource = this.services.hats.getActiveSource();
        const hatBusy = this.services.hats.isManualLocked(now) || hatSource === "scuba" || hatSource === "immunity";
        if (!isCrystal && !finisherWindow && !hatBusy && protocol.hatReady() && !this.services.isTrapped()) {
          protocol.equipHat(Hats.CRYSTAL, true, false);
          this.services.hats.markTempSource("sync");
        }
        const isLoveyRaw = settings.combat.healMode === "lovey" || !settings.combat.antiClownHeal;
        if (isLoveyRaw && hp <= 50) {
          this.performSafeHeal();
          this.performSafeHeal();
        } else {
          const safeWait = isLoveyRaw ? 0 : this.msUntilSafeEat(now, settings);
          const firstDelay = isLoveyRaw ? 0 : Math.max(safeWait > 0 ? safeWait + 4 : 0, Math.floor(20 + Math.random() * 20));
          setTimeout(() => {
            if (lifeGen !== this.lifeGeneration || !state.player.alive || state.player.health > 88) return;
            if (!this.performSafeHeal()) {
              const retryWait = this.msUntilSafeEat(performance.now(), this.deps.getSettings());
              setTimeout(() => {
                if (lifeGen === this.lifeGeneration && state.player.alive && state.player.health <= 88) {
                  this.performSafeHeal();
                }
              }, Math.max(10, retryWait + 4));
            }
            if (hp <= 50 && state.player.alive && state.player.health <= 75) {
              const followDelay = isLoveyRaw ? 25 : Math.max(95, this.msUntilSafeEat(performance.now(), this.deps.getSettings()) + 4);
              setTimeout(() => {
                if (lifeGen === this.lifeGeneration && state.player.alive && state.player.health <= 80) {
                  this.performSafeHeal();
                }
              }, followDelay);
            }
          }, firstDelay);
        }
        this.startHealLoop();
        notify("warning", "Anti-Sync", "Blocked insta-kill burst!", 1600);
        setTimeout(() => {
          state.flags.antiSyncCooldown = false;
        }, 420);
      }
      const healMode = settings.combat.healMode || "hybrid";
      if (!antiSyncFired && bigHit && !isLegit && settings.combat.autoHeal && healMode !== "safe" && !(healMode === "high_ping" && state.stats.ping >= 80)) {
        const lifeGen = this.lifeGeneration;
        const waitMs = healMode === "lovey" && !settings.combat.antiClownHeal ? getLoveyHealDelay(hp) : Math.max(TICK_SHAME_MS + 5, getLoveyHealDelay(hp));
        setTimeout(() => {
          if (lifeGen === this.lifeGeneration && state.player.alive && state.player.health <= 95) {
            this.performSafeHeal();
          }
        }, waitMs);
      }
      if (isLegit) {
        if (settings.combat.legitAutoHeal && hp <= 65) {
          this.startHealLoop();
        }
      } else if (settings.combat.autoHeal && hp <= 95) {
        this.startHealLoop();
      } else if (hp >= 100) {
        state.flags.healthWarned = false;
      } else if (hp < 100 && !settings.combat.autoHeal && !state.flags.healthWarned) {
        state.flags.healthWarned = true;
        notify("warning", "Auto Heal Off", "Auto Heal is currently disabled.", 3200);
      }
      return antiSyncFired;
    }
    reset() {
      this.loopGeneration++;
      this.lifeGeneration++;
      this.healLoopActive = false;
      if (this.healLoopTimer !== null) {
        clearTimeout(this.healLoopTimer);
        this.healLoopTimer = null;
      }
      this.recentHealTimes.length = 0;
      this.lastHealAt = -Infinity;
      this.lastTickHp = 100;
    }
  };

  // src/combat/macros.ts
  var MacroManager = class {
    deps;
    services;
    activeMacros = /* @__PURE__ */ new Map();
    constructor(deps, services) {
      this.deps = deps;
      this.services = services;
    }
    /**
     * True while the player is manually driving a build/heal macro or fast-breaking.
     * Holding LMB and Bullspam deliberately do NOT count so finishers/Aimbot/Auto Place keep working.
     */
    isUserBusy() {
      if (this.deps.state.flags.fastBreaking) return true;
      for (const id of this.activeMacros.keys()) {
        if (id !== "bullspam") return true;
      }
      return false;
    }
    /** True while Space/LMB Bullspam is running (hat-swapping finishers must stand down). */
    isBullspamming() {
      return this.activeMacros.has("bullspam");
    }
    executeSpikeInsta() {
      const { state, getSettings, protocol } = this.deps;
      const settings = getSettings();
      if (settings.combat.legitMode || !state.player.alive || this.services.isTrapped()) return;
      this.services.actionLock.lock(220);
      this.services.hats.notifyManualEquip(600);
      const dir = computeAimAngle(state, settings, state.nearestEnemy, 35);
      if (state.player.hat !== Hats.BERSERKER) {
        protocol.equipHat(Hats.BERSERKER, true, false);
        this.services.hats.markTempSource("sync");
      }
      protocol.selectSlot(ItemSlot.PRIMARY, true);
      protocol.hit(dir);
      setTimeout(() => {
        if (!state.player.alive || this.services.isTrapped()) return;
        protocol.place(ItemSlot.SPIKE, dir);
      }, 55);
    }
    executeSpikeCircle() {
      const { state, getSettings, protocol } = this.deps;
      const settings = getSettings();
      if (settings.combat.legitMode || !state.player.alive || this.services.isTrapped()) return;
      this.services.actionLock.lock(220);
      const base = state.nearestEnemy ? Math.atan2(state.nearestEnemy.y - state.player.y, state.nearestEnemy.x - state.player.x) : state.mouse.angle;
      const offsets = [0, Math.PI / 2, Math.PI, Math.PI * 3 / 2];
      const origin = new Vec2(state.player.x, state.player.y);
      const valid = offsets.filter((off) => isPlacementFree(state, origin, base + off));
      valid.forEach((off, idx) => {
        setTimeout(() => {
          if (!state.player.alive || this.services.isTrapped()) return;
          protocol.place(ItemSlot.SPIKE, base + off);
        }, idx * 32);
      });
    }
    /**
     * Bullspam / Hitspam (Space or LMB hold): fast weapon hit-spam with ZERO Berserker/hat swapping
     * so your 1.5s hat cooldown is never wasted. Yields automatically while trapped or fast-breaking.
     */
    startBullspam() {
      const { state, getSettings, protocol } = this.deps;
      const settings = getSettings();
      if (!settings.combat.bullspam || settings.combat.legitMode || !state.player.alive) return;
      if (this.activeMacros.has("bullspam")) return;
      const swing = () => {
        const s = getSettings();
        if (!s.combat.bullspam || s.combat.legitMode || !state.player.alive) {
          this.stopBullspam();
          return;
        }
        if (this.services.isTrapped() || state.flags.fastBreaking) return;
        const enemy = state.nearestEnemy;
        const dist = enemy ? Math.hypot(enemy.x - state.player.x, enemy.y - state.player.y) : Infinity;
        const dir = enemy && dist <= 220 ? computeAimAngle(state, s, enemy, 35) : state.mouse.angle;
        protocol.selectSlot(ItemSlot.PRIMARY, false);
        protocol.hit(dir);
      };
      swing();
      const timer = setInterval(() => {
        if (!this.activeMacros.has("bullspam")) return;
        swing();
      }, 80);
      this.activeMacros.set("bullspam", timer);
    }
    stopBullspam() {
      if (!this.activeMacros.has("bullspam")) return;
      const { state, protocol } = this.deps;
      this.stopMacro("bullspam");
      if (!state.keysDown.lmb) {
        protocol.stopAttack();
      }
      if (state.player.alive && !this.services.isTrapped() && !state.flags.fastBreaking) {
        protocol.restoreWeapon(false);
      }
    }
    startMacro(id, action, getIntervalMs) {
      if (this.activeMacros.has(id)) return;
      const runIfAllowed = () => {
        if (this.services.isTrapped() && id !== "heal" && this.deps.getSettings().combat.autoBreakTrap && !this.deps.getSettings().combat.legitMode) {
          return;
        }
        action();
      };
      runIfAllowed();
      const timer = setInterval(() => {
        if (!this.activeMacros.has(id)) return;
        runIfAllowed();
      }, Math.max(16, getIntervalMs()));
      this.activeMacros.set(id, timer);
    }
    stopMacro(id) {
      const timer = this.activeMacros.get(id);
      if (timer !== void 0) {
        clearInterval(timer);
        this.activeMacros.delete(id);
      }
    }
    stopAllMacros() {
      if (this.activeMacros.has("bullspam")) this.stopBullspam();
      for (const [id, timer] of this.activeMacros.entries()) {
        clearInterval(timer);
        this.activeMacros.delete(id);
      }
    }
    getPlacementInterval() {
      const cps = Math.max(1, Math.min(60, Number(this.deps.getSettings().combat.placementCps) || 25));
      return Math.round(1e3 / cps);
    }
  };

  // src/combat/passive.ts
  var PassiveModule = class {
    deps;
    actionLock;
    constructor(deps, actionLock) {
      this.deps = deps;
      this.actionLock = actionLock;
    }
    tick(tick) {
      const { state, protocol } = this.deps;
      const { settings, origin, enemy, nearDist, hp } = tick;
      const isSafe = nearDist >= 360 && hp >= 85;
      if (isSafe && settings.combat.autoMill && !state.flags.autoMillCooldown) {
        if (state.flags.lastMoveX < 0 || state.flags.lastMoveY < 0) {
          state.flags.lastMoveX = state.player.x;
          state.flags.lastMoveY = state.player.y;
        } else {
          const moved = Math.hypot(
            state.player.x - state.flags.lastMoveX,
            state.player.y - state.flags.lastMoveY
          );
          if (moved > 95) {
            const backAngle = Math.atan2(
              state.flags.lastMoveY - state.player.y,
              state.flags.lastMoveX - state.player.x
            );
            const freeAngle = findFreePlacementAngle(state, origin, backAngle, 0.9);
            state.flags.lastMoveX = state.player.x;
            state.flags.lastMoveY = state.player.y;
            if (freeAngle !== null) {
              state.flags.autoMillCooldown = true;
              this.actionLock.lock(140);
              protocol.place(ItemSlot.WINDMILL, freeAngle);
              setTimeout(() => {
                state.flags.autoMillCooldown = false;
              }, 450);
              return;
            }
          }
        }
      }
      if (isSafe && settings.combat.autoBreakMyObj && nearDist >= 480) {
        for (const ent of state.entities.values()) {
          if (!isAlly(state, ent)) continue;
          const isTrapOrSpike = ent.type === RawEntityType.TRAP || ent.type === RawEntityType.SPIKE || ent.type === RawEntityType.HARD_SPIKE || ent.type === RawEntityType.WOOD_SPIKE;
          if (isTrapOrSpike && origin.distanceTo(ent) <= 150) {
            if (ent.type === RawEntityType.TRAP && enemy && Math.hypot(enemy.x - ent.x, enemy.y - ent.y) < 220) {
              continue;
            }
            this.actionLock.lock(200);
            protocol.selectSlot(getBreakSlot(state, settings), true);
            protocol.hit(origin.angleTo(ent));
            protocol.restoreWeapon(true);
            protocol.resumeHeldAttack();
            return;
          }
        }
      }
      if (settings.misc.autoChat && !state.flags.autoChatCooldown) {
        const msgs = settings.misc.autoChatMessages.filter((m) => m && m.trim().length > 0);
        if (msgs.length > 0) {
          state.flags.autoChatCooldown = true;
          protocol.chat(msgs[state.flags.autoChatIndex % msgs.length]);
          state.flags.autoChatIndex++;
          setTimeout(() => {
            state.flags.autoChatCooldown = false;
          }, 2400);
        }
      }
    }
  };

  // src/combat/placer.ts
  var PlacerModule = class {
    deps;
    services;
    constructor(deps, services) {
      this.deps = deps;
      this.services = services;
    }
    /** Returns true if Auto Placer or Auto Turret acted on this tick. */
    tick(tick) {
      const { state, protocol } = this.deps;
      const { now, settings, origin, enemy, hp, nearDist, nearAngle } = tick;
      const canBerserk = protocol.hatReady() && !this.services.isBullspamming() && !this.services.hats.isProtected(now) && state.player.hat !== Hats.BERSERKER;
      if (settings.combat.autoPlacer && enemy && hp >= 60 && nearDist <= 210 && !state.flags.autoPlacerCooldown) {
        const enemyInMyTrap = isEnemyInAllyTrap(state, enemy);
        const style = settings.combat.autoPlaceStyle || "dsync_plus";
        if (style === "lovey_flank") {
          const offsets = enemyInMyTrap ? [1.5, -1.5, 0] : [0.45, -0.45, 0];
          const freeOff = offsets.find((o) => isPlacementFree(state, origin, nearAngle + o));
          if (freeOff !== void 0) {
            state.flags.autoPlacerCooldown = true;
            this.services.actionLock.lock(120);
            if (enemyInMyTrap && canBerserk) {
              protocol.equipHat(Hats.BERSERKER, true, false);
              this.services.hats.markTempSource("sync");
            }
            protocol.place(enemyInMyTrap ? ItemSlot.SPIKE : ItemSlot.TRAP, nearAngle + freeOff);
            setTimeout(() => {
              state.flags.autoPlacerCooldown = false;
            }, Math.max(90, 1e3 / settings.combat.placementCps));
            return true;
          }
        } else if (enemyInMyTrap) {
          const angles = findSpikeAnglesAroundTarget(state, origin, enemy, 3, 0.45);
          if (angles.length > 0) {
            state.flags.autoPlacerCooldown = true;
            this.services.actionLock.lock(150);
            if (canBerserk) {
              protocol.equipHat(Hats.BERSERKER, true, false);
              this.services.hats.markTempSource("sync");
            }
            angles.forEach((a, idx) => {
              if (idx === 0) {
                protocol.place(ItemSlot.SPIKE, a);
              } else {
                setTimeout(() => {
                  if (state.player.alive && !this.services.isTrapped()) {
                    protocol.place(ItemSlot.SPIKE, a);
                  }
                }, idx * 28);
              }
            });
            setTimeout(() => {
              state.flags.autoPlacerCooldown = false;
            }, Math.max(120, 1e3 / settings.combat.placementCps));
            return true;
          }
        } else {
          const pred = predictTargetPosition(state.player, enemy, 24);
          if (!hasAllyTrapNear(state, pred.x, pred.y, 95)) {
            const angles = findFreePlacementAngles(state, origin, origin.angleTo(pred), 2, 0.95, 0.5);
            if (angles.length > 0) {
              state.flags.autoPlacerCooldown = true;
              this.services.actionLock.lock(130);
              protocol.place(ItemSlot.TRAP, angles[0]);
              if (angles[1] !== void 0 && settings.combat.placementMode !== "standard") {
                setTimeout(() => {
                  if (state.player.alive && !this.services.isTrapped()) {
                    protocol.place(ItemSlot.TRAP, angles[1]);
                  }
                }, 30);
              }
              setTimeout(() => {
                state.flags.autoPlacerCooldown = false;
              }, Math.max(90, 1e3 / settings.combat.placementCps));
              return true;
            }
          }
        }
      }
      if (settings.combat.autoTurret && enemy && hp >= 70 && nearDist <= 300 && !state.flags.autoTurretCooldown) {
        const pred = predictTargetPosition(state.player, enemy, 26);
        const angle = findFreePlacementAngle(state, origin, origin.angleTo(pred), 0.9);
        if (angle !== null) {
          state.flags.autoTurretCooldown = true;
          this.services.actionLock.lock(150);
          protocol.place(ItemSlot.TURRET, angle);
          setTimeout(() => {
            state.flags.autoTurretCooldown = false;
          }, 1800);
          return true;
        }
      }
      return false;
    }
    /** Reactive AutoReplacer invoked when SploopProtocolAdapter removes a destroyed entity (flags & 2). */
    onEntityDestroyed(ev) {
      const { state, getSettings, protocol } = this.deps;
      const settings = getSettings();
      const { entity: oldEntity, x, y, prevNearestEnemy } = ev;
      if (!state.player.alive || !settings.combat.autoReplacer || settings.combat.legitMode || state.flags.breakingTrap || this.services.isTrapped() || oldEntity.type === RawEntityType.PLAYER || oldEntity.type === RawEntityType.FIREBALL || !isAlly(state, oldEntity) || !prevNearestEnemy || Math.hypot(prevNearestEnemy.x - state.player.x, prevNearestEnemy.y - state.player.y) >= 300) {
        return;
      }
      const enemyTrapped = isEnemyInAllyTrap(state, prevNearestEnemy);
      const replaceItem = enemyTrapped && settings.combat.naginataSync ? ItemSlot.SPIKE : oldEntity.type === RawEntityType.SPIKE || oldEntity.type === RawEntityType.HARD_SPIKE || oldEntity.type === RawEntityType.WOOD_SPIKE ? ItemSlot.SPIKE : oldEntity.type === RawEntityType.TRAP ? ItemSlot.TRAP : null;
      if (replaceItem === null) return;
      const replaceDist = Math.hypot(x - state.player.x, y - state.player.y);
      if (replaceDist <= 155) {
        for (const ent of state.entities.values()) {
          if (ent.type === RawEntityType.PLAYER || ent.type === RawEntityType.FIREBALL) continue;
          if (Math.hypot(ent.x - x, ent.y - y) < 28) return;
        }
        const replaceAngle = Math.atan2(y - state.player.y, x - state.player.x);
        protocol.place(replaceItem, replaceAngle);
      }
    }
  };

  // src/combat/trapEscape.ts
  var TrapEscapeModule = class {
    deps;
    actionLock;
    trapSession = null;
    detectedTrapId = null;
    spikeTargetId = null;
    spikeTargetUntil = 0;
    lastTrapSwingAt = 0;
    holdingAttack = false;
    constructor(deps, services) {
      this.deps = deps;
      this.actionLock = services.actionLock;
    }
    isTrapped() {
      const id = this.trapSession?.id ?? this.detectedTrapId;
      return id !== null && this.deps.state.entities.has(id);
    }
    hasLethalSpike() {
      return this.spikeTargetId !== null;
    }
    clearHoldingAttack() {
      this.holdingAttack = false;
    }
    detectTrap(origin) {
      const { state } = this.deps;
      if (this.trapSession) {
        const ent = state.entities.get(this.trapSession.id);
        if (ent && ent.type === RawEntityType.TRAP && !isAlly(state, ent) && origin.distanceTo(ent) <= TRAP_EXIT_DIST) {
          return ent;
        }
        return null;
      }
      let best = null;
      let bestD = TRAP_ENTER_DIST;
      for (const ent of state.entities.values()) {
        if (ent.type !== RawEntityType.TRAP || isAlly(state, ent)) continue;
        const d = origin.distanceTo(ent);
        if (d < bestD) {
          bestD = d;
          best = ent;
        }
      }
      return best;
    }
    detectLethalSpike(origin, now) {
      const { state } = this.deps;
      if (this.spikeTargetId !== null && now < this.spikeTargetUntil) {
        const ent = state.entities.get(this.spikeTargetId);
        if (ent && origin.distanceTo(ent) < TRAP_SPIKE_DIST + 10) return ent;
      }
      let best = null;
      let bestD = TRAP_SPIKE_DIST;
      for (const ent of state.entities.values()) {
        if (ent.type !== RawEntityType.SPIKE && ent.type !== RawEntityType.HARD_SPIKE && ent.type !== RawEntityType.WOOD_SPIKE) {
          continue;
        }
        if (isAlly(state, ent)) continue;
        const d = origin.distanceTo(ent);
        if (d < bestD) {
          bestD = d;
          best = ent;
        }
      }
      this.spikeTargetId = best ? best.id : null;
      this.spikeTargetUntil = best ? now + 700 : 0;
      return best;
    }
    endSession() {
      if (!this.trapSession) return;
      const { state, protocol, getSettings } = this.deps;
      this.trapSession = null;
      this.detectedTrapId = null;
      this.spikeTargetId = null;
      state.flags.breakingTrap = false;
      state.flags.trapId = null;
      if (this.holdingAttack) {
        this.holdingAttack = false;
        if (!state.keysDown.lmb) protocol.stopAttack();
      }
      const settings = getSettings();
      const enemy = state.nearestEnemy;
      if (!settings.combat.legitMode && settings.combat.trapAfterBreak && enemy && !state.flags.antiTrapRingCooldown) {
        const origin = new Vec2(state.player.x, state.player.y);
        if (origin.distanceTo(enemy) <= 220) {
          const angle = findFreePlacementAngle(state, origin, origin.angleTo(enemy), 0.9);
          if (angle !== null) {
            state.flags.antiTrapRingCooldown = true;
            const placeItem = isEnemyInAllyTrap(state, enemy) ? ItemSlot.SPIKE : ItemSlot.TRAP;
            protocol.place(placeItem, angle);
            setTimeout(() => {
              state.flags.antiTrapRingCooldown = false;
            }, 480);
            return;
          }
        }
      }
      protocol.restoreWeapon(false);
    }
    updateDetection(tick) {
      const enemyTrap = this.detectTrap(tick.origin);
      this.detectedTrapId = enemyTrap ? enemyTrap.id : null;
      const lethalSpike = enemyTrap ? this.detectLethalSpike(tick.origin, tick.now) : null;
      const canAutoBreak = !tick.isLegit && tick.settings.combat.autoBreakTrap;
      if (!enemyTrap && this.trapSession) {
        this.endSession();
      }
      return { enemyTrap, lethalSpike, canAutoBreak };
    }
    tick(tick, trap, lethalSpike, canAutoBreak) {
      const { state, protocol, notify } = this.deps;
      const { now, settings, enemy, nearDist, nearAngle, origin } = tick;
      state.flags.trapId = trap.id;
      if (!this.trapSession || this.trapSession.id !== trap.id) {
        const isNew = !this.trapSession;
        this.trapSession = { id: trap.id, startedAt: now, ringPlaced: 0, lastRingAt: 0 };
        state.flags.breakingTrap = canAutoBreak;
        this.lastTrapSwingAt = 0;
        if (isNew) {
          if (canAutoBreak) {
            notify(
              lethalSpike ? "warning" : "info",
              "Auto Break",
              lethalSpike ? "Breaking spike first, then trap." : "Breaking out of trap...",
              1600
            );
          } else if (!settings.combat.legitMode) {
            notify("warning", "Trapped", "Auto Break Trap is off in Combat settings.", 2600);
          }
        }
      }
      if (!canAutoBreak) return;
      const session = this.trapSession;
      if (settings.combat.antiTrapRing && !lethalSpike && enemy && nearDist < 220 && !state.flags.antiTrapRingCooldown && session.ringPlaced < TRAP_RING_MAX && now - session.startedAt >= 100 && (session.lastRingAt === 0 || now - session.lastRingAt >= 480) && state.player.health >= 40) {
        let alreadyCovered = false;
        for (const ent of state.entities.values()) {
          if (ent.type !== RawEntityType.TRAP || !isAlly(state, ent)) continue;
          if (origin.distanceTo(ent) > 135) continue;
          const diff = Math.abs(
            Math.atan2(Math.sin(origin.angleTo(ent) - nearAngle), Math.cos(origin.angleTo(ent) - nearAngle))
          );
          if (diff < 0.7) {
            alreadyCovered = true;
            break;
          }
        }
        session.lastRingAt = now;
        if (!alreadyCovered) {
          const trapAngle = origin.angleTo(trap);
          const flankCandidates = [trapAngle - Math.PI / 2, trapAngle + Math.PI / 2, trapAngle + Math.PI];
          const angle = findFreePlacementAngle(state, origin, nearAngle, 1.35) ?? flankCandidates.find((a) => isPlacementFree(state, origin, a)) ?? null;
          if (angle !== null) {
            session.ringPlaced++;
            state.flags.antiTrapRingCooldown = true;
            this.actionLock.lock(85);
            protocol.place(ItemSlot.TRAP, angle);
            this.holdingAttack = false;
            setTimeout(() => {
              state.flags.antiTrapRingCooldown = false;
            }, 480);
            return;
          } else if (nearDist <= 165) {
            const spikeAngle = findFreePlacementAngle(state, origin, nearAngle, Math.PI);
            if (spikeAngle !== null) {
              session.ringPlaced++;
              state.flags.antiTrapRingCooldown = true;
              this.actionLock.lock(85);
              protocol.place(ItemSlot.SPIKE, spikeAngle);
              this.holdingAttack = false;
              setTimeout(() => {
                state.flags.antiTrapRingCooldown = false;
              }, 480);
              return;
            }
            session.ringPlaced = TRAP_RING_MAX;
          } else {
            session.ringPlaced = TRAP_RING_MAX;
          }
        }
      }
      const breakSlot = getBreakSlot(state, settings);
      const breakId = breakSlot === ItemSlot.SECONDARY ? state.itemBar.secondary : state.itemBar.primary;
      if (state.keysDown.lmb || state.flags.fastBreaking) {
        if (state.player.weapon !== breakId) {
          protocol.selectSlot(breakSlot, true);
        }
        this.holdingAttack = false;
        return;
      }
      const target = settings.combat.autoBreakSpike && lethalSpike ? lethalSpike : trap;
      const breakAngle = origin.angleTo(target);
      const needsWeapon = state.player.weapon !== breakId;
      const swingCadenceMs = Math.max(160, Math.min(280, Math.round(getWeaponReloadMs(breakId) * 0.65)));
      if (now - this.lastTrapSwingAt >= swingCadenceMs || !this.holdingAttack || needsWeapon) {
        const needsForce = !this.holdingAttack || needsWeapon;
        this.lastTrapSwingAt = now;
        if (needsForce) {
          protocol.selectSlot(breakSlot, true);
        }
        protocol.attack(breakAngle);
        this.holdingAttack = true;
      } else {
        protocol.sendAngle(breakAngle);
      }
    }
    reset() {
      this.trapSession = null;
      this.detectedTrapId = null;
      this.spikeTargetId = null;
      this.holdingAttack = false;
      this.deps.state.flags.breakingTrap = false;
      this.deps.state.flags.trapId = null;
    }
  };

  // src/combat/engine.ts
  var CombatEngine = class {
    static TRAP_ENTER_DIST = TRAP_ENTER_DIST;
    static TRAP_EXIT_DIST = TRAP_EXIT_DIST;
    static TRAP_SPIKE_DIST = TRAP_SPIKE_DIST;
    static TRAP_SWING_MS = TRAP_SWING_MS;
    static TRAP_RING_MAX = TRAP_RING_MAX;
    static PLACE_OFFSET = PLACE_OFFSET;
    static PLACE_BLOCK_DIST = PLACE_BLOCK_DIST;
    static SHAME_GAP_MS = SHAME_GAP_MS;
    static TICK_SHAME_MS = TICK_SHAME_MS;
    deps;
    actionLock = new ActionLock();
    damage;
    weapons = new WeaponTracker();
    hats;
    aimbot;
    trapEscape;
    healing;
    defense;
    finishers;
    placer;
    passive;
    macros;
    constructor(opts) {
      this.deps = opts;
      this.damage = new DamageTracker(opts.state);
      this.hats = new HatArbiter(opts, this.damage, this.weapons);
      this.aimbot = new AimbotModule(opts);
      this.trapEscape = new TrapEscapeModule(opts, { actionLock: this.actionLock });
      this.macros = new MacroManager(opts, {
        actionLock: this.actionLock,
        hats: this.hats,
        isTrapped: () => this.trapEscape.isTrapped()
      });
      this.healing = new HealingModule(opts, {
        actionLock: this.actionLock,
        damage: this.damage,
        hats: this.hats,
        isTrapped: () => this.trapEscape.isTrapped(),
        hasLethalSpike: () => this.trapEscape.hasLethalSpike(),
        onHealPlaced: () => this.trapEscape.clearHoldingAttack()
      });
      this.defense = new DefenseModule(opts, this.actionLock);
      this.finishers = new FinishersModule(opts, {
        actionLock: this.actionLock,
        hats: this.hats,
        weapons: this.weapons,
        isBullspamming: () => this.macros.isBullspamming()
      });
      this.placer = new PlacerModule(opts, {
        actionLock: this.actionLock,
        hats: this.hats,
        isTrapped: () => this.trapEscape.isTrapped(),
        isBullspamming: () => this.macros.isBullspamming()
      });
      this.passive = new PassiveModule(opts, this.actionLock);
      opts.protocol.setEntityDestroyedHandler((ev) => this.placer.onEntityDestroyed(ev));
      opts.protocol.setAttackAnimationHandler((entityId) => {
        const now = performance.now();
        if (entityId === opts.state.player.id) {
          if (now - opts.protocol.getLastPlaceAt() < 180) return;
          const w = opts.state.player.weapon;
          if (w < 0) return;
          const slot = opts.state.itemBar.secondary >= 0 && w === opts.state.itemBar.secondary ? ItemSlot.SECONDARY : ItemSlot.PRIMARY;
          this.weapons.recordLocalSwing(slot, now);
        } else {
          this.weapons.recordEnemySwing(entityId, now);
        }
      });
      opts.protocol.setManualHatHandler(() => this.hats.notifyManualEquip(1600));
    }
    notifyManualHatEquip(lockMs = 1600) {
      this.hats.notifyManualEquip(lockMs);
    }
    isTrapped() {
      return this.trapEscape.isTrapped();
    }
    isBullspamming() {
      return this.macros.isBullspamming();
    }
    getLoveyHealDelay(hp) {
      return getLoveyHealDelay(hp);
    }
    isPlacementFree(origin, angle) {
      return isPlacementFree(this.deps.state, origin, angle);
    }
    findFreePlacementAngle(origin, base, maxSpread = Math.PI) {
      return findFreePlacementAngle(this.deps.state, origin, base, maxSpread);
    }
    findFreePlacementAngles(origin, base, count, maxSpread = 1.4, minSep = 0.45) {
      return findFreePlacementAngles(this.deps.state, origin, base, count, maxSpread, minSep);
    }
    tick() {
      const { state, getSettings } = this.deps;
      if (!state.player.alive) {
        this.macros.stopAllMacros();
        this.trapEscape.reset();
        this.healing.reset();
        this.damage.reset();
        this.weapons.reset();
        this.hats.reset();
        this.aimbot.reset();
        this.defense.reset();
        this.finishers.reset();
        this.actionLock.reset();
        return;
      }
      const tick = buildCombatTick(state, getSettings());
      const { enemyTrap, lethalSpike, canAutoBreak } = this.trapEscape.updateDetection(tick);
      this.hats.evaluate(tick, Boolean(enemyTrap) && canAutoBreak);
      const antiSyncFired = this.healing.tick(tick);
      if (enemyTrap) {
        this.trapEscape.tick(tick, enemyTrap, lethalSpike, canAutoBreak);
        return;
      }
      if (antiSyncFired || tick.isLegit) return;
      if (this.actionLock.isLocked(tick.now)) return;
      if (this.defense.tick(tick)) return;
      this.aimbot.tick(tick, this.isTrapped());
      if (this.macros.isUserBusy()) return;
      if (this.finishers.tick(tick)) return;
      if (this.placer.tick(tick)) return;
      this.passive.tick(tick);
    }
    executeSpikeInsta() {
      this.macros.executeSpikeInsta();
    }
    executeSpikeCircle() {
      this.macros.executeSpikeCircle();
    }
    startBullspam() {
      this.macros.startBullspam();
    }
    stopBullspam() {
      this.macros.stopBullspam();
    }
    startMacro(id, action, getIntervalMs) {
      this.macros.startMacro(id, action, getIntervalMs);
    }
    stopMacro(id) {
      this.macros.stopMacro(id);
    }
    stopAllMacros() {
      this.macros.stopAllMacros();
    }
    getPlacementInterval() {
      return this.macros.getPlacementInterval();
    }
  };

  // src/multibox.ts
  function isMultiboxMessage(value) {
    if (!value || typeof value !== "object") return false;
    const msg = value;
    if (typeof msg.type !== "string" || typeof msg.senderId !== "string" || msg.senderId.length === 0 || msg.senderId.length > 80) return false;
    const finite = (key) => typeof msg[key] === "number" && Number.isFinite(msg[key]);
    switch (msg.type) {
      case "heartbeat":
        return (msg.role === "master" || msg.role === "slave") && finite("x") && finite("y") && finite("ts");
      case "move":
        return finite("mask") && Number.isInteger(msg.mask);
      case "aim":
        return finite("angle");
      case "attack":
        return finite("angle") && typeof msg.active === "boolean";
      case "place":
        return finite("itemType") && Number.isInteger(msg.itemType) && finite("angle");
      case "hat":
        return finite("hatId") && Number.isInteger(msg.hatId);
      case "chat":
        return typeof msg.text === "string" && msg.text.length <= 280;
      case "ping":
        return finite("ts");
      default:
        return false;
    }
  }
  var MultiboxManager = class {
    tabId;
    channel = null;
    channelName = "";
    heartbeatTimer = null;
    peers = /* @__PURE__ */ new Map();
    bots = /* @__PURE__ */ new Map();
    encoder = new TextEncoder();
    botCounter = 0;
    lastBotNotice = "";
    state;
    getSettings;
    protocol;
    notify;
    followingMoving = false;
    constructor(opts) {
      this.tabId = `tab_${Math.random().toString(36).slice(2, 8)}`;
      this.state = opts.state;
      this.getSettings = opts.getSettings;
      this.protocol = opts.protocol;
      this.notify = opts.notify;
    }
    syncChannel() {
      const mb = this.getSettings().multibox;
      if (!mb.enabled) {
        this.disconnect();
        return;
      }
      const desired = `thalor-sploop-mb:${(mb.channel || "default").trim()}`;
      if (this.channel && this.channelName === desired) return;
      this.disconnect();
      if (typeof BroadcastChannel === "undefined") return;
      this.channelName = desired;
      this.channel = new BroadcastChannel(desired);
      this.channel.onmessage = (ev) => {
        this.handleMessage(ev.data);
      };
      this.heartbeatTimer = setInterval(() => {
        this.prunePeers();
        if (!this.getSettings().multibox.enabled) return;
        this.post({
          type: "heartbeat",
          senderId: this.tabId,
          role: this.getSettings().multibox.role,
          x: this.state.player.x,
          y: this.state.player.y,
          alive: this.state.player.alive,
          ts: Date.now()
        });
      }, 1e3);
    }
    disconnect() {
      if (this.heartbeatTimer) {
        clearInterval(this.heartbeatTimer);
        this.heartbeatTimer = null;
      }
      if (this.channel) {
        this.channel.close();
        this.channel = null;
      }
      this.channelName = "";
      this.followingMoving = false;
      this.peers.clear();
      this.despawnAllBots();
    }
    /** Spawns a headless in-tab bot on the same Sploop.io server without opening a second window. */
    spawnBot(customName, wsFactory) {
      const url = this.protocol.getGameServerUrl();
      if (!url) {
        this.notify("warning", "Multibox Bot", "Join a Sploop.io game server first before spawning a bot.", 2600);
        return null;
      }
      if (this.bots.size >= 3) {
        this.notify("warning", "Multibox Bot", "Max 3 in-tab bots active at once.", 2400);
        return null;
      }
      const id = `bot_${++this.botCounter}`;
      const name = (customName || `${this.state.player.name || "Thalor"}_${this.botCounter}`).slice(0, 15);
      let ws;
      try {
        ws = wsFactory ? wsFactory(url) : new WebSocket(url);
        ws.binaryType = "arraybuffer";
        this.protocol.registerAuxSocket(ws);
      } catch {
        this.notify("error", "Multibox Bot", "Failed to open bot WebSocket connection.", 2600);
        return null;
      }
      const bot = {
        id,
        name,
        status: "connecting",
        entityId: 0,
        x: this.state.player.x,
        y: this.state.player.y,
        health: 100,
        ws,
        lastHealAt: 0
      };
      this.bots.set(id, bot);
      this.lastBotNotice = "";
      const sendSpawn = () => {
        if (ws.readyState !== 1) return;
        try {
          ws.send(JSON.stringify([ClientPacket.LOGIN, bot.name, 0, 0, 0]));
        } catch {
        }
      };
      const spawnTimeout = setTimeout(() => {
        if (bot.status === "connecting") {
          this.lastBotNotice = `${bot.name} did not receive SPAWN \u2014 this server may require human verification per tab (use 2-tab BroadcastChannel mode).`;
          this.notify("warning", "Multibox Bot", this.lastBotNotice, 4500);
          this.despawnBot(id);
        }
      }, 5e3);
      ws.addEventListener("open", () => {
        sendSpawn();
        this.notify("info", "Multibox Bot", `${bot.name} connected \u2014 waiting for server spawn...`, 2200);
      });
      ws.addEventListener("message", (ev) => {
        this.handleBotMessage(bot, ev.data);
        if (bot.status === "alive") clearTimeout(spawnTimeout);
      });
      ws.addEventListener("error", () => {
        clearTimeout(spawnTimeout);
        this.lastBotNotice = `${bot.name} connection error \u2014 server rejected secondary WebSocket.`;
        this.notify("warning", "Multibox Bot", this.lastBotNotice, 4e3);
      });
      ws.addEventListener("close", (ev) => {
        clearTimeout(spawnTimeout);
        const wasNeverAlive = bot.status === "connecting";
        bot.status = "closed";
        bot.closeReason = ev.reason || (ev.code ? `code ${ev.code}` : "disconnected");
        this.bots.delete(id);
        if (wasNeverAlive) {
          this.lastBotNotice = `${bot.name} closed (${bot.closeReason}) \u2014 official Sploop.io servers require human verification per tab; use 2-tab mode instead.`;
          this.notify("warning", "Multibox Bot Rejected", this.lastBotNotice, 5e3);
        }
      });
      return this.toBotInfo(bot);
    }
    getLastBotNotice() {
      return this.lastBotNotice;
    }
    despawnBot(botId) {
      const bot = this.bots.get(botId);
      if (!bot) return;
      this.bots.delete(botId);
      try {
        if (bot.ws.readyState === 0 || bot.ws.readyState === 1) bot.ws.close();
      } catch {
      }
    }
    despawnAllBots() {
      for (const id of Array.from(this.bots.keys())) {
        this.despawnBot(id);
      }
    }
    getBots() {
      return Array.from(this.bots.values(), (b) => this.toBotInfo(b));
    }
    toBotInfo(b) {
      return {
        id: b.id,
        name: b.name,
        status: b.status,
        entityId: b.entityId,
        x: b.x,
        y: b.y,
        health: b.health,
        closeReason: b.closeReason
      };
    }
    sendBotBytes(bot, bytes) {
      if (bot.ws.readyState !== 1) return;
      try {
        bot.ws.send(new Uint8Array(bytes));
      } catch {
      }
    }
    handleBotMessage(bot, raw) {
      if (typeof raw === "string") {
        try {
          const arr = JSON.parse(raw);
          if (!Array.isArray(arr) || typeof arr[0] !== "number") return;
          if (arr[0] === ServerPacket.SPAWN) {
            bot.entityId = Number(arr[1]) || 0;
            bot.status = "alive";
            bot.health = 100;
          } else if (arr[0] === ServerPacket.DIED) {
            bot.status = "dead";
            bot.health = 0;
          }
        } catch {
        }
        return;
      }
      const bytes = raw instanceof Uint8Array ? raw : raw instanceof ArrayBuffer ? new Uint8Array(raw) : null;
      if (!bytes || bytes.length < 1) return;
      const op = bytes[0];
      if (op === ServerPacket.DIED) {
        bot.status = "dead";
        bot.health = 0;
        return;
      }
      if (op === ServerPacket.MOVE_UPDATE && bot.entityId > 0) {
        for (let i = 1; i + 18 < bytes.length; i += 19) {
          const id = bytes[i + 2] | bytes[i + 3] << 8;
          if (id !== bot.entityId) continue;
          bot.x = bytes[i + 4] | bytes[i + 5] << 8;
          bot.y = bytes[i + 6] | bytes[i + 7] << 8;
          bot.health = bytes[i + 13] / 255 * 100;
          bot.status = "alive";
          const now = performance.now();
          if (bot.health <= 75 && now - bot.lastHealAt >= 150) {
            bot.lastHealAt = now;
            const [lo, hi] = encodeAngle16(this.state.mouse.angle);
            this.sendBotBytes(bot, [ClientPacket.SELECT_ITEM, ItemSlot.FOOD]);
            this.sendBotBytes(bot, [ClientPacket.ATTACK, lo, hi]);
            this.sendBotBytes(bot, [ClientPacket.STOP_ATTACK]);
            this.sendBotBytes(bot, [ClientPacket.SELECT_ITEM, ItemSlot.PRIMARY]);
          }
          break;
        }
      }
    }
    post(msg) {
      try {
        this.channel?.postMessage(msg);
      } catch {
      }
    }
    prunePeers() {
      const cutoff = Date.now() - 3500;
      for (const [id, peer] of this.peers.entries()) {
        if (peer.lastSeen < cutoff) this.peers.delete(id);
      }
    }
    getPeers() {
      this.prunePeers();
      return Array.from(this.peers.values());
    }
    getMasterPeer() {
      for (const p of this.getPeers()) {
        if (p.role === "master") return p;
      }
      return null;
    }
    isMasterActive() {
      const mb = this.getSettings().multibox;
      return mb.enabled && mb.role === "master" && this.channel !== null || this.bots.size > 0;
    }
    broadcastMove(mask) {
      const mb = this.getSettings().multibox;
      if (mb.syncMove) {
        if (mb.enabled && mb.role === "master" && this.channel) {
          this.post({ type: "move", senderId: this.tabId, mask });
        }
        if (!mb.followMaster) {
          for (const bot of this.bots.values()) {
            if (bot.status === "alive") this.sendBotBytes(bot, [ClientPacket.MOVE, mask & 255]);
          }
        }
      }
    }
    broadcastAim(angle) {
      const mb = this.getSettings().multibox;
      if (!mb.syncAttack) return;
      if (mb.enabled && mb.role === "master" && this.channel) {
        this.post({ type: "aim", senderId: this.tabId, angle });
      }
      const [lo, hi] = encodeAngle16(angle);
      for (const bot of this.bots.values()) {
        if (bot.status === "alive") this.sendBotBytes(bot, [ClientPacket.ANGLE, lo, hi]);
      }
    }
    broadcastAttack(angle, active) {
      const mb = this.getSettings().multibox;
      if (!mb.syncAttack) return;
      if (mb.enabled && mb.role === "master" && this.channel) {
        this.post({ type: "attack", senderId: this.tabId, angle, active });
      }
      const [lo, hi] = encodeAngle16(angle);
      for (const bot of this.bots.values()) {
        if (bot.status !== "alive") continue;
        if (active) this.sendBotBytes(bot, [ClientPacket.ATTACK, lo, hi]);
        else this.sendBotBytes(bot, [ClientPacket.STOP_ATTACK]);
      }
    }
    broadcastPlace(itemType, angle) {
      const mb = this.getSettings().multibox;
      if (!mb.syncPlace) return;
      if (mb.enabled && mb.role === "master" && this.channel) {
        this.post({ type: "place", senderId: this.tabId, itemType, angle });
      }
      const [lo, hi] = encodeAngle16(angle);
      for (const bot of this.bots.values()) {
        if (bot.status !== "alive") continue;
        this.sendBotBytes(bot, [ClientPacket.SELECT_ITEM, itemType]);
        this.sendBotBytes(bot, [ClientPacket.ATTACK, lo, hi]);
        this.sendBotBytes(bot, [ClientPacket.STOP_ATTACK]);
        this.sendBotBytes(bot, [ClientPacket.SELECT_ITEM, ItemSlot.PRIMARY]);
      }
    }
    broadcastHat(hatId) {
      const mb = this.getSettings().multibox;
      if (!mb.syncHats) return;
      if (mb.enabled && mb.role === "master" && this.channel) {
        this.post({ type: "hat", senderId: this.tabId, hatId });
      }
      for (const bot of this.bots.values()) {
        if (bot.status !== "alive") continue;
        this.sendBotBytes(bot, [ClientPacket.HAT, hatId]);
        this.sendBotBytes(bot, [ClientPacket.HAT, hatId]);
      }
    }
    broadcastChat(text2) {
      const mb = this.getSettings().multibox;
      if (!mb.syncChat) return;
      if (mb.enabled && mb.role === "master" && this.channel) {
        this.post({ type: "chat", senderId: this.tabId, text: text2 });
      }
      const encoded = this.encoder.encode(String(text2).slice(0, 35));
      for (const bot of this.bots.values()) {
        if (bot.status === "alive") this.sendBotBytes(bot, [ClientPacket.CHAT, ...encoded]);
      }
    }
    sendTestPing() {
      this.syncChannel();
      if (!this.channel) {
        this.notify("warning", "Multibox (BETA)", "Enable Multibox first to test sync.", 2200);
        return;
      }
      this.post({ type: "ping", senderId: this.tabId, ts: Date.now() });
      this.notify("info", "Multibox Ping", `Sent sync ping on "${this.getSettings().multibox.channel}" (${this.getPeers().length} peers).`, 2500);
    }
    tickSlaveFollow() {
      const mb = this.getSettings().multibox;
      if (this.bots.size > 0 && mb.followMaster && this.state.player.alive) {
        for (const bot of this.bots.values()) {
          if (bot.status !== "alive") continue;
          const dx2 = this.state.player.x - bot.x;
          const dy2 = this.state.player.y - bot.y;
          const dist2 = Math.hypot(dx2, dy2);
          if (dist2 > mb.followDistance) {
            const [lo, hi] = encodeAngle16(Math.atan2(dy2, dx2));
            this.sendBotBytes(bot, [ClientPacket.MOVE_ANGLE, lo, hi]);
          } else {
            this.sendBotBytes(bot, [ClientPacket.MOVE, 0]);
          }
        }
      }
      if (!mb.enabled || mb.role !== "slave" || !mb.followMaster || !this.state.player.alive) {
        this.followingMoving = false;
        return;
      }
      const master = this.getMasterPeer();
      if (!master || !master.alive) {
        if (this.followingMoving) {
          this.followingMoving = false;
          this.protocol.moveMask(0);
        }
        return;
      }
      const dx = master.x - this.state.player.x;
      const dy = master.y - this.state.player.y;
      const dist = Math.hypot(dx, dy);
      if (dist > mb.followDistance) {
        this.followingMoving = true;
        this.protocol.moveAngle(Math.atan2(dy, dx));
      } else if (this.followingMoving) {
        this.followingMoving = false;
        this.protocol.moveMask(0);
      }
    }
    // Exposed for unit testing
    handleMessage(msg) {
      if (!isMultiboxMessage(msg) || msg.senderId === this.tabId) return;
      const mb = this.getSettings().multibox;
      if (!mb.enabled) return;
      if (msg.type === "heartbeat") {
        this.peers.set(msg.senderId, {
          id: msg.senderId,
          role: msg.role,
          x: msg.x,
          y: msg.y,
          alive: msg.alive !== false,
          lastSeen: Date.now()
        });
        return;
      }
      if (msg.type === "ping") {
        this.notify("info", "Multibox Sync", `Received sync ping from ${msg.senderId}.`, 2e3);
        return;
      }
      if (mb.role !== "slave" || !this.state.player.alive) return;
      switch (msg.type) {
        case "move":
          if (mb.syncMove && !mb.followMaster) {
            this.protocol.moveMask(msg.mask);
          }
          break;
        case "aim":
          if (mb.syncAttack) {
            this.protocol.sendAngle(msg.angle);
          }
          break;
        case "attack":
          if (mb.syncAttack) {
            if (msg.active) this.protocol.attack(msg.angle);
            else this.protocol.stopAttack();
          }
          break;
        case "place":
          if (mb.syncPlace) {
            this.protocol.place(msg.itemType, msg.angle);
          }
          break;
        case "hat":
          if (mb.syncHats) {
            this.protocol.equipHat(msg.hatId, true);
          }
          break;
        case "chat":
          if (mb.syncChat) {
            this.protocol.chat(msg.text);
          }
          break;
      }
    }
  };

  // src/ui/theme.ts
  function getTheme(id) {
    return THEMES[id] ?? THEMES.violet;
  }
  function hexToRgbTriplet(hex) {
    const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
    if (!m) return "139, 92, 246";
    let v = m[1];
    if (v.length === 3) v = v.split("").map((c) => c + c).join("");
    const n = parseInt(v, 16);
    return `${n >> 16 & 255}, ${n >> 8 & 255}, ${n & 255}`;
  }
  function themeVars(theme) {
    return {
      "--th-accent": theme.accent,
      "--th-accent-hi": theme.hi,
      "--th-border": theme.border,
      "--th-accent-rgb": hexToRgbTriplet(theme.accent)
    };
  }
  function applyThemeVars(el, themeId) {
    const theme = getTheme(themeId);
    for (const [k, v] of Object.entries(themeVars(theme))) el.style.setProperty(k, v);
    return theme;
  }

  // src/overlay.ts
  var SPIKE_IMAGE_PATTERNS = ["hard_spike.png", "spike.png", "wood_spike.png"];
  function installSpinningSpikesHook(getSettings) {
    if (typeof CanvasRenderingContext2D === "undefined") return;
    const NativeDrawImage = CanvasRenderingContext2D.prototype.drawImage;
    const nativeDraw = NativeDrawImage;
    CanvasRenderingContext2D.prototype.drawImage = function(img) {
      const settings = getSettings();
      if (!settings.visuals.spinningSpikes || !this.canvas || this.canvas.id !== "game-canvas" || !(img instanceof HTMLImageElement) || !img.src || !SPIKE_IMAGE_PATTERNS.some((p) => img.src.includes(p))) {
        return nativeDraw.apply(this, arguments);
      }
      const argc = arguments.length;
      const speed = Number(settings.visuals.spikeSpinSpeed) || 2;
      const rot = performance.now() / 1e3 * speed % (Math.PI * 2);
      if (argc === 3) {
        const x = arguments[1];
        const y = arguments[2];
        const w = img.width;
        const h2 = img.height;
        this.save();
        this.translate(x + w / 2, y + h2 / 2);
        this.rotate(rot);
        nativeDraw.call(this, img, -w / 2, -h2 / 2, w, h2);
        this.restore();
        return;
      }
      if (argc === 5) {
        const x = arguments[1];
        const y = arguments[2];
        const w = arguments[3];
        const h2 = arguments[4];
        this.save();
        this.translate(x + w / 2, y + h2 / 2);
        this.rotate(rot);
        nativeDraw.call(this, img, -w / 2, -h2 / 2, w, h2);
        this.restore();
        return;
      }
      if (argc === 9) {
        const sx = arguments[1];
        const sy = arguments[2];
        const sw = arguments[3];
        const sh = arguments[4];
        const dx = arguments[5];
        const dy = arguments[6];
        const dw = arguments[7];
        const dh = arguments[8];
        this.save();
        this.translate(dx + dw / 2, dy + dh / 2);
        this.rotate(rot);
        nativeDraw.call(this, img, sx, sy, sw, sh, -dw / 2, -dh / 2, dw, dh);
        this.restore();
        return;
      }
      return nativeDraw.apply(this, arguments);
    };
  }
  var ThalorOverlay = class {
    canvas = null;
    ctx = null;
    snowflakes = [];
    renderer = null;
    gameCanvasCache = null;
    wasAliveLastFrame = false;
    frameCounter = 0;
    state;
    getSettings;
    getBots;
    constructor(state, getSettings, getBots) {
      this.state = state;
      this.getSettings = getSettings;
      this.getBots = getBots;
    }
    mount() {
      if (typeof document === "undefined") return;
      this.canvas = document.createElement("canvas");
      this.canvas.id = "thalor-overlay-canvas";
      this.canvas.style.cssText = "position:fixed;top:0;left:0;width:100vw;height:100vh;pointer-events:none;z-index:2;";
      document.body.appendChild(this.canvas);
      this.ctx = this.canvas.getContext("2d");
      if (this.ctx) {
        this.renderer = new OverlayRenderer(this.ctx);
      }
      const resize = () => {
        if (!this.canvas) return;
        this.canvas.width = window.innerWidth;
        this.canvas.height = window.innerHeight;
      };
      resize();
      window.addEventListener("resize", resize);
    }
    drawSidBadge(x, y, sid, color2) {
      const label = `SID:${sid}`;
      if (this.ctx) {
        this.ctx.save();
        this.ctx.font = "700 10px ui-monospace, monospace";
        const tw = this.ctx.measureText(label).width;
        const bw = tw + 10;
        const bh = 16;
        const bx = x - bw / 2;
        const by = y - bh / 2;
        this.ctx.fillStyle = "rgba(10, 10, 18, 0.78)";
        this.ctx.strokeStyle = color2;
        this.ctx.lineWidth = 1;
        if (typeof this.ctx.roundRect === "function") {
          this.ctx.beginPath();
          this.ctx.roundRect(bx, by, bw, bh, 5);
          this.ctx.fill();
          this.ctx.stroke();
        } else if (typeof this.ctx.fillRect === "function" && typeof this.ctx.strokeRect === "function") {
          this.ctx.fillRect(bx, by, bw, bh);
          this.ctx.strokeRect(bx, by, bw, bh);
        }
        this.ctx.restore();
      }
      this.renderer?.drawLabel(x, y, label, {
        color: color2,
        font: "700 10px ui-monospace, monospace"
      });
    }
    render() {
      const settings = this.getSettings();
      this.frameCounter++;
      if (!this.gameCanvasCache || !this.gameCanvasCache.isConnected) {
        this.gameCanvasCache = document.getElementById("game-canvas");
      }
      const gameCanvas = this.gameCanvasCache;
      if (settings.visuals.smoothZoom) {
        this.state.zoom.target = Math.max(1, Math.min(1.8, this.state.zoom.target));
        this.state.zoom.current = Math.max(1, this.state.zoom.current);
        const diff = this.state.zoom.target - this.state.zoom.current;
        if (Math.abs(diff) > 1e-3) {
          this.state.zoom.current = Math.max(1, this.state.zoom.current + diff * 0.16);
        }
        if (gameCanvas) {
          const z2 = this.state.zoom.current;
          gameCanvas.style.transform = z2 > 1.005 ? `scale(${z2.toFixed(3)})` : "";
          gameCanvas.style.transformOrigin = "center center";
        }
      } else {
        this.state.zoom.current = 1;
        this.state.zoom.target = 1;
        if (gameCanvas && gameCanvas.style.transform) {
          gameCanvas.style.transform = "";
        }
      }
      if (!this.ctx || !this.canvas || !this.renderer) return;
      if (settings.visuals.performanceMode && (this.frameCounter & 1) === 1 && this.state.player.alive) {
        return;
      }
      if (!this.state.player.alive) {
        if (this.wasAliveLastFrame) {
          this.renderer.clear();
          this.wasAliveLastFrame = false;
        }
        return;
      }
      this.wasAliveLastFrame = true;
      const w = this.canvas.width;
      const h2 = this.canvas.height;
      this.renderer.clear();
      const cx = w / 2;
      const cy = h2 / 2;
      const z = settings.visuals.smoothZoom ? Math.max(1, this.state.zoom.current) : 1;
      this.state.hslHue = (this.state.hslHue + 1.5) % 360;
      const rainbowColor = `hsl(${this.state.hslHue}, 90%, 62%)`;
      const theme = getTheme(settings.visuals.theme);
      if (settings.visuals.damageVignette && this.state.player.alive) {
        const hitAlpha = performance.now() < this.state.flags.damageFlashUntil ? 0.36 * ((this.state.flags.damageFlashUntil - performance.now()) / 260) : 0;
        const lowHpAlpha = this.state.player.health < 60 ? 0.32 * (1 - Math.max(0, this.state.player.health) / 60) : 0;
        const alpha = Math.max(hitAlpha, lowHpAlpha);
        if (alpha > 0.01) {
          const grad = this.ctx.createRadialGradient(cx, cy, Math.min(w, h2) * 0.35, cx, cy, Math.max(w, h2) * 0.72);
          grad.addColorStop(0, "rgba(239, 68, 68, 0)");
          grad.addColorStop(1, `rgba(239, 68, 68, ${alpha.toFixed(3)})`);
          this.ctx.fillStyle = grad;
          this.ctx.fillRect(0, 0, w, h2);
        }
      }
      if (settings.visuals.killEffect && performance.now() < this.state.flags.killFlashUntil) {
        const rem = (this.state.flags.killFlashUntil - performance.now()) / 1800;
        const grad = this.ctx.createRadialGradient(cx, cy, Math.min(w, h2) * 0.32, cx, cy, Math.max(w, h2) * 0.72);
        grad.addColorStop(0, "rgba(226, 165, 214, 0)");
        grad.addColorStop(1, `rgba(226, 165, 214, ${(0.42 * rem).toFixed(3)})`);
        this.ctx.fillStyle = grad;
        this.ctx.fillRect(0, 0, w, h2);
      }
      if (settings.visuals.winterSnow && !settings.visuals.performanceMode) {
        if (this.snowflakes.length === 0) {
          for (let i = 0; i < 45; i++) {
            this.snowflakes.push({
              x: Math.random() * w,
              y: Math.random() * h2,
              r: 1.5 + Math.random() * 2.5,
              vy: 0.9 + Math.random() * 1.6,
              vx: (Math.random() - 0.5) * 0.7
            });
          }
        }
        this.ctx.save();
        this.ctx.fillStyle = "rgba(224, 242, 254, 0.75)";
        for (const f of this.snowflakes) {
          f.y += f.vy;
          f.x += f.vx;
          if (f.y > h2) {
            f.y = -4;
            f.x = Math.random() * w;
          }
          if (f.x < 0) f.x = w;
          else if (f.x > w) f.x = 0;
          this.ctx.beginPath();
          this.ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
          this.ctx.fill();
        }
        this.ctx.restore();
      }
      if (this.state.flags.breakingTrap && this.state.player.alive) {
        this.ctx.save();
        this.ctx.font = "800 11px Inter, system-ui, -apple-system, sans-serif";
        const label = "BREAKING TRAP";
        const tw = this.ctx.measureText(label).width;
        const bx = cx - tw / 2 - 12;
        const by = cy - 92;
        this.ctx.fillStyle = "rgba(12, 12, 20, 0.86)";
        this.ctx.strokeStyle = "rgba(251, 191, 36, 0.9)";
        this.ctx.lineWidth = 1.5;
        this.ctx.beginPath();
        this.ctx.roundRect(bx, by, tw + 24, 24, 12);
        this.ctx.fill();
        this.ctx.stroke();
        this.ctx.fillStyle = "#fbbf24";
        this.ctx.textAlign = "center";
        this.ctx.textBaseline = "middle";
        this.ctx.fillText(label, cx, by + 12.5);
        this.ctx.restore();
      }
      if (settings.debug.showRangeRings) {
        this.renderer.drawRangeRing(cx, cy, 65 * z, "rgba(245, 158, 11, 0.7)");
        this.renderer.drawRangeRing(cx, cy, 165 * z, "rgba(239, 68, 68, 0.65)");
        this.renderer.drawRangeRing(cx, cy, 200 * z, "rgba(139, 92, 246, 0.55)");
      }
      if (!settings.visuals.performanceMode && !settings.combat.legitMode) {
        for (const ent of this.state.entities.values()) {
          if (ent.type === RawEntityType.PLAYER || ent.type === RawEntityType.FIREBALL) continue;
          const dx = ent.x - this.state.player.x;
          const dy = ent.y - this.state.player.y;
          const dist = Math.hypot(dx, dy);
          if (dist > 360) continue;
          const tx = cx + dx * z;
          const ty = cy + dy * z;
          const ally = isAlly(this.state, ent);
          const isTrap = ent.type === RawEntityType.TRAP;
          const isSpike = ent.type === RawEntityType.SPIKE || ent.type === RawEntityType.HARD_SPIKE || ent.type === RawEntityType.WOOD_SPIKE;
          if (isTrap) {
            if (ally) {
              const hasVictim = this.state.enemiesList.some((e) => Math.hypot(e.x - ent.x, e.y - ent.y) < 62);
              if (hasVictim) {
                this.renderer.drawCircle(tx, ty, 36 * z, { color: "#4ade80", lineWidth: 2.5 });
              }
            } else if (dist <= 220) {
              this.renderer.drawCircle(tx, ty, 34 * z, { color: "#f59e0b", lineWidth: 2, dash: [5, 4] });
            }
          } else if (isSpike && !ally && dist <= 320) {
            if (dist <= 125) {
              this.renderer.drawCircle(tx, ty, 36 * z, {
                color: "#ff4d6d",
                fill: "rgba(239, 68, 68, 0.14)",
                lineWidth: 2.5
              });
            } else {
              this.renderer.drawCircle(tx, ty, 35 * z, { color: "#ef4444", lineWidth: 2, dash: [4, 4] });
            }
          }
          if (ent.sid > 0) {
            const sidColor = ally ? "#4ade80" : isSpike ? "#fca5a5" : isTrap ? "#fde68a" : "#cbd5e1";
            this.drawSidBadge(tx, ty + 20 * z, ent.sid, sidColor);
          }
        }
      }
      if (this.state.enemiesList.length > 0) {
        const tracerColor = settings.visuals.rainbowTracers ? rainbowColor : settings.visuals.enemyColor;
        for (const enemy of this.state.enemiesList) {
          const dx = enemy.x - this.state.player.x;
          const dy = enemy.y - this.state.player.y;
          const dist = Math.hypot(dx, dy);
          const sx = cx + dx * z;
          const sy = cy + dy * z;
          if (!settings.visuals.performanceMode && !settings.combat.legitMode && enemy.sid > 0 && dist <= 480) {
            this.drawSidBadge(sx, sy + 36 * z, enemy.sid, "#fda4af");
          }
          if (settings.visuals.enemyTracers) {
            this.renderer.drawTracer(cx, cy, sx, sy, tracerColor, 2);
            if (settings.visuals.tracerInfo) {
              const hp = Math.round(enemy.health || 0);
              this.renderer.drawLabel(cx + dx * z * 0.5, cy + dy * z * 0.5, `${Math.round(dist)}px | ${hp}HP`, {
                color: tracerColor,
                font: "700 11px Inter, system-ui, sans-serif"
              });
            }
          }
          if (settings.debug.showHitboxes) {
            this.renderer.drawHitbox(sx, sy, 32 * z, "#ffd166");
            this.renderer.drawHealthBar(sx, sy - 46 * z, 54, 6, enemy.health, 100, "#4ade80");
          }
          if (settings.debug.showVelocityVectors) {
            this.renderer.drawLine(sx, sy, sx + enemy.vx * 12 * z, sy + enemy.vy * 12 * z, {
              color: "#38bdf8",
              lineWidth: 2
            });
          }
          if (settings.debug.showEntityLabels) {
            this.renderer.drawLabel(
              sx,
              sy + 50 * z,
              `#${enemy.id} sid:${enemy.sid} v(${enemy.vx.toFixed(1)},${enemy.vy.toFixed(1)})`,
              { color: "#e5e7eb", font: "600 10.5px monospace" }
            );
          }
        }
      }
      if (settings.visuals.leadIndicator && this.state.nearestEnemy) {
        const pred = predictTargetPosition(this.state.player, this.state.nearestEnemy, 28);
        const px = cx + (pred.x - this.state.player.x) * z;
        const py = cy + (pred.y - this.state.player.y) * z;
        this.renderer.drawCircle(px, py, 6, { color: theme.hi, lineWidth: 2 });
        this.renderer.drawCircle(px, py, 2.5, { color: theme.accent, fill: theme.accent, lineWidth: 1 });
      }
      if (this.state.teammatesList.length > 0) {
        const color2 = settings.visuals.rainbowTracers ? rainbowColor : settings.visuals.teammateColor;
        for (const mate of this.state.teammatesList) {
          const dx = mate.x - this.state.player.x;
          const dy = mate.y - this.state.player.y;
          const mx = cx + dx * z;
          const my = cy + dy * z;
          if (settings.visuals.teammateTracers) {
            this.renderer.drawLine(cx, cy, mx, my, {
              color: color2,
              lineWidth: 1.5,
              dash: [6, 4]
            });
          }
          if (!settings.visuals.performanceMode && !settings.combat.legitMode && mate.sid > 0 && Math.hypot(dx, dy) <= 480) {
            this.drawSidBadge(mx, my + 36 * z, mate.sid, "#4ade80");
          }
        }
      }
      const bots = this.getBots?.() ?? [];
      for (const bot of bots) {
        if (bot.status !== "alive") continue;
        const dx = bot.x - this.state.player.x;
        const dy = bot.y - this.state.player.y;
        const dist = Math.hypot(dx, dy);
        const bx = Math.max(40, Math.min(w - 40, cx + dx * z));
        const by = Math.max(40, Math.min(h2 - 40, cy + dy * z));
        this.renderer.drawLine(cx, cy, bx, by, {
          color: "#22d3ee",
          lineWidth: 1.8,
          dash: [6, 4]
        });
        this.renderer.drawLabel(bx, by - 14, `${bot.name} \xB7 ${Math.round(dist)}px`, {
          color: "#67e8f9",
          font: "700 10.5px ui-monospace, monospace"
        });
      }
      if (settings.visuals.visualAim) {
        this.renderer.drawLine(
          cx,
          cy,
          cx + Math.cos(this.state.mouse.angle) * 260,
          cy + Math.sin(this.state.mouse.angle) * 260,
          { color: theme.hi, lineWidth: 1.5, alpha: 0.6, dash: [5, 5] }
        );
      }
      if (settings.visuals.customCrosshair) {
        const color2 = settings.visuals.rainbowTracers ? rainbowColor : theme.hi;
        this.renderer.drawCrosshair(this.state.mouse.x, this.state.mouse.y, 14, color2, 4);
        this.renderer.drawCircle(this.state.mouse.x, this.state.mouse.y, 8, { color: color2, lineWidth: 1.5 });
      }
      if (settings.visuals.radar) {
        const size = Math.max(96, Math.min(200, Number(settings.visuals.radarSize) || 132));
        const range = Math.max(500, Math.min(2500, Number(settings.visuals.radarRange) || 1100));
        this.renderRadar(this.ctx, w, h2, size, range, theme.accent, theme.hi, settings.visuals.performanceMode);
      }
    }
    renderRadar(ctx, screenW, screenH, size, range, accent, hi, performanceMode = false) {
      const padX = 16;
      const padBottom = 26;
      const rx = screenW - size - padX;
      const ry = screenH - size - padBottom;
      const centerX = rx + size / 2;
      const centerY = ry + size / 2;
      const radius = size / 2;
      ctx.save();
      const bg = ctx.createRadialGradient(centerX, centerY, radius * 0.1, centerX, centerY, radius);
      bg.addColorStop(0, "rgba(22, 22, 34, 0.86)");
      bg.addColorStop(1, "rgba(12, 12, 20, 0.86)");
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
      ctx.fill();
      if (!performanceMode) {
        ctx.shadowColor = accent;
        ctx.shadowBlur = 10;
      }
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = "rgba(255,255,255,0.08)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(centerX, centerY, radius * 0.5, 0, Math.PI * 2);
      ctx.moveTo(rx + 6, centerY);
      ctx.lineTo(rx + size - 6, centerY);
      ctx.moveTo(centerX, ry + 6);
      ctx.lineTo(centerX, ry + size - 6);
      ctx.stroke();
      for (const ent of this.state.entities.values()) {
        if (ent.id === this.state.player.id) continue;
        const dx = ent.x - this.state.player.x;
        const dy = ent.y - this.state.player.y;
        const dist = Math.hypot(dx, dy);
        if (dist > range) continue;
        const px = centerX + dx / range * (radius - 6);
        const py = centerY + dy / range * (radius - 6);
        if (ent.type === RawEntityType.PLAYER) {
          ctx.fillStyle = isAlly(this.state, ent) ? "#4ade80" : "#ff4d6d";
          ctx.beginPath();
          ctx.arc(px, py, 3.5, 0, Math.PI * 2);
          ctx.fill();
        } else if (ent.type === RawEntityType.TRAP) {
          ctx.fillStyle = isAlly(this.state, ent) ? "#38bdf8" : "#f59e0b";
          ctx.fillRect(px - 2, py - 2, 4, 4);
        } else if (ent.type === RawEntityType.SPIKE || ent.type === RawEntityType.HARD_SPIKE || ent.type === RawEntityType.WOOD_SPIKE) {
          ctx.fillStyle = isAlly(this.state, ent) ? "rgba(74,222,128,0.55)" : "rgba(248,113,113,0.55)";
          ctx.fillRect(px - 1.5, py - 1.5, 3, 3);
        }
      }
      const radarBots = this.getBots?.() ?? [];
      for (const bot of radarBots) {
        if (bot.status !== "alive") continue;
        const dx = bot.x - this.state.player.x;
        const dy = bot.y - this.state.player.y;
        const dist = Math.hypot(dx, dy);
        const scale = dist > range ? (radius - 6) / dist : (radius - 6) / range;
        const px = centerX + dx * scale;
        const py = centerY + dy * scale;
        ctx.fillStyle = "#22d3ee";
        ctx.beginPath();
        ctx.arc(px, py, 4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = hi;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(centerX, centerY);
      ctx.lineTo(centerX + Math.cos(this.state.mouse.angle) * 14, centerY + Math.sin(this.state.mouse.angle) * 14);
      ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(centerX, centerY, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = "800 9px Inter, system-ui, sans-serif";
      const label = `${Math.round(range)}u`;
      const tw = ctx.measureText(label).width;
      const lx = centerX - tw / 2 - 6;
      const ly = ry + size - 7;
      ctx.fillStyle = "rgba(12, 12, 20, 0.9)";
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(lx, ly, tw + 12, 14, 7);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = hi;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, centerX, ly + 7.5);
      ctx.restore();
    }
  };

  // src/settings/schema.ts
  var toggle = (path, dflt, label, description, extra = {}) => ({ kind: "toggle", path, default: dflt, label, description, ...extra });
  var slider = (path, dflt, range, label, description, extra = {}) => ({ kind: "slider", path, default: dflt, ...range, label, description, ...extra });
  function select(path, dflt, options, label, description, extra = {}) {
    return { kind: "select", path, default: dflt, options, label, description, ...extra };
  }
  var color = (path, dflt, label, description, extra = {}) => ({ kind: "color", path, default: dflt, label, description, ...extra });
  var text = (path, dflt, maxLength, label, description, extra = {}) => ({ kind: "text", path, default: dflt, maxLength, label, description, ...extra });
  function internal(path, dflt, label) {
    return { kind: "internal", path, default: dflt, label, description: "" };
  }
  function group(tab, name, defs) {
    return defs.map((d) => ({ ...d, tab, group: name }));
  }
  var HUD_SCALE = { min: 0.6, max: 1.6, step: 0.05, unit: "\xD7" };
  var SETTING_DEFS = [
    // ───────────────────────── Combat ─────────────────────────
    ...group("combat", "Healing", [
      toggle("combat.autoHeal", true, "Auto Heal", "Eats food automatically when you take damage."),
      select("combat.healMode", "hybrid", [
        { value: "hybrid", label: "Hybrid (Lovey + Anti-Clown)" },
        { value: "lovey", label: "Lovey Fast (Max Speed)" },
        { value: "high_ping", label: "High-Ping (200ms @ >=80ms)" },
        { value: "safe", label: "Safe (Strict Anti-Shame)" }
      ], "Heal Mode", "How Auto Heal paces food: fastest, safest, or tuned for high ping.", { requires: "combat.autoHeal", keywords: ["lovey", "shame"] }),
      toggle("combat.antiClownHeal", true, "Anti-Clown Heal Guard", "Avoids heal timings that would trigger the clown (shame) penalty.", { requires: "combat.autoHeal" }),
      slider("combat.autoHealDelay", 145, { min: 95, max: 260, step: 5, unit: "ms" }, "Auto Heal Delay", "Delay before Auto Heal reacts to damage. Lower is faster, higher is safer.", { requires: "combat.autoHeal", keywords: ["clown", "speed"] }),
      toggle("combat.antiSync", true, "Anti-Sync / Anti-Insta", "Reacts to burst/insta-kill attempts with emergency heals and Crystal Gear.", { keywords: ["insta"] })
    ]),
    ...group("combat", "Traps & Breaking", [
      toggle("combat.autoBreakTrap", false, "Auto Break Trap", "Breaks out of an enemy trap automatically when you get caught."),
      toggle("combat.autoBreakSpike", true, "Auto Break Spike First", "While trapped, breaks a nearby enemy spike before the trap.", { requires: "combat.autoBreakTrap" }),
      toggle("combat.trapAfterBreak", true, "Trap After Break", "Places a trap or spike on the spot you just escaped from.", { requires: "combat.autoBreakTrap" }),
      select("combat.autoBreakWeapon", "auto", [
        { value: "auto", label: "Auto (Hammer or Primary)" },
        { value: "primary", label: "Primary Only" },
        { value: "secondary", label: "Secondary" }
      ], "Auto Break Weapon", "Which weapon is used to break traps.", { requires: "combat.autoBreakTrap", keywords: ["hammer"] }),
      toggle("combat.antiTrapRing", true, "Anti-Trap Defense Ring", "Places flanking traps around you while you are trapped."),
      toggle("combat.antiBoost", false, "Anti-Boost Trap", "Places a trap in the path of an enemy rushing at you."),
      toggle("combat.antiFireball", false, "Anti-Fireball Platform", "Places a platform toward a nearby fireball.")
    ]),
    ...group("combat", "Placement", [
      toggle("combat.autoPlacer", false, "Auto Placer", "Places spikes/traps around nearby enemies automatically."),
      select("combat.autoPlaceStyle", "dsync_plus", [
        { value: "dsync_plus", label: "Dsync+ (3-Spike Kill + Lead)" },
        { value: "lovey_flank", label: "Lovey v0.4 (\xB11.5 Spike / \xB10.45 Trap)" }
      ], "Auto Place Style", "The placement pattern Auto Placer uses.", { requires: "combat.autoPlacer", keywords: ["dsync", "lovey", "flank"] }),
      toggle("combat.autoReplacer", false, "Auto Replacer", "Replaces your broken traps/spikes with the same type near a fight."),
      toggle("combat.autoBreakMyObj", false, "Auto Break My Obj", "Out of combat, breaks your own nearby traps and spikes."),
      toggle("combat.autoTurret", false, "Auto Turret", "Places a turret toward a nearby enemy when you are healthy."),
      toggle("combat.autoMill", false, "Auto Mill", "Out of combat, drops windmills behind you as you walk."),
      toggle("combat.autoBed", false, "Auto Bed on Spawn", "Places a Cosy Bed after spawning."),
      slider("combat.placementCps", 25, { min: 1, max: 60, step: 1, unit: "cps" }, "Placement Speed", "How fast held placement keys repeat.", { keywords: ["cps"] }),
      select("combat.placementMode", "standard", [
        { value: "standard", label: "Standard (Cursor)" },
        { value: "double", label: "Triple Spread (Fan)" },
        { value: "enemy", label: "Smart Enemy-Aimed" }
      ], "Placement Mode", "Where held placement keys put items.")
    ]),
    ...group("combat", "Syncs & Aim", [
      toggle("combat.musketSync", false, "Musket Sync", "Musket finisher timing on a weakened target."),
      toggle("combat.doubleMusketSync", false, "Double Musket Sync (<=70 HP)", "Double musket finisher when the target is at or below 70 HP."),
      toggle("combat.naginataSync", false, "Naginata Sync", "Naginata finisher timing on a weakened target."),
      toggle("combat.aimbot", false, "Aimbot (Auto Aim)", "Turns your aim toward the selected target."),
      toggle("combat.predictiveAim", true, "Predictive Velocity Aim", "Leads moving targets based on their velocity."),
      select("combat.targetPriority", "nearest", [
        { value: "nearest", label: "Nearest Enemy" },
        { value: "lowest-hp", label: "Lowest HP" },
        { value: "threat", label: "Highest Threat (Berserker)" }
      ], "Target Priority", "Which enemy is treated as the current target.")
    ]),
    ...group("combat", "Hats & Movement", [
      toggle("combat.autoScuba", false, "Auto Scuba (River)", "Wears Scuba Gear while you are in the river."),
      toggle("combat.autoImmunity", false, "Auto Immunity (PvP)", "Wears Immunity Gear against Berserker/Spike Gear enemies up close."),
      toggle("combat.autoJungle", false, "Auto Jungle (Low HP)", "Wears Jungle Gear at low HP when no enemy is in melee range."),
      toggle("combat.autoBoostChase", false, "Auto Boost Chase", "Wears the Boost Hat when an enemy is at mid range."),
      toggle("combat.equipLastHat", true, "Equip Last Hat on Spawn", "Re-equips the hat you wore before dying.")
    ]),
    ...group("combat", "Bullspam", [
      toggle("combat.bullspam", false, "Bullspam / Hitspam (No Hat Swap)", "Fast melee hit-spam while the trigger is held. Never swaps hats.", { keywords: ["hitspam"] }),
      select("combat.bullspamTrigger", "space", [
        { value: "space", label: "Hold Space" },
        { value: "lmb", label: "Hold Left Click" },
        { value: "both", label: "Both (Space + LMB)" }
      ], "Bullspam Trigger", "Which input holds bullspam.", { requires: "combat.bullspam", keywords: ["left click"] })
    ]),
    ...group("combat", "Legit Mode", [
      toggle("combat.legitMode", false, "Enable Legit Mode", "Switches to humanized assists only and hides the ArrayList."),
      toggle("combat.legitAutoHeal", false, "Legit Auto Heal", "Slower, human-like healing used in Legit Mode.", { requires: "combat.legitMode" }),
      toggle("combat.placeAssist", false, "Place Assist (Humanized)", "Humanized placement help used in Legit Mode.", { requires: "combat.legitMode" })
    ]),
    // ───────────────────────── Visuals ─────────────────────────
    ...group("visuals", "Theme & Performance", [
      select("visuals.theme", "violet", Object.entries(THEMES).map(([value, t]) => ({ value, label: t.name })), "Accent Theme", "Accent colour shared by the menu, HUD and overlays.", { keywords: ["color", "colour"] }),
      toggle("visuals.performanceMode", false, "Performance Mode (Low CPU)", "Halves overlay frame rate and disables blur, snow and stars.", { keywords: ["fps", "lag"] }),
      toggle("visuals.menuTransparency", false, "Menu Transparency", "Frosted-glass menu background."),
      toggle("visuals.cleanUi", true, "Clean UI / Hide Ads", "Hides ad slots and promo clutter on the Sploop.io page.")
    ]),
    ...group("visuals", "Overlays", [
      toggle("visuals.damageVignette", true, "Damage Vignette Flash", "Red screen-edge flash on hits and at low HP."),
      toggle("visuals.visualAim", false, "Visual Aim Line", "Draws a line in the direction you are aiming."),
      toggle("visuals.leadIndicator", true, "Predictive Lead Dot", "Shows where the nearest enemy is heading."),
      toggle("visuals.customCrosshair", false, "Custom Crosshair", "Themed crosshair at your cursor.")
    ]),
    ...group("visuals", "Camera & Radar", [
      toggle("visuals.smoothZoom", false, "Smooth Wheel Zoom", "Zoom the camera with the mouse wheel."),
      toggle("visuals.reverseZoom", false, "Reverse Zoom Direction", "Flips the mouse-wheel zoom direction.", { requires: "visuals.smoothZoom" }),
      toggle("visuals.radar", true, "Corner Radar / Minimap", "Radar in the bottom-right corner showing players, traps and spikes.", { keywords: ["minimap"] }),
      slider("visuals.radarSize", 132, { min: 96, max: 200, step: 4, unit: "px" }, "Radar Size", "Diameter of the radar.", { requires: "visuals.radar" }),
      slider("visuals.radarRange", 1100, { min: 500, max: 2400, step: 100, hardMax: 2500 }, "Radar Range", "World distance covered by the radar.", { requires: "visuals.radar" })
    ]),
    ...group("visuals", "Tracers", [
      toggle("visuals.enemyTracers", false, "Enemy Tracers", "Lines from you to every visible enemy."),
      color("visuals.enemyColor", "#ff4d6d", "Enemy Color", "Colour of enemy tracers.", { requires: "visuals.enemyTracers" }),
      toggle("visuals.teammateTracers", false, "Teammate Tracers", "Dashed lines to your clan mates."),
      color("visuals.teammateColor", "#4ade80", "Teammate Color", "Colour of teammate tracers.", { requires: "visuals.teammateTracers" }),
      toggle("visuals.tracerInfo", true, "Tracer Dist & HP Badges", "Distance and HP labels on enemy tracers.", { requires: "visuals.enemyTracers" }),
      toggle("visuals.rainbowTracers", false, "Rainbow Mode", "Cycles tracer and crosshair colours.")
    ]),
    ...group("visuals", "World & Atmosphere", [
      toggle("visuals.spinningSpikes", true, "Spinning Spikes", "Spikes slowly rotate (cosmetic)."),
      slider("visuals.spikeSpinSpeed", 2, { min: 0.5, max: 8, step: 0.5, hardMin: 0, hardMax: 12 }, "Spin Speed", "Rotation speed of spinning spikes.", { requires: "visuals.spinningSpikes" }),
      toggle("visuals.nightMode", false, "Night Mode + Stars", "Darkens the page with falling stars."),
      toggle("visuals.winterSnow", false, "Winter Snow (Canvas)", "Lightweight snowfall overlay."),
      toggle("visuals.killEffect", true, "Kill Border Effect", "Short screen glow when you get a kill.")
    ]),
    // ───────────────────────── HUD ─────────────────────────
    ...group("hud", "Elements", [
      toggle("visuals.statusHud", true, "Status HUD", "FPS, ping, CPS/PPS, kills, hat and hat cooldown."),
      toggle("visuals.coordsHud", true, "Coordinates & Biome", "Position and biome line inside the Status HUD.", { requires: "visuals.statusHud" }),
      toggle("visuals.arrayList", true, "Active Module ArrayList", "List of enabled modules (hidden in Legit Mode)."),
      toggle("visuals.targetHud", true, "Target HUD", "Nearest enemy's name, HP and fight status."),
      toggle("visuals.keystrokesHud", false, "Keystrokes HUD (WASD)", "Shows WASD and mouse buttons as you press them.")
    ]),
    ...group("hud", "Layout", [
      toggle("hud.snapToEdges", true, "Snap to Edges", "While dragging (menu open), HUD panels snap to screen edges, the centre line and each other.", { badge: "new" }),
      slider("hud.status.scale", 1, HUD_SCALE, "Status HUD Scale", "Size of the Status HUD.", { requires: "visuals.statusHud", badge: "new" }),
      slider("hud.arrayList.scale", 1, HUD_SCALE, "ArrayList Scale", "Size of the ArrayList.", { requires: "visuals.arrayList", badge: "new" }),
      slider("hud.target.scale", 1, HUD_SCALE, "Target HUD Scale", "Size of the Target HUD.", { requires: "visuals.targetHud", badge: "new" }),
      slider("hud.keystrokes.scale", 1, HUD_SCALE, "Keystrokes Scale", "Size of the Keystrokes HUD.", { requires: "visuals.keystrokesHud", badge: "new" })
    ]),
    // ───────────────────────── Multibox ─────────────────────────
    ...group("multibox", "Connection", [
      toggle("multibox.enabled", false, "Enable Multibox", "Links this tab with other Thalor tabs in the same browser.", { badge: "beta" }),
      select("multibox.role", "master", [
        { value: "master", label: "Master (Controller)" },
        { value: "slave", label: "Slave (Follower)" }
      ], "Tab Role", "The master tab leads; follower tabs mirror it.", { keywords: ["follower", "controller"] }),
      text("multibox.channel", "default", 24, "Channel Name", "Tabs only link up when they use the same channel name.")
    ]),
    ...group("multibox", "Follower Behaviour", [
      toggle("multibox.followMaster", true, "Follow Master Position", "Follower tabs walk toward the master."),
      slider("multibox.followDistance", 120, { min: 40, max: 350, step: 10, unit: "px", hardMax: 800 }, "Follow Distance", "How close followers stay to the master.", { requires: "multibox.followMaster" }),
      toggle("multibox.syncMove", true, "Sync Raw Movement", "Mirror the master's movement keys."),
      toggle("multibox.syncAttack", true, "Sync Aim & Attack", "Mirror the master's aim and attacks."),
      toggle("multibox.syncPlace", true, "Sync Place & Heal", "Mirror the master's placements and heals."),
      toggle("multibox.syncHats", true, "Sync Hats", "Mirror the master's hat changes."),
      toggle("multibox.syncChat", false, "Sync Chat", "Mirror the master's chat messages.")
    ]),
    // ───────────────────────── Misc ─────────────────────────
    ...group("misc", "Updates", [
      toggle("misc.autoCheckUpdates", true, "Auto Check Updates on Start", "Checks GitHub for a newer Thalor release when the game loads.")
    ]),
    ...group("misc", "Automation", [
      select("misc.autoUpgradePath", "none", [
        { value: "none", label: "Disabled" },
        { value: "katana_musket", label: "Katana + Musket" },
        { value: "katana_hammer", label: "Katana + Hammer" },
        { value: "naginata_musket", label: "Naginata + Musket" },
        { value: "stick_shield", label: "Stick + Shield" }
      ], "Auto Upgrade Path", "Picks age-up upgrades along the chosen weapon path."),
      toggle("misc.autoSpawn", false, "Auto Spawn", "Respawns automatically after death."),
      slider("misc.autoSpawnDelay", 350, { min: 100, max: 2e3, step: 50, unit: "ms" }, "Auto Spawn Delay", "Wait before respawning.", { requires: "misc.autoSpawn" }),
      toggle("misc.autoAcceptClan", false, "Auto Accept Clan Requests", "Accepts incoming clan join requests."),
      toggle("misc.antiAfk", false, "Anti-AFK Nudge", "Small look nudge after 25 s without input."),
      toggle("misc.ppsGuard", true, "PPS Kick Protection", "Holds back outgoing packets near the server's rate limit.", { keywords: ["kick", "packets"] }),
      slider("misc.maxPps", 500, { min: 60, max: 1e3, step: 10 }, "Max PPS", "Packet-per-second ceiling for PPS Kick Protection.", { hidden: true })
    ]),
    ...group("misc", "Privacy & Notifications", [
      toggle("misc.streamerMode", false, "Streamer / Privacy Mode", "Hides coordinates and enemy names in the HUD."),
      toggle("misc.hideGameChat", false, "Hide Game Chat Box", "Hides Sploop.io's chat box."),
      toggle("misc.notifications", true, "Toast Notifications", "Small pop-up notifications from Thalor.")
    ]),
    ...group("misc", "Chat", [
      toggle("misc.killChat", false, "Kill Chat", "Sends a message after each kill. {KILL} = kill count, {NAME} = victim."),
      text("misc.killMessage", "{KILL} down! GG {NAME}", 35, "Kill Message", "Template for Kill Chat.", { requires: "misc.killChat" }),
      toggle("misc.autoChat", false, "Auto Chat (Rotating)", "Cycles through the messages below."),
      { kind: "textList", path: "misc.autoChatMessages", default: ["Thalor Client", "GG", "", ""], maxLength: 35, label: "Auto Chat Messages", description: "Up to four rotating messages; empty lines are skipped.", requires: "misc.autoChat" }
    ]),
    // ───────────────────────── Debug ─────────────────────────
    ...group("debug", "Debug Canvas Overlays", [
      toggle("debug.showHitboxes", false, "Enemy Hitboxes & HP Bars", "Draws hitboxes and HP bars on enemies."),
      toggle("debug.showRangeRings", false, "Range Rings (65 / 165 / 200)", "Reference rings around your player."),
      toggle("debug.showEntityLabels", false, "Entity ID & Velocity Labels", "Entity ids and velocities under enemies."),
      toggle("debug.showVelocityVectors", false, "Enemy Velocity Vectors", "Arrows showing enemy movement."),
      toggle("debug.logPackets", true, "Capture Packet Log", "Records WebSocket packets for the logger below.")
    ]),
    // ───────────────────────── Interface ─────────────────────────
    ...group("interface", "Menu", [
      slider("ui.scale", 1, { min: 0.6, max: 1.4, step: 0.05, unit: "\xD7" }, "Menu Scale", "Shrink the menu for small screens or enlarge it for big ones.", { badge: "new", keywords: ["zoom", "size"] }),
      toggle("ui.compact", false, "Compact Mode", "Denser layout; descriptions move into tooltips.", { badge: "new", keywords: ["dense"] }),
      toggle("ui.showDescriptions", true, "Show Descriptions", "Show a one-line explanation under each setting.", { badge: "new" }),
      toggle("ui.animations", true, "Animations", "Open/close and tab transitions.", { badge: "new", keywords: ["motion"] })
    ])
  ];
  var INTERNAL_DEFS = [
    internal("hud.status.pos", null, "Status HUD position"),
    internal("hud.target.pos", null, "Target HUD position"),
    internal("hud.arrayList.pos", null, "ArrayList position"),
    internal("hud.keystrokes.pos", null, "Keystrokes position"),
    internal("ui.favorites", [], "Pinned settings"),
    internal("ui.window", null, "Menu window rectangle"),
    internal("ui.lastTab", "combat", "Last open tab")
  ];
  var ALL_DEFS = [...SETTING_DEFS, ...INTERNAL_DEFS];
  function findDef(path) {
    return SETTING_DEFS.find((d) => d.path === path);
  }
  var kb = (id, dflt, label, description, groupName) => ({
    id,
    default: dflt,
    label,
    description,
    group: groupName
  });
  var KEYBIND_DEFS = [
    kb("primary", "Digit1", "Primary Weapon", "Switch to your primary weapon.", "Items & Weapons"),
    kb("secondary", "Digit2", "Secondary Weapon", "Switch to your secondary weapon.", "Items & Weapons"),
    kb("heal", "KeyQ", "Heal (Food)", "Hold to eat food.", "Items & Weapons"),
    kb("wall", "KeyE", "Wall", "Hold to place walls.", "Items & Weapons"),
    kb("spike", "KeyV", "Spike", "Hold to place spikes.", "Items & Weapons"),
    kb("windmill", "KeyN", "Windmill", "Hold to place windmills.", "Items & Weapons"),
    kb("trap", "KeyF", "Trap / Boost", "Hold to place traps or boost pads.", "Items & Weapons"),
    kb("platform", "KeyH", "Platform", "Hold to place platforms.", "Items & Weapons"),
    kb("turret", "KeyR", "Turret", "Hold to place turrets.", "Items & Weapons"),
    kb("spawn", "KeyP", "Cosy Bed", "Place a Cosy Bed.", "Items & Weapons"),
    kb("fastBreak", "KeyK", "Fast Break (Hold)", "Hold to break structures with Demolist.", "Combat & Menu"),
    kb("spikeInsta", "KeyO", "Spike Insta", "Run the spike insta combo.", "Combat & Menu"),
    kb("spikeCircle", "KeyL", "Spike Circle (360\xB0)", "Place spikes all around you.", "Combat & Menu"),
    kb("autoAttack", "", "Toggle Auto Attack", "Toggle the game's auto attack.", "Combat & Menu"),
    kb("toggleMenu", "Escape", "Toggle Thalor Menu", "Open or close this menu.", "Combat & Menu"),
    kb("hatUnequip", "KeyX", "Unequip Hat", "Take off your hat.", "Hats"),
    kb("hatBush", "", "Bush Hat", "Equip the Bush Hat.", "Hats"),
    kb("hatBerserker", "KeyB", "Berserker Gear", "Equip Berserker Gear.", "Hats"),
    kb("hatJungle", "KeyJ", "Jungle Gear", "Equip Jungle Gear.", "Hats"),
    kb("hatCrystal", "KeyC", "Crystal Gear", "Equip Crystal Gear.", "Hats"),
    kb("hatSpike", "KeyT", "Spike Gear", "Equip Spike Gear.", "Hats"),
    kb("hatImmunity", "KeyI", "Immunity Gear", "Equip Immunity Gear.", "Hats"),
    kb("hatBoost", "ShiftLeft", "Boost Hat", "Equip the Boost Hat.", "Hats"),
    kb("hatApple", "", "Apple Hat", "Equip the Apple Hat.", "Hats"),
    kb("hatScuba", "KeyG", "Scuba Gear", "Equip Scuba Gear.", "Hats"),
    kb("hatHood", "KeyU", "Hood", "Equip the Hood.", "Hats"),
    kb("hatDemolist", "KeyZ", "Demolist", "Equip Demolist.", "Hats"),
    kb("hatPumpkin", "KeyY", "Pumpkin Hat", "Equip the Pumpkin Hat.", "Hats")
  ];
  var keybindPath = (id) => `keybinds.${id}`;

  // src/settings/paths.ts
  function getByPath(obj2, path) {
    return path.split(".").reduce(
      (acc, part) => acc && typeof acc === "object" ? acc[part] : void 0,
      obj2
    );
  }
  function setByPath(obj2, path, value) {
    const parts = path.split(".");
    const last = parts.pop();
    let target = obj2;
    for (const part of parts) {
      const next = target[part];
      if (!next || typeof next !== "object" || Array.isArray(next)) target[part] = {};
      target = target[part];
    }
    target[last] = value;
  }
  function cloneSettings(obj2) {
    return JSON.parse(JSON.stringify(obj2));
  }
  function deepMerge(target, source) {
    if (!source || typeof source !== "object") return target;
    const src = source;
    const tgt = target;
    for (const key of Object.keys(tgt)) {
      if (!(key in src)) continue;
      const tv = tgt[key];
      const sv = src[key];
      if (tv && typeof tv === "object" && !Array.isArray(tv) && sv && typeof sv === "object" && !Array.isArray(sv)) {
        deepMerge(tv, sv);
      } else if (sv !== void 0) {
        tgt[key] = sv;
      }
    }
    return target;
  }

  // src/settings/defaults.ts
  function buildDefaults() {
    const out = { keybinds: {} };
    for (const k of KEYBIND_DEFS) out.keybinds[k.id] = k.default;
    for (const def of ALL_DEFS) setByPath(out, def.path, cloneSettings(def.default));
    return out;
  }
  var DEFAULT_SETTINGS = Object.freeze(buildDefaults());
  function createDefaultSettings() {
    return cloneSettings(DEFAULT_SETTINGS);
  }

  // src/settings/sanitize.ts
  function clampNum(v, min, max, fallback) {
    const n = Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  }
  function isFiniteNum(v) {
    return typeof v === "number" && Number.isFinite(v);
  }
  function toPos(v) {
    if (!v || typeof v !== "object") return null;
    const { x, y } = v;
    return isFiniteNum(x) && isFiniteNum(y) ? { x: Math.round(x), y: Math.round(y) } : null;
  }
  function toRect(v) {
    const p = toPos(v);
    if (!p) return null;
    const { w, h: h2 } = v;
    return isFiniteNum(w) && isFiniteNum(h2) ? { ...p, w: Math.round(w), h: Math.round(h2) } : null;
  }
  function coerceToDefaults(target, defaults) {
    for (const key of Object.keys(defaults)) {
      const d = defaults[key];
      const v = target[key];
      if (d === null) continue;
      if (Array.isArray(d)) {
        if (!Array.isArray(v)) target[key] = JSON.parse(JSON.stringify(d));
        else target[key] = v.map((x) => typeof x === "string" ? x : "");
      } else if (typeof d === "object") {
        if (!v || typeof v !== "object" || Array.isArray(v)) target[key] = JSON.parse(JSON.stringify(d));
        else coerceToDefaults(v, d);
      } else if (typeof v !== typeof d) {
        target[key] = d;
      }
    }
  }
  function sanitizeSettings(settings) {
    coerceToDefaults(settings, DEFAULT_SETTINGS);
    for (const def of SETTING_DEFS) {
      const value = getByPath(settings, def.path);
      if (def.kind === "slider") {
        setByPath(settings, def.path, clampNum(value, def.hardMin ?? def.min, def.hardMax ?? def.max, def.default));
      } else if (def.kind === "select") {
        if (!def.options.some((o) => o.value === value)) setByPath(settings, def.path, def.default);
      } else if (def.kind === "text" && typeof value === "string" && value.length > def.maxLength * 4) {
        setByPath(settings, def.path, value.slice(0, def.maxLength * 4));
      }
    }
    for (const id of ["status", "target", "arrayList", "keystrokes"]) {
      settings.hud[id].pos = toPos(settings.hud[id].pos);
    }
    settings.ui.window = toRect(settings.ui.window);
    settings.ui.favorites = [...new Set(settings.ui.favorites.filter((f) => f.length > 0))].slice(0, 64);
    for (const [k, v] of Object.entries(settings.keybinds)) {
      if (typeof v !== "string") settings.keybinds[k] = DEFAULT_SETTINGS.keybinds[k] ?? "";
    }
    return settings;
  }
  function normalizeSettings(raw) {
    return sanitizeSettings(deepMerge(createDefaultSettings(), raw));
  }

  // src/settings/migrations.ts
  var CONFIG_VERSION = 3;
  var LEGACY_CONFIG_VERSION = 2;
  function obj(v) {
    return v && typeof v === "object" && !Array.isArray(v) ? v : null;
  }
  var MIGRATIONS = [
    {
      from: 2,
      description: "v3.0.0: HUD positions move from visuals.hudPos/targetPos into the new hud section",
      migrate: (raw) => {
        const visuals = obj(raw.visuals);
        const hud = obj(raw.hud) ?? {};
        if (visuals) {
          const hudPos = obj(visuals.hudPos);
          if (hudPos && typeof hudPos.x === "number" && typeof hudPos.y === "number") {
            const isOldDefault = hudPos.x === 14 && hudPos.y === 14;
            hud.status = { ...obj(hud.status) ?? {}, pos: isOldDefault ? null : { x: hudPos.x, y: hudPos.y } };
          }
          const targetPos = obj(visuals.targetPos);
          if (targetPos && typeof targetPos.x === "number" && typeof targetPos.y === "number") {
            hud.target = { ...obj(hud.target) ?? {}, pos: { x: targetPos.x, y: targetPos.y } };
          }
          delete visuals.hudPos;
          delete visuals.targetPos;
        }
        raw.hud = hud;
        return raw;
      }
    }
  ];
  function getConfigVersion(raw) {
    const v = obj(raw)?.configVersion;
    return typeof v === "number" && Number.isInteger(v) && v > 0 ? v : LEGACY_CONFIG_VERSION;
  }
  function migrateConfig(raw) {
    const fromVersion = getConfigVersion(raw);
    let data = obj(raw) ? JSON.parse(JSON.stringify(raw)) : {};
    const applied = [];
    for (const m of MIGRATIONS) {
      if (m.from >= fromVersion && m.from < CONFIG_VERSION) {
        data = m.migrate(data);
        applied.push(m.description);
      }
    }
    delete data.configVersion;
    return { data, fromVersion, applied };
  }

  // src/settings/store.ts
  var SETTINGS_KEY = "settings";
  function settingsFromRaw(raw) {
    return normalizeSettings(migrateConfig(raw).data);
  }
  function serializeSettings(settings) {
    return { configVersion: CONFIG_VERSION, ...cloneSettings(settings) };
  }
  function loadSettings(storage) {
    const raw = storage.get(SETTINGS_KEY, null);
    const settings = settingsFromRaw(raw);
    if (raw && typeof raw === "object") storage.set(SETTINGS_KEY, serializeSettings(settings));
    return settings;
  }
  function saveSettings(storage, settings) {
    storage.set(SETTINGS_KEY, serializeSettings(settings));
  }
  function resetSettings(storage) {
    storage.remove(SETTINGS_KEY);
    return createDefaultSettings();
  }

  // src/settings/profiles.ts
  var PROFILES_KEY = "profiles";
  var LEGACY_SLOT_KEYS = ["profile_1", "profile_2", "profile_3"];
  var MAX_PROFILES = 24;
  var MAX_PROFILE_NAME = 32;
  var ProfileError = class extends Error {
  };
  function cleanProfileName(name) {
    return name.replace(/\s+/g, " ").trim().slice(0, MAX_PROFILE_NAME);
  }
  function withoutUiPrefs(settings) {
    const data = serializeSettings(settings);
    delete data.ui;
    return data;
  }
  var ProfileStore = class {
    constructor(storage, now = () => Date.now()) {
      this.storage = storage;
      this.now = now;
      this.state = this.read();
    }
    storage;
    now;
    state;
    seq = 0;
    newId() {
      this.seq++;
      return `p${this.now().toString(36)}${this.seq.toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
    }
    read() {
      const raw = this.storage.get(PROFILES_KEY, null);
      if (raw && typeof raw === "object" && Array.isArray(raw.list)) {
        const r = raw;
        const list = r.list.filter(
          (p) => !!p && typeof p === "object" && typeof p.id === "string" && typeof p.name === "string" && !!p.data && typeof p.data === "object"
        );
        return {
          configVersion: CONFIG_VERSION,
          activeId: list.some((p) => p.id === r.activeId) ? r.activeId : null,
          list
        };
      }
      const state = { configVersion: CONFIG_VERSION, activeId: null, list: [] };
      LEGACY_SLOT_KEYS.forEach((key, i) => {
        const legacy = this.storage.get(key, null);
        if (!legacy || typeof legacy !== "object") return;
        const t = this.now();
        state.list.push({
          id: this.newId(),
          name: `Slot ${i + 1}`,
          createdAt: t,
          updatedAt: t,
          data: serializeSettings(settingsFromRaw(legacy))
        });
      });
      this.state = state;
      this.write();
      return state;
    }
    write() {
      this.storage.set(PROFILES_KEY, this.state);
    }
    get(id) {
      const p = this.state.list.find((x) => x.id === id);
      if (!p) throw new ProfileError("Profile not found");
      return p;
    }
    uniqueName(base, ignoreId) {
      const clean = cleanProfileName(base) || "Profile";
      const taken = new Set(this.state.list.filter((p) => p.id !== ignoreId).map((p) => p.name.toLowerCase()));
      if (!taken.has(clean.toLowerCase())) return clean;
      for (let i = 2; i < 1e3; i++) {
        const candidate = `${clean.slice(0, MAX_PROFILE_NAME - 4)} (${i})`;
        if (!taken.has(candidate.toLowerCase())) return candidate;
      }
      return `${clean.slice(0, 20)} ${this.now()}`;
    }
    list() {
      return this.state.list.map(({ id, name, createdAt, updatedAt }) => ({ id, name, createdAt, updatedAt }));
    }
    get activeId() {
      return this.state.activeId;
    }
    findByName(name) {
      const q = name.trim().toLowerCase();
      return this.list().find((p) => p.name.toLowerCase() === q);
    }
    create(name, settings) {
      if (this.state.list.length >= MAX_PROFILES) throw new ProfileError(`Profile limit reached (${MAX_PROFILES})`);
      const t = this.now();
      const p = { id: this.newId(), name: this.uniqueName(name), createdAt: t, updatedAt: t, data: withoutUiPrefs(settings) };
      this.state.list.push(p);
      this.state.activeId = p.id;
      this.write();
      return { id: p.id, name: p.name, createdAt: t, updatedAt: t };
    }
    /** Overwrites a profile with the given settings. */
    save(id, settings) {
      const p = this.get(id);
      p.data = withoutUiPrefs(settings);
      p.updatedAt = this.now();
      this.state.activeId = id;
      this.write();
    }
    rename(id, name) {
      const p = this.get(id);
      if (!cleanProfileName(name)) throw new ProfileError("Name cannot be empty");
      p.name = this.uniqueName(name, id);
      p.updatedAt = this.now();
      this.write();
      return p.name;
    }
    duplicate(id) {
      if (this.state.list.length >= MAX_PROFILES) throw new ProfileError(`Profile limit reached (${MAX_PROFILES})`);
      const src = this.get(id);
      const t = this.now();
      const p = { id: this.newId(), name: this.uniqueName(`${src.name} copy`), createdAt: t, updatedAt: t, data: cloneSettings(src.data) };
      this.state.list.splice(this.state.list.indexOf(src) + 1, 0, p);
      this.write();
      return { id: p.id, name: p.name, createdAt: t, updatedAt: t };
    }
    delete(id) {
      const p = this.get(id);
      this.state.list = this.state.list.filter((x) => x !== p);
      if (this.state.activeId === id) this.state.activeId = null;
      this.write();
    }
    /**
     * Returns the profile's settings merged with the caller's current interface prefs.
     * Marks the profile active.
     */
    load(id, current) {
      const p = this.get(id);
      const next = settingsFromRaw(p.data);
      next.ui = cloneSettings(current.ui);
      this.state.activeId = id;
      this.write();
      return next;
    }
    exportProfile(id) {
      const p = this.get(id);
      return { thalor: "profile", configVersion: CONFIG_VERSION, name: p.name, settings: cloneSettings(p.data) };
    }
    /** Imports a ProfileExport or a raw settings JSON (any config version) as a new profile. */
    importProfile(json, fallbackName = "Imported") {
      const { name, settings } = parseSettingsImport(json, fallbackName);
      return this.create(name, settings);
    }
  };
  function parseSettingsImport(json, fallbackName = "Imported") {
    if (!json || typeof json !== "object" || Array.isArray(json)) throw new ProfileError("Not a Thalor settings file");
    const o = json;
    if (o.thalor === "profile" && o.settings && typeof o.settings === "object") {
      const name = typeof o.name === "string" && cleanProfileName(o.name) ? o.name : fallbackName;
      const raw = { configVersion: o.configVersion, ...o.settings };
      return { name: cleanProfileName(name), settings: settingsFromRaw(raw) };
    }
    const known = ["combat", "visuals", "keybinds", "misc", "multibox", "debug", "hud"];
    if (!known.some((k) => k in o)) throw new ProfileError("Not a Thalor settings file");
    return { name: cleanProfileName(fallbackName), settings: settingsFromRaw(o) };
  }

  // src/settings/presets.ts
  function applyPreset(settings, preset) {
    if (preset === "balanced") {
      Object.assign(settings.combat, {
        legitMode: false,
        autoHeal: true,
        healMode: "hybrid",
        antiSync: true,
        autoBreakTrap: true,
        antiTrapRing: true,
        autoPlacer: false,
        autoReplacer: false,
        autoTurret: false,
        musketSync: false,
        doubleMusketSync: false,
        naginataSync: false,
        aimbot: false,
        autoScuba: true,
        autoJungle: true,
        equipLastHat: true,
        placementCps: 25,
        placementMode: "standard"
      });
    } else if (preset === "rage") {
      Object.assign(settings.combat, {
        legitMode: false,
        autoHeal: true,
        healMode: "hybrid",
        antiSync: true,
        autoBreakTrap: true,
        antiTrapRing: true,
        autoPlacer: true,
        autoReplacer: true,
        autoTurret: true,
        antiFireball: true,
        antiBoost: true,
        musketSync: true,
        doubleMusketSync: false,
        naginataSync: true,
        aimbot: false,
        predictiveAim: true,
        autoScuba: true,
        autoImmunity: true,
        autoJungle: true,
        autoBoostChase: true,
        bullspam: true,
        equipLastHat: true,
        placementCps: 45,
        placementMode: "enemy"
      });
    } else if (preset === "legit") {
      Object.assign(settings.combat, {
        legitMode: true,
        legitAutoHeal: true,
        healMode: "safe",
        placeAssist: true,
        autoHeal: false,
        antiSync: false,
        autoBreakTrap: false,
        autoPlacer: false,
        autoReplacer: false,
        autoTurret: false,
        antiFireball: false,
        antiBoost: false,
        musketSync: false,
        doubleMusketSync: false,
        naginataSync: false,
        aimbot: false,
        autoImmunity: false,
        autoBoostChase: false,
        bullspam: false
      });
    }
  }

  // src/settings/format.ts
  function formatKey(code) {
    if (!code) return "NONE";
    if (code.startsWith("Mouse")) {
      const idx = code.slice(5);
      const map = { "0": "LMB", "1": "MMB", "2": "RMB", "3": "MB4", "4": "MB5" };
      return map[idx] || `M${idx}`;
    }
    return code.replace(/^Key/, "").replace(/^Digit/, "").replace(/^Numpad/, "NUM ").replace(/^Arrow/, "ARR ").replace("ShiftLeft", "L-SHIFT").replace("ShiftRight", "R-SHIFT").replace("ControlLeft", "L-CTRL").replace("ControlRight", "R-CTRL").replace("AltLeft", "L-ALT").replace("AltRight", "R-ALT").replace("Escape", "ESC").toUpperCase();
  }

  // src/dom-utils.ts
  var UI_ELEMENT_IDS = /* @__PURE__ */ new Set([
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
    "homepage"
  ]);
  var INTERACTIVE_TAGS = /* @__PURE__ */ new Set(["BUTTON", "INPUT", "SELECT", "TEXTAREA", "A", "LABEL"]);
  function isInteractiveUiPath(path) {
    for (const node of path) {
      if (typeof HTMLElement === "undefined" || !(node instanceof HTMLElement)) continue;
      if (node.id === "game-canvas") return false;
      if (UI_ELEMENT_IDS.has(node.id)) return true;
      if (INTERACTIVE_TAGS.has(node.tagName)) return true;
    }
    return false;
  }

  // src/ui/atmosphere.ts
  var CLUTTER_IDS = [
    "da-left",
    "da-right",
    "lostworld-io_300x250_2",
    "lostworld-io_970x250",
    "game-bottom-content",
    "alsoTryImg",
    "cross-promo",
    "google_play",
    "policy"
  ];
  var Atmosphere = class {
    constructor(getSettings) {
      this.getSettings = getSettings;
    }
    getSettings;
    overlay = null;
    starTimer = null;
    stars = 0;
    mount() {
      const style = document.createElement("style");
      style.id = "thalor-night-styles";
      style.textContent = `
      #thalor-night-overlay { position: fixed; inset: 0; background: rgba(10, 12, 42, 0.55); pointer-events: none; z-index: 1; opacity: 0; transition: opacity 0.35s ease; }
      #thalor-night-overlay.active { opacity: 1; }
      .thalor-star { position: fixed; top: -12px; width: 4px; height: 4px; border-radius: 50%; background: #c4b5fd; box-shadow: 0 0 10px #c4b5fd, 0 0 20px #8b5cf6; pointer-events: none; z-index: 2; animation: thalorFall 4.5s linear forwards; }
      @keyframes thalorFall { 0% { transform: translateY(0); opacity: 0.95; } 85% { opacity: 0.8; } 100% { transform: translateY(105vh); opacity: 0; } }
    `;
      document.head.appendChild(style);
      this.overlay = document.createElement("div");
      this.overlay.id = "thalor-night-overlay";
      document.body.appendChild(this.overlay);
      setTimeout(() => this.applyCleanUi(this.getSettings().visuals.cleanUi), 600);
    }
    sync() {
      const s = this.getSettings();
      const wantStars = s.visuals.nightMode && !s.visuals.performanceMode;
      this.overlay?.classList.toggle("active", s.visuals.nightMode);
      this.syncStarTimer(wantStars);
      this.applyCleanUi(s.visuals.cleanUi);
      const chat = document.getElementById("chat-wrapper");
      if (chat) chat.style.visibility = s.misc.hideGameChat ? "hidden" : "";
    }
    syncStarTimer(active) {
      if (active && this.starTimer === null) {
        this.starTimer = setInterval(() => {
          const v = this.getSettings().visuals;
          if (!v.nightMode || v.performanceMode || document.hidden || this.stars >= 14) return;
          this.stars++;
          const star = document.createElement("div");
          star.className = "thalor-star";
          star.style.left = `${Math.random() * 100}vw`;
          star.style.animationDuration = `${2.5 + Math.random() * 2.5}s`;
          document.body.appendChild(star);
          setTimeout(() => {
            star.remove();
            this.stars = Math.max(0, this.stars - 1);
          }, 5100);
        }, 360);
      } else if (!active && this.starTimer !== null) {
        clearInterval(this.starTimer);
        this.starTimer = null;
      }
    }
    applyCleanUi(hide) {
      for (const id of CLUTTER_IDS) {
        const el = document.getElementById(id);
        if (el) el.style.display = hide ? "none" : "";
      }
    }
  };

  // src/ui/dom.ts
  function escapeHtml(str) {
    return String(str).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function h(tag, attrs = {}, ...children) {
    const el = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (value === null || value === void 0 || value === false) continue;
      if (key === "class") el.className = String(value);
      else if (key === "html") el.innerHTML = String(value);
      else if (key === "text") el.textContent = String(value);
      else if (value === true) el.setAttribute(key, "");
      else el.setAttribute(key, String(value));
    }
    for (const child of children) {
      if (child === null || child === void 0 || child === false) continue;
      el.append(child);
    }
    return el;
  }
  function clamp(v, min, max) {
    return Math.min(max, Math.max(min, v));
  }
  function formatNumber(value, step, unit) {
    const decimals = step < 1 ? Math.min(3, (String(step).split(".")[1] || "").length) : 0;
    const txt = value.toFixed(decimals);
    if (!unit) return txt;
    return unit === "\xD7" ? `${txt}\xD7` : `${txt} ${unit}`;
  }
  function downloadJson(filename, data) {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1e3);
  }
  function readJsonFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        try {
          resolve(JSON.parse(String(reader.result)));
        } catch (err) {
          reject(err);
        }
      };
      reader.onerror = () => reject(reader.error);
      reader.readAsText(file);
    });
  }
  function isFocused(el) {
    return activeElementOf(el.getRootNode()) === el;
  }
  function activeElementOf(root) {
    try {
      return root.activeElement ?? null;
    } catch {
      return null;
    }
  }

  // src/ui/icons.ts
  var ICONS = {
    keybinds: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M8 13h8"/></svg>`,
    combat: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14.5 17.5L3 6V3h3l11.5 11.5"/><path d="M13 19l6-6"/><path d="M16 16l4 4"/><path d="M19 21l2-2"/></svg>`,
    visuals: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>`,
    multibox: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="3" width="8" height="8" rx="1.5"/><rect x="8" y="13" width="8" height="8" rx="1.5"/></svg>`,
    misc: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/></svg>`,
    debug: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/></svg>`,
    changelog: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></svg>`,
    credits: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`,
    favorites: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 17.27 18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z"/></svg>`,
    hud: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="16" rx="2"/><rect x="6" y="7" width="6" height="4" rx="1"/><path d="M15 8h3M15 11h3M6 15h12"/></svg>`,
    profiles: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`,
    interface: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/></svg>`,
    bugs: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="8" y="6" width="8" height="14" rx="4"/><path d="M19 7l-3 2M5 7l3 2M19 19l-3-2M5 19l3-2M20 13h-4M4 13h4M10 4l1 2M14 4l-1 2"/></svg>`,
    search: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>`,
    close: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M18 6 6 18M6 6l12 12"/></svg>`,
    star: `<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.5"><path d="M12 17.27 18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z"/></svg>`,
    reset: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>`,
    info: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>`,
    compact: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 6h16M4 10h16M4 14h16M4 18h16"/></svg>`,
    logo: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><polygon points="12 2 21 7 21 17 12 22 3 17 3 7 12 2"/></svg>`,
    grip: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15 15 21M21 8 8 21"/></svg>`
  };

  // src/ui/components/row.ts
  function sameValue(a, b) {
    return JSON.stringify(a) === JSON.stringify(b);
  }
  function createRow(meta, control, ctx) {
    const fav = h("button", { class: "th-fav", type: "button", "aria-label": `Pin ${meta.label}`, "data-tip": "Pin to Favorites (P)", html: ICONS.star });
    const reset = h("button", { class: "th-reset", type: "button", "aria-label": `Reset ${meta.label}`, "data-tip": "Reset to default", html: ICONS.reset });
    const label = h(
      "div",
      { class: "th-row-label" },
      h("span", { class: "th-row-name", text: meta.label }),
      meta.badge ? h("span", { class: `th-badge th-badge-${meta.badge}`, text: meta.badge.toUpperCase() }) : null
    );
    const info = meta.description ? h("span", { class: "th-row-info", "data-tip": meta.description, html: ICONS.info, "aria-hidden": "true" }) : null;
    if (info) label.append(info);
    const row = h(
      "div",
      { class: "th-row", tabindex: "0", "data-path": meta.path, role: "group", "aria-label": meta.label },
      fav,
      h("div", { class: "th-row-text" }, label, meta.description ? h("div", { class: "th-row-desc", text: meta.description }) : null),
      h("div", { class: "th-row-ctrl" }, control, reset)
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
      }
    };
  }

  // src/ui/components/color.ts
  var HEX = /^#[0-9a-f]{6}$/i;
  function createColor(meta, ctx) {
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
      adjust: () => {
      }
    };
  }

  // src/ui/components/keybind.ts
  var CLEAR_CODES = /* @__PURE__ */ new Set(["Backspace", "Delete"]);
  var KeyCapture = class {
    active = null;
    cancelledButton = null;
    get isActive() {
      return this.active !== null;
    }
    get activeId() {
      return this.active?.id ?? null;
    }
    start(capture) {
      this.cancel();
      this.active = capture;
    }
    cancel() {
      const a = this.active;
      this.active = null;
      a?.cancel();
    }
    /** Returns true when the key was consumed by an active capture. */
    handleKey(code) {
      const a = this.active;
      if (!a) return false;
      this.active = null;
      a.assign(CLEAR_CODES.has(code) ? "" : code);
      return true;
    }
    /**
     * Returns true when the mouse press was consumed. Left click never binds (the game owns LMB):
     * it cancels the capture, and is consumed only when it landed on the capturing button.
     * Right/middle/side buttons are bound.
     */
    handleMouse(button2, path) {
      const a = this.active;
      if (!a) return false;
      if (button2 === 0) {
        const onButton = path.includes(a.button);
        if (onButton) this.cancelledButton = { button: a.button, at: Date.now() };
        this.cancel();
        return onButton;
      }
      this.active = null;
      a.assign(`Mouse${button2}`);
      return true;
    }
    /** True right after a left click on this button cancelled its capture (so the click doesn't restart it). */
    wasJustCancelled(button2) {
      const c = this.cancelledButton;
      return !!c && c.button === button2 && Date.now() - c.at < 500;
    }
  };
  function createKeybind(meta, ctx) {
    const btn = h("button", { class: "th-keybtn", type: "button", "aria-label": `${meta.label} binding`, tabindex: "-1" });
    const clear = h("button", { class: "th-key-clear", type: "button", "data-tip": "Unbind", "aria-label": `Unbind ${meta.label}`, html: ICONS.close });
    const wrap = h("div", { class: "th-key-wrap" }, btn, clear);
    const r = createRow(meta, wrap, ctx);
    r.row.classList.add("th-row-key");
    const render = () => {
      const code = String(ctx.get(meta.path) ?? "");
      const listening = ctx.keys.activeId === meta.id;
      btn.classList.toggle("listening", listening);
      btn.textContent = listening ? "Press a key\u2026" : formatKey(code);
      btn.classList.toggle("unbound", !code && !listening);
      clear.hidden = !code;
      const conflicts = code ? ctx.keybindConflicts(meta.id) : [];
      btn.classList.toggle("conflict", conflicts.length > 0);
      if (conflicts.length > 0) btn.dataset.tip = `Also bound to: ${conflicts.join(", ")}`;
      else btn.dataset.tip = listening ? "Backspace clears \xB7 click to cancel" : "Click to rebind (keyboard or mouse)";
    };
    const startCapture = () => {
      ctx.keys.start({
        id: meta.id,
        button: btn,
        assign: (code) => ctx.set(meta.path, code),
        cancel: render
      });
      render();
    };
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (ctx.keys.wasJustCancelled(btn)) return;
      if (ctx.keys.activeId === meta.id) {
        ctx.keys.cancel();
        return;
      }
      startCapture();
    });
    clear.addEventListener("click", (e) => {
      e.stopPropagation();
      ctx.set(meta.path, "");
    });
    return {
      path: meta.path,
      row: r.row,
      sync: () => {
        render();
        r.syncState();
      },
      activate: startCapture,
      adjust: () => {
      }
    };
  }

  // src/ui/components/select.ts
  function createSelect(meta, options, ctx) {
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
      }
    };
  }

  // src/ui/components/slider.ts
  function snapToStep(value, spec) {
    const steps = Math.round((value - spec.min) / spec.step);
    const v = spec.min + steps * spec.step;
    const decimals = (String(spec.step).split(".")[1] || "").length;
    return Number(clamp(v, spec.min, spec.max).toFixed(decimals));
  }
  function createSlider(meta, spec, ctx) {
    const input = h("input", {
      type: "range",
      class: "th-range",
      min: spec.min,
      max: spec.max,
      step: spec.step,
      "aria-label": meta.label,
      tabindex: "-1"
    });
    const out = h("output", { class: "th-range-val" });
    const wrap = h("div", { class: "th-range-wrap" }, input, out);
    const r = createRow(meta, wrap, ctx);
    const paint = (v) => {
      const pct = (clamp(v, spec.min, spec.max) - spec.min) / (spec.max - spec.min || 1) * 100;
      input.style.setProperty("--fill", `${pct}%`);
      out.textContent = formatNumber(v, spec.step, spec.unit);
    };
    input.addEventListener("input", () => {
      const v = snapToStep(Number(input.value), spec);
      paint(v);
      ctx.set(meta.path, v, { transient: true });
    });
    input.addEventListener("change", () => ctx.set(meta.path, snapToStep(Number(input.value), spec)));
    const current = () => Number(ctx.get(meta.path));
    return {
      path: meta.path,
      row: r.row,
      sync: () => {
        const v = current();
        input.value = String(v);
        paint(v);
        r.syncState();
      },
      activate: () => input.focus(),
      adjust: (dir) => ctx.set(meta.path, snapToStep(current() + dir * spec.step, spec))
    };
  }

  // src/ui/components/text.ts
  function createText(meta, maxLength, ctx) {
    const input = h("input", { type: "text", class: "th-input", maxlength: maxLength, spellcheck: "false", "aria-label": meta.label, tabindex: "-1" });
    const r = createRow(meta, input, ctx);
    input.addEventListener("input", () => ctx.set(meta.path, input.value, { transient: true }));
    input.addEventListener("change", () => ctx.set(meta.path, input.value));
    return {
      path: meta.path,
      row: r.row,
      sync: () => {
        if (!isFocused(input)) input.value = String(ctx.get(meta.path) ?? "");
        r.syncState();
      },
      activate: () => input.focus(),
      adjust: () => {
      }
    };
  }
  function createTextList(meta, maxLength, ctx) {
    const list = () => Array.isArray(ctx.get(meta.path)) ? [...ctx.get(meta.path)] : [];
    const count = Math.max(1, list().length || 4);
    const inputs = Array.from(
      { length: count },
      (_, i) => h("input", { type: "text", class: "th-input", maxlength: maxLength, placeholder: `Message ${i + 1}`, spellcheck: "false", "aria-label": `${meta.label} ${i + 1}`, tabindex: "-1" })
    );
    const wrap = h("div", { class: "th-textlist" }, ...inputs);
    const r = createRow(meta, wrap, ctx);
    r.row.classList.add("th-row-tall");
    inputs.forEach((input, i) => {
      const commit = (transient) => {
        const next = list();
        while (next.length < count) next.push("");
        next[i] = input.value;
        ctx.set(meta.path, next, { transient });
      };
      input.addEventListener("input", () => commit(true));
      input.addEventListener("change", () => commit(false));
    });
    return {
      path: meta.path,
      row: r.row,
      sync: () => {
        const values = list();
        inputs.forEach((input, i) => {
          if (!isFocused(input)) input.value = values[i] ?? "";
        });
        r.syncState();
      },
      activate: () => inputs[0]?.focus(),
      adjust: () => {
      }
    };
  }

  // src/ui/components/toggle.ts
  function createToggle(meta, ctx) {
    const input = h("input", { type: "checkbox", role: "switch", "aria-label": meta.label, tabindex: "-1" });
    const sw = h("label", { class: "th-switch" }, input, h("span", { class: "th-switch-track" }, h("span", { class: "th-switch-thumb" })));
    const r = createRow(meta, sw, ctx);
    input.addEventListener("change", () => ctx.set(meta.path, input.checked));
    r.row.querySelector(".th-row-text")?.addEventListener("click", () => ctx.set(meta.path, !ctx.get(meta.path)));
    return {
      path: meta.path,
      row: r.row,
      sync: () => {
        input.checked = Boolean(ctx.get(meta.path));
        r.syncState();
      },
      activate: () => ctx.set(meta.path, !ctx.get(meta.path)),
      adjust: (dir) => ctx.set(meta.path, dir > 0)
    };
  }

  // src/ui/components/index.ts
  function createSettingControl(def, ctx) {
    const meta = { path: def.path, label: def.label, description: def.description, badge: def.badge, requires: def.requires };
    switch (def.kind) {
      case "toggle":
        return createToggle(meta, ctx);
      case "slider":
        return createSlider(meta, def, ctx);
      case "select":
        return createSelect(meta, def.options, ctx);
      case "color":
        return createColor(meta, ctx);
      case "text":
        return createText(meta, def.maxLength, ctx);
      case "textList":
        return createTextList(meta, def.maxLength, ctx);
    }
  }
  function createKeybindControl(def, ctx) {
    return createKeybind({ id: def.id, path: keybindPath(def.id), label: def.label, description: def.description }, ctx);
  }

  // src/ui/geometry.ts
  var MENU_MIN_W = 640;
  var MENU_MIN_H = 420;
  var MENU_DEFAULT_W = 980;
  var MENU_DEFAULT_H = 660;
  function clampToViewport(rect, vp, margin = 0) {
    const maxX = Math.max(margin, vp.w - rect.w - margin);
    const maxY = Math.max(margin, vp.h - rect.h - margin);
    return {
      ...rect,
      x: Math.round(Math.min(maxX, Math.max(margin, rect.x))),
      y: Math.round(Math.min(maxY, Math.max(margin, rect.y)))
    };
  }
  function resolveMenuRect(saved, vp, scale) {
    const maxW = Math.max(MENU_MIN_W, (vp.w - 16) / scale);
    const maxH = Math.max(MENU_MIN_H, (vp.h - 16) / scale);
    const w = Math.round(Math.min(maxW, Math.max(MENU_MIN_W, saved?.w ?? MENU_DEFAULT_W)));
    const h2 = Math.round(Math.min(maxH, Math.max(MENU_MIN_H, saved?.h ?? MENU_DEFAULT_H)));
    const x = saved ? saved.x : (vp.w - w * scale) / 2;
    const y = saved ? saved.y : (vp.h - h2 * scale) / 2;
    const clamped = clampToViewport({ x, y, w: w * scale, h: h2 * scale }, vp, 0);
    return { x: clamped.x, y: clamped.y, w, h: h2 };
  }
  function snapRect(rect, vp, others, threshold = 10, margin = 8, gap = 6) {
    const xs = [
      { value: margin, guide: margin },
      { value: vp.w - rect.w - margin, guide: vp.w - margin },
      { value: vp.w / 2 - rect.w / 2, guide: vp.w / 2 }
    ];
    const ys = [
      { value: margin, guide: margin },
      { value: vp.h - rect.h - margin, guide: vp.h - margin },
      { value: vp.h / 2 - rect.h / 2, guide: vp.h / 2 }
    ];
    for (const o of others) {
      xs.push(
        { value: o.x, guide: o.x },
        { value: o.x + o.w - rect.w, guide: o.x + o.w },
        { value: o.x + o.w + gap, guide: o.x + o.w + gap / 2 },
        { value: o.x - rect.w - gap, guide: o.x - gap / 2 }
      );
      ys.push(
        { value: o.y, guide: o.y },
        { value: o.y + o.h - rect.h, guide: o.y + o.h },
        { value: o.y + o.h + gap, guide: o.y + o.h + gap / 2 },
        { value: o.y - rect.h - gap, guide: o.y - gap / 2 }
      );
    }
    const pick = (current, list) => {
      let best = null;
      let bestDist = threshold + 1e-3;
      for (const c of list) {
        const d = Math.abs(c.value - current);
        if (d < bestDist) {
          best = c;
          bestDist = d;
        }
      }
      return best;
    };
    const inside = clampToViewport(rect, vp, 0);
    const sx = pick(inside.x, xs);
    const sy = pick(inside.y, ys);
    const snapped = clampToViewport({ ...rect, x: sx ? sx.value : inside.x, y: sy ? sy.value : inside.y }, vp, 0);
    return {
      x: snapped.x,
      y: snapped.y,
      guidesX: sx ? [Math.round(sx.guide)] : [],
      guidesY: sy ? [Math.round(sy.guide)] : []
    };
  }

  // src/ui/hud/modules.ts
  var MODULES = [
    ["Auto Heal", (s) => s.combat.autoHeal],
    ["Anti-Sync", (s) => s.combat.antiSync],
    ["Auto Break Trap", (s) => s.combat.autoBreakTrap],
    ["Auto Placer", (s) => s.combat.autoPlacer],
    ["Auto Replacer", (s) => s.combat.autoReplacer],
    ["Auto Turret", (s) => s.combat.autoTurret],
    ["Anti-Boost", (s) => s.combat.antiBoost],
    ["Musket Sync", (s) => s.combat.musketSync],
    ["Naginata Sync", (s) => s.combat.naginataSync],
    ["Auto Jungle", (s) => s.combat.autoJungle],
    ["Auto Boost", (s) => s.combat.autoBoostChase],
    ["Auto Scuba", (s) => s.combat.autoScuba],
    ["Auto Immunity", (s) => s.combat.autoImmunity],
    ["Bullspam", (s) => s.combat.bullspam],
    ["Aimbot", (s) => s.combat.aimbot],
    ["Multibox", (s) => s.multibox.enabled],
    ["Night Mode", (s) => s.visuals.nightMode]
  ];
  function getActiveModules(settings) {
    return MODULES.filter(([, on]) => on(settings)).map(([label]) => label).sort((a, b) => b.length - a.length || a.localeCompare(b));
  }
  function hpColor(hp) {
    const t = Math.max(0, Math.min(100, hp)) / 100;
    return `hsl(${Math.round(t * 125)}, 78%, 52%)`;
  }
  function fightStatus(myHp, enemyHp, enemyTrapped) {
    if (enemyTrapped) return "Trapped";
    if (myHp === enemyHp) return "Tie";
    return myHp > enemyHp ? "Winning" : "Losing";
  }

  // src/ui/hud/hud.ts
  var MARGIN = 14;
  var HudManager2 = class {
    constructor(root, deps) {
      this.deps = deps;
      this.layer = h("div", { class: "th-hud-layer" });
      this.guideX = h("div", { class: "th-guide th-guide-x" });
      this.guideY = h("div", { class: "th-guide th-guide-y" });
      this.layer.append(this.guideX, this.guideY);
      root.appendChild(this.layer);
      this.build();
      window.addEventListener("resize", () => this.layout());
    }
    deps;
    layer;
    guideX;
    guideY;
    items = [];
    editing = false;
    lastArrayKey = "";
    refs = {};
    ref(id) {
      return this.refs[id];
    }
    build() {
      const metric = (key2, label) => {
        const v = h("span", { class: "th-metric-v", text: "\u2013" });
        this.refs[key2] = v;
        return h("div", { class: "th-metric" }, h("span", { class: "th-metric-k", text: label }), v);
      };
      const keep = (key2, el) => {
        this.refs[key2] = el;
        return el;
      };
      const status = h(
        "div",
        { class: "th-hud th-hud-status", "data-hud": "status" },
        h("div", { class: "th-hud-head" }, h("span", { class: "th-hud-brand" }, h("i", { class: "th-hud-dot" }), "THALOR"), keep("mode", h("span", { class: "th-hud-pill", text: "RAGE" }))),
        h("div", { class: "th-metrics" }, metric("fps", "FPS"), metric("ping", "PING"), metric("cps", "CPS"), metric("pps", "PPS"), metric("kills", "KILLS"), metric("hat", "HAT")),
        keep("coords", h("div", { class: "th-hud-coords", text: "spawn to track coords" })),
        h(
          "div",
          { class: "th-cd" },
          h("div", { class: "th-cd-lbl" }, h("span", { text: "Hat cooldown" }), keep("cdTxt", h("span", { text: "READY" }))),
          h("div", { class: "th-cd-bg" }, keep("cdBar", h("div", { class: "th-cd-fill" })))
        )
      );
      const arrayList = h("div", { class: "th-hud th-hud-arraylist", "data-hud": "arrayList" }, keep("arr", h("div", { class: "th-al" })));
      const target = h(
        "div",
        { class: "th-hud th-hud-target", "data-hud": "target" },
        h("div", { class: "th-target-head" }, keep("tName", h("span", { class: "th-target-name", text: "Target" })), keep("tStatus", h("span", { class: "th-hud-pill", text: "\u2014" }))),
        h("div", { class: "th-target-bar" }, keep("tHp", h("div", { class: "th-target-fill" })), keep("tHpVal", h("span", { class: "th-target-hp", text: "100" }))),
        h("div", { class: "th-target-meta" }, keep("tSid", h("span", { class: "th-chip" })), keep("tDist", h("span", { class: "th-chip" })), keep("tWep", h("span", { class: "th-chip" })), keep("tHat", h("span", { class: "th-chip" })))
      );
      const key = (id, label, wide = false) => keep(id, h("div", { class: `th-ks-key${wide ? " wide" : ""}`, text: label }));
      const keystrokes = h(
        "div",
        { class: "th-hud th-hud-keys", "data-hud": "keystrokes" },
        h("div", { class: "th-ks-row" }, key("ksW", "W")),
        h("div", { class: "th-ks-row" }, key("ksA", "A"), key("ksS", "S"), key("ksD", "D")),
        h("div", { class: "th-ks-row" }, key("ksLmb", "LMB", true), key("ksRmb", "RMB", true))
      );
      const add = (item) => {
        this.items.push(item);
        item.el.dataset.label = item.label;
        this.layer.append(item.el);
        this.makeDraggable(item);
      };
      add({ id: "status", label: "Status HUD", el: status, visible: (s) => s.visuals.statusHud, defaultPos: () => ({ x: MARGIN, y: MARGIN }) });
      add({
        id: "arrayList",
        label: "ArrayList",
        el: arrayList,
        visible: (s) => s.visuals.arrayList && !s.combat.legitMode,
        defaultPos: () => {
          const s = this.deps.getSettings();
          const st = this.get("status");
          if (s.visuals.statusHud && st && st.el.offsetHeight > 0) {
            const r = st.el.getBoundingClientRect();
            return { x: Math.round(r.left), y: Math.round(r.bottom + 8) };
          }
          return { x: MARGIN, y: MARGIN };
        }
      });
      add({
        id: "target",
        label: "Target HUD",
        el: target,
        visible: (s) => s.visuals.targetHud,
        defaultPos: (vp, size) => ({ x: Math.round(vp.w / 2 - size.w / 2), y: MARGIN })
      });
      add({
        id: "keystrokes",
        label: "Keystrokes",
        el: keystrokes,
        visible: (s) => s.visuals.keystrokesHud,
        defaultPos: (vp, size) => ({ x: 210, y: Math.round(vp.h - size.h - 18) })
      });
    }
    get(id) {
      return this.items.find((i) => i.id === id);
    }
    viewport() {
      return { w: window.innerWidth, h: window.innerHeight };
    }
    scaledSize(item) {
      const scale = this.deps.getSettings().hud[item.id].scale;
      return { w: item.el.offsetWidth * scale, h: item.el.offsetHeight * scale };
    }
    /** Applies visibility, scale and position for every element. */
    layout() {
      const s = this.deps.getSettings();
      const vp = this.viewport();
      this.layer.classList.toggle("editing", this.editing);
      for (const item of this.items) {
        const prefs = s.hud[item.id];
        const show = item.visible(s);
        item.el.classList.toggle("hidden", !show);
        item.el.style.transform = `scale(${prefs.scale})`;
        const size = this.scaledSize(item);
        const pos = prefs.pos ?? item.defaultPos(vp, size);
        const c = clampToViewport({ x: pos.x, y: pos.y, w: size.w, h: size.h }, vp, 0);
        item.el.style.left = `${c.x}px`;
        item.el.style.top = `${c.y}px`;
        item.el.classList.toggle("align-right", c.x + size.w / 2 > vp.w / 2 && item.id === "arrayList");
      }
      this.ref("coords").style.display = s.visuals.coordsHud ? "" : "none";
    }
    setEditing(on) {
      this.editing = on;
      this.layout();
    }
    resetPositions() {
      const s = this.deps.getSettings();
      for (const item of this.items) s.hud[item.id].pos = null;
      this.deps.persist();
      this.layout();
    }
    makeDraggable(item) {
      let drag = null;
      item.el.addEventListener("pointerdown", (e) => {
        if (!this.editing || e.button !== 0) return;
        const r = item.el.getBoundingClientRect();
        drag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
        item.el.setPointerCapture?.(e.pointerId);
        item.el.classList.add("dragging");
        e.preventDefault();
        e.stopPropagation();
      });
      item.el.addEventListener("pointermove", (e) => {
        if (!drag) return;
        const s = this.deps.getSettings();
        const vp = this.viewport();
        const size = this.scaledSize(item);
        const raw = { x: e.clientX - drag.dx, y: e.clientY - drag.dy, w: size.w, h: size.h };
        let x = raw.x;
        let y = raw.y;
        let gx = [];
        let gy = [];
        if (s.hud.snapToEdges && !e.altKey) {
          const others = this.items.filter((o) => o !== item && !o.el.classList.contains("hidden") && o.el.offsetWidth > 0).map((o) => {
            const r = o.el.getBoundingClientRect();
            return { x: r.left, y: r.top, w: r.width, h: r.height };
          });
          const snapped = snapRect(raw, vp, others);
          x = snapped.x;
          y = snapped.y;
          gx = snapped.guidesX;
          gy = snapped.guidesY;
        } else {
          const c = clampToViewport(raw, vp, 0);
          x = c.x;
          y = c.y;
        }
        item.el.style.left = `${x}px`;
        item.el.style.top = `${y}px`;
        this.showGuides(gx, gy);
      });
      const end = () => {
        if (!drag) return;
        drag = null;
        item.el.classList.remove("dragging");
        this.showGuides([], []);
        const r = item.el.getBoundingClientRect();
        this.deps.getSettings().hud[item.id].pos = { x: Math.round(r.left), y: Math.round(r.top) };
        this.deps.persist();
        this.layout();
      };
      item.el.addEventListener("pointerup", end);
      item.el.addEventListener("pointercancel", end);
      item.el.addEventListener("dblclick", () => {
        if (!this.editing) return;
        this.deps.getSettings().hud[item.id].pos = null;
        this.deps.persist();
        this.layout();
      });
    }
    showGuides(xs, ys) {
      this.guideX.style.display = xs.length ? "block" : "none";
      this.guideY.style.display = ys.length ? "block" : "none";
      if (xs.length) this.guideX.style.left = `${xs[0]}px`;
      if (ys.length) this.guideY.style.top = `${ys[0]}px`;
    }
    /** Live values (called ~7 Hz). */
    update() {
      const { state, protocol } = this.deps;
      const s = this.deps.getSettings();
      const r = (k) => this.ref(k);
      if (s.visuals.statusHud) {
        const fps = state.stats.fps;
        const ping = state.stats.ping;
        r("fps").textContent = String(fps);
        r("fps").dataset.tone = fps >= 50 ? "good" : fps >= 30 ? "warn" : "bad";
        r("ping").textContent = `${ping}ms`;
        r("ping").dataset.tone = ping < 60 ? "good" : ping < 130 ? "warn" : "bad";
        state.stats.cps = pruneTimestamps(state.stats.cpsTimestamps);
        state.stats.pps = pruneTimestamps(state.stats.ppsTimestamps);
        r("cps").textContent = String(state.stats.cps);
        r("pps").textContent = String(state.stats.pps);
        r("kills").textContent = String(state.player.kills);
        r("hat").textContent = HAT_NAMES[state.player.currentHat] || "None";
        const mode = r("mode");
        if (s.multibox.enabled) {
          mode.textContent = s.multibox.role === "master" ? "MB \xB7 MASTER" : "MB \xB7 FOLLOW";
          mode.dataset.tone = "warn";
        } else {
          mode.textContent = s.combat.legitMode ? "LEGIT" : "RAGE";
          mode.dataset.tone = s.combat.legitMode ? "good" : "accent";
        }
        if (s.visuals.coordsHud) {
          if (!state.player.alive) r("coords").textContent = "spawn to track coords";
          else {
            const biome = getBiomeAt(state.player.y);
            const sid = state.player.sid > 0 ? ` \xB7 SID ${state.player.sid}` : "";
            const zoom = s.visuals.smoothZoom ? ` \xB7 ${Math.round(state.zoom.current * 100)}%` : "";
            r("coords").textContent = s.misc.streamerMode ? `${biome}${sid}${zoom}` : `${Math.round(state.player.x)}, ${Math.round(state.player.y)} \xB7 ${biome}${sid}${zoom}`;
          }
        }
        const prog = protocol.hatCooldownProgress();
        r("cdBar").style.width = `${Math.round(prog * 100)}%`;
        r("cdBar").dataset.ready = String(prog >= 1);
        r("cdTxt").textContent = prog >= 1 ? "READY" : `${((1 - prog) * (HAT_COOLDOWN_MS / 1e3)).toFixed(1)}s`;
      }
      if (s.visuals.keystrokesHud) {
        r("ksW").classList.toggle("active", state.keysDown.w);
        r("ksA").classList.toggle("active", state.keysDown.a);
        r("ksS").classList.toggle("active", state.keysDown.s);
        r("ksD").classList.toggle("active", state.keysDown.d);
        r("ksLmb").classList.toggle("active", state.keysDown.lmb);
        r("ksRmb").classList.toggle("active", state.keysDown.rmb);
      }
      if (s.visuals.arrayList && !s.combat.legitMode) {
        const active = getActiveModules(s);
        const key = active.join("|");
        if (key !== this.lastArrayKey) {
          const prev = new Set(this.lastArrayKey.split("|"));
          this.lastArrayKey = key;
          const list = r("arr");
          list.textContent = "";
          if (active.length === 0) list.append(h("div", { class: "th-al-empty", text: "No active modules" }));
          for (const name of active) list.append(h("div", { class: `th-al-item${prev.has(name) ? "" : " enter"}`, text: name }));
        }
      }
      const target = this.get("target").el;
      const enemy = state.nearestEnemy;
      const dist = enemy ? Math.hypot(enemy.x - state.player.x, enemy.y - state.player.y) : Infinity;
      if (s.visuals.targetHud && state.player.alive && enemy && dist <= 420) {
        target.classList.add("visible");
        const hp = Math.max(0, Math.min(100, Math.round(enemy.health || 0)));
        const st = fightStatus(Math.round(state.player.health || 0), hp, isEnemyInAllyTrap(state, enemy));
        r("tName").textContent = s.misc.streamerMode ? "Enemy" : enemy.name || `Enemy #${enemy.id}`;
        r("tStatus").textContent = st.toUpperCase();
        r("tStatus").dataset.tone = st === "Winning" ? "good" : st === "Losing" ? "bad" : "warn";
        r("tHp").style.width = `${hp}%`;
        r("tHp").style.background = hpColor(hp);
        r("tHpVal").textContent = `${hp} HP`;
        r("tSid").textContent = `SID ${enemy.sid}`;
        r("tDist").textContent = `${Math.round(dist)} px`;
        r("tWep").textContent = WEAPON_NAMES[enemy.weapon] || "Unknown";
        r("tHat").textContent = HAT_NAMES[enemy.hat] || "No hat";
      } else {
        target.classList.remove("visible");
        if (this.editing) {
          r("tName").textContent = "Target preview";
          r("tStatus").textContent = "DRAG ME";
          r("tStatus").dataset.tone = "accent";
          r("tHp").style.width = "72%";
          r("tHp").style.background = hpColor(72);
          r("tHpVal").textContent = "72 HP";
          r("tSid").textContent = "SID 12";
          r("tDist").textContent = "180 px";
          r("tWep").textContent = "Katana";
          r("tHat").textContent = "Berserker";
        }
      }
    }
  };

  // src/ui/panels/card.ts
  function card(title, ...body) {
    const head = h("div", { class: "th-card-head" }, h("span", { class: "th-card-title", text: title }));
    const bodyEl = h("div", { class: "th-card-body" }, ...body);
    const el = h("section", { class: "th-card" }, head, bodyEl);
    return { el, head, body: bodyEl };
  }
  function button(label, variant = "primary", extra = {}) {
    return h("button", { class: `th-btn th-btn-${variant}`, type: "button", text: label, ...extra });
  }
  function stat(label) {
    const value = h("div", { class: "th-stat-v", text: "\u2013" });
    return { el: h("div", { class: "th-stat" }, h("div", { class: "th-stat-k", text: label }), value), value };
  }
  function confirmButton(label, confirmLabel, onConfirm, variant = "danger") {
    const btn = button(label, variant);
    let armedTimer = null;
    btn.addEventListener("click", () => {
      if (armedTimer) {
        clearTimeout(armedTimer);
        armedTimer = null;
        btn.textContent = label;
        btn.classList.remove("armed");
        onConfirm();
        return;
      }
      btn.textContent = confirmLabel;
      btn.classList.add("armed");
      armedTimer = setTimeout(() => {
        armedTimer = null;
        btn.textContent = label;
        btn.classList.remove("armed");
      }, 3e3);
    });
    return btn;
  }

  // src/ui/panels/about.ts
  var changelogPanel = () => {
    const wrap = h("div", { class: "th-changelog" });
    CHANGELOG.forEach((entry, i) => {
      const details = h(
        "details",
        { class: "th-release", open: i < 2 },
        h("summary", {}, h("span", { class: "th-release-v", text: `v${entry.version}` }), h("span", { class: "th-release-d", text: entry.date })),
        h("ul", {}, ...entry.changes.map((c2) => h("li", { text: c2 })))
      );
      wrap.append(details);
    });
    const c = card("Releases", wrap);
    c.el.classList.add("th-card-wide");
    return { el: c.el };
  };
  var creditsPanel = () => {
    const link = (href, text2) => h("a", { href, target: "_blank", rel: "noopener", class: "th-link", text: text2 });
    const kv = (k, v) => h("div", { class: "th-kv" }, h("span", { text: k }), typeof v === "string" ? h("span", { text: v }) : v);
    const project = card(
      "Project",
      kv("Mod", "Thalor [Sploop.io]"),
      kv("Version", `v${VERSION}`),
      kv("SDK", link("https://github.com/watispro1/sploop.io-api", "watispro1/sploop.io-api")),
      kv("GitHub", link("https://github.com/watispro1/Thalor-for-sploop.io", "watispro1/Thalor-for-sploop.io"))
    );
    const attribution = card("Inspirations & Attribution", kv("Dsync Client", "Murka007 (MIT)"), kv("Lovey Mod", "Ilyax, Bianos, Emre (MIT)"));
    const wrap = h("div", { class: "th-card-pair" }, project.el, attribution.el);
    return { el: wrap };
  };

  // src/ui/panels/bugReport.ts
  function buildBugReportMarkdown(input) {
    const lines = [
      `### Category`,
      input.category || "Other",
      "",
      `### Description`,
      input.description.trim() || "_No description provided._"
    ];
    if (input.includeDiagnostics) {
      const s = input.settings.combat;
      const enabledCombat = Object.entries(s).filter(([, v]) => v === true).map(([k]) => k).join(", ");
      const recentPackets = input.state.packetLog.slice(-15).map((p) => `${p.direction.toUpperCase()} op=${p.opcode} (${p.name}) len=${p.size}`).join("\n");
      lines.push(
        "",
        `### Diagnostics`,
        `- **Version:** Thalor v${VERSION}`,
        `- **Alive / HP:** ${input.state.player.alive} / ${Math.round(input.state.player.health)}`,
        `- **Weapons:** primary=${input.state.itemBar.primary}, secondary=${input.state.itemBar.secondary}, mainSlot=${input.state.mainWeapon}, hat=${input.state.player.hat}`,
        `- **Stats:** FPS=${input.state.stats.fps}, Ping=${input.state.stats.ping}ms, CPS=${input.state.stats.cps}, PPS=${input.state.stats.pps}`,
        `- **Trapped:** ${input.state.flags.breakingTrap} (trapId=${input.state.flags.trapId ?? "none"})`,
        `- **Enabled Combat Flags:** ${enabledCombat || "none"}`,
        `- **Browser:** ${typeof navigator !== "undefined" ? navigator.userAgent : "unknown"}`
      );
      if (recentPackets) {
        lines.push("", "```text", recentPackets, "```");
      }
    }
    return lines.join("\n");
  }
  function buildGitHubIssueUrl(input) {
    const cleanTitle = `[${input.category}] ${input.title.trim() || "Bug report"}`.slice(0, 120);
    const rawBody = buildBugReportMarkdown(input);
    const body = rawBody.length > 3500 ? `${rawBody.slice(0, 3500)}

_(truncated)_` : rawBody;
    return `https://github.com/watispro1/Thalor-for-sploop.io/issues/new?title=${encodeURIComponent(cleanTitle)}&body=${encodeURIComponent(body)}`;
  }
  var CATEGORIES = ["Combat / Trap", "AutoHeal / Shame", "Weapons / Keybinds", "Visuals / UI", "Menu / Settings", "Performance", "Other"];
  var bugReportPanel = (ctx) => {
    const title = h("input", { type: "text", class: "th-input th-input-wide", maxlength: "100", placeholder: "e.g. AutoBreak shot an arrow in trap", "aria-label": "Short title" });
    const category = h("select", { class: "th-select", "aria-label": "Category" });
    for (const c2 of CATEGORIES) category.append(h("option", { value: c2, text: c2 }));
    const desc = h("textarea", { class: "th-textarea", rows: "6", placeholder: "What happened, what you were holding, what you expected\u2026", "aria-label": "Description" });
    const diag = h("input", { type: "checkbox", checked: true, "aria-label": "Attach diagnostics" });
    const gh = button("Open GitHub issue", "primary");
    const copy = button("Copy Markdown", "secondary");
    const field = (label, el) => h("label", { class: "th-field" }, h("span", { class: "th-field-label", text: label }), el);
    const c = card(
      "Report Details",
      h(
        "div",
        { class: "th-form" },
        field("Short title", title),
        field("Category", h("div", { class: "th-select-wrap th-select-inline" }, category)),
        field("What happened & steps to reproduce", desc),
        h("label", { class: "th-check" }, diag, h("span", { text: "Attach diagnostics (version, enabled flags, weapons, last 15 packet headers)" }))
      ),
      h("div", { class: "th-actions" }, gh, copy)
    );
    c.el.classList.add("th-card-wide");
    for (const el of [title, desc]) el.addEventListener("keydown", (e) => e.stopPropagation());
    const read = () => ({
      title: title.value,
      category: category.value,
      description: desc.value,
      includeDiagnostics: diag.checked,
      state: ctx.state,
      settings: ctx.getSettings()
    });
    gh.addEventListener("click", () => {
      window.open(buildGitHubIssueUrl(read()), "_blank", "noopener,noreferrer");
      ctx.notify("info", "Bug Report", "Opened a pre-filled GitHub issue in a new tab.", 2500);
    });
    copy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(buildBugReportMarkdown(read()));
        ctx.notify("success", "Copied", "Bug report Markdown copied to clipboard.", 2200);
      } catch {
        ctx.notify("warning", "Clipboard Blocked", "Copy failed \u2014 use Open GitHub issue instead.", 2600);
      }
    });
    return { el: c.el };
  };

  // src/ui/panels/combat.ts
  var statsPanel = (ctx) => {
    const kd = stat("Kills / Deaths");
    const ratio = stat("K/D Ratio");
    const streak = stat("Streak / Best");
    const allTime = stat("All-Time Kills");
    const reset = button("Reset session", "ghost");
    const c = card("Session Stats", h("div", { class: "th-stats th-stats-4" }, kd.el, ratio.el, streak.el, allTime.el));
    c.head.append(reset);
    c.el.classList.add("th-card-wide");
    reset.addEventListener("click", () => {
      ctx.api.stats.resetSession();
      ctx.notify("info", "Session Stats", "Reset session kills, deaths and streaks.", 2e3);
    });
    return {
      el: c.el,
      update: () => {
        const s = ctx.api.stats.getSnapshot();
        kd.value.textContent = `${s.kills} / ${s.deaths}`;
        ratio.value.textContent = s.kdRatio.toFixed(2);
        streak.value.textContent = `${s.currentStreak} / ${s.bestStreak}`;
        allTime.value.textContent = String(s.allTimeKills);
      }
    };
  };
  var PRESETS = [
    { id: "balanced", label: "Balanced", desc: "Sensible defaults for everyday play.", variant: "primary" },
    { id: "rage", label: "Full Rage PvP", desc: "Enables most combat modules.", variant: "danger" },
    { id: "legit", label: "Legit", desc: "Humanized assists only.", variant: "secondary" }
  ];
  var presetsPanel = (ctx) => {
    const grid = h("div", { class: "th-presets" });
    for (const p of PRESETS) {
      const b = h("button", { class: `th-preset th-preset-${p.variant}`, type: "button" }, h("strong", { text: p.label }), h("span", { text: p.desc }));
      b.addEventListener("click", () => {
        applyPreset(ctx.getSettings(), p.id);
        ctx.commit();
        ctx.notify("success", "Preset Applied", `Switched to the ${p.label} preset.`, 2200);
      });
      grid.append(b);
    }
    const c = card("Quick Presets", grid);
    c.el.classList.add("th-card-wide");
    return { el: c.el };
  };

  // src/ui/panels/debug.ts
  var inspectorPanel = (ctx) => {
    const pos = stat("Player ID / Pos");
    const wep = stat("Active Weapon");
    const bar = stat("ItemBar (Pri / Sec)");
    const ents = stat("Entities / Enemies");
    const vel = stat("Nearest Enemy Vel");
    const pkts = stat("PacketDebugger I/O");
    const c = card("Live State Inspector", h("div", { class: "th-stats th-stats-3 th-mono" }, pos.el, wep.el, bar.el, ents.el, vel.el, pkts.el));
    c.el.classList.add("th-card-wide");
    return {
      el: c.el,
      update: () => {
        const st = ctx.state;
        pos.value.textContent = `#${st.player.id} sid=${st.player.sid} (${Math.round(st.player.x)}, ${Math.round(st.player.y)})`;
        wep.value.textContent = `${WEAPON_NAMES[st.player.weapon] || st.player.weapon} (id=${st.player.weapon})`;
        const pName = WEAPON_NAMES[st.itemBar.primary] || String(st.itemBar.primary);
        const sName = st.itemBar.secondary === -1 ? "None" : WEAPON_NAMES[st.itemBar.secondary] || String(st.itemBar.secondary);
        bar.value.textContent = `${pName} / ${sName}`;
        ents.value.textContent = `${st.entities.size} / ${st.enemiesList.length}`;
        const ne = st.nearestEnemy;
        vel.value.textContent = ne ? `(${ne.vx.toFixed(1)}, ${ne.vy.toFixed(1)})` : "None";
        const d = ctx.api.debugger.getStats();
        pkts.value.textContent = `${d.totalIn} in / ${d.totalOut} out`;
      }
    };
  };
  var packetLogPanel = (ctx) => {
    let filter = "all";
    let lastKey = "";
    const log = h("div", { class: "th-log th-log-tall", text: "Waiting for WebSocket traffic\u2026" });
    const filterBtn = button("Filter: ALL", "ghost");
    const pause = button("Pause", "ghost");
    const clear = button("Clear", "ghost");
    const exp = button("Export", "ghost");
    const self = button("Self-test", "secondary");
    const c = card("WebSocket Packet Logger", log);
    c.head.append(h("div", { class: "th-actions" }, filterBtn, pause, clear, exp, self));
    c.el.classList.add("th-card-wide");
    filterBtn.addEventListener("click", () => {
      const order = ["all", "in", "out"];
      filter = order[(order.indexOf(filter) + 1) % order.length];
      filterBtn.textContent = `Filter: ${filter.toUpperCase()}`;
      lastKey = "";
    });
    pause.addEventListener("click", () => {
      ctx.state.packetLogPaused = !ctx.state.packetLogPaused;
      pause.textContent = ctx.state.packetLogPaused ? "Resume" : "Pause";
    });
    clear.addEventListener("click", () => {
      ctx.state.packetLog = [];
      ctx.api.debugger.clear();
      lastKey = "";
      log.textContent = "Log cleared.";
    });
    exp.addEventListener("click", () => {
      const blob = new Blob([ctx.api.debugger.exportJSON()], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "thalor-packet-dump.json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1e3);
      ctx.notify("success", "Packet Dump", "Exported thalor-packet-dump.json", 2200);
    });
    self.addEventListener("click", () => {
      const [lo, hi] = encodeAngle16(Math.PI / 2);
      const decoded = (hi << 8 | lo) / 65535 * Math.PI * 2 - Math.PI;
      const angleOk = Math.abs(decoded - Math.PI / 2) < 0.01;
      const report = ctx.api.selfTest();
      const apiOk = Boolean(report && ctx.api.stats && ctx.api.debugger && ctx.api.theme);
      const results = [
        `Angle16: ${angleOk ? "PASS" : "FAIL"}`,
        `API v${report.version}: ${apiOk ? "PASS" : "FAIL"}`,
        `WS: ${ctx.protocol.isConnected() ? "CONNECTED" : "WAITING"}`,
        `ItemBar: ${ctx.state.itemBar.primary}/${ctx.state.itemBar.secondary}`
      ];
      ctx.notify(angleOk && apiOk ? "success" : "error", "Self-Test Complete", results.join(" | "), 4500);
    });
    return {
      el: c.el,
      update: () => {
        const all = ctx.state.packetLog;
        const filtered = filter === "all" ? all : all.filter((p) => p.direction === filter);
        const last = filtered[filtered.length - 1];
        const key = `${filter}:${filtered.length}:${last?.time ?? 0}`;
        if (filtered.length === 0 || key === lastKey) return;
        lastKey = key;
        log.innerHTML = filtered.slice(-30).reverse().map(
          (p) => `<div class="th-log-line"><span class="th-pkt-${p.direction}">${p.direction.toUpperCase()}</span> op=${p.opcode} <b>${escapeHtml(p.name)}</b> (${p.size}B) <span class="th-log-time">${escapeHtml(formatHexPreview(p.raw))}</span></div>`
        ).join("");
      }
    };
  };

  // src/ui/panels/misc.ts
  function describeUpdate(res) {
    if (!res) return { text: `Current: v${VERSION}`, tone: "muted" };
    if (res.updateAvailable && res.remoteVersion) return { text: `v${res.remoteVersion} available (you have v${res.currentVersion})`, tone: "new" };
    if (res.error) return { text: `Check failed (${res.error})`, tone: "warn" };
    return { text: `Up to date (v${res.currentVersion})`, tone: "ok" };
  }
  var updaterPanel = (ctx) => {
    const status = h("span", { class: "th-update-status" });
    const check = button("Check now", "secondary");
    const install = h("a", { class: "th-btn th-btn-success", target: "_blank", rel: "noopener", text: "Install update", href: "#" });
    const c = card("Version", h("div", { class: "th-update-row" }, status, h("div", { class: "th-actions" }, check, install)));
    c.el.classList.add("th-card-wide");
    const render = () => {
      const d = describeUpdate(ctx.state.updateStatus);
      status.textContent = d.text;
      status.dataset.tone = d.tone;
      const res = ctx.state.updateStatus;
      install.hidden = !(res?.updateAvailable && res.downloadUrl);
      if (res?.downloadUrl) install.href = res.downloadUrl;
    };
    check.addEventListener("click", async () => {
      status.textContent = "Checking GitHub\u2026";
      check.disabled = true;
      try {
        await ctx.checkForUpdate();
      } finally {
        check.disabled = false;
        render();
      }
    });
    render();
    return { el: c.el, update: render };
  };
  var chatLogPanel = (ctx) => {
    const log = h("div", { class: "th-log", text: "No chat messages yet\u2026" });
    const copy = button("Copy", "ghost");
    const clear = button("Clear", "ghost");
    const c = card("Live Chat Log", log);
    c.head.append(h("div", { class: "th-actions" }, copy, clear));
    c.el.classList.add("th-card-wide");
    let lastKey = "";
    clear.addEventListener("click", () => {
      ctx.state.chatLog = [];
      lastKey = "";
      log.textContent = "Chat log cleared.";
    });
    copy.addEventListener("click", async () => {
      if (ctx.state.chatLog.length === 0) {
        ctx.notify("warning", "Chat Log", "No messages to copy yet.", 1800);
        return;
      }
      const lines = ctx.state.chatLog.map((m) => `[${new Date(m.time).toLocaleTimeString()}] ${m.senderName}: ${m.text}`).join("\n");
      try {
        await navigator.clipboard.writeText(lines);
        ctx.notify("success", "Chat Log", `Copied ${ctx.state.chatLog.length} messages.`, 2e3);
      } catch {
        ctx.notify("warning", "Clipboard Blocked", "Could not copy the chat log.", 2200);
      }
    });
    return {
      el: c.el,
      update: () => {
        const chat = ctx.state.chatLog;
        if (chat.length === 0) return;
        const last = chat[chat.length - 1];
        const key = `${chat.length}:${last.time}`;
        if (key === lastKey) return;
        lastKey = key;
        log.innerHTML = chat.slice(-50).reverse().map((m) => {
          const t = new Date(m.time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
          return `<div class="th-log-line"><span class="th-log-time">${escapeHtml(t)}</span> <b class="${m.isSelf ? "th-log-self" : "th-log-name"}">${escapeHtml(m.senderName)}</b> ${escapeHtml(m.text)}</div>`;
        }).join("");
      }
    };
  };
  var hudLayoutPanel = (ctx) => {
    const reset = button("Reset all positions", "secondary");
    reset.addEventListener("click", () => {
      ctx.resetHudPositions();
      ctx.notify("info", "HUD Reset", "Restored default HUD positions.", 2e3);
    });
    const c = card(
      "Layout Editor",
      h(
        "ul",
        { class: "th-tips" },
        h("li", { text: "While this menu is open, every visible HUD panel can be dragged." }),
        h("li", { text: "Panels snap to screen edges, the centre lines and each other (toggle below)." }),
        h("li", { text: "Double-click a panel to put it back in its default spot." }),
        h("li", { text: "The ArrayList right-aligns itself when placed on the right half of the screen." })
      ),
      h("div", { class: "th-actions" }, reset)
    );
    c.el.classList.add("th-card-wide");
    return { el: c.el };
  };
  var SHORTCUTS = [
    ["Esc (Toggle Menu bind)", "Open / close the menu (clears the search first)"],
    ["/  or  Ctrl + F", "Search every setting and keybind"],
    ["\u2191 \u2193", "Move between settings (or tabs when the sidebar is focused)"],
    ["\u2190 \u2192", "Adjust the focused setting (slider step, next option, on/off)"],
    ["Enter / Space", "Toggle or edit the focused setting"],
    ["P", "Pin / unpin the focused setting to Favorites"],
    ["PgUp / PgDn", "Previous / next tab"],
    ["Alt + 1\u20269", "Jump to tab"]
  ];
  var shortcutsPanel = () => {
    const list = h("div", { class: "th-shortcuts" });
    for (const [k, d] of SHORTCUTS) list.append(h("kbd", { text: k }), h("span", { text: d }));
    const c = card("Keyboard Shortcuts", list);
    c.el.classList.add("th-card-wide");
    return { el: c.el };
  };

  // src/ui/panels/multibox.ts
  function describeMultiboxStatus(input) {
    const channel = input.channel.trim() || "default";
    const botCount = input.bots?.length ?? 0;
    if (botCount > 0) {
      const alive = input.bots.filter((b) => b.status === "alive").length;
      return {
        level: "linked",
        title: `In-Tab Bots \xB7 ${alive}/${botCount} active`,
        detail: `Running ${botCount} windowless bot${botCount === 1 ? "" : "s"} directly inside this tab.`
      };
    }
    if (!input.enabled && input.lastBotNotice) {
      return { level: "waiting", title: "Bot closed by server", detail: input.lastBotNotice };
    }
    if (!input.enabled) return { level: "off", title: "Off", detail: "Spawn an in-tab bot or enable Multibox below to link tabs." };
    if (!input.supported) return { level: "unsupported", title: "Unavailable", detail: "This browser has no BroadcastChannel support." };
    const n = input.peers.length;
    if (n === 0) return { level: "waiting", title: "Waiting for tabs", detail: `Listening on \u201C${channel}\u201D. Spawn an in-tab bot or open another tab.` };
    const masters = input.peers.filter((p) => p.role === "master").length;
    if (input.role === "slave" && masters === 0) {
      return { level: "no-master", title: "No master", detail: `${n} tab${n === 1 ? "" : "s"} on \u201C${channel}\u201D, but none is set to Master.` };
    }
    return { level: "linked", title: `Linked \xB7 ${n} tab${n === 1 ? "" : "s"}`, detail: `Connected on \u201C${channel}\u201D as ${input.role === "master" ? "Master" : "Follower"}.` };
  }
  var multiboxStatusPanel = (ctx) => {
    const dot = h("span", { class: "th-mb-dot" });
    const title = h("div", { class: "th-mb-title" });
    const detail = h("div", { class: "th-mb-detail" });
    const head = h("div", { class: "th-mb-status" }, dot, h("div", {}, title, detail));
    const tab = stat("This tab");
    tab.value.textContent = ctx.multibox.tabId;
    const role = stat("In-tab bots");
    const peers = stat("Linked tabs");
    const peerList = h("div", { class: "th-mb-peers" });
    const spawnBtn = button("Spawn Bot (No Window)", "primary");
    spawnBtn.addEventListener("click", () => ctx.multibox.spawnBot());
    const despawnBtn = button("Despawn Bots", "danger");
    despawnBtn.addEventListener("click", () => ctx.multibox.despawnAllBots());
    const ping = button("Send test ping", "secondary");
    ping.addEventListener("click", () => ctx.multibox.sendTestPing());
    const steps = h(
      "ol",
      { class: "th-steps" },
      h("li", { text: "Join a Sploop.io server and click Spawn Bot \u2014 no extra browser window required." }),
      h("li", { text: "The bot connects in-tab, follows you, auto-heals, and mirrors your actions (based on Sync Modules below)." }),
      h("li", { text: "Or open multiple tabs on the same Channel Name to link full tabs via BroadcastChannel." })
    );
    const c = card(
      "Status",
      head,
      h("div", { class: "th-stats th-stats-3" }, tab.el, role.el, peers.el),
      peerList,
      h("div", { class: "th-actions" }, spawnBtn, despawnBtn, ping),
      steps
    );
    c.el.classList.add("th-card-wide");
    let lastKey = "";
    return {
      el: c.el,
      update: () => {
        const s = ctx.getSettings().multibox;
        const list = s.enabled ? ctx.multibox.getPeers() : [];
        const bots = ctx.multibox.getBots();
        const st = describeMultiboxStatus({
          enabled: s.enabled,
          role: s.role,
          channel: s.channel,
          peers: list,
          bots,
          lastBotNotice: ctx.multibox.getLastBotNotice(),
          supported: typeof BroadcastChannel !== "undefined"
        });
        dot.dataset.level = st.level;
        title.textContent = st.title;
        detail.textContent = st.detail;
        role.value.textContent = String(bots.length);
        peers.value.textContent = String(list.length);
        despawnBtn.disabled = bots.length === 0;
        ping.disabled = !s.enabled;
        const key = bots.map((b) => `${b.id}:${b.status}:${Math.round(b.health)}`).join(",") + "|" + list.map((p) => `${p.id}:${p.role}`).join("|");
        if (key !== lastKey) {
          lastKey = key;
          peerList.textContent = "";
          for (const b of bots) {
            const dist = Math.round(Math.hypot(b.x - ctx.state.player.x, b.y - ctx.state.player.y));
            peerList.append(
              h("span", {
                class: "th-chip th-chip-active",
                text: `${b.name} \xB7 ${b.status}${b.status === "alive" ? ` \xB7 ${Math.round(b.health)}HP \xB7 ${dist}px` : ""}`
              })
            );
          }
          for (const p of list) {
            peerList.append(h("span", { class: `th-chip th-chip-${p.role}`, text: `${p.id} \xB7 ${p.role === "master" ? "Master" : "Follower"}` }));
          }
        }
      }
    };
  };

  // src/ui/panels/profiles.ts
  function slug(name) {
    return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "profile";
  }
  function relTime(ts) {
    const s = Math.max(0, Math.round((Date.now() - ts) / 1e3));
    if (s < 60) return "just now";
    if (s < 3600) return `${Math.round(s / 60)} min ago`;
    if (s < 86400) return `${Math.round(s / 3600)} h ago`;
    return new Date(ts).toLocaleDateString();
  }
  function guard(ctx, fn) {
    try {
      fn();
    } catch (err) {
      ctx.notify("error", "Profiles", err instanceof ProfileError ? err.message : "Something went wrong.", 2600);
    }
  }
  var profilesPanel = (ctx) => {
    const nameInput = h("input", { type: "text", class: "th-input", maxlength: MAX_PROFILE_NAME, placeholder: "New profile name", spellcheck: "false" });
    const create = button("Save current as new", "primary");
    const list = h("div", { class: "th-profiles" });
    const c = card("Profiles", h("div", { class: "th-profile-create" }, nameInput, create), list);
    c.el.classList.add("th-card-wide");
    let renaming = null;
    const render = () => {
      const profiles = ctx.profiles.list();
      list.textContent = "";
      if (profiles.length === 0) {
        list.append(h("div", { class: "th-empty", text: "No profiles yet. Name one above to save your current setup." }));
        return;
      }
      for (const p of profiles) list.append(renderItem(p));
    };
    const renderItem = (p) => {
      const active = ctx.profiles.activeId === p.id;
      const item = h("div", { class: `th-profile${active ? " active" : ""}`, "data-profile": p.id });
      if (renaming === p.id) {
        const input = h("input", { type: "text", class: "th-input", maxlength: MAX_PROFILE_NAME, value: p.name, spellcheck: "false", "aria-label": "Profile name" });
        const ok = button("Save", "primary");
        const cancel = button("Cancel", "ghost");
        const commit = () => guard(ctx, () => {
          const name = ctx.profiles.rename(p.id, input.value);
          renaming = null;
          render();
          ctx.notify("success", "Profile Renamed", `Renamed to \u201C${name}\u201D.`, 1800);
        });
        ok.addEventListener("click", commit);
        cancel.addEventListener("click", () => {
          renaming = null;
          render();
        });
        input.addEventListener("keydown", (e) => {
          e.stopPropagation();
          if (e.key === "Enter") commit();
          if (e.key === "Escape") {
            renaming = null;
            render();
          }
        });
        item.append(h("div", { class: "th-profile-main" }, input), h("div", { class: "th-actions" }, ok, cancel));
        setTimeout(() => {
          input.focus();
          input.select();
        }, 0);
        return item;
      }
      const load = button(active ? "Reload" : "Load", active ? "secondary" : "primary");
      const overwrite = confirmButton("Overwrite", "Confirm?", () => guard(ctx, () => {
        ctx.profiles.save(p.id, ctx.getSettings());
        render();
        ctx.notify("success", "Profile Saved", `Saved current settings to \u201C${p.name}\u201D.`, 2e3);
      }), "secondary");
      const rename = button("Rename", "ghost");
      const dup = button("Duplicate", "ghost");
      const exp = button("Export", "ghost");
      const del = confirmButton("Delete", "Delete?", () => guard(ctx, () => {
        ctx.profiles.delete(p.id);
        render();
        ctx.notify("warning", "Profile Deleted", `Deleted \u201C${p.name}\u201D.`, 2e3);
      }));
      load.addEventListener("click", () => guard(ctx, () => {
        ctx.applySettings(ctx.profiles.load(p.id, ctx.getSettings()));
        render();
        ctx.notify("success", "Profile Loaded", `Loaded \u201C${p.name}\u201D.`, 2e3);
      }));
      rename.addEventListener("click", () => {
        renaming = p.id;
        render();
      });
      dup.addEventListener("click", () => guard(ctx, () => {
        const copy = ctx.profiles.duplicate(p.id);
        render();
        ctx.notify("success", "Profile Duplicated", `Created \u201C${copy.name}\u201D.`, 2e3);
      }));
      exp.addEventListener("click", () => guard(ctx, () => downloadJson(`thalor-profile-${slug(p.name)}.json`, ctx.profiles.exportProfile(p.id))));
      item.append(
        h(
          "div",
          { class: "th-profile-main" },
          h("div", { class: "th-profile-name" }, h("span", { text: p.name }), active ? h("span", { class: "th-chip th-chip-active", text: "Active" }) : null),
          h("div", { class: "th-profile-meta", text: `Updated ${relTime(p.updatedAt)}` })
        ),
        h("div", { class: "th-actions" }, load, overwrite, rename, dup, exp, del)
      );
      return item;
    };
    const doCreate = () => guard(ctx, () => {
      const p = ctx.profiles.create(nameInput.value || `Profile ${ctx.profiles.list().length + 1}`, ctx.getSettings());
      nameInput.value = "";
      render();
      ctx.notify("success", "Profile Created", `Saved current settings as \u201C${p.name}\u201D.`, 2e3);
    });
    create.addEventListener("click", doCreate);
    nameInput.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") doCreate();
    });
    const listKey = () => `${ctx.profiles.activeId}|${ctx.profiles.list().map((p) => `${p.id}:${p.name}:${p.updatedAt}`).join(",")}`;
    let lastKey = "";
    const renderIfChanged = () => {
      const key = listKey();
      if (key === lastKey || renaming) return;
      lastKey = key;
      render();
    };
    renderIfChanged();
    return { el: c.el, sync: renderIfChanged, update: renderIfChanged };
  };
  var backupPanel = (ctx) => {
    const file = h("input", { type: "file", accept: ".json,application/json", hidden: true });
    let mode = "apply";
    const exportBtn = button("Export current", "primary");
    const importApply = button("Import & apply", "secondary");
    const importProfile = button("Import as profile", "secondary");
    const reset = confirmButton("Reset to defaults", "Really reset?", () => {
      ctx.applySettings(ctx.resetAllSettings());
      ctx.notify("warning", "Settings Reset", "Restored all Thalor defaults.", 2500);
    });
    exportBtn.addEventListener("click", () => {
      downloadJson("thalor-settings.json", serializeSettings(ctx.getSettings()));
      ctx.notify("success", "Exported", "Saved thalor-settings.json", 2e3);
    });
    importApply.addEventListener("click", () => {
      mode = "apply";
      file.click();
    });
    importProfile.addEventListener("click", () => {
      mode = "profile";
      file.click();
    });
    file.addEventListener("change", async () => {
      const f = file.files?.[0];
      file.value = "";
      if (!f) return;
      try {
        const json = await readJsonFile(f);
        const fallback = f.name.replace(/\.json$/i, "").replace(/^thalor-(profile-|settings)?/, "") || "Imported";
        if (mode === "profile") {
          const p = ctx.profiles.importProfile(json, fallback);
          ctx.commit();
          ctx.notify("success", "Imported", `Added profile \u201C${p.name}\u201D.`, 2400);
        } else {
          const { settings } = parseSettingsImport(json, fallback);
          settings.ui = ctx.getSettings().ui;
          ctx.applySettings(settings);
          ctx.notify("success", "Imported", "Settings imported and applied (older versions are upgraded automatically).", 2800);
        }
      } catch (err) {
        ctx.notify("error", "Import Failed", err instanceof ProfileError ? err.message : "That file is not valid Thalor JSON.", 3e3);
      }
    });
    const c = card(
      "Backup & Reset",
      h("p", { class: "th-card-note", text: "Files from any Thalor version can be imported; they are migrated to the current format." }),
      h("div", { class: "th-actions" }, exportBtn, importApply, importProfile, reset),
      file
    );
    c.el.classList.add("th-card-wide");
    return { el: c.el };
  };

  // src/ui/panels/index.ts
  var PANELS = {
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
    credits: creditsPanel
  };

  // src/ui/search.ts
  function tokenize(query) {
    return query.toLowerCase().split(/\s+/).map((t) => t.trim()).filter(Boolean);
  }
  function mergeRanges(ranges) {
    const sorted = [...ranges].sort((a, b) => a[0] - b[0]);
    const out = [];
    for (const r of sorted) {
      const last = out[out.length - 1];
      if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
      else out.push([r[0], r[1]]);
    }
    return out;
  }
  function searchSettings(query, entries, limit = 12) {
    const tokens = tokenize(query);
    if (tokens.length === 0) return [];
    const full = tokens.join(" ");
    const hits = [];
    for (const entry of entries) {
      const label = entry.label.toLowerCase();
      const kw = entry.keywords.join(" ").toLowerCase();
      const ctx = `${entry.group} ${entry.tabLabel}`.toLowerCase();
      const desc = entry.description.toLowerCase();
      let score = 0;
      const ranges = [];
      let ok = true;
      for (const t of tokens) {
        const li = label.indexOf(t);
        if (li >= 0) {
          const wordStart = li === 0 || /[\s(/&+-]/.test(label[li - 1]);
          score += wordStart ? 30 : 18;
          ranges.push([li, li + t.length]);
        } else if (kw.includes(t)) score += 12;
        else if (ctx.includes(t)) score += 8;
        else if (desc.includes(t)) score += 5;
        else {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      if (label.startsWith(full)) score += 40;
      else if (label.includes(full)) score += 15;
      score -= label.length * 0.05;
      hits.push({ entry, score, ranges: mergeRanges(ranges) });
    }
    hits.sort((a, b) => b.score - a.score || a.entry.label.localeCompare(b.entry.label));
    return hits.slice(0, limit);
  }
  function highlightSegments(text2, ranges) {
    const out = [];
    let pos = 0;
    for (const [s, e] of mergeRanges(ranges)) {
      if (s > pos) out.push({ text: text2.slice(pos, s), match: false });
      if (e > s) out.push({ text: text2.slice(s, e), match: true });
      pos = Math.max(pos, e);
    }
    if (pos < text2.length) out.push({ text: text2.slice(pos), match: false });
    return out;
  }
  function renderHighlighted(el, text2, ranges) {
    el.textContent = "";
    for (const seg of highlightSegments(text2, ranges)) {
      if (seg.match) {
        const m = document.createElement("mark");
        m.textContent = seg.text;
        el.append(m);
      } else {
        el.append(seg.text);
      }
    }
  }

  // src/ui/searchBox.ts
  var SearchBox = class {
    constructor(opts) {
      this.opts = opts;
      this.input = h("input", {
        type: "search",
        class: "th-search-input",
        placeholder: "Search settings & keybinds\u2026",
        spellcheck: "false",
        autocomplete: "off",
        "aria-label": "Search settings",
        role: "combobox",
        "aria-expanded": "false"
      });
      this.results = h("div", { class: "th-search-results", role: "listbox" });
      this.el = h(
        "div",
        { class: "th-search" },
        h("span", { class: "th-search-icon", html: ICONS.search }),
        this.input,
        h("kbd", { class: "th-search-kbd", text: "/" }),
        this.results
      );
      this.input.addEventListener("input", () => this.run());
      this.input.addEventListener("focus", () => this.run());
      this.input.addEventListener("blur", () => setTimeout(() => this.close(), 120));
      this.input.addEventListener("keydown", (e) => this.onKey(e));
    }
    opts;
    el;
    input;
    results;
    hits = [];
    selected = 0;
    get hasQuery() {
      return this.input.value.trim().length > 0;
    }
    focus() {
      this.input.focus();
      this.input.select();
    }
    clear() {
      this.input.value = "";
      this.close();
    }
    close() {
      this.results.classList.remove("open");
      this.input.setAttribute("aria-expanded", "false");
    }
    run() {
      this.hits = searchSettings(this.input.value, this.opts.entries(), 10);
      this.selected = 0;
      this.render();
    }
    render() {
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
          h("div", { class: "th-sr-main" }, name, h("span", { class: "th-sr-crumb", text: `${hit.entry.tabLabel} \u203A ${hit.entry.group}` })),
          h("span", { class: "th-sr-value", text: this.opts.describeValue(hit.entry.path) })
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
    paintSelection() {
      Array.from(this.results.children).forEach((c, i) => {
        c.classList.toggle("selected", i === this.selected);
        c.setAttribute("aria-selected", String(i === this.selected));
      });
      this.results.children[this.selected]?.scrollIntoView?.({ block: "nearest" });
    }
    pick(i) {
      const hit = this.hits[i];
      if (!hit) return;
      this.clear();
      this.input.blur();
      this.opts.onPick(hit.entry);
    }
    onKey(e) {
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
  };

  // src/ui/tabs.ts
  var TABS = [
    { id: "favorites", label: "Favorites", icon: ICONS.favorites, section: "Settings", description: "Settings you pinned with the \u2606 star. Hover any setting and press P (or click the star) to pin it here." },
    { id: "combat", label: "Combat", icon: ICONS.combat, section: "Settings", description: "Healing, traps, placement, syncs, hats and presets.", before: ["stats", "presets"] },
    { id: "keybinds", label: "Keybinds", icon: ICONS.keybinds, section: "Settings", description: "Click a binding and press any key or RMB/MMB/MB4/MB5. Backspace unbinds. Conflicts are outlined in red." },
    { id: "visuals", label: "Visuals", icon: ICONS.visuals, section: "Settings", description: "Theme, overlays, camera, radar, tracers and atmosphere." },
    { id: "hud", label: "HUD", icon: ICONS.hud, section: "Settings", description: "On-screen panels. Drag them while the menu is open; they snap to edges and to each other.", before: ["hudLayout"] },
    { id: "multibox", label: "Multibox", icon: ICONS.multibox, section: "Settings", badge: "beta", description: "Link Thalor tabs in this browser over a local channel.", before: ["multiboxStatus"] },
    { id: "misc", label: "Misc", icon: ICONS.misc, section: "Settings", description: "Updates, automation, privacy and chat.", before: ["updater"], after: ["chatLog"] },
    { id: "profiles", label: "Profiles", icon: ICONS.profiles, section: "Manage", description: "Save, switch and share complete configurations. Interface preferences stay as they are.", before: ["profiles", "backup"] },
    { id: "interface", label: "Interface", icon: ICONS.interface, section: "Manage", description: "Menu size, density and motion.", after: ["shortcuts"] },
    { id: "debug", label: "Debug", icon: ICONS.debug, section: "Tools", description: "PacketDebugger and OverlayRenderer tools. Console handle: window.Thalor", after: ["inspector", "packetLog"] },
    { id: "bugs", label: "Bug Report", icon: ICONS.bugs, section: "Tools", description: "Report a bug on GitHub with optional diagnostics (no tokens or private chat).", before: ["bugReport"] },
    { id: "changelog", label: "Changelog", icon: ICONS.changelog, section: "About", description: "Release history.", before: ["changelog"] },
    { id: "credits", label: "Credits", icon: ICONS.credits, section: "About", description: "Open-source MIT userscript powered by sploop.io-api.", before: ["credits"] }
  ];
  function getTab(id) {
    return TABS.find((t) => t.id === id);
  }
  function isTabId(id) {
    return TABS.some((t) => t.id === id);
  }
  function groupsForTab(tab) {
    const out = [];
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
  function stepTab(current, dir) {
    const idx = Math.max(0, TABS.findIndex((t) => t.id === current));
    return TABS[(idx + dir + TABS.length) % TABS.length].id;
  }

  // src/ui/window.ts
  var MenuWindow = class {
    constructor(parent, opts) {
      this.opts = opts;
      this.backdrop = h("div", { class: "th-backdrop" });
      this.panel = h("div", { class: "th-panel", role: "dialog", "aria-label": "Thalor menu", "aria-modal": "true" });
      this.grip = h("div", { class: "th-grip", "data-tip": "Drag to resize \xB7 double-click to reset size", html: ICONS.grip });
      this.win = h("div", { class: "th-window" }, this.panel, this.grip);
      this.root = h("div", { class: "th-menu-root", "aria-hidden": "true" }, this.backdrop, this.win);
      parent.appendChild(this.root);
      this.backdrop.addEventListener("pointerdown", () => opts.onRequestClose());
      this.bindResize();
      window.addEventListener("resize", () => this.applyGeometry());
    }
    opts;
    root;
    win;
    panel;
    backdrop;
    grip;
    rect = { x: 0, y: 0, w: 0, h: 0 };
    get isOpen() {
      return this.root.classList.contains("open");
    }
    setOpen(open) {
      if (open) this.applyGeometry();
      this.root.classList.toggle("open", open);
      this.root.setAttribute("aria-hidden", String(!open));
    }
    /** Re-reads saved rect + scale and positions the window. */
    applyGeometry() {
      const scale = this.opts.getScale();
      this.rect = resolveMenuRect(this.opts.getRect(), { w: window.innerWidth, h: window.innerHeight }, scale);
      this.paint();
    }
    paint() {
      const scale = this.opts.getScale();
      const s = this.win.style;
      s.left = `${this.rect.x}px`;
      s.top = `${this.rect.y}px`;
      s.width = `${this.rect.w}px`;
      s.height = `${this.rect.h}px`;
      s.transform = scale === 1 ? "" : `scale(${scale})`;
    }
    save() {
      this.opts.saveRect({ ...this.rect });
    }
    /** Makes `handle` drag the window (ignores presses on buttons/inputs inside it). */
    setDragHandle(handle) {
      let drag = null;
      handle.addEventListener("pointerdown", (e) => {
        if (e.button !== 0) return;
        const t = e.target;
        if (t.closest("button, input, select, textarea, a, .th-search")) return;
        drag = { dx: e.clientX - this.rect.x, dy: e.clientY - this.rect.y };
        handle.setPointerCapture?.(e.pointerId);
        this.win.classList.add("moving");
        e.preventDefault();
      });
      handle.addEventListener("pointermove", (e) => {
        if (!drag) return;
        const scale = this.opts.getScale();
        const c = clampToViewport(
          { x: e.clientX - drag.dx, y: e.clientY - drag.dy, w: this.rect.w * scale, h: this.rect.h * scale },
          { w: window.innerWidth, h: window.innerHeight },
          0
        );
        this.rect.x = c.x;
        this.rect.y = c.y;
        this.paint();
      });
      const end = () => {
        if (!drag) return;
        drag = null;
        this.win.classList.remove("moving");
        this.save();
      };
      handle.addEventListener("pointerup", end);
      handle.addEventListener("pointercancel", end);
      handle.addEventListener("dblclick", (e) => {
        if (e.target.closest("button, input, select, textarea, a, .th-search")) return;
        this.opts.saveRect({ ...this.rect, x: (window.innerWidth - this.rect.w * this.opts.getScale()) / 2, y: (window.innerHeight - this.rect.h * this.opts.getScale()) / 2 });
        this.applyGeometry();
        this.save();
      });
    }
    bindResize() {
      let start = null;
      this.grip.addEventListener("pointerdown", (e) => {
        if (e.button !== 0) return;
        start = { x: e.clientX, y: e.clientY, w: this.rect.w, h: this.rect.h };
        this.grip.setPointerCapture?.(e.pointerId);
        this.win.classList.add("resizing");
        e.preventDefault();
        e.stopPropagation();
      });
      this.grip.addEventListener("pointermove", (e) => {
        if (!start) return;
        const scale = this.opts.getScale();
        const maxW = (window.innerWidth - this.rect.x) / scale;
        const maxH = (window.innerHeight - this.rect.y) / scale;
        this.rect.w = Math.round(Math.max(MENU_MIN_W, Math.min(maxW, start.w + (e.clientX - start.x) / scale)));
        this.rect.h = Math.round(Math.max(MENU_MIN_H, Math.min(maxH, start.h + (e.clientY - start.y) / scale)));
        this.paint();
      });
      const end = () => {
        if (!start) return;
        start = null;
        this.win.classList.remove("resizing");
        this.save();
      };
      this.grip.addEventListener("pointerup", end);
      this.grip.addEventListener("pointercancel", end);
      this.grip.addEventListener("dblclick", () => {
        this.opts.saveRect({ ...this.rect, w: MENU_DEFAULT_W, h: MENU_DEFAULT_H });
        this.applyGeometry();
        this.save();
      });
    }
  };

  // src/ui/menu.ts
  var TEXT_INPUT_TYPES = /* @__PURE__ */ new Set(["text", "search", "number", "email", "url", "password"]);
  function isTypingTarget(el) {
    if (!el) return false;
    if (el.tagName === "TEXTAREA" || el.tagName === "SELECT") return true;
    return el.tagName === "INPUT" && TEXT_INPUT_TYPES.has(el.type);
  }
  var ThalorMenu = class {
    constructor(shadow, ctx, controlCtx, hooks) {
      this.shadow = shadow;
      this.ctx = ctx;
      this.controlCtx = controlCtx;
      this.hooks = hooks;
      const s = ctx.getSettings();
      this.window = new MenuWindow(shadow, {
        getRect: () => this.ctx.getSettings().ui.window,
        saveRect: (rect) => {
          this.ctx.getSettings().ui.window = rect;
          this.ctx.commit();
        },
        getScale: () => this.ctx.getSettings().ui.scale,
        onRequestClose: () => this.setOpen(false)
      });
      this.search = new SearchBox({
        entries: () => this.searchEntries,
        describeValue: (path) => this.describeValue(path),
        onPick: (entry) => this.jumpTo(entry.path)
      });
      this.wsPill = h("span", { class: "th-pill", text: "WS \xB7 WAITING" });
      this.kdPill = h("span", { class: "th-pill th-hide-sm", text: "K/D 0.00" });
      this.compactBtn = h("button", { class: "th-icon-btn", type: "button", "data-tip": "Compact mode", "aria-label": "Toggle compact mode", html: ICONS.compact });
      const close = h("button", { class: "th-icon-btn th-close", type: "button", "data-tip": "Close (Esc)", "aria-label": "Close menu", html: ICONS.close });
      const header = h(
        "header",
        { class: "th-header" },
        h(
          "div",
          { class: "th-brand" },
          h("div", { class: "th-logo", html: ICONS.logo }),
          h("div", { class: "th-brand-text" }, h("span", { class: "th-brand-name", text: "THALOR" }), h("span", { class: "th-brand-ver", text: `v${VERSION}` }))
        ),
        h("div", { class: "th-header-pills" }, this.wsPill, this.kdPill),
        this.search.el,
        h("div", { class: "th-header-actions" }, this.compactBtn, close)
      );
      close.addEventListener("click", () => this.setOpen(false));
      this.compactBtn.addEventListener("click", () => this.ctx.setSetting("ui.compact", !this.ctx.getSettings().ui.compact));
      this.banner = h("div", { class: "th-banner", hidden: true });
      this.favCount = h("span", { class: "th-nav-count" });
      this.nav = h("nav", { class: "th-nav", "aria-label": "Menu sections" });
      let section = "";
      TABS.forEach((tab, i) => {
        if (tab.section !== section) {
          section = tab.section;
          this.nav.append(h("div", { class: "th-nav-section", text: section }));
        }
        const btn = h(
          "button",
          { class: "th-nav-btn", type: "button", "data-tab": tab.id, "data-tip": `${tab.label}${i < 9 ? ` (Alt+${i + 1})` : ""}`, "aria-label": tab.label },
          h("span", { class: "th-nav-icon", html: tab.icon }),
          h("span", { class: "th-nav-label", text: tab.label }),
          tab.id === "favorites" ? this.favCount : null,
          tab.badge ? h("span", { class: "th-badge th-badge-beta", text: "BETA" }) : null
        );
        btn.addEventListener("click", () => this.openTab(tab.id));
        this.nav.append(btn);
      });
      this.quickLegit = h("button", { class: "th-quick", type: "button", text: "LEGIT", "data-tip": "Toggle Legit Mode" });
      this.quickPerf = h("button", { class: "th-quick", type: "button", text: "PERF", "data-tip": "Toggle Performance Mode" });
      this.quickLegit.addEventListener("click", () => this.ctx.setSetting("combat.legitMode", !this.ctx.getSettings().combat.legitMode));
      this.quickPerf.addEventListener("click", () => this.ctx.setSetting("visuals.performanceMode", !this.ctx.getSettings().visuals.performanceMode));
      this.profileLabel = h("button", { class: "th-nav-profile", type: "button", "data-tip": "Manage profiles" });
      this.profileLabel.addEventListener("click", () => this.openTab("profiles"));
      this.nav.append(h("div", { class: "th-nav-footer" }, this.profileLabel, h("div", { class: "th-quick-row" }, this.quickLegit, this.quickPerf)));
      this.pageTitle = h("h2", { class: "th-page-title" });
      this.pageDesc = h("p", { class: "th-page-desc" });
      this.pagesEl = h("div", { class: "th-pages" });
      this.content = h("main", { class: "th-content" }, h("div", { class: "th-page-head" }, this.pageTitle, this.pageDesc), this.pagesEl);
      this.window.panel.append(header, this.banner, h("div", { class: "th-body" }, this.nav, this.content));
      this.window.setDragHandle(header);
      this.buildSearchEntries();
      for (const tab of TABS) this.buildPage(tab.id);
      this.openTab(isTabId(s.ui.lastTab) ? s.ui.lastTab : "combat", { silent: true });
    }
    shadow;
    ctx;
    controlCtx;
    hooks;
    window;
    nav;
    content;
    pageTitle;
    pageDesc;
    pagesEl;
    search;
    banner;
    wsPill;
    kdPill;
    favCount;
    quickLegit;
    quickPerf;
    profileLabel;
    compactBtn;
    pages = /* @__PURE__ */ new Map();
    rowControls = /* @__PURE__ */ new WeakMap();
    activeTab = "combat";
    searchEntries = [];
    favoritesKey = "";
    // ───────────────────────── Pages ─────────────────────────
    buildSearchEntries() {
      const entries = [];
      for (const def of SETTING_DEFS) {
        if (def.hidden) continue;
        const tab = getTab(def.tab);
        entries.push({ path: def.path, label: def.label, description: def.description, keywords: def.keywords ?? [], tab: def.tab, tabLabel: tab.label, group: def.group });
      }
      for (const kb2 of KEYBIND_DEFS) {
        entries.push({ path: keybindPath(kb2.id), label: kb2.label, description: kb2.description, keywords: ["keybind", "hotkey", "key"], tab: "keybinds", tabLabel: "Keybinds", group: kb2.group });
      }
      this.searchEntries = entries;
    }
    buildPage(id) {
      const tab = getTab(id);
      const page = { el: h("div", { class: "th-page", "data-page": id }), controls: [], panels: [] };
      const addPanels = (ids) => {
        for (const pid of ids ?? []) {
          const panel = PANELS[pid](this.ctx);
          page.panels.push(panel);
          page.el.append(panel.el);
        }
      };
      addPanels(tab.before);
      const grid = h("div", { class: "th-grid" });
      if (id === "keybinds") {
        const groups = /* @__PURE__ */ new Map();
        for (const kb2 of KEYBIND_DEFS) {
          let body = groups.get(kb2.group);
          if (!body) {
            const c = card(kb2.group);
            body = c.body;
            groups.set(kb2.group, body);
            grid.append(c.el);
          }
          body.append(this.addControl(page, createKeybindControl(kb2, this.controlCtx)).row);
        }
      } else if (id === "favorites") {
      } else {
        for (const g of groupsForTab(id)) {
          const c = card(g.name);
          for (const def of g.defs) c.body.append(this.addControl(page, createSettingControl(def, this.controlCtx)).row);
          grid.append(c.el);
        }
      }
      if (grid.childElementCount > 0 || id === "favorites") page.el.append(grid);
      addPanels(tab.after);
      this.pages.set(id, page);
      this.pagesEl.append(page.el);
      if (id === "favorites") this.renderFavorites();
    }
    addControl(page, control) {
      page.controls.push(control);
      this.rowControls.set(control.row, control);
      control.sync();
      return control;
    }
    renderFavorites() {
      const page = this.pages.get("favorites");
      if (!page) return;
      const favs = this.ctx.getSettings().ui.favorites;
      this.favoritesKey = favs.join("|");
      this.favCount.textContent = favs.length ? String(favs.length) : "";
      const grid = page.el.querySelector(".th-grid");
      grid.textContent = "";
      page.controls = [];
      if (favs.length === 0) {
        grid.append(
          h(
            "div",
            { class: "th-empty th-empty-big" },
            h("div", { class: "th-empty-icon", html: ICONS.star }),
            h("strong", { text: "Nothing pinned yet" }),
            h("span", { text: "Hover any setting and click its star, or focus it and press P." })
          )
        );
        return;
      }
      const byTab = /* @__PURE__ */ new Map();
      for (const path of favs) {
        let control = null;
        let tabLabel = "";
        if (path.startsWith("keybinds.")) {
          const kb2 = KEYBIND_DEFS.find((k) => keybindPath(k.id) === path);
          if (kb2) {
            control = createKeybindControl(kb2, this.controlCtx);
            tabLabel = "Keybinds";
          }
        } else {
          const def = findDef(path);
          if (def && !def.hidden) {
            control = createSettingControl(def, this.controlCtx);
            tabLabel = getTab(def.tab).label;
          }
        }
        if (!control) continue;
        let body = byTab.get(tabLabel);
        if (!body) {
          const c = card(tabLabel);
          body = c.body;
          byTab.set(tabLabel, body);
          grid.append(c.el);
        }
        body.append(this.addControl(page, control).row);
      }
    }
    // ───────────────────────── Navigation ─────────────────────────
    get isOpen() {
      return this.window.isOpen;
    }
    get currentTab() {
      return this.activeTab;
    }
    setOpen(open) {
      if (open === this.isOpen) return;
      if (!open) {
        this.search.clear();
        this.controlCtx.keys.cancel();
      }
      this.window.setOpen(open);
      this.hooks.onOpenChange(open);
      if (open) {
        this.syncAll();
        this.update();
      }
    }
    openTab(id, opts = {}) {
      if (!isTabId(id)) return;
      const tab = getTab(id);
      const changed = id !== this.activeTab;
      this.activeTab = id;
      this.nav.querySelectorAll(".th-nav-btn").forEach((b) => {
        const on = b.dataset.tab === id;
        b.classList.toggle("active", on);
        b.setAttribute("aria-current", on ? "page" : "false");
      });
      for (const [pid, page] of this.pages) {
        const on = pid === id;
        page.el.classList.toggle("active", on);
        if (on && changed) {
          page.el.classList.remove("enter");
          void page.el.offsetWidth;
          page.el.classList.add("enter");
        }
      }
      this.pageTitle.textContent = tab.label;
      this.pageDesc.textContent = tab.description;
      if (changed) this.content.scrollTop = 0;
      if (!opts.silent) {
        const s = this.ctx.getSettings();
        if (s.ui.lastTab !== id) {
          s.ui.lastTab = id;
          this.ctx.commit();
        }
      }
      this.updatePanels();
    }
    /** Opens the setting's tab, scrolls it into view, flashes and focuses it. */
    jumpTo(path) {
      const tab = path.startsWith("keybinds.") ? "keybinds" : findDef(path)?.tab ?? "combat";
      if (!this.isOpen) this.setOpen(true);
      this.openTab(tab);
      const row = this.pages.get(tab)?.el.querySelector(`.th-row[data-path="${CSS.escape(path)}"]`);
      if (!row) return;
      const smooth = this.ctx.getSettings().ui.animations;
      row.scrollIntoView?.({ block: "center", behavior: smooth ? "smooth" : "auto" });
      row.classList.remove("flash");
      void row.offsetWidth;
      row.classList.add("flash");
      row.focus({ preventScroll: true });
      setTimeout(() => row.classList.remove("flash"), 1600);
    }
    focusSearch() {
      if (!this.isOpen) this.setOpen(true);
      this.search.focus();
    }
    /** Esc pressed: clears an active search first; returns true when it did. */
    consumeEscape() {
      if (this.search.hasQuery || isFocused(this.search.input)) {
        this.search.clear();
        this.search.input.blur();
        return true;
      }
      return false;
    }
    describeValue(path) {
      if (path.startsWith("keybinds.")) return formatKey(String(getByPath(this.ctx.getSettings(), path) ?? ""));
      const def = findDef(path);
      const v = getByPath(this.ctx.getSettings(), path);
      if (!def) return "";
      switch (def.kind) {
        case "toggle":
          return v ? "On" : "Off";
        case "slider":
          return formatNumber(Number(v), def.step, def.unit);
        case "select":
          return def.options.find((o) => o.value === v)?.label ?? String(v);
        case "color":
          return String(v);
        default:
          return "";
      }
    }
    // ───────────────────────── Keyboard ─────────────────────────
    /** Menu keyboard navigation. Returns true when the key was handled. */
    handleKey(e) {
      if (!this.isOpen || this.controlCtx.keys.isActive) return false;
      const active = activeElementOf(this.shadow);
      if ((e.ctrlKey || e.metaKey) && e.code === "KeyF") {
        this.focusSearch();
        return true;
      }
      if (isTypingTarget(active)) return false;
      if (e.key === "/") {
        this.focusSearch();
        return true;
      }
      if (e.key === "PageDown" || e.key === "PageUp") {
        this.openTab(stepTab(this.activeTab, e.key === "PageDown" ? 1 : -1));
        return true;
      }
      if (e.altKey && /^Digit[1-9]$/.test(e.code)) {
        const tab = TABS[Number(e.code.slice(5)) - 1];
        if (tab) this.openTab(tab.id);
        return true;
      }
      const navBtn = active instanceof HTMLElement && active.classList.contains("th-nav-btn") ? active : null;
      if (navBtn && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
        const next = stepTab(navBtn.dataset.tab, e.key === "ArrowDown" ? 1 : -1);
        this.openTab(next);
        this.nav.querySelector(`.th-nav-btn[data-tab="${next}"]`)?.focus();
        return true;
      }
      const row = active instanceof HTMLElement ? active.closest(".th-row") : null;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        this.moveRowFocus(row, e.key === "ArrowDown" ? 1 : -1);
        return true;
      }
      if (!row || row !== active) return false;
      const control = this.rowControls.get(row);
      if (!control) return false;
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        control.adjust(e.key === "ArrowRight" ? 1 : -1);
        return true;
      }
      if (e.key === "Enter" || e.key === " ") {
        control.activate();
        return true;
      }
      if (e.key === "p" || e.key === "P") {
        this.controlCtx.toggleFavorite(control.path);
        return true;
      }
      return false;
    }
    moveRowFocus(current, dir) {
      const page = this.pages.get(this.activeTab);
      if (!page) return;
      const rows = Array.from(page.el.querySelectorAll(".th-row")).filter((r) => r.offsetParent !== null || r.isConnected);
      if (rows.length === 0) return;
      const idx = current ? rows.indexOf(current) : -1;
      const next = idx < 0 ? rows[dir > 0 ? 0 : rows.length - 1] : rows[Math.max(0, Math.min(rows.length - 1, idx + dir))];
      next.focus({ preventScroll: true });
      next.scrollIntoView?.({ block: "nearest" });
    }
    // ───────────────────────── Sync / live ─────────────────────────
    /** Re-reads every control and window option from settings. */
    syncAll() {
      const s = this.ctx.getSettings();
      if (s.ui.favorites.join("|") !== this.favoritesKey) this.renderFavorites();
      for (const page of this.pages.values()) {
        for (const c of page.controls) c.sync();
        for (const p of page.panels) p.sync?.();
      }
      const panel = this.window.panel;
      const win = this.window.win;
      win.classList.toggle("compact", s.ui.compact);
      win.classList.toggle("no-desc", !s.ui.showDescriptions);
      win.classList.toggle("transparent", s.visuals.menuTransparency);
      this.window.root.classList.toggle("no-anim", !s.ui.animations);
      panel.classList.toggle("perf", s.visuals.performanceMode);
      this.compactBtn.classList.toggle("on", s.ui.compact);
      this.quickLegit.classList.toggle("on", s.combat.legitMode);
      this.quickPerf.classList.toggle("on", s.visuals.performanceMode);
      const activeId = this.ctx.profiles.activeId;
      const active = activeId ? this.ctx.profiles.list().find((p) => p.id === activeId) : void 0;
      this.profileLabel.textContent = active ? `Profile \xB7 ${active.name}` : "No profile loaded";
      if (this.isOpen) this.window.applyGeometry();
    }
    updatePanels() {
      const page = this.pages.get(this.activeTab);
      for (const p of page?.panels ?? []) p.update?.();
    }
    /** Live values (~7 Hz) while open. */
    update() {
      if (!this.isOpen) return;
      const connected = this.ctx.protocol.isConnected();
      this.wsPill.textContent = connected ? "WS \xB7 LIVE" : "WS \xB7 WAITING";
      this.wsPill.dataset.tone = connected ? "good" : "warn";
      const snap = this.ctx.api.stats.getSnapshot();
      this.kdPill.textContent = `K/D ${snap.kdRatio.toFixed(2)} \xB7 ${snap.currentStreak} streak`;
      this.updatePanels();
    }
    showUpdate(res) {
      if (res.updateAvailable && res.remoteVersion) {
        this.banner.hidden = false;
        this.banner.textContent = "";
        const link = h("a", { class: "th-btn th-btn-success", href: res.downloadUrl, target: "_blank", rel: "noopener", text: "Install update" });
        this.banner.append(h("span", { text: `Thalor v${res.remoteVersion} is available (you have v${res.currentVersion}).` }), link);
      } else {
        this.banner.hidden = true;
      }
      this.updatePanels();
    }
  };

  // src/ui/styles.ts
  var STYLES = (
    /* css */
    `
:host {
  all: initial;
  --th-accent: #8b5cf6;
  --th-accent-hi: #c4b5fd;
  --th-accent-rgb: 139, 92, 246;
  --th-border: rgba(167, 139, 250, 0.30);
  --th-bg: #0b0b12;
  --th-surface: #11111b;
  --th-surface-2: #161623;
  --th-surface-3: #1d1d2d;
  --th-line: rgba(255, 255, 255, 0.07);
  --th-line-2: rgba(255, 255, 255, 0.12);
  --th-text: #eef0f6;
  --th-text-2: #c3c7d4;
  --th-muted: #8a90a6;
  --th-good: #4ade80;
  --th-warn: #fbbf24;
  --th-bad: #f87171;
  --th-radius: 12px;
  --th-ease: cubic-bezier(.2, .8, .2, 1);
  --th-hud-bg: rgba(12, 12, 20, 0.82);
  font-family: "Inter", "Segoe UI", system-ui, -apple-system, sans-serif;
  color: var(--th-text);
  -webkit-font-smoothing: antialiased;
}
*, *::before, *::after { box-sizing: border-box; font-family: inherit; }
svg { width: 16px; height: 16px; flex-shrink: 0; }
[hidden] { display: none !important; }
button { font: inherit; color: inherit; }
mark { background: rgba(var(--th-accent-rgb), 0.35); color: #fff; border-radius: 3px; padding: 0 1px; }
kbd { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }

/* \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 Menu root, backdrop & window \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
.th-menu-root { position: fixed; inset: 0; z-index: 99990; pointer-events: none; visibility: hidden; transition: visibility 0s linear .2s; }
.th-menu-root.open { pointer-events: auto; visibility: visible; transition: none; }
.th-backdrop { position: absolute; inset: 0; background: radial-gradient(ellipse at center, rgba(5,6,12,.45), rgba(5,6,12,.72)); opacity: 0; transition: opacity .2s ease; }
.th-menu-root.open .th-backdrop { opacity: 1; }
.th-window { position: absolute; transform-origin: top left; min-width: 0; }
.th-panel {
  width: 100%; height: 100%; display: flex; flex-direction: column; overflow: hidden;
  background:
    radial-gradient(640px 260px at 0% 0%, rgba(var(--th-accent-rgb), .14), transparent 65%),
    linear-gradient(170deg, rgba(20,20,33,.985), rgba(9,9,15,.995));
  border: 1px solid var(--th-border); border-radius: 18px;
  box-shadow:
    0 34px 96px rgba(0,0,0,.76),
    0 1px 0 rgba(255,255,255,.09) inset,
    0 0 0 1px rgba(255,255,255,.035) inset,
    0 0 70px rgba(var(--th-accent-rgb), .10);
  opacity: 0; transform: translateY(10px) scale(.975);
  transition: opacity .2s var(--th-ease), transform .24s var(--th-ease);
  user-select: none;
}
.th-menu-root.open .th-panel { opacity: 1; transform: none; }
.th-window.transparent .th-panel { background: rgba(14,14,22,.78); backdrop-filter: blur(18px) saturate(1.2); }
.th-panel.perf, .th-panel.perf * { backdrop-filter: none !important; }
.th-window.moving .th-panel, .th-window.resizing .th-panel { transition: none; }
.th-menu-root.no-anim *, .th-menu-root.no-anim *::before, .th-menu-root.no-anim *::after { transition: none !important; animation: none !important; }
@media (prefers-reduced-motion: reduce) {
  .th-menu-root *, .th-menu-root *::before { transition-duration: 0s !important; animation-duration: 0s !important; }
}
.th-grip { position: absolute; right: 2px; bottom: 2px; width: 18px; height: 18px; cursor: nwse-resize; color: var(--th-muted); display: flex; align-items: center; justify-content: center; opacity: .55; }
.th-grip:hover { opacity: 1; color: var(--th-accent-hi); }
.th-grip svg { width: 12px; height: 12px; }

/* \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 Header \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
.th-header { position: relative; display: flex; align-items: center; gap: 14px; padding: 13px 16px 13px 20px; border-bottom: 1px solid var(--th-line); background: linear-gradient(180deg, rgba(255,255,255,.035), rgba(255,255,255,.01)); cursor: grab; flex-shrink: 0; }
.th-header::after { content: ""; position: absolute; left: 0; right: 0; bottom: -1px; height: 1px; background: linear-gradient(90deg, transparent, rgba(var(--th-accent-rgb), .38), transparent); pointer-events: none; }
.th-window.moving .th-header { cursor: grabbing; }
.th-brand { display: flex; align-items: center; gap: 10px; }
.th-logo { width: 32px; height: 32px; border-radius: 10px; display: grid; place-items: center; color: #fff; background: linear-gradient(135deg, var(--th-accent), rgba(var(--th-accent-rgb), .35)); box-shadow: 0 0 18px rgba(var(--th-accent-rgb), .45); }
.th-brand-text { display: flex; flex-direction: column; line-height: 1.05; }
.th-brand-name { font-size: 15px; font-weight: 900; letter-spacing: 1.8px; color: #fff; }
.th-brand-ver { font-size: 10.5px; font-weight: 700; color: var(--th-accent-hi); letter-spacing: .3px; }
.th-header-pills { display: flex; gap: 6px; }
.th-pill { font-size: 10.5px; font-weight: 800; letter-spacing: .4px; padding: 4px 9px; border-radius: 999px; background: rgba(255,255,255,.04); border: 1px solid var(--th-line); color: var(--th-muted); white-space: nowrap; font-family: ui-monospace, monospace; }
.th-pill[data-tone="good"] { color: var(--th-good); border-color: rgba(74,222,128,.3); }
.th-pill[data-tone="warn"] { color: var(--th-warn); border-color: rgba(251,191,36,.3); }
.th-header-actions { display: flex; gap: 6px; }
.th-icon-btn { width: 32px; height: 32px; display: grid; place-items: center; border-radius: 9px; border: 1px solid var(--th-line); background: rgba(255,255,255,.03); color: var(--th-muted); cursor: pointer; transition: .15s; padding: 0; }
.th-icon-btn:hover { color: #fff; background: rgba(255,255,255,.07); }
.th-icon-btn.on { color: var(--th-accent-hi); border-color: var(--th-border); background: rgba(var(--th-accent-rgb), .14); }
.th-close:hover { background: rgba(248,113,113,.18); border-color: rgba(248,113,113,.4); color: #fff; }

/* \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 Search \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
.th-search { position: relative; margin-left: auto; display: flex; align-items: center; width: 290px; max-width: 40%; cursor: text; }
.th-search-icon { position: absolute; left: 11px; color: var(--th-muted); display: flex; pointer-events: none; }
.th-search-icon svg { width: 14px; height: 14px; }
.th-search-input { width: 100%; height: 34px; padding: 0 34px 0 33px; border-radius: 10px; border: 1px solid var(--th-line-2); background: var(--th-bg); color: #fff; font-size: 12.5px; outline: none; transition: border-color .15s, box-shadow .15s; }
.th-search-input::-webkit-search-cancel-button { display: none; }
.th-search-input::placeholder { color: #5f6478; }
.th-search-input:focus { border-color: var(--th-accent); box-shadow: 0 0 0 3px rgba(var(--th-accent-rgb), .18); }
.th-search-kbd { position: absolute; right: 9px; font-size: 10px; color: var(--th-muted); border: 1px solid var(--th-line-2); border-radius: 5px; padding: 1px 5px; pointer-events: none; }
.th-search-input:focus ~ .th-search-kbd { display: none; }
.th-search-results { position: absolute; top: calc(100% + 6px); left: 0; right: 0; min-width: 340px; max-height: 360px; overflow-y: auto; z-index: 5; padding: 6px; border-radius: 12px; background: #151521; border: 1px solid var(--th-line-2); box-shadow: 0 18px 50px rgba(0,0,0,.6); opacity: 0; transform: translateY(-4px); pointer-events: none; transition: .14s var(--th-ease); }
.th-search-results.open { opacity: 1; transform: none; pointer-events: auto; }
.th-sr { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 10px; border-radius: 8px; cursor: pointer; }
.th-sr.selected { background: rgba(var(--th-accent-rgb), .16); }
.th-sr-main { display: flex; flex-direction: column; min-width: 0; }
.th-sr-name { font-size: 12.5px; font-weight: 650; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.th-sr-crumb { font-size: 10.5px; color: var(--th-muted); margin-top: 1px; }
.th-sr-value { font-size: 10.5px; font-weight: 700; color: var(--th-accent-hi); white-space: nowrap; max-width: 120px; overflow: hidden; text-overflow: ellipsis; }
.th-search-empty { padding: 14px; text-align: center; font-size: 12px; color: var(--th-muted); }

/* \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 Banner \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
.th-banner { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 8px 18px; background: rgba(74,222,128,.1); border-bottom: 1px solid rgba(74,222,128,.3); color: #bbf7d0; font-size: 12px; font-weight: 700; flex-shrink: 0; }

/* \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 Body / sidebar \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
.th-body { display: flex; flex: 1; min-height: 0; }
.th-nav { width: 196px; flex-shrink: 0; display: flex; flex-direction: column; gap: 2px; padding: 10px 10px 12px; border-right: 1px solid var(--th-line); background: rgba(0,0,0,.18); overflow-y: auto; }
.th-nav::-webkit-scrollbar { width: 0; }
.th-nav-section { font-size: 9.5px; font-weight: 800; letter-spacing: 1.2px; text-transform: uppercase; color: #5f6478; padding: 8px 10px 3px; }
.th-nav-section:first-child { padding-top: 2px; }
.th-nav-btn { position: relative; display: flex; align-items: center; gap: 10px; width: 100%; padding: 7px 11px; border-radius: 10px; border: 1px solid transparent; background: transparent; color: var(--th-muted); font-size: 12.5px; font-weight: 650; text-align: left; cursor: pointer; transition: background .15s, color .15s, border-color .15s; outline: none; }
.th-nav-btn:hover { background: rgba(255,255,255,.045); color: #fff; }
.th-nav-btn:focus-visible { border-color: var(--th-border); }
.th-nav-btn.active { color: #fff; border-color: rgba(var(--th-accent-rgb), .24); background: linear-gradient(90deg, rgba(var(--th-accent-rgb), .24), rgba(var(--th-accent-rgb), .05)); box-shadow: 0 4px 14px rgba(0,0,0,.22); }
.th-nav-btn.active::before { content: ""; position: absolute; left: -10px; top: 7px; bottom: 7px; width: 3px; border-radius: 0 3px 3px 0; background: var(--th-accent); box-shadow: 0 0 10px var(--th-accent); }
.th-nav-icon { display: flex; }
.th-nav-btn.active .th-nav-icon { color: var(--th-accent-hi); }
.th-nav-label { flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.th-nav-count { font-size: 10px; font-weight: 800; color: var(--th-accent-hi); min-width: 16px; text-align: center; }
.th-nav-count:empty { display: none; }
.th-nav-footer { margin-top: auto; padding-top: 10px; display: flex; flex-direction: column; gap: 6px; border-top: 1px solid var(--th-line); }
.th-nav-profile { width: 100%; font-size: 11px; font-weight: 650; color: var(--th-text-2); background: rgba(255,255,255,.03); border: 1px solid var(--th-line); border-radius: 8px; padding: 6px 8px; cursor: pointer; text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.th-nav-profile:hover { border-color: var(--th-border); color: #fff; }
.th-quick-row { display: flex; gap: 6px; }
.th-quick { flex: 1; height: 28px; border-radius: 8px; border: 1px solid var(--th-line); background: var(--th-bg); color: var(--th-muted); font-size: 10.5px; font-weight: 800; letter-spacing: .6px; cursor: pointer; transition: .15s; }
.th-quick:hover { color: #fff; }
.th-quick.on { background: var(--th-accent); color: #fff; border-color: var(--th-accent-hi); box-shadow: 0 0 12px rgba(var(--th-accent-rgb), .4); }

/* \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 Content \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
.th-content { flex: 1; min-width: 0; overflow-y: auto; padding: 18px 22px 26px; scroll-behavior: auto; }
.th-content::-webkit-scrollbar { width: 8px; }
.th-content::-webkit-scrollbar-thumb { background: #2a2a3e; border-radius: 8px; border: 2px solid transparent; background-clip: padding-box; }
.th-page-head { margin-bottom: 14px; }
.th-page-title { margin: 0; font-size: 20px; font-weight: 850; color: #fff; letter-spacing: -.2px; }
.th-page-desc { margin: 4px 0 0; font-size: 12px; line-height: 1.5; color: var(--th-muted); max-width: 680px; }
.th-page { display: none; flex-direction: column; gap: 12px; }
.th-page.active { display: flex; }
.th-page.enter { animation: thPageIn .26s var(--th-ease); }
@keyframes thPageIn { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
.th-grid { columns: 2 330px; column-gap: 12px; }
.th-grid > * { break-inside: avoid; margin-bottom: 12px; }
.th-card-pair { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 12px; }

/* \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 Cards \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
.th-card { background: linear-gradient(180deg, rgba(28, 28, 43, .88), rgba(20, 20, 32, .94)); border: 1px solid var(--th-line); border-radius: 13px; padding: 13px 15px 9px; box-shadow: 0 1px 0 rgba(255,255,255,.045) inset, 0 8px 22px rgba(0,0,0,.22); transition: border-color .2s, box-shadow .2s; display: block; }
.th-card:hover { border-color: rgba(var(--th-accent-rgb), .28); }
.th-card-wide { padding-bottom: 14px; }
.th-card-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 6px; min-height: 22px; }
.th-card-title { font-size: 10.5px; font-weight: 850; letter-spacing: 1px; text-transform: uppercase; color: var(--th-accent-hi); }
.th-card-body { display: flex; flex-direction: column; }
.th-card-note { margin: 0 0 10px; font-size: 12px; color: var(--th-muted); line-height: 1.5; }

/* \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 Rows \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
.th-row { position: relative; display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; padding: 8px 6px 8px 22px; margin: 0 -6px; border-radius: 9px; outline: none; transition: background .15s, opacity .2s; }
.th-row + .th-row { border-top: 1px solid rgba(255,255,255,.035); }
.th-row:hover { background: rgba(255,255,255,.025); }
.th-row:focus-visible { background: rgba(var(--th-accent-rgb), .1); box-shadow: 0 0 0 1px var(--th-border) inset; }
.th-row.inactive { opacity: .5; }
.th-row.inactive:hover, .th-row.inactive:focus-visible { opacity: .85; }
.th-row.flash { animation: thFlash 1.5s ease; }
@keyframes thFlash { 0%, 40% { background: rgba(var(--th-accent-rgb), .28); box-shadow: 0 0 0 1px var(--th-accent) inset; } 100% { background: transparent; box-shadow: none; } }
.th-row-tall { align-items: flex-start; }
.th-row-text { flex: 1 1 170px; min-width: 140px; cursor: default; }
.th-row-label { display: flex; align-items: center; gap: 6px; font-size: 12.5px; font-weight: 650; color: var(--th-text); }
.th-row-name { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.th-row-desc { margin-top: 2px; font-size: 11px; line-height: 1.4; color: var(--th-muted); }
.th-row-info { display: none; color: var(--th-muted); cursor: help; }
.th-row-info svg { width: 13px; height: 13px; }
.th-row-ctrl { display: flex; align-items: center; gap: 4px; flex-shrink: 0; margin-left: auto; max-width: 100%; }
.th-fav { position: absolute; left: 2px; top: 50%; transform: translateY(-50%); width: 18px; height: 18px; padding: 0; border: none; background: none; color: #4a4f63; cursor: pointer; opacity: 0; transition: opacity .15s, color .15s; display: grid; place-items: center; }
.th-row-tall .th-fav { top: 18px; }
.th-fav svg { width: 12px; height: 12px; }
.th-row:hover .th-fav, .th-row:focus-visible .th-fav, .th-fav.on { opacity: 1; }
.th-fav:hover { color: var(--th-accent-hi); }
.th-fav.on { color: #facc15; }
.th-reset { width: 22px; height: 22px; padding: 0; border: none; border-radius: 6px; background: none; color: var(--th-muted); cursor: pointer; display: grid; place-items: center; visibility: hidden; opacity: 0; transition: .15s; }
.th-reset svg { width: 12px; height: 12px; }
.th-row.modified .th-reset { visibility: visible; opacity: .6; }
.th-reset:hover { opacity: 1 !important; color: #fff; background: rgba(255,255,255,.06); }
.th-badge { font-size: 8.5px; font-weight: 900; letter-spacing: .6px; padding: 1px 5px; border-radius: 999px; }
.th-badge-beta { background: rgba(251,191,36,.16); color: #fcd34d; border: 1px solid rgba(251,191,36,.4); }
.th-badge-new { background: rgba(var(--th-accent-rgb), .18); color: var(--th-accent-hi); border: 1px solid var(--th-border); }

/* Compact / no-description modes */
.th-window.compact .th-row { padding-top: 5px; padding-bottom: 5px; }
.th-window.compact .th-row-desc, .th-window.no-desc .th-row-desc { display: none; }
.th-window.compact .th-row-info, .th-window.no-desc .th-row-info { display: inline-flex; }
.th-window.compact .th-card { padding: 10px 12px 6px; }
.th-window.compact .th-nav { width: 58px; padding-left: 8px; padding-right: 8px; }
.th-window.compact .th-nav-label, .th-window.compact .th-nav-section, .th-window.compact .th-nav-count, .th-window.compact .th-nav-btn .th-badge, .th-window.compact .th-nav-profile { display: none; }
.th-window.compact .th-nav-btn { justify-content: center; padding: 9px 0; }
.th-window.compact .th-quick-row { flex-direction: column; }
.th-window.compact .th-quick { font-size: 8.5px; letter-spacing: .2px; height: 24px; }
.th-window.compact .th-row-text { flex-basis: 130px; min-width: 110px; }
.th-window.compact .th-content { padding: 14px 16px 20px; }
.th-window.compact .th-grid { columns: 3 280px; }

/* \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 Controls \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
.th-switch { position: relative; display: inline-flex; cursor: pointer; }
.th-switch input { position: absolute; opacity: 0; width: 0; height: 0; margin: 0; }
.th-switch-track { width: 36px; height: 20px; border-radius: 999px; background: #2a2b3d; transition: background .18s; position: relative; box-shadow: inset 0 0 0 1px rgba(255,255,255,.05); }
.th-switch-thumb { position: absolute; top: 3px; left: 3px; width: 14px; height: 14px; border-radius: 50%; background: #c9cedd; transition: transform .2s var(--th-ease), background .2s; box-shadow: 0 1px 3px rgba(0,0,0,.4); }
.th-switch input:checked + .th-switch-track { background: var(--th-accent); box-shadow: 0 0 10px rgba(var(--th-accent-rgb), .45); }
.th-switch input:checked + .th-switch-track .th-switch-thumb { transform: translateX(16px); background: #fff; }

.th-range-wrap { display: flex; align-items: center; gap: 8px; }
.th-range { -webkit-appearance: none; appearance: none; width: 120px; height: 4px; border-radius: 999px; margin: 0; cursor: pointer; outline: none; background: linear-gradient(90deg, var(--th-accent) var(--fill, 50%), #2a2b3d var(--fill, 50%)); }
.th-range::-webkit-slider-thumb { -webkit-appearance: none; width: 14px; height: 14px; border-radius: 50%; background: #fff; border: 3px solid var(--th-accent); box-shadow: 0 0 0 3px rgba(var(--th-accent-rgb), .18); transition: transform .12s; }
.th-range::-webkit-slider-thumb:hover { transform: scale(1.15); }
.th-range::-moz-range-thumb { width: 10px; height: 10px; border-radius: 50%; background: #fff; border: 3px solid var(--th-accent); }
.th-range-val { min-width: 54px; text-align: right; font-size: 11px; font-weight: 750; color: var(--th-accent-hi); font-family: ui-monospace, monospace; }

.th-select-wrap { position: relative; }
.th-select-wrap::after { content: ""; position: absolute; right: 10px; top: 50%; width: 6px; height: 6px; border-right: 2px solid var(--th-muted); border-bottom: 2px solid var(--th-muted); transform: translateY(-70%) rotate(45deg); pointer-events: none; }
.th-select, .th-input, .th-textarea { height: 30px; border-radius: 8px; border: 1px solid var(--th-line-2); background: var(--th-bg); color: #fff; font-size: 12px; outline: none; transition: border-color .15s, box-shadow .15s; }
.th-select { -webkit-appearance: none; appearance: none; padding: 0 28px 0 10px; min-width: 150px; max-width: 230px; cursor: pointer; }
.th-select option { background: #151521; }
.th-input { width: 190px; padding: 0 10px; }
.th-input-wide { width: 100%; }
.th-textarea { width: 100%; height: auto; padding: 9px 10px; resize: vertical; line-height: 1.45; user-select: text; }
.th-select:focus, .th-input:focus, .th-textarea:focus { border-color: var(--th-accent); box-shadow: 0 0 0 3px rgba(var(--th-accent-rgb), .16); }
.th-textlist { display: flex; flex-direction: column; gap: 5px; }
.th-color-wrap { display: flex; align-items: center; gap: 6px; }
.th-color { width: 30px; height: 26px; padding: 0; border: 1px solid var(--th-line-2); border-radius: 7px; background: none; cursor: pointer; }
.th-color::-webkit-color-swatch-wrapper { padding: 2px; }
.th-color::-webkit-color-swatch { border: none; border-radius: 5px; }
.th-hex { width: 78px; font-family: ui-monospace, monospace; text-transform: lowercase; }

.th-key-wrap { display: flex; align-items: center; gap: 2px; }
.th-keybtn { min-width: 92px; height: 28px; padding: 0 10px; border-radius: 8px; border: 1px solid var(--th-border); background: var(--th-bg); color: var(--th-accent-hi); font-size: 11px; font-weight: 800; letter-spacing: .4px; cursor: pointer; font-family: ui-monospace, monospace; transition: .15s; }
.th-keybtn:hover { background: rgba(var(--th-accent-rgb), .12); }
.th-keybtn.unbound { color: #5f6478; border-color: var(--th-line-2); border-style: dashed; }
.th-keybtn.listening { background: var(--th-accent); color: #fff; border-color: #fff; animation: thPulse 1.1s ease infinite; }
.th-keybtn.conflict { border-color: var(--th-bad); color: #fecaca; box-shadow: 0 0 0 2px rgba(248,113,113,.15); }
@keyframes thPulse { 50% { box-shadow: 0 0 0 4px rgba(var(--th-accent-rgb), .3); } }
.th-key-clear { width: 22px; height: 22px; padding: 0; border: none; border-radius: 6px; background: none; color: var(--th-muted); cursor: pointer; display: grid; place-items: center; opacity: 0; transition: .15s; }
.th-key-clear svg { width: 11px; height: 11px; }
.th-row:hover .th-key-clear { opacity: .7; }
.th-key-clear:hover { opacity: 1 !important; color: var(--th-bad); }
.th-row-key .th-reset { display: none; }
.th-row-key.modified .th-reset { display: grid; }

/* \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 Buttons & bits \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
.th-btn { height: 30px; padding: 0 13px; border-radius: 8px; border: 1px solid transparent; font-size: 12px; font-weight: 700; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 6px; text-decoration: none; white-space: nowrap; transition: filter .15s, background .15s, transform .1s; }
.th-btn:active { transform: translateY(1px); }
.th-btn:disabled { opacity: .45; cursor: not-allowed; }
.th-btn-primary { background: var(--th-accent); color: #fff; box-shadow: 0 4px 14px rgba(var(--th-accent-rgb), .3); }
.th-btn-primary:hover { filter: brightness(1.12); }
.th-btn-secondary { background: var(--th-surface-3); color: var(--th-text); border-color: var(--th-line-2); }
.th-btn-secondary:hover { background: #26263a; }
.th-btn-ghost { height: 26px; padding: 0 10px; font-size: 11px; background: transparent; color: var(--th-text-2); border-color: var(--th-line); }
.th-btn-ghost:hover { background: rgba(255,255,255,.05); color: #fff; }
.th-btn-danger { background: rgba(248,113,113,.14); color: #fecaca; border-color: rgba(248,113,113,.35); }
.th-btn-danger:hover, .th-btn.armed { background: #dc2626; color: #fff; border-color: #ef4444; }
.th-btn-success { background: #16a34a; color: #fff; }
.th-actions { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.th-card-body > .th-actions { margin-top: 10px; }
.th-chip { display: inline-flex; align-items: center; font-size: 10.5px; font-weight: 700; padding: 2px 8px; border-radius: 999px; background: rgba(255,255,255,.05); border: 1px solid var(--th-line); color: var(--th-text-2); white-space: nowrap; }
.th-chip-master, .th-chip-active { color: var(--th-accent-hi); border-color: var(--th-border); background: rgba(var(--th-accent-rgb), .12); }
.th-stats { display: grid; gap: 8px; }
.th-stats-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.th-stats-4 { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.th-stat { background: linear-gradient(180deg, rgba(255,255,255,.025), rgba(0,0,0,.15)); border: 1px solid var(--th-line); border-radius: 10px; padding: 9px 11px; min-width: 0; box-shadow: 0 1px 0 rgba(255,255,255,.04) inset; }
.th-stat-k { font-size: 9.5px; font-weight: 750; letter-spacing: .6px; text-transform: uppercase; color: var(--th-muted); margin-bottom: 3px; }
.th-stat-v { font-size: 14px; font-weight: 800; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.th-mono .th-stat-v { font-family: ui-monospace, monospace; font-size: 12px; color: var(--th-accent-hi); }
.th-presets { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.th-preset { display: flex; flex-direction: column; align-items: flex-start; gap: 3px; padding: 11px 13px; border-radius: 10px; border: 1px solid var(--th-line); background: var(--th-bg); cursor: pointer; text-align: left; transition: .15s; }
.th-preset strong { font-size: 12.5px; color: #fff; }
.th-preset span { font-size: 11px; color: var(--th-muted); }
.th-preset:hover { border-color: var(--th-border); background: rgba(var(--th-accent-rgb), .08); transform: translateY(-1px); }
.th-preset-danger:hover { border-color: rgba(248,113,113,.45); background: rgba(248,113,113,.08); }
.th-log { height: 150px; overflow-y: auto; padding: 8px 10px; border-radius: 9px; border: 1px solid var(--th-line); background: #08080e; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; line-height: 1.55; color: var(--th-text-2); user-select: text; }
.th-log-tall { height: 200px; }
.th-log-time { color: #5f6478; }
.th-log-name { color: var(--th-accent-hi); }
.th-log-self { color: var(--th-good); }
.th-pkt-in { color: #38bdf8; font-weight: 800; }
.th-pkt-out { color: #f59e0b; font-weight: 800; }
.th-empty { padding: 14px; text-align: center; font-size: 12px; color: var(--th-muted); }
.th-empty-big { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 46px 20px; border: 1px dashed var(--th-line-2); border-radius: var(--th-radius); column-span: all; }
.th-empty-big strong { color: #fff; font-size: 14px; }
.th-empty-icon svg { width: 28px; height: 28px; color: #facc15; opacity: .8; }
.th-steps, .th-tips { margin: 10px 0 0; padding-left: 18px; font-size: 12px; line-height: 1.6; color: var(--th-text-2); }
.th-shortcuts { display: grid; grid-template-columns: max-content 1fr; gap: 7px 14px; align-items: center; font-size: 12px; color: var(--th-text-2); }
.th-shortcuts kbd { font-size: 10.5px; padding: 3px 7px; border-radius: 6px; background: var(--th-bg); border: 1px solid var(--th-line-2); color: var(--th-accent-hi); white-space: nowrap; }
.th-update-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.th-update-status { font-size: 12.5px; font-weight: 700; color: var(--th-muted); }
.th-update-status[data-tone="ok"] { color: var(--th-text-2); }
.th-update-status[data-tone="new"] { color: var(--th-good); }
.th-update-status[data-tone="warn"] { color: var(--th-warn); }
.th-kv { display: flex; justify-content: space-between; gap: 10px; padding: 7px 0; font-size: 12.5px; border-top: 1px solid rgba(255,255,255,.035); }
.th-kv:first-child { border-top: none; }
.th-kv span:first-child { color: var(--th-muted); }
.th-link { color: var(--th-accent-hi); text-decoration: none; }
.th-link:hover { text-decoration: underline; }
.th-form { display: flex; flex-direction: column; gap: 10px; }
.th-field { display: flex; flex-direction: column; gap: 5px; }
.th-field-label { font-size: 11px; font-weight: 700; color: var(--th-text-2); }
.th-field .th-select { max-width: 260px; }
.th-select-inline { align-self: flex-start; }
.th-check { display: flex; gap: 8px; align-items: center; font-size: 12px; color: var(--th-text-2); cursor: pointer; }
.th-check input { accent-color: var(--th-accent); }
.th-changelog { display: flex; flex-direction: column; gap: 6px; }
.th-release { border: 1px solid var(--th-line); border-radius: 10px; background: var(--th-bg); padding: 0 12px; }
.th-release summary { display: flex; align-items: center; gap: 10px; padding: 10px 0; cursor: pointer; list-style: none; }
.th-release summary::-webkit-details-marker { display: none; }
.th-release summary::before { content: "\u25B8"; color: var(--th-muted); transition: transform .15s; }
.th-release[open] summary::before { transform: rotate(90deg); }
.th-release-v { font-weight: 850; font-size: 12.5px; color: #fff; }
.th-release-d { font-size: 11px; color: var(--th-muted); }
.th-release ul { margin: 0 0 12px; padding-left: 20px; font-size: 12px; line-height: 1.6; color: var(--th-text-2); user-select: text; }
.th-release li { margin-bottom: 3px; }

/* Multibox */
.th-mb-status { display: flex; align-items: center; gap: 12px; padding: 10px 12px; margin-bottom: 10px; border-radius: 10px; background: var(--th-bg); border: 1px solid var(--th-line); }
.th-mb-dot { width: 12px; height: 12px; border-radius: 50%; background: #4a4f63; flex-shrink: 0; }
.th-mb-dot[data-level="linked"] { background: var(--th-good); box-shadow: 0 0 10px var(--th-good); }
.th-mb-dot[data-level="waiting"], .th-mb-dot[data-level="no-master"] { background: var(--th-warn); animation: thBlink 1.4s ease infinite; }
.th-mb-dot[data-level="unsupported"] { background: var(--th-bad); }
@keyframes thBlink { 50% { opacity: .35; } }
.th-mb-title { font-size: 13px; font-weight: 800; color: #fff; }
.th-mb-detail { font-size: 11.5px; color: var(--th-muted); margin-top: 1px; }
.th-mb-peers { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.th-mb-peers:empty { display: none; }

/* Profiles */
.th-profile-create { display: flex; gap: 8px; margin-bottom: 10px; }
.th-profile-create .th-input { flex: 1; width: auto; }
.th-profiles { display: flex; flex-direction: column; gap: 6px; }
.th-profile { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; padding: 9px 11px; border-radius: 10px; border: 1px solid var(--th-line); background: var(--th-bg); transition: border-color .15s; }
.th-profile.active { border-color: var(--th-border); box-shadow: 0 0 0 1px rgba(var(--th-accent-rgb), .2) inset; }
.th-profile-main { display: flex; flex-direction: column; gap: 2px; min-width: 140px; flex: 1; }
.th-profile-main .th-input { width: 100%; }
.th-profile-name { display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 750; color: #fff; }
.th-profile-meta { font-size: 10.5px; color: var(--th-muted); }

/* \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 Tooltip \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
.th-tooltip { position: fixed; z-index: 100000; max-width: 280px; padding: 7px 10px; border-radius: 8px; background: #1c1c2b; border: 1px solid var(--th-line-2); color: var(--th-text); font-size: 11.5px; line-height: 1.45; box-shadow: 0 10px 30px rgba(0,0,0,.55); pointer-events: none; opacity: 0; transform: translateY(3px); transition: opacity .12s, transform .12s; }
.th-tooltip.show { opacity: 1; transform: none; }

/* \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 HUD \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
.th-hud-layer { position: fixed; inset: 0; pointer-events: none; z-index: 99995; }
.th-hud { position: fixed; top: 0; left: 0; transform-origin: top left; pointer-events: none; color: var(--th-text); background: var(--th-hud-bg); border: 1px solid var(--th-border); border-radius: 13px; box-shadow: 0 12px 32px rgba(0,0,0,.46), 0 1px 0 rgba(255,255,255,.08) inset; backdrop-filter: blur(12px); }
.th-hud.hidden { display: none; }
.th-hud-layer.editing .th-hud { pointer-events: auto; cursor: grab; outline: 1px dashed rgba(var(--th-accent-rgb), .8); outline-offset: 3px; }
.th-hud-layer.editing .th-hud::after { content: attr(data-label); position: absolute; left: 10px; top: -8px; font-size: 9.5px; font-weight: 800; letter-spacing: .6px; text-transform: uppercase; padding: 2px 6px; border-radius: 5px; background: var(--th-accent); color: #fff; white-space: nowrap; }
.th-hud.dragging { cursor: grabbing; box-shadow: 0 0 0 2px var(--th-accent), 0 18px 40px rgba(0,0,0,.6); }
.th-guide { position: fixed; display: none; background: var(--th-accent); box-shadow: 0 0 6px var(--th-accent); opacity: .85; }
.th-guide-x { top: 0; bottom: 0; width: 1px; }
.th-guide-y { left: 0; right: 0; height: 1px; }

.th-hud-status { width: 244px; padding: 10px 12px; }
.th-hud-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
.th-hud-brand { display: flex; align-items: center; gap: 6px; font-size: 11.5px; font-weight: 900; letter-spacing: 1.5px; color: #fff; }
.th-hud-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--th-accent); box-shadow: 0 0 8px var(--th-accent); }
.th-hud-pill { font-size: 9.5px; font-weight: 850; letter-spacing: .7px; padding: 2px 7px; border-radius: 999px; background: rgba(var(--th-accent-rgb), .16); color: var(--th-accent-hi); border: 1px solid var(--th-border); white-space: nowrap; }
.th-hud-pill[data-tone="good"] { background: rgba(74,222,128,.12); color: var(--th-good); border-color: rgba(74,222,128,.35); }
.th-hud-pill[data-tone="warn"] { background: rgba(251,191,36,.12); color: var(--th-warn); border-color: rgba(251,191,36,.35); }
.th-hud-pill[data-tone="bad"] { background: rgba(248,113,113,.12); color: var(--th-bad); border-color: rgba(248,113,113,.35); }
.th-metrics { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px; }
.th-metric { display: flex; flex-direction: column; padding: 4px 6px; border-radius: 7px; background: rgba(255,255,255,.035); min-width: 0; }
.th-metric-k { font-size: 8.5px; font-weight: 800; letter-spacing: .7px; color: var(--th-muted); }
.th-metric-v { font-size: 11.5px; font-weight: 800; color: #fff; font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.th-metric-v[data-tone="good"] { color: var(--th-good); }
.th-metric-v[data-tone="warn"] { color: var(--th-warn); }
.th-metric-v[data-tone="bad"] { color: var(--th-bad); }
.th-hud-coords { margin-top: 7px; font-size: 10.5px; font-weight: 650; color: var(--th-muted); font-family: ui-monospace, monospace; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.th-cd { margin-top: 7px; }
.th-cd-lbl { display: flex; justify-content: space-between; font-size: 9.5px; font-weight: 750; color: var(--th-muted); margin-bottom: 3px; }
.th-cd-bg { height: 4px; border-radius: 999px; background: rgba(255,255,255,.08); overflow: hidden; }
.th-cd-fill { height: 100%; width: 100%; background: var(--th-warn); transition: width .1s linear; }
.th-cd-fill[data-ready="true"] { background: var(--th-accent); box-shadow: 0 0 8px var(--th-accent); }

.th-hud-arraylist { background: transparent; border: none; box-shadow: none; backdrop-filter: none; padding: 2px; }
.th-al { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; }
.th-hud-arraylist.align-right .th-al { align-items: flex-end; }
.th-al-item { position: relative; font-size: 12px; font-weight: 750; color: #fff; padding: 3px 9px 3px 11px; border-radius: 4px; background: var(--th-hud-bg); text-shadow: 0 1px 2px rgba(0,0,0,.6); white-space: nowrap; }
.th-al-item::before { content: ""; position: absolute; left: 0; top: 3px; bottom: 3px; width: 3px; border-radius: 3px; background: var(--th-accent); box-shadow: 0 0 6px var(--th-accent); }
.th-hud-arraylist.align-right .th-al-item { padding: 3px 11px 3px 9px; }
.th-hud-arraylist.align-right .th-al-item::before { left: auto; right: 0; }
.th-al-item.enter { animation: thSlideIn .3s var(--th-ease); }
@keyframes thSlideIn { from { opacity: 0; transform: translateX(-10px); } to { opacity: 1; transform: none; } }
.th-al-empty { font-size: 11px; color: var(--th-muted); padding: 3px 8px; border-radius: 4px; background: var(--th-hud-bg); }

.th-hud-target { width: 270px; padding: 10px 12px; opacity: 0; transition: opacity .18s ease; }
.th-hud-target.visible, .th-hud-layer.editing .th-hud-target { opacity: 1; }
.th-target-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 7px; }
.th-target-name { font-size: 13px; font-weight: 800; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.th-target-bar { position: relative; height: 14px; border-radius: 999px; background: rgba(255,255,255,.08); overflow: hidden; margin-bottom: 7px; }
.th-target-fill { height: 100%; width: 100%; border-radius: 999px; transition: width .12s linear, background .2s; }
.th-target-hp { position: absolute; inset: 0; display: grid; place-items: center; font-size: 9.5px; font-weight: 850; color: #fff; text-shadow: 0 1px 2px rgba(0,0,0,.8); }
.th-target-meta { display: flex; gap: 5px; flex-wrap: wrap; }

.th-hud-keys { display: flex; flex-direction: column; gap: 4px; padding: 6px; background: transparent; border: none; box-shadow: none; backdrop-filter: none; }
.th-ks-row { display: flex; gap: 4px; justify-content: center; }
.th-ks-key { width: 36px; height: 32px; display: grid; place-items: center; border-radius: 8px; background: var(--th-hud-bg); border: 1px solid var(--th-border); color: var(--th-text-2); font-size: 11.5px; font-weight: 800; transition: background .06s, transform .06s; }
.th-ks-key.wide { width: 56px; font-size: 10.5px; }
.th-ks-key.active { background: var(--th-accent); color: #fff; border-color: var(--th-accent-hi); transform: scale(.94); box-shadow: 0 0 10px rgba(var(--th-accent-rgb), .5); }
:host(.perf-mode) .th-hud, :host(.perf-mode) .th-panel { backdrop-filter: none !important; }

/* \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 Toasts \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
.th-toasts { position: fixed; right: 16px; bottom: 166px; display: flex; flex-direction: column; gap: 8px; z-index: 99999; pointer-events: none; }
.th-toast { position: relative; display: flex; gap: 10px; width: 280px; padding: 10px 12px; border-radius: 12px; overflow: hidden; background: rgba(18,18,28,.96); border: 1px solid var(--th-line-2); box-shadow: 0 14px 34px rgba(0,0,0,.5); opacity: 0; transform: translateX(24px); transition: opacity .22s var(--th-ease), transform .22s var(--th-ease); pointer-events: auto; cursor: pointer; }
.th-toast.show { opacity: 1; transform: none; }
.th-toast-icon { width: 22px; height: 22px; flex-shrink: 0; border-radius: 7px; display: grid; place-items: center; font-size: 12px; font-weight: 900; color: #fff; background: var(--th-accent); }
.th-toast-success .th-toast-icon { background: #16a34a; }
.th-toast-warning .th-toast-icon { background: #d97706; }
.th-toast-error .th-toast-icon { background: #dc2626; }
.th-toast-body { min-width: 0; }
.th-toast-title { font-size: 12.5px; font-weight: 800; color: #fff; margin-bottom: 1px; }
.th-toast-desc { font-size: 11.5px; line-height: 1.4; color: var(--th-text-2); word-wrap: break-word; }
.th-toast-bar { position: absolute; left: 0; bottom: 0; height: 2px; width: 100%; background: var(--th-accent); transform-origin: left; animation: thToastBar linear forwards; opacity: .7; }
.th-toast-warning .th-toast-bar { background: var(--th-warn); }
.th-toast-error .th-toast-bar { background: var(--th-bad); }
@keyframes thToastBar { from { transform: scaleX(1); } to { transform: scaleX(0); } }

@media (max-width: 760px) {
  .th-hide-sm { display: none; }
  .th-header-pills { display: none; }
}
`
  );

  // src/ui/toast.ts
  var GLYPH = { info: "i", success: "\u2713", warning: "!", error: "\xD7" };
  var MAX_TOASTS = 5;
  var Toasts = class {
    container;
    constructor(root) {
      this.container = h("div", { class: "th-toasts", "aria-live": "polite" });
      root.appendChild(this.container);
    }
    show(type, title, desc, duration = 3e3) {
      while (this.container.childElementCount >= MAX_TOASTS) this.container.firstElementChild?.remove();
      const bar = h("div", { class: "th-toast-bar" });
      bar.style.animationDuration = `${duration}ms`;
      const card2 = h(
        "div",
        { class: `th-toast th-toast-${type}`, role: "status" },
        h("div", { class: "th-toast-icon", text: GLYPH[type] }),
        h("div", { class: "th-toast-body" }, h("div", { class: "th-toast-title", text: title }), h("div", { class: "th-toast-desc", text: desc })),
        bar
      );
      const dismiss = () => {
        card2.classList.remove("show");
        setTimeout(() => card2.remove(), 220);
      };
      card2.addEventListener("click", dismiss);
      this.container.appendChild(card2);
      requestAnimationFrame(() => card2.classList.add("show"));
      setTimeout(dismiss, duration);
    }
  };

  // src/ui/tooltip.ts
  var Tooltip = class {
    constructor(root) {
      this.root = root;
      this.el = h("div", { class: "th-tooltip", role: "tooltip" });
      root.appendChild(this.el);
      root.addEventListener("pointerover", (e) => this.onOver(e));
      root.addEventListener("pointerout", (e) => this.onOut(e));
      root.addEventListener("focusin", (e) => this.onOver(e));
      root.addEventListener("focusout", () => this.hide());
      root.addEventListener("pointerdown", () => this.hide());
    }
    root;
    el;
    timer = null;
    current = null;
    findTarget(e) {
      const path = e.composedPath();
      for (const n of path) {
        if (n instanceof HTMLElement && n.dataset.tip) return n;
        if (n === this.root) break;
      }
      return null;
    }
    onOver(e) {
      const target = this.findTarget(e);
      if (!target || target === this.current) return;
      this.current = target;
      if (this.timer) clearTimeout(this.timer);
      this.timer = setTimeout(() => this.show(target), 380);
    }
    onOut(e) {
      const to = e.relatedTarget;
      if (this.current && to && this.current.contains(to)) return;
      this.hide();
    }
    show(target) {
      const text2 = target.dataset.tip;
      if (!text2 || !target.isConnected) return;
      this.el.textContent = text2;
      this.el.classList.add("show");
      const r = target.getBoundingClientRect();
      const tw = this.el.offsetWidth;
      const th = this.el.offsetHeight;
      let x = r.left + r.width / 2 - tw / 2;
      let y = r.top - th - 8;
      if (y < 6) y = r.bottom + 8;
      x = Math.max(6, Math.min(window.innerWidth - tw - 6, x));
      this.el.style.left = `${Math.round(x)}px`;
      this.el.style.top = `${Math.round(y)}px`;
    }
    hide() {
      if (this.timer) clearTimeout(this.timer);
      this.timer = null;
      this.current = null;
      this.el.classList.remove("show");
    }
  };

  // src/ui/index.ts
  var ThalorUI = class {
    constructor(opts) {
      this.opts = opts;
      this.atmosphere = new Atmosphere(opts.getSettings);
    }
    opts;
    host = null;
    shadow = null;
    menu = null;
    hud = null;
    toasts = null;
    atmosphere;
    keys = new KeyCapture();
    persistTimer = null;
    syncQueued = false;
    get settings() {
      return this.opts.getSettings();
    }
    init() {
      if (typeof document === "undefined") return;
      this.host = document.createElement("div");
      this.host.id = "thalor-shadow-host";
      this.host.style.cssText = "position:fixed;inset:0;width:0;height:0;z-index:99990;pointer-events:none;";
      document.body.appendChild(this.host);
      this.shadow = this.host.attachShadow({ mode: "open" });
      const style = document.createElement("style");
      style.textContent = STYLES;
      this.shadow.appendChild(style);
      this.applyTheme();
      this.atmosphere.mount();
      this.hud = new HudManager2(this.shadow, {
        state: this.opts.state,
        protocol: this.opts.protocol,
        getSettings: this.opts.getSettings,
        persist: () => this.persistNow()
      });
      this.toasts = new Toasts(this.shadow);
      this.menu = new ThalorMenu(this.shadow, this.panelContext(), this.controlContext(), {
        onOpenChange: (open) => {
          this.opts.state.menuOpen = open;
          this.hud?.setEditing(open);
        }
      });
      new Tooltip(this.shadow);
      window.addEventListener("keydown", (e) => {
        if (this.menu?.handleKey(e)) e.preventDefault();
      });
      this.syncAllUi();
      setInterval(() => this.tick(), 140);
      setTimeout(() => {
        const key = formatKey(this.settings.keybinds.toggleMenu || "Escape");
        this.notify("info", `Thalor v${VERSION}`, `New menu! Press ${key} to open it, / to search.`, 3600);
      }, 1100);
    }
    // ───────────────────────── contexts ─────────────────────────
    controlContext() {
      return {
        get: (path) => getByPath(this.settings, path),
        set: (path, value, o) => this.setSetting(path, value, o?.transient ?? false),
        getDefault: (path) => getByPath(DEFAULT_SETTINGS, path),
        isFavorite: (path) => this.settings.ui.favorites.includes(path),
        toggleFavorite: (path) => {
          const favs = this.settings.ui.favorites;
          const i = favs.indexOf(path);
          if (i >= 0) favs.splice(i, 1);
          else favs.push(path);
          this.commit();
        },
        keybindConflicts: (id) => {
          const code = this.settings.keybinds[id];
          if (!code) return [];
          return KEYBIND_DEFS.filter((k) => k.id !== id && this.settings.keybinds[k.id] === code).map((k) => k.label);
        },
        keys: this.keys
      };
    }
    panelContext() {
      return {
        api: this.opts.api,
        state: this.opts.state,
        protocol: this.opts.protocol,
        multibox: this.opts.multibox,
        profiles: this.opts.profiles,
        getSettings: this.opts.getSettings,
        setSetting: (path, value) => this.setSetting(path, value, false),
        commit: () => this.commit(),
        applySettings: (next) => this.applySettings(next),
        resetAllSettings: this.opts.resetAllSettings,
        notify: (type, title, desc, ms) => this.notify(type, title, desc, ms),
        checkForUpdate: async () => {
          const res = await this.opts.onCheckUpdate();
          this.showUpdateStatus(res);
          return res;
        },
        resetHudPositions: () => this.hud?.resetPositions(),
        openTab: (id) => this.openTab(id)
      };
    }
    // ───────────────────────── settings plumbing ─────────────────────────
    persistNow() {
      if (this.persistTimer) clearTimeout(this.persistTimer);
      this.persistTimer = null;
      this.opts.persistSettings();
    }
    persistSoon() {
      if (this.persistTimer) clearTimeout(this.persistTimer);
      this.persistTimer = setTimeout(() => this.persistNow(), 250);
    }
    /** Writes one setting and runs its side effects. */
    setSetting(path, value, transient = false) {
      setByPath(this.settings, path, value);
      if (path.startsWith("multibox.")) this.opts.multibox.syncChannel();
      if (path === "debug.logPackets") {
        if (value) this.opts.api.debugger.start();
        else this.opts.api.debugger.stop();
      }
      if (path === "visuals.theme") this.applyTheme();
      if (transient) {
        this.persistSoon();
        this.queueSync();
      } else {
        this.persistNow();
        this.syncAllUi();
      }
    }
    commit() {
      this.persistNow();
      this.syncAllUi();
    }
    queueSync() {
      if (this.syncQueued) return;
      this.syncQueued = true;
      requestAnimationFrame(() => {
        this.syncQueued = false;
        this.syncAllUi();
      });
    }
    /** Replaces the whole settings object (profile load, import, reset) and re-applies everything. */
    applySettings(next) {
      this.opts.replaceSettings(next);
      this.persistNow();
      this.applyTheme();
      this.opts.multibox.syncChannel();
      if (next.debug.logPackets) this.opts.api.debugger.start();
      else this.opts.api.debugger.stop();
      this.syncAllUi();
    }
    // ───────────────────────── public API (index.ts) ─────────────────────────
    applyTheme() {
      const theme = this.host ? applyThemeVars(this.host, this.settings.visuals.theme) : null;
      if (theme) this.opts.api.theme.setCustomCrosshair("none", theme.hi, 12);
    }
    notify(type, title, desc, duration = 3e3) {
      if (!this.settings.misc.notifications) return;
      this.toasts?.show(type, title, desc, duration);
    }
    showUpdateStatus(res) {
      this.opts.state.updateStatus = res;
      this.menu?.showUpdate(res);
      if (res.updateAvailable && res.remoteVersion) {
        this.notify("info", `Update available: v${res.remoteVersion}`, "Open the Thalor menu to install it.", 5e3);
      }
    }
    toggleMenu() {
      this.menu?.setOpen(!this.menu.isOpen);
    }
    /** The Toggle Menu key: closes an active search first, otherwise toggles the menu. */
    handleToggleMenuKey() {
      if (this.menu?.isOpen && this.menu.consumeEscape()) return;
      this.toggleMenu();
    }
    openTab(tab) {
      this.menu?.setOpen(true);
      this.menu?.openTab(tab);
    }
    get isCapturingKey() {
      return this.keys.isActive;
    }
    /** Feed raw keydown codes; returns true when a keybind capture consumed it. */
    handleCaptureKey(code) {
      return this.keys.handleKey(code);
    }
    /** Feed raw mousedown; returns true when a keybind capture consumed it. */
    handleCaptureMouse(button2, path) {
      return this.keys.handleMouse(button2, path);
    }
    syncAllUi() {
      if (!this.host) return;
      const s = this.settings;
      this.host.classList.toggle("perf-mode", s.visuals.performanceMode);
      this.menu?.syncAll();
      this.hud?.layout();
      this.atmosphere.sync();
    }
    tick() {
      if (typeof document !== "undefined" && document.hidden) return;
      this.hud?.update();
      this.menu?.update();
    }
  };

  // src/updater.ts
  var UPDATE_RAW_URL = "https://raw.githubusercontent.com/watispro1/Thalor-for-sploop.io/main/thalor.user.js";
  function parseUserscriptVersion(source) {
    const match = source.match(/\/\/\s*@version\s+([0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?)(?:\+[0-9A-Za-z.-]+)?\s*$/m);
    return match ? match[1] : null;
  }
  function parseSemver(version) {
    const identifier = "(?:0|[1-9]\\d*|(?=[0-9A-Za-z-]*[A-Za-z-])[0-9A-Za-z-]+)";
    const match = version.match(new RegExp(`^(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)(?:-(${identifier}(?:\\.${identifier})*))?(?:\\+[0-9A-Za-z.-]+)?$`));
    if (!match) return null;
    return {
      major: Number(match[1]),
      minor: Number(match[2]),
      patch: Number(match[3]),
      prerelease: match[4]?.split(".") ?? []
    };
  }
  function compareSemver(a, b) {
    const left = parseSemver(a);
    const right = parseSemver(b);
    if (!left || !right) return 0;
    for (const key of ["major", "minor", "patch"]) {
      if (left[key] !== right[key]) return left[key] > right[key] ? 1 : -1;
    }
    if (left.prerelease.length === 0 || right.prerelease.length === 0) {
      if (left.prerelease.length !== right.prerelease.length) return left.prerelease.length === 0 ? 1 : -1;
      return 0;
    }
    const len = Math.max(left.prerelease.length, right.prerelease.length);
    for (let i = 0; i < len; i++) {
      const l = left.prerelease[i];
      const r = right.prerelease[i];
      if (l === void 0 || r === void 0) return l === void 0 ? -1 : 1;
      if (l === r) continue;
      const lNumeric = /^\d+$/.test(l);
      const rNumeric = /^\d+$/.test(r);
      if (lNumeric && rNumeric) return Number(l) > Number(r) ? 1 : -1;
      if (lNumeric !== rNumeric) return lNumeric ? -1 : 1;
      return l > r ? 1 : -1;
    }
    return 0;
  }
  async function checkForUpdates(currentVersion, fetchImpl = fetch, timeoutMs = 8e3) {
    const checkedAt = Date.now();
    const controller = typeof AbortController === "undefined" ? null : new AbortController();
    const timeout = controller && timeoutMs > 0 ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      const res = await fetchImpl(`${UPDATE_RAW_URL}?t=${checkedAt}`, { cache: "no-store", signal: controller?.signal });
      if (!res.ok) {
        return {
          checkedAt,
          currentVersion,
          remoteVersion: null,
          updateAvailable: false,
          downloadUrl: UPDATE_RAW_URL,
          error: `HTTP ${res.status}`
        };
      }
      const text2 = await res.text();
      const remoteVersion = parseUserscriptVersion(text2.slice(0, 1500));
      if (!remoteVersion) {
        return {
          checkedAt,
          currentVersion,
          remoteVersion: null,
          updateAvailable: false,
          downloadUrl: UPDATE_RAW_URL,
          error: "Could not parse @version"
        };
      }
      return {
        checkedAt,
        currentVersion,
        remoteVersion,
        updateAvailable: compareSemver(remoteVersion, currentVersion) > 0,
        downloadUrl: UPDATE_RAW_URL
      };
    } catch (err) {
      return {
        checkedAt,
        currentVersion,
        remoteVersion: null,
        updateAvailable: false,
        downloadUrl: UPDATE_RAW_URL,
        error: err instanceof Error ? err.message : "Network error"
      };
    } finally {
      if (timeout) clearTimeout(timeout);
    }
  }

  // src/index.ts
  function isTyping() {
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
    return tag === "INPUT" || tag === "TEXTAREA" || el.isContentEditable;
  }
  function bootstrap() {
    const api = createSploopAPI({
      namespace: STORAGE_NAMESPACE,
      packetFormat: "binary",
      maxPps: 0,
      commandPrefix: "!",
      autoMountUi: false
    });
    const state = createInitialState();
    let settings = loadSettings(api.storage);
    const getSettings = () => settings;
    const persist = () => saveSettings(api.storage, settings);
    if (settings.debug.logPackets) {
      api.debugger.start();
    }
    const profiles = new ProfileStore(api.storage);
    let ui;
    let combat;
    const notify = (type, title, desc, ms) => {
      ui?.notify(type, title, desc, ms);
    };
    const protocol = new SploopProtocolAdapter({
      api,
      state,
      getSettings,
      notify,
      onCombatTick: () => combat?.tick()
    });
    protocol.install();
    const multibox = new MultiboxManager({ state, getSettings, protocol, notify });
    protocol.setMultiboxHooks({
      onMove: (mask) => multibox.broadcastMove(mask),
      onAim: (angle) => multibox.broadcastAim(angle),
      onAttack: (angle, active) => multibox.broadcastAttack(angle, active),
      onPlace: (itemType, angle) => multibox.broadcastPlace(itemType, angle),
      onHat: (hatId) => multibox.broadcastHat(hatId),
      onChat: (text2) => multibox.broadcastChat(text2)
    });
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
      onCheckUpdate: runUpdateCheck
    });
    let slaveFollowAccum = 0;
    api.createMod("thalor-core", "Thalor", VERSION).description("Modular Sploop.io utility, combat & modder-debug client").onTick((dt) => {
      state.stats.fps = api.loop.getFps();
      slaveFollowAccum += dt;
      if (slaveFollowAccum >= 0.12) {
        slaveFollowAccum = 0;
        multibox.tickSlaveFollow();
      }
    }).onRender(() => {
      try {
        overlay.render();
      } catch (err) {
        console.warn("[Thalor] Overlay render error:", err);
      }
    }).register();
    setInterval(() => {
      if (!settings.misc.antiAfk || !state.player.alive) return;
      if (Date.now() - state.flags.lastInputTime > 25e3) {
        protocol.sendAngle(state.mouse.angle + (Math.random() - 0.5) * 0.25);
      }
    }, 1e4);
    const runPresetCmd = (raw) => {
      const name = raw?.toLowerCase();
      if (name === "balanced" || name === "rage" || name === "legit") {
        applyPreset(settings, name);
        persist();
        ui.syncAllUi();
        notify("info", "Preset", `Switched to ${name} via chat command.`, 2500);
      }
    };
    const runThemeCmd = (raw) => {
      const name = raw?.toLowerCase();
      if (name && name in THEMES) {
        settings.visuals.theme = name;
        persist();
        ui.applyTheme();
        ui.syncAllUi();
        notify("info", "Theme", `Theme changed to ${THEMES[name].name}.`, 2500);
      }
    };
    const runMultiboxCmd = (raw) => {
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
      const b = getBiomeAt(state.player.y);
      notify("info", "Location", `x: ${Math.round(state.player.x)}, y: ${Math.round(state.player.y)} (${b})`, 3e3);
    };
    const runZoomCmd = (raw) => {
      const val = raw?.toLowerCase();
      if (!val || val === "reset") {
        state.zoom.target = 1;
      } else {
        const n = parseFloat(val);
        if (!Number.isNaN(n)) state.zoom.target = Math.max(1, Math.min(1.8, n));
      }
      notify("info", "Camera Zoom", `Target zoom: ${Math.round(state.zoom.target * 100)}%`, 2e3);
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
    const runProfileCmd = (raw) => {
      const list = profiles.list();
      const arg = (raw ?? "").trim();
      if (!arg) {
        notify("warning", "Profile", list.length ? `Usage: //profile <name | 1-${list.length}>` : "No profiles yet. Create one in Menu > Profiles.", 3e3);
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
      notify("info", `Thalor v${VERSION} (${mode})`, `FPS: ${state.stats.fps} \u2022 Ping: ${state.stats.ping}ms \u2022 PPS: ${state.stats.pps}`, 3500);
    };
    const runBotCmd = (raw, name) => {
      const sub = raw?.toLowerCase() || "spawn";
      if (sub === "stop" || sub === "despawn" || sub === "clear") {
        multibox.despawnAllBots();
        notify("info", "Multibox Bot", "Despawned all in-tab bots.", 2e3);
        return;
      }
      multibox.spawnBot(sub === "spawn" ? name : raw);
    };
    const runHelpCmd = () => {
      notify("info", "Thalor Commands", "//preset | //profile | //status | //theme | //multibox | //bot | //update | //coords | //zoom | //debug | //bug", 5e3);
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
    api.commands.register({ name: "profile", permission: "self", description: "Load a profile by name or number", handler: (args) => runProfileCmd(args.join(" ")) });
    api.commands.register({ name: "status", permission: "self", description: "Show status summary", handler: () => runStatusCmd() });
    api.commands.register({ name: "help", permission: "self", description: "List commands", handler: () => runHelpCmd() });
    const dispatchThalorCommand = (rawText) => {
      const trimmed = rawText.trim();
      const prefix = trimmed.startsWith("//") ? "//" : trimmed.startsWith("!") ? "!" : null;
      if (!prefix) return false;
      const [cmdRaw, ...args] = trimmed.slice(prefix.length).trim().split(/\s+/);
      const cmd = (cmdRaw || "").toLowerCase();
      if (cmd === "preset") {
        runPresetCmd(args[0]);
        return true;
      }
      if (cmd === "theme") {
        runThemeCmd(args[0]);
        return true;
      }
      if (cmd === "multibox") {
        runMultiboxCmd(args[0]);
        return true;
      }
      if (cmd === "bot") {
        runBotCmd(args[0], args[1]);
        return true;
      }
      if (cmd === "update") {
        runUpdateCmd();
        return true;
      }
      if (cmd === "coords") {
        runCoordsCmd();
        return true;
      }
      if (cmd === "zoom") {
        runZoomCmd(args[0]);
        return true;
      }
      if (cmd === "debug") {
        runDebugCmd();
        return true;
      }
      if (cmd === "bug") {
        runBugCmd();
        return true;
      }
      if (cmd === "profile") {
        runProfileCmd(args.join(" "));
        return true;
      }
      if (cmd === "status") {
        runStatusCmd();
        return true;
      }
      if (cmd === "help") {
        runHelpCmd();
        return true;
      }
      return false;
    };
    protocol.setOutgoingChatCommandHandler(dispatchThalorCommand);
    api.start();
    installSpinningSpikesHook(getSettings);
    multibox.syncChannel();
    const bullspamHeld = /* @__PURE__ */ new Set();
    const bullspamPress = (src) => {
      bullspamHeld.add(src);
      combat.startBullspam();
    };
    const bullspamRelease = (src) => {
      if (!bullspamHeld.delete(src)) return;
      if (bullspamHeld.size === 0) combat.stopBullspam();
    };
    const triggerBindDown = (code, isRepeat) => {
      state.flags.lastInputTime = Date.now();
      const kb2 = settings.keybinds;
      if (code === kb2.toggleMenu && !isRepeat) {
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
      if (code === kb2.primary) {
        state.mainWeapon = ItemSlot.PRIMARY;
        protocol.selectSlot(ItemSlot.PRIMARY, true);
        return false;
      }
      if (code === kb2.secondary && hasSecondaryWeapon(state)) {
        state.mainWeapon = ItemSlot.SECONDARY;
        protocol.selectSlot(ItemSlot.SECONDARY, true);
        return false;
      }
      let handled = false;
      if (code === kb2.spike) {
        combat.startMacro("spike", () => protocol.place(ItemSlot.SPIKE), () => combat.getPlacementInterval());
        handled = true;
      }
      if (code === kb2.trap) {
        combat.startMacro("trap", () => protocol.place(ItemSlot.TRAP), () => combat.getPlacementInterval());
        handled = true;
      }
      if (code === kb2.windmill) {
        combat.startMacro("windmill", () => protocol.place(ItemSlot.WINDMILL), () => combat.getPlacementInterval());
        handled = true;
      }
      if (code === kb2.wall) {
        combat.startMacro("wall", () => protocol.place(ItemSlot.WALL), () => combat.getPlacementInterval());
        handled = true;
      }
      if (code === kb2.platform) {
        combat.startMacro("platform", () => protocol.place(ItemSlot.PLATFORM), () => 80);
        handled = true;
      }
      if (code === kb2.turret) {
        combat.startMacro("turret", () => protocol.place(ItemSlot.TURRET), () => 120);
        handled = true;
      }
      if (code === kb2.spawn) {
        combat.startMacro("spawn", () => protocol.place(ItemSlot.SPAWN), () => 150);
        handled = true;
      }
      if (code === kb2.heal) {
        combat.startMacro("heal", () => protocol.place(ItemSlot.FOOD), () => 75);
        handled = true;
      }
      if (handled) return true;
      if (isRepeat) return false;
      if (code === kb2.fastBreak && !state.flags.fastBreaking) {
        state.flags.fastBreaking = true;
        protocol.equipHat(Hats.DEMOLIST, true, false);
        const breakSlot = getBreakSlot(state, settings);
        protocol.selectSlot(breakSlot, true);
        protocol.attack(state.mouse.angle);
        return true;
      }
      if (code === kb2.spikeInsta) {
        combat.executeSpikeInsta();
        return true;
      }
      if (code === kb2.spikeCircle) {
        combat.executeSpikeCircle();
        return true;
      }
      if (code === kb2.autoAttack) {
        state.flags.autoAttackOn = !state.flags.autoAttackOn;
        protocol.autoAttack(state.flags.autoAttackOn);
        return true;
      }
      const hatMap = [
        [kb2.hatUnequip, Hats.UNEQUIP],
        [kb2.hatBush, Hats.BUSH],
        [kb2.hatBerserker, Hats.BERSERKER],
        [kb2.hatJungle, Hats.JUNGLE],
        [kb2.hatCrystal, Hats.CRYSTAL],
        [kb2.hatSpike, Hats.SPIKE_GEAR],
        [kb2.hatImmunity, Hats.IMMUNITY],
        [kb2.hatBoost, Hats.BOOST],
        [kb2.hatApple, Hats.APPLE],
        [kb2.hatScuba, Hats.SCUBA],
        [kb2.hatHood, Hats.HOOD],
        [kb2.hatDemolist, Hats.DEMOLIST],
        [kb2.hatPumpkin, Hats.PUMPKIN]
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
    const triggerBindUp = (code) => {
      if (code === "Space") {
        bullspamRelease("space");
      }
      const kb2 = settings.keybinds;
      let placedMacro = false;
      if (code === kb2.spike) {
        combat.stopMacro("spike");
        placedMacro = true;
      }
      if (code === kb2.trap) {
        combat.stopMacro("trap");
        placedMacro = true;
      }
      if (code === kb2.windmill) {
        combat.stopMacro("windmill");
        placedMacro = true;
      }
      if (code === kb2.wall) {
        combat.stopMacro("wall");
        placedMacro = true;
      }
      if (code === kb2.platform) {
        combat.stopMacro("platform");
        placedMacro = true;
      }
      if (code === kb2.turret) {
        combat.stopMacro("turret");
        placedMacro = true;
      }
      if (code === kb2.spawn) {
        combat.stopMacro("spawn");
        placedMacro = true;
      }
      if (code === kb2.heal) {
        combat.stopMacro("heal");
        placedMacro = true;
      }
      if (placedMacro && !state.flags.fastBreaking && !combat.isTrapped()) {
        protocol.restoreWeapon(true);
        protocol.sendAngle(state.mouse.angle);
      }
      if (code === kb2.fastBreak && state.flags.fastBreaking) {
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
      const isScrollableUiTarget = (e) => {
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
        { passive: true }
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
    window.Thalor = {
      version: VERSION,
      api,
      state,
      getSettings,
      protocol,
      combat,
      multibox,
      overlay,
      ui,
      checkForUpdates: runUpdateCheck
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
})();
