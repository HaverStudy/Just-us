import { CONFIG } from "../config.js";
import { Utils } from "../utils.js";
import { Store } from "../store.js";
import { Api } from "../api.js";

export const Push = {
  registration: null,
  isSubscribed: false,

  isSupported() {
    return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  },

  urlBase64ToUint8Array(base64String) {
    const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
    const raw = atob(base64);
    const arr = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
    return arr;
  },

  renderButton() {
    const btn = Utils.$("pushBtn");
    if (!btn) return;
    btn.disabled = false;
    if (!this.isSupported()) {
      btn.textContent = "🔕";
      btn.title = "알림 켜기";
      btn.setAttribute("aria-label", "알림 켜기");
      btn.classList.remove("btn-soft");
      btn.classList.add("btn-light");
      return;
    }
    btn.textContent = this.isSubscribed ? "🔔" : "🔕";
    const label = this.isSubscribed ? "알림 켜짐 (눌러서 끄기)" : "알림 켜기";
    btn.title = label;
    btn.setAttribute("aria-label", label);
    btn.classList.toggle("btn-soft", this.isSubscribed);
    btn.classList.toggle("btn-light", !this.isSubscribed);
  },

  async sync() {
    if (!this.isSupported() || !Store.currentUser) {
      this.isSubscribed = false;
      this.renderButton();
      return;
    }
    try {
      const reg = await navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" });
      await reg.update().catch(() => {});
      this.registration = await navigator.serviceWorker.ready;
      const sub = await this.registration.pushManager.getSubscription();
      this.isSubscribed = Boolean(sub);
      if (sub) {
        const json = sub.toJSON();
        await Api.savePushSubscription({
          user_id: Store.currentUser.id,
          endpoint: sub.endpoint,
          p256dh: json.keys?.p256dh || "",
          auth: json.keys?.auth || ""
        });
      }
    } catch (err) {
      console.error("[Push.sync]", err);
    }
    this.renderButton();
  },

  async toggle() {
    if (!Store.currentUser) return;
    if (!this.isSupported()) {
      Utils.showToast("아이폰은 Safari에서 '홈 화면에 추가'한 앱으로 열어야 알림을 켤 수 있어요.", true);
      return;
    }

    const btn = Utils.$("pushBtn");
    btn.disabled = true;

    try {
      const reg = await navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" });
      await reg.update().catch(() => {});
      this.registration = await navigator.serviceWorker.ready;
      const existing = await this.registration.pushManager.getSubscription();

      if (existing) {
        await Api.deletePushSubscription(existing.endpoint);
        await existing.unsubscribe();
        this.isSubscribed = false;
        Utils.showToast("알림을 껐습니다.");
      } else {
        const perm = await Notification.requestPermission();
        if (perm !== "granted") {
          Utils.showToast("알림 권한이 거부되었습니다. 기기 설정에서 허용해 주세요.", true);
          return;
        }
        const sub = await this.registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: this.urlBase64ToUint8Array(CONFIG.VAPID_PUBLIC_KEY)
        });
        const json = sub.toJSON();
        const res = await Api.savePushSubscription({
          user_id: Store.currentUser.id,
          endpoint: sub.endpoint,
          p256dh: json.keys?.p256dh || "",
          auth: json.keys?.auth || ""
        });
        if (res.error) {
          Utils.showToast(`구독 저장 실패: ${res.error.message}`, true);
          return;
        }
        this.isSubscribed = true;
        Utils.showToast("알림이 켜졌습니다! 🔔");
      }
    } catch (err) {
      Utils.showToast(`알림 설정 오류: ${err.message}`, true);
    } finally {
      this.renderButton();
    }
  },

  bind() {
    Utils.$("pushBtn").addEventListener("click", () => this.toggle());
  }
};
