import { CONFIG } from "../config.js";
import { Store } from "../store.js";
import { Api } from "../api.js";
import { Components } from "../ui/components.js";

export const Presence = {
  channel: null,
  userId: null,
  heartbeatTimer: null,
  visibilityHandler: null,
  pageHideHandler: null,

  async trackSelf() {
    if (!this.channel || !this.userId) return;
    try {
      await this.channel.track({
        user_id: this.userId,
        online_at: new Date().toISOString()
      });
    } catch (e) {}
  },

  async untrackSelf() {
    if (!this.channel) return;
    try {
      await this.channel.untrack();
    } catch (e) {}
  },

  async pingLastSeen() {
    if (!this.userId) return;
    const nowIso = new Date().toISOString();
    if (Store.profiles[this.userId]) {
      Store.profiles[this.userId].last_seen_at = nowIso;
    }
    await Api.touchLastSeen(this.userId);
  },

  syncFromChannel() {
    if (!this.channel) return;
    const prevOnline = new Set(Store.onlineUserIds);
    const stateObj = this.channel.presenceState() || {};
    const nextOnlineIds = Object.keys(stateObj).filter(
      (key) => Array.isArray(stateObj[key]) && stateObj[key].length > 0
    );

    const nextSet = new Set(nextOnlineIds);
    prevOnline.forEach((uid) => {
      if (!nextSet.has(uid) && Store.profiles[uid]) {
        Store.profiles[uid].last_seen_at = new Date().toISOString();
      }
    });

    Store.setOnlineUsers(nextOnlineIds);
    Components.renderPresenceStatus();
  },

  start(userId) {
    if (!userId) return;
    if (this.userId === userId && this.channel) return;
    this.stop();

    this.userId = userId;
    this.channel = Api.subscribePresence(CONFIG.PRESENCE_CHANNEL, userId, {
      onSync: () => this.syncFromChannel(),
      onSubscribed: async (status) => {
        if (status === "SUBSCRIBED" && document.visibilityState !== "hidden") {
          await this.trackSelf();
          await this.pingLastSeen();
        }
      }
    });

    this.heartbeatTimer = setInterval(() => {
      if (document.visibilityState === "visible") {
        this.pingLastSeen();
        Components.renderPresenceStatus();
      }
    }, CONFIG.LAST_SEEN_INTERVAL_MS);

    this.visibilityHandler = () => {
      if (!this.userId) return;
      if (document.visibilityState === "hidden") {
        this.pingLastSeen();
        this.untrackSelf();
      } else {
        this.trackSelf();
        this.pingLastSeen();
        Components.renderPresenceStatus();
      }
    };

    this.pageHideHandler = () => {
      this.untrackSelf();
    };

    document.addEventListener("visibilitychange", this.visibilityHandler);
    window.addEventListener("pagehide", this.pageHideHandler);
  },

  stop() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.visibilityHandler) {
      document.removeEventListener("visibilitychange", this.visibilityHandler);
      this.visibilityHandler = null;
    }
    if (this.pageHideHandler) {
      window.removeEventListener("pagehide", this.pageHideHandler);
      this.pageHideHandler = null;
    }
    if (this.channel) {
      Api.removeChannel(this.channel);
    }
    this.channel = null;
    this.userId = null;
    Store.onlineUserIds.clear();
  }
};
