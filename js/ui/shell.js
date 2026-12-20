import { Utils } from "../utils.js";
import { Bus } from "../bus.js";
import { Store } from "../store.js";
import { Api } from "../api.js";
import { Components } from "./components.js";

export const Shell = {
  renderHeader() {
    const userInfo = Utils.$("userInfo");
    if (!Store.currentUser) {
      userInfo.textContent = "둘만의 비공개 공간";
    } else {
      userInfo.textContent = `${Store.displayName(Store.currentUser.id)} 님`;
    }
    Components.renderPresenceStatus();
  },

  switchTab(tabName) {
    Store.activeTab = tabName;
    Utils.$$(".tab-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-tab") === tabName);
    });
    Utils.$("feedView").classList.toggle("hidden", tabName !== "feed");
    Utils.$("dmView").classList.toggle("hidden", tabName !== "dm");
    Utils.$("profileView").classList.toggle("hidden", tabName !== "profile");
    Bus.emit("tab:changed", tabName);
  },

  renderAuthView(user) {
    const $ = Utils.$;
    if (user) {
      $("authCard").classList.add("hidden");
      $("appArea").classList.remove("hidden");
      $("mainTabs").classList.remove("hidden");
      $("pushBtn").classList.remove("hidden");
      $("refreshBtn").classList.remove("hidden");
      this.renderHeader();
    } else {
      $("authCard").classList.remove("hidden");
      $("appArea").classList.add("hidden");
      $("mainTabs").classList.add("hidden");
      $("pushBtn").classList.add("hidden");
      $("refreshBtn").classList.add("hidden");
      this.renderHeader();
      $("feedList").innerHTML = "";
      $("dmList").innerHTML = "";
    }
  },

  bind() {
    // 탭 전환 (프로필 탭 직접 클릭 시 항상 내 프로필로 복귀)
    Utils.$$(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const tab = btn.getAttribute("data-tab");
        if (tab === "profile" && Store.currentUser) {
          Store.viewingProfileId = Store.currentUser.id;
        }
        Shell.switchTab(tab);
      });
    });

    // 로그인
    Utils.$("loginForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const loginBtn = Utils.$("loginBtn");
      const authMsg = Utils.$("authMsg");
      loginBtn.disabled = true;
      authMsg.textContent = "로그인 중...";

      const email = Utils.$("emailInput").value.trim();
      const password = Utils.$("passwordInput").value;
      const res = await Api.signIn(email, password);

      loginBtn.disabled = false;
      if (res.error) {
        authMsg.textContent = `로그인 실패: ${res.error.message}`;
        return;
      }
      authMsg.textContent = "";
      Utils.$("passwordInput").value = "";
    });

    // 프로필 수정 시 헤더와 접속 상태 배지만 즉시 갱신한다.
    Bus.on("profile:updated", () => this.renderHeader());
  }
};
