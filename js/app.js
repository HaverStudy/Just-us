import { Utils } from "./utils.js";
import { Bus } from "./bus.js";
import { Store } from "./store.js";
import { Api } from "./api.js";
import { Shell } from "./ui/shell.js";
import { Media } from "./ui/media.js";
import { Lightbox } from "./ui/lightbox.js";
import { Feed } from "./features/feed.js";
import { Presence } from "./features/presence.js";
import { Profile } from "./features/profile.js";
import { Dm } from "./features/dm.js";
import { Push } from "./features/push.js";

/* =============================================================================
   17. App — 부트스트랩 · 인증 · Service Worker 메시지 · 딥링크
   ============================================================================= */
const VALID_TABS = ["feed", "dm", "profile"];

function isValidTab(tab) {
  return VALID_TABS.includes(tab);
}

export const App = {
  requestedTab: "",

  handleSessionChange(user) {
    const prevId = Store.currentUser?.id || null;
    const nextId = user?.id || null;

    Store.currentUser = user || null;
    Shell.renderAuthView(Store.currentUser);

    if (nextId && nextId !== prevId) {
      Store.viewingProfileId = nextId;
      setTimeout(() => {
        Feed.load();
        Presence.start(nextId);
        Dm.start(nextId);
        Push.sync();

        const requestedTab = this.consumeRequestedTab();
        if (requestedTab) Shell.switchTab(requestedTab);
      }, 0);
    } else if (!nextId) {
      Presence.stop();
      Dm.stop();
      Push.isSubscribed = false;
      Lightbox.close();
      Profile.closeAllModals();
      Media.clearFiles();
      Store.feedRequestId += 1;
      Store.dmRequestId += 1;
      Store.reset();
      Shell.switchTab("feed");
    }
  },

  consumeRequestedTab() {
    const tab = this.requestedTab;
    this.requestedTab = "";

    if (!isValidTab(tab)) return "";
    if (!Store.currentUser) {
      this.requestedTab = tab;
      return "";
    }

    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has("tab")) {
        url.searchParams.delete("tab");
        window.history.replaceState(null, "", url.pathname + url.search + url.hash);
      }
    } catch (e) {
      // URL API를 사용할 수 없는 환경에서는 쿼리 정리만 건너뛴다.
    }

    return tab;
  },

  handleNavigateTab(tab) {
    if (!isValidTab(tab)) return;

    if (Store.currentUser) {
      Shell.switchTab(tab);
    } else {
      this.requestedTab = tab;
    }
  },

  initServiceWorkerMessages() {
    navigator.serviceWorker?.addEventListener("message", (event) => {
      const data = event.data || {};
      if (data.type === "NAVIGATE_TAB") {
        this.handleNavigateTab(data.tab);
      }
    });
  },

  async logout(btn) {
    if (btn) btn.disabled = true;
    await Presence.pingLastSeen();
    Presence.stop();
    Dm.stop();
    const res = await Api.signOut();
    if (res.error) {
      if (btn) btn.disabled = false;
      Utils.showToast("로그아웃 실패: " + res.error.message, true);
    }
  },

  bind() {
    Shell.bind();
    Lightbox.bind();
    Feed.bindComposer();
    Feed.bind([Utils.$("feedList"), Utils.$("postDetailBody")]);
    Profile.bind();
    Dm.bind();
    Push.bind();

    // 로그아웃 (프로필 탭에서 발행)
    Bus.on("auth:logout", (btn) => this.logout(btn));

    // 새로고침 (피드 + Love Whisper 동시 최신화)
    Utils.$("refreshBtn").addEventListener("click", async () => {
      if (!Store.currentUser) return;
      await Promise.all([
        Feed.load({ notify: false }),
        Dm.loadMessages({ appendOlder: false })
      ]);
      Utils.showToast("새로고침 완료!");
    });

    // 키보드 단축키 (라이트박스 우선, 그 외 모달 닫기)
    document.addEventListener("keydown", (e) => {
      if (Lightbox.isOpen) {
        if (e.key === "Escape") Lightbox.close();
        else if (e.key === "ArrowLeft") Lightbox.step(-1);
        else if (e.key === "ArrowRight") Lightbox.step(1);
        return;
      }
      if (e.key === "Escape") Profile.closeAllModals();
    });
  },

  initAuthListener() {
    Api.onAuthChange((event, session) => {
      if (event === "SIGNED_OUT") {
        this.handleSessionChange(null);
        return;
      }
      if (event === "INITIAL_SESSION" || event === "SIGNED_IN" || event === "TOKEN_REFRESHED") {
        this.handleSessionChange(session?.user || null);
      }
    });
  },

  init() {
    if (!window.supabase) {
      Utils.$("authMsg").textContent = "네트워크 오류로 앱을 불러오지 못했습니다. 새로고침해 주세요.";
      return;
    }

    this.requestedTab = Utils.parseQueryTab();
    Api.init();
    Media.bindImageRecovery();
    this.bind();
    this.initServiceWorkerMessages();
    this.initAuthListener();
  }
};

App.init();
