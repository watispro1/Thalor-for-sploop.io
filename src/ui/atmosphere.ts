import type { ThalorSettings } from "../settings/index.js";

const CLUTTER_IDS = [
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

/** Page-level cosmetics that live outside the shadow root: night tint + stars, clean UI, chat hiding. */
export class Atmosphere {
  private overlay: HTMLDivElement | null = null;
  private starTimer: ReturnType<typeof setInterval> | null = null;
  private stars = 0;

  constructor(private readonly getSettings: () => ThalorSettings) {}

  mount(): void {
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

  sync(): void {
    const s = this.getSettings();
    const wantStars = s.visuals.nightMode && !s.visuals.performanceMode;
    this.overlay?.classList.toggle("active", s.visuals.nightMode);
    this.syncStarTimer(wantStars);
    this.applyCleanUi(s.visuals.cleanUi);
    const chat = document.getElementById("chat-wrapper");
    if (chat) chat.style.visibility = s.misc.hideGameChat ? "hidden" : "";
  }

  private syncStarTimer(active: boolean): void {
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

  private applyCleanUi(hide: boolean): void {
    for (const id of CLUTTER_IDS) {
      const el = document.getElementById(id);
      if (el) el.style.display = hide ? "none" : "";
    }
  }
}
