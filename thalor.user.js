// ==UserScript==
// @name         Thalor [Sploop.io]
// @namespace    https://github.com/watispro1/Thalor-for-sploop.io
// @version      1.2.0
// @description  Thalor — Advanced Sploop.io utility & combat client inspired by Dsync Client and Lovey Mod
// @author       watispro1
// @match        *://sploop.io/*
// @icon         https://sploop.io/img/ui/favicon.png
// @run-at       document-start
// @grant        none
// @license      MIT
// @downloadURL  https://raw.githubusercontent.com/watispro1/Thalor-for-sploop.io/main/thalor.user.js
// @updateURL    https://raw.githubusercontent.com/watispro1/Thalor-for-sploop.io/main/thalor.user.js
// ==/UserScript==

/*
 * Thalor [Sploop.io] v1.2.0
 * Repository: https://github.com/watispro1/Thalor-for-sploop.io
 * License: MIT
 *
 * Inspired by and built upon concepts from:
 * - Dsync Client [Sploop.io] by Murka007 (MIT)
 * - Lovey Mod by Ilyax, Bianos, Emre (MIT)
 */

(function () {
    "use strict";

    const VERSION = "1.2.0";
    const STORAGE_KEY = "Thalor_Sploop_Settings_v1";
    const HAT_COOLDOWN_MS = 1500;

    // =========================================================================
    // In-Game Changelog Data
    // =========================================================================

    const CHANGELOG = [
        {
            version: "1.2.0",
            date: "2026-12-23",
            changes: [
                "Fixed weapon selection & upgrade bug: stopped sending slot indices as weapon IDs on SELECT_BY_ID; now tracks your real itemBar from SPAWN and outgoing UPGRADE/SELECT packets",
                "Fixed secondary-weapon glitches when no secondary is unlocked yet (Fast Break, Auto Break Trap, Musket Sync, and weapon restore now safely fall back to Primary)",
                "Moved entire Thalor UI (Menu, Status HUD, Target HUD, Toasts) into an isolated Shadow DOM so Sploop.io's global CSS can never distort or break the UI",
                "Redesigned Menu, Status HUD, Target HUD, and Radar layout & positioning (Target HUD top-center, Radar bottom-right, no overlap with game hotbar or leaderboard)",
                "Added error boundaries around packet handling, combat tick, and overlay rendering for crash-proof stability",
            ],
        },
        {
            version: "1.1.0",
            date: "2026-12-23",
            changes: [
                "Added enemy velocity tracking & predictive aim lead for Musket Sync and Spike Insta",
                "Added Hat Cooldown Tracker (1.5s) with live HUD progress bar and smart hat-swap gating",
                "Added Auto Scuba (river detection), Equip Last Hat on Spawn, Auto Bed, and Auto Accept Clan",
                "Added Placement Modes (Standard, Triple Spread, Enemy-Aimed) for macros",
                "Added live Corner Radar / Minimap showing enemies, teammates, traps, and spikes",
                "Added Mouse Button keybind support (RMB / MMB / MB4 / MB5)",
                "Added Draggable Status HUD & Target HUD (positions saved automatically) + live FPS counter",
                "Added 5 Accent Theme Presets, Instant Menu Search bar, Quick Playstyle Presets, and Changelog tab",
            ],
        },
        {
            version: "1.0.0",
            date: "2026-12-23",
            changes: [
                "Initial release of Thalor [Sploop.io] combining Dsync Client & Lovey Mod features",
                "Tab-based menu UI with Keybinds, Combat, Visuals, Misc, and Credits",
                "Auto Heal, Anti-Sync, Auto Break Trap, Auto Placer, Auto Replacer, Musket/Naginata Sync, Auto Mill, Fast Break, Spike Insta, Legit Mode",
                "Status HUD, ArrayList, Target HUD, Tracers, Spinning Spikes, Night Mode, PPS Guard, JSON Export/Import",
            ],
        },
    ];

    // =========================================================================
    // Theme Presets
    // =========================================================================

    const THEMES = {
        violet: { name: "Obsidian Violet", accent: "#8b5cf6", hi: "#c4b5fd", border: "rgba(167, 139, 250, 0.30)" },
        crimson: { name: "Crimson Blood", accent: "#ef4444", hi: "#fca5a5", border: "rgba(248, 113, 113, 0.30)" },
        cyan: { name: "Cyber Cyan", accent: "#06b6d4", hi: "#67e8f9", border: "rgba(34, 211, 238, 0.30)" },
        emerald: { name: "Emerald Matrix", accent: "#10b981", hi: "#6ee7b7", border: "rgba(52, 211, 153, 0.30)" },
        gold: { name: "Solar Gold", accent: "#f59e0b", hi: "#fcd34d", border: "rgba(251, 191, 36, 0.30)" },
    };

    // =========================================================================
    // Protocol Constants (Sploop.io WebSocket Packet IDs, Hats, Items)
    // =========================================================================

    const ServerPacket = {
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
        SPAWN: 35,
    };

    const ClientPacket = {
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
        KICK: 25,
    };

    const Hats = {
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
    };

    const HAT_NAMES = {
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
    };

    const ItemType = {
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
        TURRET: 10,
    };

    // Known Sploop.io weapon IDs mapped to PRIMARY (0) or SECONDARY (1)
    const PRIMARY_WEAPON_IDS = new Set([0, 1, 2, 3, 13, 17, 28, 30, 31, 57]);
    const SECONDARY_WEAPON_IDS = new Set([4, 11, 15, 26, 27, 50]);

    const EntityType = {
        PLAYER: 0,
        SPIKE: 2,
        TRAP: 6,
        HARD_SPIKE: 7,
        WOOD_SPIKE: 17,
    };

    // =========================================================================
    // Default Settings & Persistence
    // =========================================================================

    const DEFAULT_SETTINGS = {
        keybinds: {
            primary: "Digit1",
            secondary: "Digit2",
            heal: "KeyQ",
            wall: "KeyE",
            spike: "KeyV",
            windmill: "KeyN",
            trap: "KeyF",
            platform: "KeyH",
            turret: "KeyR",
            spawn: "KeyP",
            fastBreak: "KeyK",
            spikeInsta: "KeyO",
            autoAttack: "",
            toggleMenu: "Escape",
            hatUnequip: "KeyX",
            hatBush: "",
            hatBerserker: "KeyB",
            hatJungle: "KeyJ",
            hatCrystal: "KeyC",
            hatSpike: "KeyT",
            hatImmunity: "KeyI",
            hatBoost: "ShiftLeft",
            hatApple: "",
            hatScuba: "KeyG",
            hatHood: "KeyU",
            hatDemolist: "KeyZ",
        },
        combat: {
            autoHeal: true,
            antiSync: true,
            autoBreakTrap: false,
            antiTrapRing: true,
            autoPlacer: false,
            autoReplacer: false,
            autoBreakMyObj: false,
            musketSync: false,
            naginataSync: false,
            predictiveAim: true,
            autoMill: false,
            autoBed: false,
            autoScuba: false,
            equipLastHat: true,
            placementCps: 25,
            placementMode: "standard",
            legitMode: false,
            legitAutoHeal: false,
            placeAssist: false,
        },
        visuals: {
            theme: "violet",
            statusHud: true,
            arrayList: true,
            targetHud: true,
            radar: true,
            enemyTracers: false,
            teammateTracers: false,
            tracerInfo: true,
            enemyColor: "#ff4d6d",
            teammateColor: "#4ade80",
            rainbowTracers: false,
            visualAim: false,
            leadIndicator: true,
            customCrosshair: false,
            spinningSpikes: true,
            spikeSpinSpeed: 2,
            nightMode: false,
            cleanUi: true,
            menuTransparency: false,
            hudPos: { x: 14, y: 14 },
            targetPos: { x: null, y: null },
        },
        misc: {
            killChat: false,
            killMessage: "{KILL} down! GG {NAME}",
            autoChat: false,
            autoChatMessages: ["Thalor Client", "GG", "", ""],
            autoSpawn: false,
            autoAcceptClan: false,
            ppsGuard: true,
            maxPps: 500,
            notifications: true,
        },
    };

    const Storage = {
        load() {
            try {
                const raw = localStorage.getItem(STORAGE_KEY);
                if (!raw) return structuredCloneSafe(DEFAULT_SETTINGS);
                const parsed = JSON.parse(raw);
                return deepMerge(structuredCloneSafe(DEFAULT_SETTINGS), parsed);
            } catch {
                return structuredCloneSafe(DEFAULT_SETTINGS);
            }
        },
        save(data) {
            try {
                localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
            } catch (e) {
                console.warn("[Thalor] Failed to save settings:", e);
            }
        },
        reset() {
            localStorage.removeItem(STORAGE_KEY);
            return structuredCloneSafe(DEFAULT_SETTINGS);
        },
    };

    function structuredCloneSafe(obj) {
        return JSON.parse(JSON.stringify(obj));
    }

    function deepMerge(target, source) {
        if (!source || typeof source !== "object") return target;
        for (const key of Object.keys(target)) {
            if (!(key in source)) continue;
            if (
                target[key] &&
                typeof target[key] === "object" &&
                !Array.isArray(target[key]) &&
                source[key] &&
                typeof source[key] === "object" &&
                !Array.isArray(source[key])
            ) {
                deepMerge(target[key], source[key]);
            } else {
                target[key] = source[key];
            }
        }
        return target;
    }

    let Settings = Storage.load();

    // =========================================================================
    // Math & Utility Helpers
    // =========================================================================

    const Utils = {
        dist(a, b) {
            if (!a || !b) return Infinity;
            return Math.hypot(b.x - a.x, b.y - a.y);
        },
        distXY(x1, y1, x2, y2) {
            return Math.hypot(x2 - x1, y2 - y1);
        },
        angle(from, to) {
            if (!from || !to) return 0;
            return Math.atan2(to.y - from.y, to.x - from.x);
        },
        angleXY(x1, y1, x2, y2) {
            return Math.atan2(y2 - y1, x2 - x1);
        },
        predictPosition(target, projectileSpeed = 26) {
            if (!target) return null;
            const vx = target.vx || 0;
            const vy = target.vy || 0;
            const d = this.dist(State.player, target);
            const t = Math.min(18, d / Math.max(1, projectileSpeed));
            return {
                x: target.x + vx * t,
                y: target.y + vy * t,
            };
        },
        predictedAngle(target, projectileSpeed = 26) {
            if (!target) return State.mouse.angle;
            if (!Settings.combat.predictiveAim) return this.angle(State.player, target);
            const pred = this.predictPosition(target, projectileSpeed);
            return this.angleXY(State.player.x, State.player.y, pred.x, pred.y);
        },
        encodeAngle(rad) {
            const norm = ((rad + Math.PI) * 65535) / (Math.PI * 2);
            const val = Math.round(norm) & 65535;
            return [val & 255, (val >> 8) & 255];
        },
        random(min, max) {
            if (Number.isInteger(min) && Number.isInteger(max)) {
                return Math.floor(Math.random() * (max - min + 1) + min);
            }
            return Math.random() * (max - min) + min;
        },
        formatKey(code) {
            if (!code) return "NONE";
            if (code.startsWith("Mouse")) {
                const idx = code.slice(5);
                const map = { 0: "LMB", 1: "MMB", 2: "RMB", 3: "MB4", 4: "MB5" };
                return map[idx] || `M${idx}`;
            }
            return code
                .replace(/^Key/, "")
                .replace(/^Digit/, "")
                .replace(/^Numpad/, "NUM ")
                .replace(/^Arrow/, "ARR ")
                .replace("ShiftLeft", "L-SHIFT")
                .replace("ShiftRight", "R-SHIFT")
                .replace("ControlLeft", "L-CTRL")
                .replace("ControlRight", "R-CTRL")
                .replace("AltLeft", "L-ALT")
                .replace("AltRight", "R-ALT")
                .replace("Escape", "ESC")
                .toUpperCase();
        },
        isTyping() {
            const el = document.activeElement;
            if (el) {
                if (el.id === "thalor-shadow-host") {
                    const shadowActive = el.shadowRoot?.activeElement;
                    if (shadowActive && (shadowActive.tagName === "INPUT" || shadowActive.tagName === "TEXTAREA")) {
                        return true;
                    }
                }
                const tag = el.tagName;
                if (tag === "INPUT" || tag === "TEXTAREA" || el.isContentEditable) return true;
            }
            const chatWrap = document.getElementById("chat-wrapper");
            if (chatWrap && chatWrap.style.display === "block") return true;
            return false;
        },
        isInRiver(y) {
            return y >= 4550 && y <= 5450;
        },
    };

    // =========================================================================
    // Game State & WebSocket Interception
    // =========================================================================

    const State = {
        ws: null,
        connected: false,
        entities: new Map(),
        nearestEnemy: null,
        enemiesList: [],
        teammatesList: [],
        clanMembers: new Set(),
        mainWeapon: ItemType.PRIMARY,
        itemBar: {
            primary: 0,
            secondary: -1,
        },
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
            lastHatEquipTime: 0,
        },
        mouse: {
            x: window.innerWidth / 2,
            y: window.innerHeight / 2,
            angle: 0,
        },
        stats: {
            cps: 0,
            pps: 0,
            ping: 0,
            fps: 60,
            cpsTimestamps: [],
            ppsTimestamps: [],
            frameTimestamps: [],
        },
        flags: {
            breakingTrap: false,
            trapId: null,
            fastBreaking: false,
            autoAttackOn: false,
            inRiverScuba: false,
            preScubaHat: 0,
            bedPlacedThisLife: false,
            hitSyncCooldown: false,
            shotSyncCooldown: false,
            healCooldown: false,
            antiSyncCooldown: false,
            autoPlacerCooldown: false,
            autoMillCooldown: false,
            autoChatCooldown: false,
            autoChatIndex: 0,
            healthWarned: false,
            ppsWarned: false,
            lastMoveX: 0,
            lastMoveY: 0,
            lastTickTime: performance.now(),
        },
        menuOpen: false,
        hslHue: 0,
    };

    function pruneTimestamps(arr, windowMs = 1000) {
        const cutoff = performance.now() - windowMs;
        while (arr.length && arr[0] < cutoff) arr.shift();
        return arr.length;
    }

    function recordOwnedWeapon(itemId) {
        if (typeof itemId !== "number" || itemId < 0) return;
        if (PRIMARY_WEAPON_IDS.has(itemId)) {
            State.itemBar.primary = itemId;
        } else if (SECONDARY_WEAPON_IDS.has(itemId)) {
            State.itemBar.secondary = itemId;
        }
    }

    function hasSecondaryWeapon() {
        return State.itemBar.secondary !== -1;
    }

    const PacketManager = {
        encoder: new TextEncoder(),

        send(bytes) {
            if (!State.ws || State.ws.readyState !== WebSocket.OPEN) return false;
            const currentPps = pruneTimestamps(State.stats.ppsTimestamps);
            if (Settings.misc.ppsGuard && currentPps >= Settings.misc.maxPps) {
                if (!State.flags.ppsWarned) {
                    State.flags.ppsWarned = true;
                    UI.notify("warning", "PPS Guard", "Packet rate throttled to prevent server kick.", 2500);
                    setTimeout(() => { State.flags.ppsWarned = false; }, 3000);
                }
                return false;
            }
            try {
                State.ws._thalorSend(new Uint8Array(bytes));
                State.stats.ppsTimestamps.push(performance.now());
                State.stats.pps = State.stats.ppsTimestamps.length;
                return true;
            } catch {
                return false;
            }
        },

        // Selects a hotbar slot by ItemType (0..10) safely without corrupting weapon IDs
        selectSlot(slotType) {
            if (slotType === ItemType.SECONDARY && !hasSecondaryWeapon()) {
                slotType = ItemType.PRIMARY;
            }
            if (slotType === ItemType.PRIMARY && State.itemBar.primary >= 0) {
                if (State.player.weapon === State.itemBar.primary) return;
                this.send([ClientPacket.SELECT_BY_ID, State.itemBar.primary]);
                return;
            }
            if (slotType === ItemType.SECONDARY && State.itemBar.secondary >= 0) {
                if (State.player.weapon === State.itemBar.secondary) return;
                this.send([ClientPacket.SELECT_BY_ID, State.itemBar.secondary]);
                return;
            }
            this.send([ClientPacket.SELECT_ITEM, slotType]);
        },

        restoreWeapon() {
            const slot = State.mainWeapon === ItemType.SECONDARY && hasSecondaryWeapon()
                ? ItemType.SECONDARY
                : ItemType.PRIMARY;
            this.selectSlot(slot);
        },

        attack(angleRad) {
            const [lo, hi] = Utils.encodeAngle(angleRad);
            this.send([ClientPacket.ATTACK, lo, hi]);
        },

        stopAttack() {
            this.send([ClientPacket.STOP_ATTACK]);
        },

        hit(angleRad) {
            this.attack(angleRad);
            this.stopAttack();
        },

        hatReady() {
            return performance.now() - State.player.lastHatEquipTime >= HAT_COOLDOWN_MS;
        },

        hatCooldownProgress() {
            const elapsed = performance.now() - State.player.lastHatEquipTime;
            return Math.max(0, Math.min(1, elapsed / HAT_COOLDOWN_MS));
        },

        equipHat(hatId, force = false) {
            if (hatId === undefined || hatId === null) return false;
            if (!force && State.player.currentHat === hatId) return false;
            if (!force && !this.hatReady()) return false;

            if (State.player.currentHat !== hatId) {
                State.player.previousHat = State.player.currentHat;
            }
            if (hatId !== Hats.UNEQUIP && hatId !== Hats.DEMOLIST && hatId !== Hats.SCUBA) {
                State.player.savedHat = hatId;
            }
            this.send([ClientPacket.HAT, hatId]);
            State.player.currentHat = hatId;
            State.player.lastHatEquipTime = performance.now();
            return true;
        },

        chat(text) {
            if (!text) return;
            const encoded = this.encoder.encode(String(text).slice(0, 35));
            this.send([ClientPacket.CHAT, ...encoded]);
        },

        autoAttack(enable) {
            this.send([ClientPacket.AUTO_ATTACK, enable ? 1 : 0]);
        },

        acceptClanRequest(accept = 1) {
            this.send([ClientPacket.ACCEPT_DECLINE, accept ? 1 : 0]);
        },

        place(itemType, angleRad) {
            let dir = typeof angleRad === "number" ? angleRad : State.mouse.angle;
            if (
                typeof angleRad !== "number" &&
                Settings.combat.placementMode === "enemy" &&
                !Settings.combat.legitMode &&
                State.nearestEnemy &&
                itemType !== ItemType.FOOD &&
                itemType !== ItemType.WINDMILL
            ) {
                dir = Utils.angle(State.player, State.nearestEnemy);
            }

            const recordClick = () => {
                State.stats.cpsTimestamps.push(performance.now());
                State.stats.cps = pruneTimestamps(State.stats.cpsTimestamps);
            };

            if (Settings.combat.legitMode) {
                if (!Settings.combat.placeAssist && itemType !== ItemType.FOOD) return;
                this.selectSlot(itemType);
                const delay = Utils.random(45, 105);
                setTimeout(() => {
                    this.hit(dir);
                    this.restoreWeapon();
                    recordClick();
                }, delay);
                return;
            }

            this.selectSlot(itemType);
            this.hit(dir);
            if (
                Settings.combat.placementMode === "double" &&
                (itemType === ItemType.SPIKE || itemType === ItemType.TRAP || itemType === ItemType.WALL)
            ) {
                this.hit(dir + 0.52);
                this.hit(dir - 0.52);
            }
            this.restoreWeapon();
            recordClick();
        },
    };

    // Inspect outgoing game packets to stay 100% in sync with user weapon/upgrade choices
    function observeOutgoingPacket(data) {
        try {
            let bytes = null;
            if (data instanceof Uint8Array) bytes = data;
            else if (data instanceof ArrayBuffer) bytes = new Uint8Array(data);
            else if (ArrayBuffer.isView(data)) bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
            if (!bytes || bytes.length < 2) return;

            const pktId = bytes[0];
            const val = bytes[1];

            if (pktId === ClientPacket.UPGRADE) {
                recordOwnedWeapon(val);
                if (PRIMARY_WEAPON_IDS.has(val)) State.mainWeapon = ItemType.PRIMARY;
                else if (SECONDARY_WEAPON_IDS.has(val)) State.mainWeapon = ItemType.SECONDARY;
            } else if (pktId === ClientPacket.SELECT_BY_ID) {
                recordOwnedWeapon(val);
                if (PRIMARY_WEAPON_IDS.has(val)) State.mainWeapon = ItemType.PRIMARY;
                else if (SECONDARY_WEAPON_IDS.has(val)) State.mainWeapon = ItemType.SECONDARY;
            } else if (pktId === ClientPacket.SELECT_ITEM) {
                if (val === ItemType.PRIMARY || val === ItemType.SECONDARY) {
                    State.mainWeapon = val;
                }
            }
        } catch {
            // Never block outgoing game packets
        }
    }

    // Hook WebSocket at document-start
    const NativeWebSocketSend = WebSocket.prototype.send;
    WebSocket.prototype._thalorSend = NativeWebSocketSend;
    WebSocket.prototype.send = function (data) {
        if (State.ws !== this) {
            State.ws = this;
            State.connected = true;
            attachSocketListeners(this);
        }
        observeOutgoingPacket(data);
        return NativeWebSocketSend.call(this, data);
    };

    function attachSocketListeners(ws) {
        ws.addEventListener("message", (event) => {
            try {
                handleServerMessage(event.data);
            } catch (err) {
                console.warn("[Thalor] Packet handler error:", err);
            }
        });
        ws.addEventListener("close", () => {
            if (State.ws === ws) {
                State.connected = false;
                State.ws = null;
                State.entities.clear();
                State.nearestEnemy = null;
                State.enemiesList = [];
                State.teammatesList = [];
                State.player.alive = false;
            }
        });
    }

    function parsePacket(raw) {
        if (typeof raw === "string") {
            try {
                const parsed = JSON.parse(raw);
                if (Array.isArray(parsed)) {
                    return { isString: true, type: parsed[0], data: parsed };
                }
            } catch {
                return null;
            }
            return null;
        }
        if (raw instanceof ArrayBuffer) {
            const bytes = new Uint8Array(raw);
            return { isString: false, type: bytes[0], data: bytes };
        }
        return null;
    }

    function isAlly(entity) {
        if (!entity) return false;
        if (entity.id === State.player.id) return true;
        if (State.player.team && entity.team && entity.team === State.player.team) return true;
        if (State.clanMembers.has(entity.sid) || State.clanMembers.has(entity.id)) return true;
        return false;
    }

    function handleServerMessage(raw) {
        const pkt = parsePacket(raw);
        if (!pkt) return;
        const { type, data } = pkt;

        switch (type) {
            case ServerPacket.SPAWN: {
                State.player.alive = true;
                State.player.health = 100;
                State.player.id = data[1];
                if (typeof data[2] === "string") State.player.name = data[2];

                // Reset item bar & populate from spawn items list if provided
                State.itemBar.primary = 0;
                State.itemBar.secondary = -1;
                State.mainWeapon = ItemType.PRIMARY;
                if (Array.isArray(data[4])) {
                    for (const id of data[4]) recordOwnedWeapon(id);
                }

                State.flags.breakingTrap = false;
                State.flags.trapId = null;
                State.flags.healthWarned = false;
                State.flags.inRiverScuba = false;
                State.flags.bedPlacedThisLife = false;

                if (Settings.combat.equipLastHat && State.player.savedHat) {
                    setTimeout(() => {
                        if (State.player.alive) PacketManager.equipHat(State.player.savedHat, true);
                    }, 300);
                }
                if (Settings.combat.autoBed && !Settings.combat.legitMode) {
                    setTimeout(() => {
                        if (State.player.alive && !State.flags.bedPlacedThisLife) {
                            State.flags.bedPlacedThisLife = true;
                            PacketManager.place(ItemType.SPAWN, State.mouse.angle + Math.PI);
                        }
                    }, 600);
                }
                break;
            }

            case ServerPacket.REQUEST_RECEIVED: {
                if (Settings.misc.autoAcceptClan) {
                    PacketManager.acceptClanRequest(1);
                    UI.notify("info", "Clan", "Auto-accepted incoming clan request.", 2000);
                }
                break;
            }

            case ServerPacket.JOIN_CREATE_CLAN:
            case ServerPacket.UPDATE_CLAN: {
                State.clanMembers.clear();
                for (let i = 2; i < data.length; i++) {
                    State.clanMembers.add(data[i]);
                }
                break;
            }

            case ServerPacket.DELETE_CLAN: {
                State.clanMembers.clear();
                break;
            }

            case ServerPacket.DIED: {
                State.player.alive = false;
                State.player.deaths++;
                State.player.kills = 0;
                State.player.age = 0;
                State.itemBar.primary = 0;
                State.itemBar.secondary = -1;
                State.mainWeapon = ItemType.PRIMARY;
                State.flags.breakingTrap = false;
                State.flags.inRiverScuba = false;
                if (Settings.misc.autoSpawn) {
                    setTimeout(() => {
                        const playBtn = document.getElementById("play");
                        if (playBtn) playBtn.click();
                    }, 350);
                }
                break;
            }

            case ServerPacket.PLAYER_STATS: {
                if (!pkt.isString && data.length >= 5) {
                    const xp = Math.max(0, data[1] | (data[2] << 8) | (data[3] << 16) | (data[4] << 24));
                    State.player.age = Math.floor(Math.pow(Math.log(1 + xp), 2.4) / 13);
                }
                break;
            }

            case ServerPacket.KILLED: {
                State.player.kills++;
                if (Settings.misc.killChat && !Settings.combat.legitMode) {
                    const victimName = State.nearestEnemy?.name || "player";
                    const msg = (Settings.misc.killMessage || "{KILL} down!")
                        .replace(/\{KILL\}/g, String(State.player.kills))
                        .replace(/\{NAME\}/g, victimName);
                    PacketManager.chat(msg);
                }
                break;
            }

            case ServerPacket.PING: {
                if (typeof data[1] === "number") {
                    State.stats.ping = data[1];
                }
                break;
            }

            case ServerPacket.MOVE_UPDATE: {
                if (pkt.isString) break;
                processEntityUpdate(data);
                break;
            }
        }
    }

    function processEntityUpdate(bytes) {
        const now = performance.now();
        const dtTicks = Math.max(0.5, (now - State.flags.lastTickTime) / 100);
        State.flags.lastTickTime = now;

        State.nearestEnemy = null;
        State.enemiesList = [];
        State.teammatesList = [];

        let closestDist = Infinity;

        for (let i = 1; i + 18 < bytes.length; i += 19) {
            const entityType = bytes[i];
            const sid = bytes[i + 1];
            const id = bytes[i + 2] | (bytes[i + 3] << 8);
            const x = bytes[i + 4] | (bytes[i + 5] << 8);
            const y = bytes[i + 6] | (bytes[i + 7] << 8);
            const flags = bytes[i + 8];
            const dir = (bytes[i + 9] / 255) * (Math.PI * 2) - Math.PI;
            const weapon = bytes[i + 10];
            const hat = bytes[i + 11];
            const team = bytes[i + 12];
            const health = (bytes[i + 13] / 255) * 100;

            if (flags & 2) {
                const oldEntity = State.entities.get(id);
                if (
                    Settings.combat.autoReplacer &&
                    !Settings.combat.legitMode &&
                    oldEntity &&
                    isAlly(oldEntity) &&
                    State.nearestEnemy &&
                    Utils.dist(State.player, State.nearestEnemy) < 300
                ) {
                    const replaceAngle = Utils.angleXY(State.player.x, State.player.y, x, y);
                    PacketManager.place(ItemType.TRAP, replaceAngle);
                }
                if (id === State.flags.trapId) {
                    PacketManager.equipHat(Hats.CRYSTAL, true);
                    State.flags.trapId = null;
                    State.flags.breakingTrap = false;
                }
                State.entities.delete(id);
                continue;
            }

            const existing = State.entities.get(id) || {};
            const prevX = typeof existing.x === "number" ? existing.x : x;
            const prevY = typeof existing.y === "number" ? existing.y : y;
            const rawVx = (x - prevX) / dtTicks;
            const rawVy = (y - prevY) / dtTicks;
            const vx = typeof existing.vx === "number" ? existing.vx * 0.6 + rawVx * 0.4 : rawVx;
            const vy = typeof existing.vy === "number" ? existing.vy * 0.6 + rawVy * 0.4 : rawVy;

            const updated = Object.assign(existing, {
                type: entityType,
                sid,
                id,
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
            });
            State.entities.set(id, updated);

            if (id === State.player.id) {
                State.player.x = x;
                State.player.y = y;
                State.player.dir = dir;
                State.player.weapon = weapon;
                recordOwnedWeapon(weapon);
                State.player.hat = hat;
                State.player.currentHat = hat;
                State.player.team = team;
                State.player.health = health;
                State.player.sid = sid;
            } else if (entityType === EntityType.PLAYER) {
                if (isAlly(updated)) {
                    State.teammatesList.push(updated);
                } else {
                    State.enemiesList.push(updated);
                    const d = Utils.dist(State.player, updated);
                    if (d < closestDist) {
                        closestDist = d;
                        State.nearestEnemy = updated;
                    }
                }
            }
        }

        try {
            runCombatTick();
        } catch (err) {
            console.warn("[Thalor] Combat tick error:", err);
        }
    }

    // =========================================================================
    // Combat & Automation Engine
    // =========================================================================

    function runCombatTick() {
        if (!State.player.alive) return;

        const enemy = State.nearestEnemy;
        const nearDist = enemy ? Utils.dist(State.player, enemy) : Infinity;
        const nearAngle = enemy ? Utils.angle(State.player, enemy) : State.mouse.angle;
        const hp = State.player.health;
        const isLegit = Settings.combat.legitMode;

        // 1. Auto Heal (Rage & Legit)
        if (isLegit) {
            if (Settings.combat.legitAutoHeal && hp < 55 && !State.flags.healCooldown) {
                State.flags.healCooldown = true;
                const delay = Utils.random(65, 130);
                setTimeout(() => {
                    PacketManager.place(ItemType.FOOD, State.mouse.angle);
                    setTimeout(() => { State.flags.healCooldown = false; }, 120);
                }, delay);
            }
        } else {
            if (Settings.combat.autoHeal && hp < 100 && !State.flags.healCooldown) {
                State.flags.healCooldown = true;
                const dmg = 100 - hp;
                let delay = 105;
                if (dmg >= 70) delay = Math.max(15, 100 - dmg);
                else if (dmg >= 40) delay = 70;
                setTimeout(() => {
                    PacketManager.place(ItemType.FOOD, State.mouse.angle);
                    setTimeout(() => { State.flags.healCooldown = false; }, 60);
                }, delay);
            } else if (hp === 100) {
                State.flags.healthWarned = false;
            } else if (hp < 100 && !Settings.combat.autoHeal && !State.flags.healthWarned) {
                State.flags.healthWarned = true;
                UI.notify("warning", "Auto Heal Off", "Auto Heal is currently disabled.", 3500);
            }
        }

        // 2. Auto Scuba
        if (Settings.combat.autoScuba && !State.flags.breakingTrap && !State.flags.fastBreaking) {
            const inRiver = Utils.isInRiver(State.player.y);
            if (inRiver && !State.flags.inRiverScuba && State.player.currentHat !== Hats.SCUBA) {
                State.flags.preScubaHat = State.player.currentHat || State.player.savedHat || Hats.CRYSTAL;
                if (PacketManager.equipHat(Hats.SCUBA)) {
                    State.flags.inRiverScuba = true;
                }
            } else if (!inRiver && State.flags.inRiverScuba) {
                if (PacketManager.equipHat(State.flags.preScubaHat || Hats.CRYSTAL)) {
                    State.flags.inRiverScuba = false;
                }
            }
        }

        if (isLegit) return;

        // 3. Anti-Sync / Anti-Insta
        if (Settings.combat.antiSync && enemy && nearDist <= 185 && !State.flags.antiSyncCooldown) {
            if (hp <= 55) {
                State.flags.antiSyncCooldown = true;
                PacketManager.place(ItemType.FOOD, State.mouse.angle);
                if (hp <= 45) {
                    PacketManager.place(ItemType.FOOD, State.mouse.angle);
                }
                UI.notify("warning", "Anti-Sync", "Blocked potential insta-kill burst!", 1800);
                setTimeout(() => { State.flags.antiSyncCooldown = false; }, 240);
            }
        }

        // 4. Auto Break Trap + Anti-Trap Ring
        if (Settings.combat.autoBreakTrap) {
            let enemyTrap = null;
            let lethalSpike = null;

            for (const ent of State.entities.values()) {
                if (isAlly(ent)) continue;
                const d = Utils.dist(State.player, ent);
                if (ent.type === EntityType.TRAP && d < 65) {
                    enemyTrap = ent;
                } else if (
                    (ent.type === EntityType.SPIKE ||
                        ent.type === EntityType.HARD_SPIKE ||
                        ent.type === EntityType.WOOD_SPIKE) &&
                    d < 105
                ) {
                    lethalSpike = ent;
                }
            }

            if (enemyTrap) {
                const targetObj = lethalSpike || enemyTrap;
                const breakAngle = Utils.angle(State.player, targetObj);
                State.flags.trapId = enemyTrap.id;

                if (!State.flags.breakingTrap) {
                    State.flags.breakingTrap = true;
                    PacketManager.equipHat(Hats.DEMOLIST, true);
                    UI.notify(
                        lethalSpike ? "warning" : "info",
                        "Auto Break",
                        lethalSpike ? "Breaking enemy spike first, then trap!" : "Breaking enemy trap...",
                        1800
                    );
                }

                if (Settings.combat.antiTrapRing && enemy && nearDist < 220) {
                    PacketManager.place(ItemType.TRAP, nearAngle);
                    PacketManager.place(ItemType.SPIKE, nearAngle + 0.55);
                }

                const breakSlot = !Settings.combat.musketSync && hasSecondaryWeapon()
                    ? ItemType.SECONDARY
                    : ItemType.PRIMARY;
                PacketManager.selectSlot(breakSlot);
                PacketManager.hit(breakAngle);
                PacketManager.restoreWeapon();
            } else if (State.flags.breakingTrap) {
                State.flags.breakingTrap = false;
                State.flags.trapId = null;
                PacketManager.equipHat(Hats.CRYSTAL, true);
            }
        }

        // 5. Naginata / Melee Sync
        if (
            Settings.combat.naginataSync &&
            enemy &&
            enemy.health <= 65 &&
            nearDist <= 165 &&
            !State.flags.hitSyncCooldown
        ) {
            State.flags.hitSyncCooldown = true;
            PacketManager.selectSlot(ItemType.PRIMARY);
            PacketManager.equipHat(Hats.BERSERKER, true);
            PacketManager.hit(nearAngle);
            setTimeout(() => { PacketManager.equipHat(Hats.CRYSTAL, true); }, 350);
            setTimeout(() => { State.flags.hitSyncCooldown = false; }, 700);
        }

        // 6. Musket Sync (only when a secondary weapon is owned)
        if (
            Settings.combat.musketSync &&
            hasSecondaryWeapon() &&
            enemy &&
            enemy.health <= 49 &&
            nearDist <= 950 &&
            !State.flags.shotSyncCooldown
        ) {
            State.flags.shotSyncCooldown = true;
            const aimDir = Utils.predictedAngle(enemy, 28);
            PacketManager.selectSlot(ItemType.SECONDARY);
            PacketManager.hit(aimDir);
            PacketManager.restoreWeapon();
            setTimeout(() => { State.flags.shotSyncCooldown = false; }, 1400);
        }

        // 7. Auto Placer
        if (
            Settings.combat.autoPlacer &&
            enemy &&
            nearDist <= 200 &&
            !State.flags.breakingTrap &&
            !State.flags.autoPlacerCooldown
        ) {
            State.flags.autoPlacerCooldown = true;
            let enemyInMyTrap = false;
            for (const ent of State.entities.values()) {
                if (ent.type === EntityType.TRAP && isAlly(ent) && Utils.dist(ent, enemy) < 60) {
                    enemyInMyTrap = true;
                    break;
                }
            }
            if (enemyInMyTrap) {
                PacketManager.place(ItemType.SPIKE, nearAngle + Utils.random(-0.45, 0.45));
                PacketManager.place(ItemType.TRAP, nearAngle);
            } else {
                PacketManager.place(ItemType.TRAP, nearAngle);
            }
            setTimeout(() => { State.flags.autoPlacerCooldown = false; }, Math.max(40, 1000 / Settings.combat.placementCps));
        }

        // 8. Auto Break My Obj (when safe)
        if (Settings.combat.autoBreakMyObj && nearDist >= 480 && !State.flags.breakingTrap) {
            for (const ent of State.entities.values()) {
                if (!isAlly(ent)) continue;
                const isTrapOrSpike =
                    ent.type === EntityType.TRAP ||
                    ent.type === EntityType.SPIKE ||
                    ent.type === EntityType.HARD_SPIKE ||
                    ent.type === EntityType.WOOD_SPIKE;
                if (isTrapOrSpike && Utils.dist(State.player, ent) <= 150) {
                    const ang = Utils.angle(State.player, ent);
                    PacketManager.selectSlot(hasSecondaryWeapon() ? ItemType.SECONDARY : ItemType.PRIMARY);
                    PacketManager.hit(ang);
                    PacketManager.restoreWeapon();
                    break;
                }
            }
        }

        // 9. Auto Mill
        if (Settings.combat.autoMill && !State.flags.autoMillCooldown) {
            const moved = Utils.distXY(State.player.x, State.player.y, State.flags.lastMoveX, State.flags.lastMoveY);
            if (moved > 85) {
                State.flags.autoMillCooldown = true;
                const backAngle = Utils.angleXY(State.player.x, State.player.y, State.flags.lastMoveX, State.flags.lastMoveY);
                State.flags.lastMoveX = State.player.x;
                State.flags.lastMoveY = State.player.y;
                PacketManager.place(ItemType.WINDMILL, backAngle);
                setTimeout(() => { State.flags.autoMillCooldown = false; }, 350);
            }
        }

        // 10. Auto Chat
        if (Settings.misc.autoChat && !State.flags.autoChatCooldown) {
            const msgs = Settings.misc.autoChatMessages.filter((m) => m && m.trim().length > 0);
            if (msgs.length > 0) {
                State.flags.autoChatCooldown = true;
                PacketManager.chat(msgs[State.flags.autoChatIndex % msgs.length]);
                State.flags.autoChatIndex++;
                setTimeout(() => { State.flags.autoChatCooldown = false; }, 2200);
            }
        }
    }

    function executeSpikeInsta() {
        if (Settings.combat.legitMode || !State.player.alive) return;
        const target = State.nearestEnemy;
        const dir = target ? Utils.predictedAngle(target, 35) : State.mouse.angle;
        PacketManager.equipHat(Hats.BERSERKER, true);
        PacketManager.selectSlot(ItemType.PRIMARY);
        PacketManager.hit(dir);
        setTimeout(() => {
            PacketManager.place(ItemType.SPIKE, dir);
            PacketManager.equipHat(Hats.CRYSTAL, true);
        }, 55);
    }

    // =========================================================================
    // Dynamic Macro Repeater System
    // =========================================================================

    const ActiveMacros = new Map();

    function startMacro(id, action, getIntervalMs) {
        if (ActiveMacros.has(id)) return;
        action();
        const timer = setInterval(() => {
            if (!ActiveMacros.has(id)) return;
            action();
        }, Math.max(16, getIntervalMs()));
        ActiveMacros.set(id, timer);
    }

    function stopMacro(id) {
        const timer = ActiveMacros.get(id);
        if (timer !== undefined) {
            clearInterval(timer);
            ActiveMacros.delete(id);
        }
    }

    function stopAllMacros() {
        for (const [id, timer] of ActiveMacros.entries()) {
            clearInterval(timer);
            ActiveMacros.delete(id);
        }
    }

    function getPlacementInterval() {
        const cps = Math.max(1, Math.min(60, Number(Settings.combat.placementCps) || 25));
        return Math.round(1000 / cps);
    }

    // =========================================================================
    // Spinning Spikes Canvas Hook
    // =========================================================================

    const SPIKE_IMAGE_PATTERNS = ["hard_spike.png", "spike.png", "wood_spike.png"];
    const NativeDrawImage = CanvasRenderingContext2D.prototype.drawImage;

    CanvasRenderingContext2D.prototype.drawImage = function (img, ...args) {
        if (
            Settings.visuals.spinningSpikes &&
            this.canvas &&
            this.canvas.id === "game-canvas" &&
            img instanceof HTMLImageElement &&
            img.src &&
            SPIKE_IMAGE_PATTERNS.some((p) => img.src.includes(p))
        ) {
            let x, y, w, h;
            if (args.length === 2) {
                [x, y] = args;
                w = img.width;
                h = img.height;
            } else if (args.length === 4) {
                [x, y, w, h] = args;
            } else if (args.length === 8) {
                [, , , , x, y, w, h] = args;
            } else {
                return NativeDrawImage.apply(this, [img, ...args]);
            }

            const speed = Number(Settings.visuals.spikeSpinSpeed) || 2;
            const rot = ((performance.now() / 1000) * speed) % (Math.PI * 2);
            this.save();
            this.translate(x + w / 2, y + h / 2);
            this.rotate(rot);
            NativeDrawImage.call(this, img, -w / 2, -h / 2, w, h);
            this.restore();
            return;
        }
        return NativeDrawImage.apply(this, [img, ...args]);
    };

    // =========================================================================
    // Visuals Overlay Renderer (Tracers, Aim Line, Lead Dot, Crosshair, Radar)
    // =========================================================================

    let overlayCanvas = null;
    let overlayCtx = null;

    function createOverlayCanvas() {
        overlayCanvas = document.createElement("canvas");
        overlayCanvas.id = "thalor-overlay-canvas";
        overlayCanvas.style.cssText =
            "position:fixed;top:0;left:0;width:100vw;height:100vh;pointer-events:none;z-index:2;";
        document.body.appendChild(overlayCanvas);
        overlayCtx = overlayCanvas.getContext("2d");

        const resize = () => {
            overlayCanvas.width = window.innerWidth;
            overlayCanvas.height = window.innerHeight;
        };
        resize();
        window.addEventListener("resize", resize);

        const renderLoop = () => {
            State.stats.frameTimestamps.push(performance.now());
            State.stats.fps = pruneTimestamps(State.stats.frameTimestamps);
            try {
                renderOverlay();
            } catch (err) {
                console.warn("[Thalor] Overlay render error:", err);
            }
            requestAnimationFrame(renderLoop);
        };
        requestAnimationFrame(renderLoop);
    }

    function renderOverlay() {
        if (!overlayCtx || !overlayCanvas) return;
        const w = overlayCanvas.width;
        const h = overlayCanvas.height;
        overlayCtx.clearRect(0, 0, w, h);

        if (!State.player.alive) return;

        const cx = w / 2;
        const cy = h / 2;
        State.hslHue = (State.hslHue + 1.5) % 360;
        const rainbowColor = `hsl(${State.hslHue}, 90%, 62%)`;
        const theme = THEMES[Settings.visuals.theme] || THEMES.violet;

        if (Settings.visuals.enemyTracers && State.enemiesList.length > 0) {
            overlayCtx.save();
            overlayCtx.lineWidth = 2;
            const color = Settings.visuals.rainbowTracers ? rainbowColor : Settings.visuals.enemyColor;
            overlayCtx.strokeStyle = color;
            overlayCtx.font = "700 11px Inter, Segoe UI, sans-serif";
            overlayCtx.textAlign = "center";

            for (const enemy of State.enemiesList) {
                const dx = enemy.x - State.player.x;
                const dy = enemy.y - State.player.y;
                const sx = cx + dx;
                const sy = cy + dy;

                overlayCtx.beginPath();
                overlayCtx.moveTo(cx, cy);
                overlayCtx.lineTo(sx, sy);
                overlayCtx.stroke();

                if (Settings.visuals.tracerInfo) {
                    const dist = Math.round(Math.hypot(dx, dy));
                    const hp = Math.round(enemy.health || 0);
                    const mx = cx + dx * 0.5;
                    const my = cy + dy * 0.5;
                    overlayCtx.fillStyle = "rgba(15,15,24,0.82)";
                    overlayCtx.fillRect(mx - 36, my - 10, 72, 16);
                    overlayCtx.fillStyle = color;
                    overlayCtx.fillText(`${dist}px | ${hp}HP`, mx, my + 2);
                }
            }
            overlayCtx.restore();
        }

        if (Settings.visuals.leadIndicator && State.nearestEnemy) {
            const pred = Utils.predictPosition(State.nearestEnemy, 28);
            const px = cx + (pred.x - State.player.x);
            const py = cy + (pred.y - State.player.y);
            overlayCtx.save();
            overlayCtx.strokeStyle = theme.hi;
            overlayCtx.fillStyle = theme.accent;
            overlayCtx.lineWidth = 2;
            overlayCtx.beginPath();
            overlayCtx.arc(px, py, 6, 0, Math.PI * 2);
            overlayCtx.stroke();
            overlayCtx.beginPath();
            overlayCtx.arc(px, py, 2.5, 0, Math.PI * 2);
            overlayCtx.fill();
            overlayCtx.restore();
        }

        if (Settings.visuals.teammateTracers && State.teammatesList.length > 0) {
            overlayCtx.save();
            overlayCtx.lineWidth = 1.5;
            overlayCtx.setLineDash([6, 4]);
            overlayCtx.strokeStyle = Settings.visuals.rainbowTracers
                ? rainbowColor
                : Settings.visuals.teammateColor;
            for (const mate of State.teammatesList) {
                const sx = cx + (mate.x - State.player.x);
                const sy = cy + (mate.y - State.player.y);
                overlayCtx.beginPath();
                overlayCtx.moveTo(cx, cy);
                overlayCtx.lineTo(sx, sy);
                overlayCtx.stroke();
            }
            overlayCtx.restore();
        }

        if (Settings.visuals.visualAim) {
            overlayCtx.save();
            overlayCtx.strokeStyle = theme.hi;
            overlayCtx.globalAlpha = 0.6;
            overlayCtx.lineWidth = 1.5;
            overlayCtx.setLineDash([5, 5]);
            overlayCtx.beginPath();
            overlayCtx.moveTo(cx, cy);
            overlayCtx.lineTo(cx + Math.cos(State.mouse.angle) * 260, cy + Math.sin(State.mouse.angle) * 260);
            overlayCtx.stroke();
            overlayCtx.restore();
        }

        if (Settings.visuals.customCrosshair) {
            const mx = State.mouse.x;
            const my = State.mouse.y;
            overlayCtx.save();
            overlayCtx.strokeStyle = Settings.visuals.rainbowTracers ? rainbowColor : theme.hi;
            overlayCtx.lineWidth = 2;
            overlayCtx.beginPath();
            overlayCtx.arc(mx, my, 9, 0, Math.PI * 2);
            overlayCtx.moveTo(mx - 15, my);
            overlayCtx.lineTo(mx - 5, my);
            overlayCtx.moveTo(mx + 5, my);
            overlayCtx.lineTo(mx + 15, my);
            overlayCtx.moveTo(mx, my - 15);
            overlayCtx.lineTo(mx, my - 5);
            overlayCtx.moveTo(mx, my + 5);
            overlayCtx.lineTo(mx, my + 15);
            overlayCtx.stroke();
            overlayCtx.restore();
        }

        if (Settings.visuals.radar) {
            renderRadar(overlayCtx, w, h, theme);
        }
    }

    function renderRadar(ctx, screenW, screenH, theme) {
        const size = 132;
        const pad = 16;
        const rx = screenW - size - pad;
        const ry = screenH - size - pad;
        const centerX = rx + size / 2;
        const centerY = ry + size / 2;
        const radius = size / 2;
        const range = 1100;

        ctx.save();
        ctx.fillStyle = "rgba(15, 15, 24, 0.80)";
        ctx.strokeStyle = theme.accent;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.strokeStyle = "rgba(255,255,255,0.08)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(centerX, centerY, radius * 0.5, 0, Math.PI * 2);
        ctx.moveTo(rx + 6, centerY);
        ctx.lineTo(rx + size - 6, centerY);
        ctx.moveTo(centerX, ry + 6);
        ctx.lineTo(centerX, ry + size - 6);
        ctx.stroke();

        for (const ent of State.entities.values()) {
            if (ent.id === State.player.id) continue;
            const dx = ent.x - State.player.x;
            const dy = ent.y - State.player.y;
            const dist = Math.hypot(dx, dy);
            if (dist > range) continue;

            const px = centerX + (dx / range) * (radius - 6);
            const py = centerY + (dy / range) * (radius - 6);

            if (ent.type === EntityType.PLAYER) {
                ctx.fillStyle = isAlly(ent) ? "#4ade80" : "#ff4d6d";
                ctx.beginPath();
                ctx.arc(px, py, 3.5, 0, Math.PI * 2);
                ctx.fill();
            } else if (ent.type === EntityType.TRAP) {
                ctx.fillStyle = isAlly(ent) ? "#38bdf8" : "#f59e0b";
                ctx.fillRect(px - 2, py - 2, 4, 4);
            } else if (
                ent.type === EntityType.SPIKE ||
                ent.type === EntityType.HARD_SPIKE ||
                ent.type === EntityType.WOOD_SPIKE
            ) {
                ctx.fillStyle = isAlly(ent) ? "rgba(74,222,128,0.55)" : "rgba(248,113,113,0.55)";
                ctx.fillRect(px - 1.5, py - 1.5, 3, 3);
            }
        }

        ctx.strokeStyle = theme.hi;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(centerX, centerY);
        ctx.lineTo(centerX + Math.cos(State.mouse.angle) * 14, centerY + Math.sin(State.mouse.angle) * 14);
        ctx.stroke();

        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(centerX, centerY, 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }

    // =========================================================================
    // Isolated Shadow-DOM UI Manager (Zero CSS bleed from Sploop.io)
    // =========================================================================

    const UI = {
        host: null,
        shadow: null,
        notifContainer: null,
        menuRoot: null,
        statusHud: null,
        targetHud: null,
        nightOverlay: null,
        rebindingButton: null,

        init() {
            this.createShadowHost();
            this.injectStyles();
            this.applyTheme();
            this.createNightModeLayer();
            this.createNotificationContainer();
            this.createStatusHud();
            this.createTargetHud();
            this.createMenu();
            createOverlayCanvas();
            this.applyCleanUi();
            this.syncAllUi();

            setInterval(() => this.updateDynamicHud(), 120);
            setTimeout(() => {
                this.notify("info", `Thalor v${VERSION}`, `Press ${Utils.formatKey(Settings.keybinds.toggleMenu)} to open menu.`, 3500);
            }, 1400);
        },

        createShadowHost() {
            this.host = document.createElement("div");
            this.host.id = "thalor-shadow-host";
            this.host.style.cssText =
                "position:fixed;inset:0;width:0;height:0;z-index:99990;pointer-events:none;";
            document.body.appendChild(this.host);
            this.shadow = this.host.attachShadow({ mode: "open" });
        },

        $(selector) {
            return this.shadow ? this.shadow.querySelector(selector) : null;
        },

        applyTheme() {
            const t = THEMES[Settings.visuals.theme] || THEMES.violet;
            if (this.host) {
                this.host.style.setProperty("--th-accent", t.accent);
                this.host.style.setProperty("--th-accent-hi", t.hi);
                this.host.style.setProperty("--th-border", t.border);
            }
        },

        notify(type, title, desc, duration = 3000) {
            if (!Settings.misc.notifications || !this.notifContainer) return;
            const card = document.createElement("div");
            card.className = `thalor-toast thalor-toast-${type}`;
            card.innerHTML = `<div class="thalor-toast-title">${escapeHtml(title)}</div><div class="thalor-toast-desc">${escapeHtml(desc)}</div>`;
            this.notifContainer.appendChild(card);

            requestAnimationFrame(() => card.classList.add("show"));
            setTimeout(() => {
                card.classList.remove("show");
                setTimeout(() => card.remove(), 300);
            }, duration);
        },

        toggleMenu() {
            if (!this.menuRoot) return;
            State.menuOpen = !State.menuOpen;
            this.menuRoot.classList.toggle("open", State.menuOpen);
            if (this.statusHud) this.statusHud.classList.toggle("draggable", State.menuOpen);
            if (this.targetHud) this.targetHud.classList.toggle("draggable", State.menuOpen);
        },

        makeDraggable(el, onSave) {
            let dragging = false;
            let offsetX = 0;
            let offsetY = 0;
            el.addEventListener("mousedown", (e) => {
                if (!State.menuOpen) return;
                dragging = true;
                const rect = el.getBoundingClientRect();
                offsetX = e.clientX - rect.left;
                offsetY = e.clientY - rect.top;
                el.style.bottom = "auto";
                el.style.transform = "none";
                e.stopPropagation();
            });
            window.addEventListener("mousemove", (e) => {
                if (!dragging) return;
                const nx = Math.max(0, Math.min(window.innerWidth - 60, e.clientX - offsetX));
                const ny = Math.max(0, Math.min(window.innerHeight - 40, e.clientY - offsetY));
                el.style.left = `${nx}px`;
                el.style.top = `${ny}px`;
            });
            window.addEventListener("mouseup", () => {
                if (!dragging) return;
                dragging = false;
                const rect = el.getBoundingClientRect();
                onSave(Math.round(rect.left), Math.round(rect.top));
                Storage.save(Settings);
            });
        },

        injectStyles() {
            const style = document.createElement("style");
            style.textContent = `
                :host {
                    all: initial;
                    --th-bg: #111118;
                    --th-panel: #171722;
                    --th-card: #1e1e2d;
                    --th-border: rgba(167, 139, 250, 0.30);
                    --th-accent: #8b5cf6;
                    --th-accent-hi: #c4b5fd;
                    --th-text: #f3f4f6;
                    --th-muted: #9ca3af;
                    --th-danger: #ef4444;
                    --th-success: #4ade80;
                    --th-warn: #f59e0b;
                    font-family: "Inter", "Segoe UI", system-ui, -apple-system, sans-serif;
                    color: var(--th-text);
                    -webkit-font-smoothing: antialiased;
                }
                *, *::before, *::after {
                    box-sizing: border-box;
                    font-family: inherit;
                }

                /* Menu Backdrop & Shell */
                #thalor-menu-backdrop {
                    position: fixed;
                    inset: 0;
                    display: none;
                    align-items: center;
                    justify-content: center;
                    z-index: 99990;
                    background: rgba(6, 6, 12, 0.58);
                    pointer-events: auto;
                    user-select: none;
                }
                #thalor-menu-backdrop.open { display: flex; }

                #thalor-menu {
                    width: 860px;
                    max-width: 94vw;
                    height: 580px;
                    max-height: 88vh;
                    background: var(--th-bg);
                    border: 1px solid var(--th-border);
                    border-radius: 14px;
                    box-shadow: 0 24px 64px rgba(0, 0, 0, 0.72);
                    display: flex;
                    flex-direction: column;
                    overflow: hidden;
                    color: var(--th-text);
                }
                #thalor-menu.transparent {
                    background: rgba(17, 17, 24, 0.74);
                    backdrop-filter: blur(14px);
                }

                .th-header {
                    display: flex;
                    align-items: center;
                    gap: 12px;
                    padding: 13px 18px;
                    background: var(--th-panel);
                    border-bottom: 1px solid var(--th-border);
                    flex-shrink: 0;
                }
                .th-brand { display: flex; align-items: center; gap: 10px; }
                .th-brand-name {
                    font-size: 18px;
                    font-weight: 900;
                    letter-spacing: 1px;
                    color: var(--th-accent-hi);
                }
                .th-brand-pill {
                    font-size: 11px;
                    font-weight: 700;
                    padding: 2px 8px;
                    border-radius: 999px;
                    background: rgba(255, 255, 255, 0.07);
                    color: var(--th-muted);
                    border: 1px solid rgba(255, 255, 255, 0.08);
                }
                .th-search {
                    margin-left: auto;
                    width: 220px;
                    height: 32px;
                    background: #101018;
                    border: 1px solid var(--th-border);
                    border-radius: 8px;
                    color: #fff;
                    padding: 0 12px;
                    font-size: 12px;
                    outline: none;
                }
                .th-search::placeholder { color: #6b7280; }
                .th-search:focus { border-color: var(--th-accent); }
                .th-close {
                    width: 30px;
                    height: 30px;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    background: transparent;
                    border: 1px solid transparent;
                    color: var(--th-muted);
                    font-size: 20px;
                    cursor: pointer;
                    border-radius: 7px;
                    padding: 0;
                    line-height: 1;
                }
                .th-close:hover { background: rgba(255,255,255,0.08); color: #fff; }

                .th-body { display: flex; flex: 1; min-height: 0; }
                .th-nav {
                    width: 158px;
                    flex-shrink: 0;
                    background: var(--th-panel);
                    border-right: 1px solid var(--th-border);
                    padding: 12px 10px;
                    display: flex;
                    flex-direction: column;
                    gap: 4px;
                }
                .th-nav-btn {
                    width: 100%;
                    background: transparent;
                    border: none;
                    border-left: 3px solid transparent;
                    color: var(--th-muted);
                    font-size: 13px;
                    font-weight: 700;
                    text-align: left;
                    padding: 9px 12px;
                    border-radius: 8px;
                    cursor: pointer;
                    transition: background 0.15s, color 0.15s;
                }
                .th-nav-btn:hover { background: rgba(255,255,255,0.05); color: #fff; }
                .th-nav-btn.active {
                    background: rgba(255,255,255,0.09);
                    color: var(--th-accent-hi);
                    border-left-color: var(--th-accent);
                }
                .th-nav-btn.bottom { margin-top: auto; }

                .th-content {
                    flex: 1;
                    overflow-y: auto;
                    padding: 18px 20px;
                }
                .th-content::-webkit-scrollbar { width: 7px; }
                .th-content::-webkit-scrollbar-track { background: transparent; }
                .th-content::-webkit-scrollbar-thumb { background: #313147; border-radius: 6px; }

                .th-page { display: none; }
                .th-page.active { display: block; }
                .th-page h2 { font-size: 17px; font-weight: 800; margin: 0 0 4px 0; color: #fff; }
                .th-page-sub { font-size: 12px; color: var(--th-muted); margin: 0 0 14px 0; line-height: 1.4; }

                .th-section {
                    background: var(--th-card);
                    border: 1px solid rgba(255,255,255,0.07);
                    border-radius: 10px;
                    padding: 13px 15px;
                    margin-bottom: 12px;
                }
                .th-section-title {
                    font-size: 11px;
                    font-weight: 800;
                    text-transform: uppercase;
                    letter-spacing: 0.8px;
                    color: var(--th-accent-hi);
                    margin-bottom: 10px;
                }
                .th-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 20px; }
                .th-grid.one-col { grid-template-columns: 1fr; }

                .th-row {
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: 10px;
                    min-height: 30px;
                }
                .th-row.hidden { display: none; }
                .th-label {
                    font-size: 12.5px;
                    font-weight: 600;
                    color: #e5e7eb;
                    white-space: nowrap;
                    overflow: hidden;
                    text-overflow: ellipsis;
                }

                .th-keybtn {
                    min-width: 82px;
                    height: 28px;
                    padding: 0 10px;
                    border-radius: 6px;
                    border: 1px solid var(--th-border);
                    background: #12121c;
                    color: var(--th-accent-hi);
                    font-size: 11.5px;
                    font-weight: 700;
                    cursor: pointer;
                    transition: 0.15s;
                    flex-shrink: 0;
                }
                .th-keybtn:hover { border-color: var(--th-accent); background: #231f38; }
                .th-keybtn.listening { background: var(--th-accent); color: #fff; border-color: #fff; }

                .th-switch { position: relative; width: 40px; height: 21px; display: inline-block; flex-shrink: 0; }
                .th-switch input { opacity: 0; width: 0; height: 0; margin: 0; }
                .th-slider {
                    position: absolute;
                    inset: 0;
                    background: #333348;
                    border-radius: 999px;
                    cursor: pointer;
                    transition: background 0.16s;
                }
                .th-slider::before {
                    content: "";
                    position: absolute;
                    width: 15px;
                    height: 15px;
                    left: 3px;
                    top: 3px;
                    border-radius: 50%;
                    background: #d1d5db;
                    transition: transform 0.16s, background 0.16s;
                }
                .th-switch input:checked + .th-slider { background: var(--th-accent); }
                .th-switch input:checked + .th-slider::before { transform: translateX(19px); background: #fff; }

                .th-range-wrap { display: flex; align-items: center; gap: 8px; }
                .th-range { accent-color: var(--th-accent); cursor: pointer; width: 120px; margin: 0; }
                .th-range-val { font-size: 12px; font-weight: 700; color: var(--th-accent-hi); min-width: 28px; text-align: right; }

                .th-input, .th-select {
                    height: 30px;
                    background: #12121c;
                    border: 1px solid var(--th-border);
                    border-radius: 6px;
                    color: #fff;
                    padding: 0 10px;
                    font-size: 12px;
                    outline: none;
                }
                .th-input { width: 210px; }
                .th-select { cursor: pointer; min-width: 155px; }
                .th-input:focus, .th-select:focus { border-color: var(--th-accent); }

                .th-color {
                    width: 30px;
                    height: 24px;
                    padding: 0;
                    border: 1px solid rgba(255,255,255,0.15);
                    border-radius: 5px;
                    background: transparent;
                    cursor: pointer;
                }

                .th-btn {
                    height: 32px;
                    background: var(--th-accent);
                    color: #fff;
                    border: none;
                    border-radius: 7px;
                    padding: 0 14px;
                    font-size: 12px;
                    font-weight: 700;
                    cursor: pointer;
                    transition: filter 0.15s;
                }
                .th-btn:hover { filter: brightness(1.12); }
                .th-btn.danger { background: var(--th-danger); }
                .th-btn.secondary { background: #2d2d42; color: #e5e7eb; }

                .th-changelog-list { margin: 0; padding-left: 18px; color: #d1d5db; font-size: 12px; line-height: 1.6; }
                .th-changelog-list li { margin-bottom: 4px; }

                /* Status HUD */
                #thalor-status-hud {
                    position: fixed;
                    top: 14px;
                    left: 14px;
                    width: 204px;
                    background: rgba(15, 15, 22, 0.82);
                    backdrop-filter: blur(10px);
                    border: 1px solid var(--th-border);
                    border-radius: 10px;
                    padding: 10px 12px;
                    color: #f3f4f6;
                    font-size: 12px;
                    z-index: 99995;
                    pointer-events: none;
                    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
                }
                #thalor-status-hud.draggable, #thalor-target-hud.draggable {
                    pointer-events: auto;
                    cursor: grab;
                    box-shadow: 0 0 0 2px var(--th-accent), 0 8px 24px rgba(0, 0, 0, 0.5);
                }
                .th-hud-title {
                    font-weight: 900;
                    font-size: 13px;
                    letter-spacing: 0.6px;
                    color: var(--th-accent-hi);
                    margin-bottom: 7px;
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                }
                .th-hud-metrics {
                    display: grid;
                    grid-template-columns: 1fr 1fr;
                    gap: 4px 10px;
                    font-weight: 600;
                    font-size: 11.5px;
                    color: #d1d5db;
                }
                .th-hat-cd-wrap { margin-top: 8px; }
                .th-hat-cd-lbl { display: flex; justify-content: space-between; font-size: 10.5px; color: var(--th-muted); margin-bottom: 3px; font-weight: 700; }
                .th-hat-cd-bg { width: 100%; height: 5px; background: #28283a; border-radius: 999px; overflow: hidden; }
                .th-hat-cd-fill { height: 100%; width: 100%; background: var(--th-accent); transition: width 0.08s linear; }
                .th-hud-divider { height: 1px; background: var(--th-border); margin: 8px 0; }
                #thalor-arraylist { display: flex; flex-direction: column; gap: 2px; font-size: 11.5px; font-weight: 700; }
                .th-mod-on { color: #4ade80; }
                .th-mod-off { color: #6b7280; }

                /* Target HUD (Top-Center so it never overlaps hotbar) */
                #thalor-target-hud {
                    position: fixed;
                    top: 14px;
                    left: 50%;
                    transform: translateX(-50%);
                    width: 270px;
                    background: rgba(15, 15, 22, 0.86);
                    backdrop-filter: blur(10px);
                    border: 1px solid var(--th-border);
                    border-radius: 10px;
                    padding: 9px 13px;
                    color: #fff;
                    z-index: 99995;
                    pointer-events: none;
                    opacity: 0;
                    transition: opacity 0.18s ease;
                    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
                }
                #thalor-target-hud.visible, #thalor-target-hud.draggable { opacity: 1; }
                .th-target-top { display: flex; justify-content: space-between; align-items: center; font-size: 12.5px; font-weight: 800; margin-bottom: 6px; }
                .th-target-bar-bg { width: 100%; height: 8px; background: #28283a; border-radius: 999px; overflow: hidden; margin-bottom: 6px; }
                .th-target-bar-fill { height: 100%; background: linear-gradient(90deg, #ef4444, #4ade80); width: 100%; transition: width 0.1s linear; }
                .th-target-meta { display: flex; justify-content: space-between; font-size: 11px; color: var(--th-muted); font-weight: 600; }

                /* Toast Notifications (Bottom-Right above Radar) */
                #thalor-toast-container {
                    position: fixed;
                    bottom: 162px;
                    right: 16px;
                    display: flex;
                    flex-direction: column;
                    gap: 8px;
                    z-index: 99999;
                    pointer-events: none;
                }
                .thalor-toast {
                    width: 255px;
                    padding: 9px 12px;
                    border-radius: 9px;
                    background: rgba(20, 20, 30, 0.94);
                    border: 1px solid rgba(255,255,255,0.08);
                    border-left: 4px solid var(--th-accent);
                    color: #fff;
                    box-shadow: 0 10px 24px rgba(0,0,0,0.45);
                    opacity: 0;
                    transform: translateX(20px);
                    transition: opacity 0.22s ease, transform 0.22s ease;
                }
                .thalor-toast.show { opacity: 1; transform: translateX(0); }
                .thalor-toast-warning { border-left-color: var(--th-warn); }
                .thalor-toast-error { border-left-color: var(--th-danger); }
                .thalor-toast-title { font-size: 12.5px; font-weight: 800; margin-bottom: 2px; }
                .thalor-toast-desc { font-size: 11.5px; color: #d1d5db; line-height: 1.35; }
            `;
            this.shadow.appendChild(style);

            // Night mode lives on document.body behind UI (z-index 1)
            const nightStyle = document.createElement("style");
            nightStyle.id = "thalor-night-styles";
            nightStyle.textContent = `
                #thalor-night-overlay {
                    position: fixed;
                    inset: 0;
                    background: rgba(10, 12, 42, 0.55);
                    pointer-events: none;
                    z-index: 1;
                    opacity: 0;
                    transition: opacity 0.35s ease;
                }
                #thalor-night-overlay.active { opacity: 1; }
                .thalor-star {
                    position: fixed;
                    top: -12px;
                    width: 4px;
                    height: 4px;
                    border-radius: 50%;
                    background: #c4b5fd;
                    box-shadow: 0 0 10px #c4b5fd, 0 0 20px #8b5cf6;
                    pointer-events: none;
                    z-index: 2;
                    animation: thalorFall 4.5s linear forwards;
                }
                @keyframes thalorFall {
                    0% { transform: translateY(0); opacity: 0.95; }
                    85% { opacity: 0.8; }
                    100% { transform: translateY(105vh); opacity: 0; }
                }
            `;
            document.head.appendChild(nightStyle);
        },

        createNotificationContainer() {
            this.notifContainer = document.createElement("div");
            this.notifContainer.id = "thalor-toast-container";
            this.shadow.appendChild(this.notifContainer);
        },

        createNightModeLayer() {
            this.nightOverlay = document.createElement("div");
            this.nightOverlay.id = "thalor-night-overlay";
            document.body.appendChild(this.nightOverlay);

            setInterval(() => {
                if (!Settings.visuals.nightMode) return;
                const star = document.createElement("div");
                star.className = "thalor-star";
                star.style.left = `${Math.random() * 100}vw`;
                star.style.animationDuration = `${2.5 + Math.random() * 2.5}s`;
                document.body.appendChild(star);
                setTimeout(() => star.remove(), 5200);
            }, 320);
        },

        createStatusHud() {
            this.statusHud = document.createElement("div");
            this.statusHud.id = "thalor-status-hud";
            if (Settings.visuals.hudPos) {
                this.statusHud.style.left = `${Settings.visuals.hudPos.x}px`;
                this.statusHud.style.top = `${Settings.visuals.hudPos.y}px`;
            }
            this.statusHud.innerHTML = `
                <div class="th-hud-title"><span>THALOR</span><span id="th-hud-mode">RAGE</span></div>
                <div class="th-hud-metrics">
                    <span id="th-fps">FPS: 60</span>
                    <span id="th-ping">Ping: 0ms</span>
                    <span id="th-cps">CPS: 0</span>
                    <span id="th-pps">PPS: 0</span>
                    <span id="th-kills">Kills: 0</span>
                    <span id="th-hat-cur">Hat: None</span>
                </div>
                <div class="th-hat-cd-wrap">
                    <div class="th-hat-cd-lbl"><span>Hat Cooldown</span><span id="th-hat-cd-txt">READY</span></div>
                    <div class="th-hat-cd-bg"><div class="th-hat-cd-fill" id="th-hat-cd-bar"></div></div>
                </div>
                <div class="th-hud-divider" id="th-arr-div"></div>
                <div id="thalor-arraylist"></div>
            `;
            this.shadow.appendChild(this.statusHud);
            this.makeDraggable(this.statusHud, (x, y) => {
                Settings.visuals.hudPos = { x, y };
            });
        },

        createTargetHud() {
            this.targetHud = document.createElement("div");
            this.targetHud.id = "thalor-target-hud";
            if (Settings.visuals.targetPos && Settings.visuals.targetPos.x !== null) {
                this.targetHud.style.left = `${Settings.visuals.targetPos.x}px`;
                this.targetHud.style.top = `${Settings.visuals.targetPos.y}px`;
                this.targetHud.style.transform = "none";
            }
            this.targetHud.innerHTML = `
                <div class="th-target-top">
                    <span id="th-t-name">Target</span>
                    <span id="th-t-status">Winning</span>
                </div>
                <div class="th-target-bar-bg"><div class="th-target-bar-fill" id="th-t-hp"></div></div>
                <div class="th-target-meta">
                    <span id="th-t-dist">Dist: 0</span>
                    <span id="th-t-hat">Hat: None</span>
                    <span id="th-t-hpval">100 HP</span>
                </div>
            `;
            this.shadow.appendChild(this.targetHud);
            this.makeDraggable(this.targetHud, (x, y) => {
                Settings.visuals.targetPos = { x, y };
            });
        },

        createMenu() {
            const backdrop = document.createElement("div");
            backdrop.id = "thalor-menu-backdrop";
            backdrop.innerHTML = `
                <div id="thalor-menu">
                    <div class="th-header">
                        <div class="th-brand">
                            <span class="th-brand-name">THALOR</span>
                            <span class="th-brand-pill">v${VERSION} &bull; Sploop.io</span>
                        </div>
                        <input type="text" id="th-search-input" class="th-search" placeholder="Search settings or keybinds...">
                        <button class="th-close" id="th-close-btn" title="Close">&times;</button>
                    </div>
                    <div class="th-body">
                        <nav class="th-nav">
                            <button class="th-nav-btn active" data-tab="keybinds">Keybinds</button>
                            <button class="th-nav-btn" data-tab="combat">Combat</button>
                            <button class="th-nav-btn" data-tab="visuals">Visuals</button>
                            <button class="th-nav-btn" data-tab="misc">Misc</button>
                            <button class="th-nav-btn" data-tab="changelog">Changelog</button>
                            <button class="th-nav-btn bottom" data-tab="credits">Credits</button>
                        </nav>
                        <div class="th-content">
                            ${this.buildKeybindsTab()}
                            ${this.buildCombatTab()}
                            ${this.buildVisualsTab()}
                            ${this.buildMiscTab()}
                            ${this.buildChangelogTab()}
                            ${this.buildCreditsTab()}
                        </div>
                    </div>
                </div>
            `;
            this.shadow.appendChild(backdrop);
            this.menuRoot = backdrop;
            this.bindMenuEvents();
        },

        buildKeybindsTab() {
            const keyRow = (label, key) =>
                `<div class="th-row" data-search="${label.toLowerCase()}"><span class="th-label">${label}</span><button class="th-keybtn" data-keybind="${key}">${Utils.formatKey(Settings.keybinds[key])}</button></div>`;

            return `
                <div class="th-page active" data-page="keybinds">
                    <h2>Keybinds</h2>
                    <div class="th-page-sub">Click a button and press any keyboard key or mouse button (RMB/MB4/MB5). Press Backspace to unbind.</div>
                    <div class="th-section">
                        <div class="th-section-title">Items &amp; Weapons</div>
                        <div class="th-grid">
                            ${keyRow("Primary Weapon", "primary")}
                            ${keyRow("Secondary Weapon", "secondary")}
                            ${keyRow("Heal (Food)", "heal")}
                            ${keyRow("Wall", "wall")}
                            ${keyRow("Spike", "spike")}
                            ${keyRow("Windmill", "windmill")}
                            ${keyRow("Trap / Boost", "trap")}
                            ${keyRow("Platform", "platform")}
                            ${keyRow("Turret", "turret")}
                            ${keyRow("Cosy Bed", "spawn")}
                        </div>
                    </div>
                    <div class="th-section">
                        <div class="th-section-title">Combat &amp; Menu</div>
                        <div class="th-grid">
                            ${keyRow("Fast Break (Hold)", "fastBreak")}
                            ${keyRow("Spike Insta", "spikeInsta")}
                            ${keyRow("Toggle Auto Attack", "autoAttack")}
                            ${keyRow("Toggle Thalor Menu", "toggleMenu")}
                        </div>
                    </div>
                    <div class="th-section">
                        <div class="th-section-title">Hats</div>
                        <div class="th-grid">
                            ${keyRow("Unequip Hat", "hatUnequip")}
                            ${keyRow("Bush Hat", "hatBush")}
                            ${keyRow("Berserker Gear", "hatBerserker")}
                            ${keyRow("Jungle Gear", "hatJungle")}
                            ${keyRow("Crystal Gear", "hatCrystal")}
                            ${keyRow("Spike Gear", "hatSpike")}
                            ${keyRow("Immunity Gear", "hatImmunity")}
                            ${keyRow("Boost Hat", "hatBoost")}
                            ${keyRow("Apple Hat", "hatApple")}
                            ${keyRow("Scuba Gear", "hatScuba")}
                            ${keyRow("Hood", "hatHood")}
                            ${keyRow("Demolist", "hatDemolist")}
                        </div>
                    </div>
                </div>
            `;
        },

        buildCombatTab() {
            const sw = (label, path) =>
                `<div class="th-row" data-search="${label.toLowerCase()}"><span class="th-label">${label}</span><label class="th-switch"><input type="checkbox" data-setting="${path}"><span class="th-slider"></span></label></div>`;

            return `
                <div class="th-page" data-page="combat">
                    <h2>Combat</h2>
                    <div class="th-page-sub">Configure healing, predictive aim, hat automation, placement modes, and presets.</div>
                    <div class="th-section">
                        <div class="th-section-title">Quick Playstyle Presets</div>
                        <div style="display:flex;gap:8px;flex-wrap:wrap;">
                            <button class="th-btn" data-preset="balanced">Balanced</button>
                            <button class="th-btn danger" data-preset="rage">Full Rage PvP</button>
                            <button class="th-btn secondary" data-preset="legit">Legit Mode</button>
                        </div>
                    </div>
                    <div class="th-section">
                        <div class="th-section-title">Core Automation</div>
                        <div class="th-grid">
                            ${sw("Auto Heal", "combat.autoHeal")}
                            ${sw("Anti-Sync / Anti-Insta", "combat.antiSync")}
                            ${sw("Auto Break Trap", "combat.autoBreakTrap")}
                            ${sw("Anti-Trap Defense Ring", "combat.antiTrapRing")}
                            ${sw("Auto Placer", "combat.autoPlacer")}
                            ${sw("Auto Replacer", "combat.autoReplacer")}
                            ${sw("Auto Break My Obj", "combat.autoBreakMyObj")}
                            ${sw("Musket Sync", "combat.musketSync")}
                            ${sw("Naginata Sync", "combat.naginataSync")}
                            ${sw("Predictive Velocity Aim", "combat.predictiveAim")}
                            ${sw("Auto Mill", "combat.autoMill")}
                            ${sw("Auto Bed on Spawn", "combat.autoBed")}
                            ${sw("Auto Scuba (River)", "combat.autoScuba")}
                            ${sw("Equip Last Hat on Spawn", "combat.equipLastHat")}
                        </div>
                        <div class="th-row" style="margin-top:12px;" data-search="placement speed cps">
                            <span class="th-label">Placement Speed (CPS)</span>
                            <div class="th-range-wrap">
                                <input type="range" class="th-range" min="1" max="60" step="1" data-range="combat.placementCps">
                                <span class="th-range-val" data-range-val="combat.placementCps"></span>
                            </div>
                        </div>
                        <div class="th-row" style="margin-top:8px;" data-search="placement mode">
                            <span class="th-label">Placement Mode</span>
                            <select class="th-select" data-select="combat.placementMode">
                                <option value="standard">Standard (Cursor)</option>
                                <option value="double">Triple Spread (Fan)</option>
                                <option value="enemy">Smart Enemy-Aimed</option>
                            </select>
                        </div>
                    </div>
                    <div class="th-section">
                        <div class="th-section-title">Legit Mode</div>
                        <div class="th-grid">
                            ${sw("Enable Legit Mode", "combat.legitMode")}
                            ${sw("Legit Auto Heal", "combat.legitAutoHeal")}
                            ${sw("Place Assist (Humanized)", "combat.placeAssist")}
                        </div>
                    </div>
                </div>
            `;
        },

        buildVisualsTab() {
            const sw = (label, path) =>
                `<div class="th-row" data-search="${label.toLowerCase()}"><span class="th-label">${label}</span><label class="th-switch"><input type="checkbox" data-setting="${path}"><span class="th-slider"></span></label></div>`;

            const themeOpts = Object.entries(THEMES)
                .map(([id, t]) => `<option value="${id}">${t.name}</option>`)
                .join("");

            return `
                <div class="th-page" data-page="visuals">
                    <h2>Visuals</h2>
                    <div class="th-page-sub">HUD panels (drag them while menu is open), Radar, Tracers, Themes, and Night Mode.</div>
                    <div class="th-section">
                        <div class="th-section-title">Theme &amp; HUD</div>
                        <div class="th-grid">
                            <div class="th-row" data-search="accent theme color">
                                <span class="th-label">Accent Theme</span>
                                <select class="th-select" data-select="visuals.theme">${themeOpts}</select>
                            </div>
                            ${sw("Menu Transparency", "visuals.menuTransparency")}
                            ${sw("Status HUD", "visuals.statusHud")}
                            ${sw("Active Module ArrayList", "visuals.arrayList")}
                            ${sw("Target HUD", "visuals.targetHud")}
                            ${sw("Corner Radar / Minimap", "visuals.radar")}
                            ${sw("Visual Aim Line", "visuals.visualAim")}
                            ${sw("Predictive Lead Dot", "visuals.leadIndicator")}
                            ${sw("Custom Crosshair", "visuals.customCrosshair")}
                        </div>
                    </div>
                    <div class="th-section">
                        <div class="th-section-title">Tracers</div>
                        <div class="th-grid">
                            ${sw("Enemy Tracers", "visuals.enemyTracers")}
                            <div class="th-row" data-search="enemy color"><span class="th-label">Enemy Color</span><input type="color" class="th-color" data-color="visuals.enemyColor"></div>
                            ${sw("Teammate Tracers", "visuals.teammateTracers")}
                            <div class="th-row" data-search="teammate color"><span class="th-label">Teammate Color</span><input type="color" class="th-color" data-color="visuals.teammateColor"></div>
                            ${sw("Tracer Dist & HP Badges", "visuals.tracerInfo")}
                            ${sw("Rainbow Mode", "visuals.rainbowTracers")}
                        </div>
                    </div>
                    <div class="th-section">
                        <div class="th-section-title">World &amp; Atmosphere</div>
                        <div class="th-grid">
                            ${sw("Spinning Spikes", "visuals.spinningSpikes")}
                            <div class="th-row" data-search="spin speed">
                                <span class="th-label">Spin Speed</span>
                                <div class="th-range-wrap">
                                    <input type="range" class="th-range" min="0.5" max="8" step="0.5" data-range="visuals.spikeSpinSpeed">
                                    <span class="th-range-val" data-range-val="visuals.spikeSpinSpeed"></span>
                                </div>
                            </div>
                            ${sw("Night Mode + Stars", "visuals.nightMode")}
                            ${sw("Clean UI / Hide Ads", "visuals.cleanUi")}
                        </div>
                    </div>
                </div>
            `;
        },

        buildMiscTab() {
            const sw = (label, path) =>
                `<div class="th-row" data-search="${label.toLowerCase()}"><span class="th-label">${label}</span><label class="th-switch"><input type="checkbox" data-setting="${path}"><span class="th-slider"></span></label></div>`;

            return `
                <div class="th-page" data-page="misc">
                    <h2>Misc</h2>
                    <div class="th-page-sub">Chat automation, clan helpers, packet safety, and settings backup.</div>
                    <div class="th-section">
                        <div class="th-section-title">Chat</div>
                        <div class="th-grid one-col">
                            ${sw("Kill Chat ({KILL}, {NAME})", "misc.killChat")}
                            <div class="th-row" data-search="kill message">
                                <span class="th-label">Kill Message</span>
                                <input type="text" class="th-input" maxlength="35" data-text="misc.killMessage">
                            </div>
                            ${sw("Auto Chat (Rotating)", "misc.autoChat")}
                            <div class="th-row" data-search="auto chat 1">
                                <span class="th-label">Auto Chat #1</span>
                                <input type="text" class="th-input" maxlength="35" data-autochat="0">
                            </div>
                            <div class="th-row" data-search="auto chat 2">
                                <span class="th-label">Auto Chat #2</span>
                                <input type="text" class="th-input" maxlength="35" data-autochat="1">
                            </div>
                        </div>
                    </div>
                    <div class="th-section">
                        <div class="th-section-title">Utility &amp; Safety</div>
                        <div class="th-grid">
                            ${sw("Auto Spawn", "misc.autoSpawn")}
                            ${sw("Auto Accept Clan Requests", "misc.autoAcceptClan")}
                            ${sw("PPS Kick Protection", "misc.ppsGuard")}
                            ${sw("Toast Notifications", "misc.notifications")}
                        </div>
                    </div>
                    <div class="th-section">
                        <div class="th-section-title">Settings Profile</div>
                        <div style="display:flex;gap:10px;flex-wrap:wrap;">
                            <button class="th-btn" id="th-export-btn">Export JSON</button>
                            <button class="th-btn secondary" id="th-import-btn">Import JSON</button>
                            <input type="file" id="th-import-file" accept=".json" style="display:none;">
                            <button class="th-btn danger" id="th-reset-btn">Reset Defaults</button>
                        </div>
                    </div>
                </div>
            `;
        },

        buildChangelogTab() {
            const blocks = CHANGELOG.map(
                (entry) => `
                    <div class="th-section">
                        <div class="th-section-title">v${escapeHtml(entry.version)} &mdash; ${escapeHtml(entry.date)}</div>
                        <ul class="th-changelog-list">
                            ${entry.changes.map((c) => `<li>${escapeHtml(c)}</li>`).join("")}
                        </ul>
                    </div>
                `
            ).join("");

            return `
                <div class="th-page" data-page="changelog">
                    <h2>Changelog</h2>
                    <div class="th-page-sub">Release history for Thalor [Sploop.io].</div>
                    ${blocks}
                </div>
            `;
        },

        buildCreditsTab() {
            return `
                <div class="th-page" data-page="credits">
                    <h2>Credits</h2>
                    <div class="th-page-sub">Thalor for Sploop.io — Open-source MIT userscript.</div>
                    <div class="th-section">
                        <div class="th-section-title">Project</div>
                        <div class="th-row"><span class="th-label">Mod Name</span><span class="th-label" style="color:var(--th-accent-hi);">Thalor [Sploop.io]</span></div>
                        <div class="th-row"><span class="th-label">Version</span><span class="th-label">v${VERSION}</span></div>
                        <div class="th-row"><span class="th-label">GitHub</span><a href="https://github.com/watispro1/Thalor-for-sploop.io" target="_blank" style="color:var(--th-accent-hi);font-size:12.5px;text-decoration:none;">watispro1/Thalor-for-sploop.io</a></div>
                    </div>
                    <div class="th-section">
                        <div class="th-section-title">Inspirations &amp; Attribution</div>
                        <div class="th-row"><span class="th-label">Dsync Client</span><span class="th-label" style="color:#9ca3af;">Murka007 (MIT)</span></div>
                        <div class="th-row"><span class="th-label">Lovey Mod</span><span class="th-label" style="color:#9ca3af;">Ilyax, Bianos, Emre (MIT)</span></div>
                    </div>
                </div>
            `;
        },

        bindMenuEvents() {
            const root = this.menuRoot;

            root.querySelector("#th-close-btn").addEventListener("click", () => this.toggleMenu());
            root.addEventListener("click", (e) => {
                if (e.target === root) this.toggleMenu();
            });

            root.querySelectorAll(".th-nav-btn").forEach((btn) => {
                btn.addEventListener("click", () => {
                    root.querySelectorAll(".th-nav-btn").forEach((b) => b.classList.remove("active"));
                    root.querySelectorAll(".th-page").forEach((p) => p.classList.remove("active"));
                    btn.classList.add("active");
                    const page = root.querySelector(`.th-page[data-page="${btn.dataset.tab}"]`);
                    if (page) page.classList.add("active");
                });
            });

            const searchInput = root.querySelector("#th-search-input");
            searchInput.addEventListener("input", () => {
                const q = searchInput.value.trim().toLowerCase();
                root.querySelectorAll(".th-row[data-search]").forEach((row) => {
                    const match = !q || row.dataset.search.includes(q);
                    row.classList.toggle("hidden", !match);
                });
            });

            root.querySelectorAll("button[data-preset]").forEach((btn) => {
                btn.addEventListener("click", () => {
                    const p = btn.dataset.preset;
                    if (p === "balanced") {
                        Object.assign(Settings.combat, {
                            legitMode: false,
                            autoHeal: true,
                            antiSync: true,
                            autoBreakTrap: true,
                            antiTrapRing: true,
                            autoPlacer: false,
                            autoReplacer: false,
                            musketSync: false,
                            naginataSync: false,
                            autoScuba: true,
                            equipLastHat: true,
                            placementCps: 25,
                            placementMode: "standard",
                        });
                    } else if (p === "rage") {
                        Object.assign(Settings.combat, {
                            legitMode: false,
                            autoHeal: true,
                            antiSync: true,
                            autoBreakTrap: true,
                            antiTrapRing: true,
                            autoPlacer: true,
                            autoReplacer: true,
                            musketSync: true,
                            naginataSync: true,
                            predictiveAim: true,
                            autoScuba: true,
                            equipLastHat: true,
                            placementCps: 45,
                            placementMode: "enemy",
                        });
                    } else if (p === "legit") {
                        Object.assign(Settings.combat, {
                            legitMode: true,
                            legitAutoHeal: true,
                            placeAssist: true,
                            autoHeal: false,
                            antiSync: false,
                            autoBreakTrap: false,
                            autoPlacer: false,
                            autoReplacer: false,
                            musketSync: false,
                            naginataSync: false,
                        });
                    }
                    Storage.save(Settings);
                    this.syncAllUi();
                    this.notify("info", "Preset Applied", `Switched to ${btn.textContent} preset.`, 2200);
                });
            });

            root.querySelectorAll(".th-keybtn").forEach((btn) => {
                btn.addEventListener("click", (e) => {
                    e.stopPropagation();
                    if (this.rebindingButton) {
                        this.rebindingButton.classList.remove("listening");
                        this.rebindingButton.textContent = Utils.formatKey(Settings.keybinds[this.rebindingButton.dataset.keybind]);
                    }
                    this.rebindingButton = btn;
                    btn.classList.add("listening");
                    btn.textContent = "PRESS KEY...";
                });
            });

            root.querySelectorAll("input[data-setting]").forEach((input) => {
                input.addEventListener("change", () => {
                    setByPath(Settings, input.dataset.setting, input.checked);
                    Storage.save(Settings);
                    this.syncAllUi();
                });
            });

            root.querySelectorAll("select[data-select]").forEach((sel) => {
                sel.addEventListener("change", () => {
                    setByPath(Settings, sel.dataset.select, sel.value);
                    if (sel.dataset.select === "visuals.theme") this.applyTheme();
                    Storage.save(Settings);
                });
            });

            root.querySelectorAll("input[data-range]").forEach((input) => {
                input.addEventListener("input", () => {
                    const val = Number(input.value);
                    setByPath(Settings, input.dataset.range, val);
                    const lbl = root.querySelector(`[data-range-val="${input.dataset.range}"]`);
                    if (lbl) lbl.textContent = String(val);
                    Storage.save(Settings);
                });
            });

            root.querySelectorAll("input[data-color]").forEach((input) => {
                input.addEventListener("input", () => {
                    setByPath(Settings, input.dataset.color, input.value);
                    Storage.save(Settings);
                });
            });

            root.querySelectorAll("input[data-text]").forEach((input) => {
                input.addEventListener("input", () => {
                    setByPath(Settings, input.dataset.text, input.value);
                    Storage.save(Settings);
                });
            });

            root.querySelectorAll("input[data-autochat]").forEach((input) => {
                input.addEventListener("input", () => {
                    const idx = Number(input.dataset.autochat);
                    Settings.misc.autoChatMessages[idx] = input.value;
                    Storage.save(Settings);
                });
            });

            root.querySelector("#th-export-btn").addEventListener("click", () => {
                const blob = new Blob([JSON.stringify(Settings, null, 2)], { type: "application/json" });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = "thalor-settings.json";
                a.click();
                URL.revokeObjectURL(url);
                this.notify("info", "Exported", "Saved thalor-settings.json", 2200);
            });

            const fileInput = root.querySelector("#th-import-file");
            root.querySelector("#th-import-btn").addEventListener("click", () => fileInput.click());
            fileInput.addEventListener("change", (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                const reader = new FileReader();
                reader.onload = () => {
                    try {
                        const imported = JSON.parse(reader.result);
                        Settings = deepMerge(structuredCloneSafe(DEFAULT_SETTINGS), imported);
                        Storage.save(Settings);
                        this.applyTheme();
                        this.syncAllUi();
                        this.notify("info", "Imported", "Settings profile loaded!", 2500);
                    } catch {
                        this.notify("error", "Import Failed", "Invalid JSON settings file.", 3000);
                    }
                };
                reader.readAsText(file);
                fileInput.value = "";
            });

            root.querySelector("#th-reset-btn").addEventListener("click", () => {
                Settings = Storage.reset();
                this.applyTheme();
                this.syncAllUi();
                this.notify("warning", "Settings Reset", "Restored all Thalor defaults.", 2500);
            });
        },

        syncAllUi() {
            if (!this.menuRoot) return;
            const root = this.menuRoot;

            root.querySelector("#thalor-menu").classList.toggle("transparent", !!Settings.visuals.menuTransparency);

            root.querySelectorAll("input[data-setting]").forEach((input) => {
                input.checked = Boolean(getByPath(Settings, input.dataset.setting));
            });
            root.querySelectorAll("select[data-select]").forEach((sel) => {
                sel.value = getByPath(Settings, sel.dataset.select);
            });
            root.querySelectorAll("input[data-range]").forEach((input) => {
                const val = getByPath(Settings, input.dataset.range);
                input.value = val;
                const lbl = root.querySelector(`[data-range-val="${input.dataset.range}"]`);
                if (lbl) lbl.textContent = String(val);
            });
            root.querySelectorAll("input[data-color]").forEach((input) => {
                input.value = getByPath(Settings, input.dataset.color);
            });
            root.querySelectorAll("input[data-text]").forEach((input) => {
                input.value = getByPath(Settings, input.dataset.text) || "";
            });
            root.querySelectorAll("input[data-autochat]").forEach((input) => {
                input.value = Settings.misc.autoChatMessages[Number(input.dataset.autochat)] || "";
            });
            root.querySelectorAll(".th-keybtn").forEach((btn) => {
                btn.textContent = Utils.formatKey(Settings.keybinds[btn.dataset.keybind]);
            });

            if (this.nightOverlay) {
                this.nightOverlay.classList.toggle("active", !!Settings.visuals.nightMode);
            }
            if (this.statusHud) {
                this.statusHud.style.display = Settings.visuals.statusHud ? "block" : "none";
            }
            const arrEl = this.$("#thalor-arraylist");
            const arrDiv = this.$("#th-arr-div");
            if (arrEl && arrDiv) {
                const showArr = Settings.visuals.arrayList && !Settings.combat.legitMode;
                arrEl.style.display = showArr ? "flex" : "none";
                arrDiv.style.display = showArr ? "block" : "none";
            }
        },

        updateDynamicHud() {
            const cps = pruneTimestamps(State.stats.cpsTimestamps);
            const pps = pruneTimestamps(State.stats.ppsTimestamps);

            const fpsEl = this.$("#th-fps");
            const cpsEl = this.$("#th-cps");
            const ppsEl = this.$("#th-pps");
            const pingEl = this.$("#th-ping");
            const killsEl = this.$("#th-kills");
            const hatEl = this.$("#th-hat-cur");
            const modeEl = this.$("#th-hud-mode");
            if (fpsEl) fpsEl.textContent = `FPS: ${State.stats.fps}`;
            if (cpsEl) cpsEl.textContent = `CPS: ${cps}`;
            if (ppsEl) ppsEl.textContent = `PPS: ${pps}`;
            if (pingEl) pingEl.textContent = `Ping: ${State.stats.ping}ms`;
            if (killsEl) killsEl.textContent = `Kills: ${State.player.kills}`;
            if (hatEl) hatEl.textContent = `Hat: ${HAT_NAMES[State.player.currentHat] || "None"}`;
            if (modeEl) {
                modeEl.textContent = Settings.combat.legitMode ? "LEGIT" : "RAGE";
                modeEl.style.color = Settings.combat.legitMode ? "#4ade80" : "var(--th-accent-hi)";
            }

            const prog = PacketManager.hatCooldownProgress();
            const cdBar = this.$("#th-hat-cd-bar");
            const cdTxt = this.$("#th-hat-cd-txt");
            if (cdBar && cdTxt) {
                cdBar.style.width = `${Math.round(prog * 100)}%`;
                cdTxt.textContent = prog >= 1 ? "READY" : `${((1 - prog) * (HAT_COOLDOWN_MS / 1000)).toFixed(1)}s`;
                cdTxt.style.color = prog >= 1 ? "#4ade80" : "#f59e0b";
            }

            const arrEl = this.$("#thalor-arraylist");
            if (arrEl && Settings.visuals.arrayList && !Settings.combat.legitMode) {
                const modules = [
                    ["Auto Heal", Settings.combat.autoHeal],
                    ["Anti-Sync", Settings.combat.antiSync],
                    ["Auto Break Trap", Settings.combat.autoBreakTrap],
                    ["Auto Placer", Settings.combat.autoPlacer],
                    ["Auto Replacer", Settings.combat.autoReplacer],
                    ["Musket Sync", Settings.combat.musketSync],
                    ["Naginata Sync", Settings.combat.naginataSync],
                    ["Auto Mill", Settings.combat.autoMill],
                    ["Auto Scuba", Settings.combat.autoScuba],
                    ["Night Mode", Settings.visuals.nightMode],
                ];
                arrEl.innerHTML =
                    modules
                        .filter(([, on]) => on)
                        .map(([name]) => `<span class="th-mod-on">&bull; ${name}</span>`)
                        .join("") || `<span class="th-mod-off">No active modules</span>`;
            }

            if (this.targetHud) {
                const enemy = State.nearestEnemy;
                const dist = enemy ? Utils.dist(State.player, enemy) : Infinity;
                if (Settings.visuals.targetHud && State.player.alive && enemy && dist <= 400) {
                    this.targetHud.classList.add("visible");
                    const hp = Math.max(0, Math.min(100, Math.round(enemy.health || 0)));
                    this.$("#th-t-name").textContent = enemy.name || `Enemy #${enemy.id}`;
                    const winning = State.player.health >= hp;
                    const statusEl = this.$("#th-t-status");
                    statusEl.textContent = winning ? "Winning" : "Losing";
                    statusEl.style.color = winning ? "#4ade80" : "#ef4444";
                    this.$("#th-t-hp").style.width = `${hp}%`;
                    this.$("#th-t-dist").textContent = `Dist: ${Math.round(dist)}`;
                    this.$("#th-t-hat").textContent = `Hat: ${HAT_NAMES[enemy.hat] || "None"}`;
                    this.$("#th-t-hpval").textContent = `${hp} HP`;
                } else {
                    this.targetHud.classList.remove("visible");
                }
            }
        },

        applyCleanUi() {
            if (!Settings.visuals.cleanUi) return;
            setTimeout(() => {
                const clutterIds = [
                    "da-left",
                    "da-right",
                    "lostworld-io_300x250_2",
                    "lostworld-io_970x250",
                    "game-bottom-content",
                    "alsoTryImg",
                    "cross-promo",
                    "google_play",
                    "policy",
                ];
                for (const id of clutterIds) {
                    const el = document.getElementById(id);
                    if (el) el.style.display = "none";
                }
            }, 600);
        },
    };

    function getByPath(obj, path) {
        return path.split(".").reduce((acc, part) => (acc ? acc[part] : undefined), obj);
    }

    function setByPath(obj, path, value) {
        const parts = path.split(".");
        const last = parts.pop();
        const target = parts.reduce((acc, part) => acc[part], obj);
        target[last] = value;
    }

    function escapeHtml(str) {
        return String(str)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");
    }

    // =========================================================================
    // Input & Keybind Handlers (Keyboard + Mouse Buttons)
    // =========================================================================

    function triggerBindDown(code, isRepeat) {
        if (code === Settings.keybinds.toggleMenu && !isRepeat) {
            UI.toggleMenu();
            return;
        }
        if (State.menuOpen || Utils.isTyping()) return;

        const kb = Settings.keybinds;

        if (code === kb.primary) {
            State.mainWeapon = ItemType.PRIMARY;
            return;
        }
        if (code === kb.secondary && hasSecondaryWeapon()) {
            State.mainWeapon = ItemType.SECONDARY;
            return;
        }

        if (code === kb.spike) startMacro("spike", () => PacketManager.place(ItemType.SPIKE), getPlacementInterval);
        if (code === kb.trap) startMacro("trap", () => PacketManager.place(ItemType.TRAP), getPlacementInterval);
        if (code === kb.windmill) startMacro("windmill", () => PacketManager.place(ItemType.WINDMILL), getPlacementInterval);
        if (code === kb.wall) startMacro("wall", () => PacketManager.place(ItemType.WALL), getPlacementInterval);
        if (code === kb.platform) startMacro("platform", () => PacketManager.place(ItemType.PLATFORM), () => 80);
        if (code === kb.turret) startMacro("turret", () => PacketManager.place(ItemType.TURRET), () => 120);
        if (code === kb.spawn) startMacro("spawn", () => PacketManager.place(ItemType.SPAWN), () => 150);
        if (code === kb.heal) startMacro("heal", () => PacketManager.place(ItemType.FOOD), () => 80);

        if (isRepeat) return;

        if (code === kb.fastBreak && !State.flags.fastBreaking) {
            State.flags.fastBreaking = true;
            PacketManager.equipHat(Hats.DEMOLIST, true);
            PacketManager.selectSlot(hasSecondaryWeapon() ? ItemType.SECONDARY : ItemType.PRIMARY);
            PacketManager.attack(State.mouse.angle);
        }

        if (code === kb.spikeInsta) {
            executeSpikeInsta();
        }

        if (code === kb.autoAttack) {
            State.flags.autoAttackOn = !State.flags.autoAttackOn;
            PacketManager.autoAttack(State.flags.autoAttackOn);
        }

        const hatMap = [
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
        ];
        for (const [bind, hatId] of hatMap) {
            if (bind && code === bind) {
                PacketManager.equipHat(hatId, true);
                break;
            }
        }
    }

    function triggerBindUp(code) {
        const kb = Settings.keybinds;
        if (code === kb.spike) stopMacro("spike");
        if (code === kb.trap) stopMacro("trap");
        if (code === kb.windmill) stopMacro("windmill");
        if (code === kb.wall) stopMacro("wall");
        if (code === kb.platform) stopMacro("platform");
        if (code === kb.turret) stopMacro("turret");
        if (code === kb.spawn) stopMacro("spawn");
        if (code === kb.heal) stopMacro("heal");

        if (code === kb.fastBreak && State.flags.fastBreaking) {
            State.flags.fastBreaking = false;
            PacketManager.stopAttack();
            PacketManager.restoreWeapon();
            PacketManager.equipHat(State.player.previousHat || Hats.CRYSTAL, true);
        }
    }

    function attachInputListeners() {
        window.addEventListener("mousemove", (e) => {
            State.mouse.x = e.clientX;
            State.mouse.y = e.clientY;
            State.mouse.angle = Math.atan2(e.clientY - window.innerHeight / 2, e.clientX - window.innerWidth / 2);
        });

        window.addEventListener("blur", () => stopAllMacros());

        window.addEventListener("keydown", (e) => {
            if (UI.rebindingButton) {
                e.preventDefault();
                e.stopPropagation();
                const keyName = UI.rebindingButton.dataset.keybind;
                const newCode = e.code === "Backspace" ? "" : e.code;
                Settings.keybinds[keyName] = newCode;
                Storage.save(Settings);
                UI.rebindingButton.classList.remove("listening");
                UI.rebindingButton.textContent = Utils.formatKey(newCode);
                UI.rebindingButton = null;
                return;
            }
            triggerBindDown(e.code, e.repeat);
        });

        window.addEventListener("keyup", (e) => {
            triggerBindUp(e.code);
        });

        window.addEventListener("mousedown", (e) => {
            if (UI.rebindingButton) {
                const path = e.composedPath ? e.composedPath() : [];
                if (e.button === 0 && path.includes(UI.rebindingButton)) return;
                e.preventDefault();
                e.stopPropagation();
                const keyName = UI.rebindingButton.dataset.keybind;
                const newCode = `Mouse${e.button}`;
                Settings.keybinds[keyName] = newCode;
                Storage.save(Settings);
                UI.rebindingButton.classList.remove("listening");
                UI.rebindingButton.textContent = Utils.formatKey(newCode);
                UI.rebindingButton = null;
                return;
            }
            if (e.button !== 0) {
                triggerBindDown(`Mouse${e.button}`, false);
            }
        });

        window.addEventListener("mouseup", (e) => {
            if (e.button !== 0) {
                triggerBindUp(`Mouse${e.button}`);
            }
        });
    }

    // =========================================================================
    // Bootstrap
    // =========================================================================

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", () => {
            UI.init();
            attachInputListeners();
        });
    } else {
        UI.init();
        attachInputListeners();
    }
})();
