import { CONFIG } from "../config.js";
import { Utils } from "../utils.js";
import { Bus } from "../bus.js";
import { Store } from "../store.js";
import { Api } from "../api.js";
import { Components } from "../ui/components.js";

export const Dm = {
  channel: null,
  userId: null,
  visibilityHandler: null,
  _syncingMissed: false,
  _sending: false,
  _vpRaf: 0,

  start(userId) {
    if (!userId) return;
    if (this.userId === userId && this.channel) return;
    this.stop();

    this.userId = userId;
    this.loadMessages({ appendOlder: false });

    this.channel = Api.subscribeDm(CONFIG.DM_CHANNEL, {
      onInsert: (msg) => this.handleRealtimeInsert(msg),
      onUpdate: (msg) => this.handleRealtimeUpdate(msg),
      onDelete: (id) => this.handleRealtimeDelete(id)
    });

    this.visibilityHandler = () => {
      if (document.visibilityState !== "visible") return;
      this.syncMissedMessages();
      if (Store.activeTab === "dm") {
        this.markAsRead();
        this.syncViewportLayout();
      }
    };
    document.addEventListener("visibilitychange", this.visibilityHandler);
  },

  stop() {
    if (this.visibilityHandler) {
      document.removeEventListener("visibilitychange", this.visibilityHandler);
      this.visibilityHandler = null;
    }
    if (this.channel) {
      Api.removeChannel(this.channel);
    }
    this.channel = null;
    this.userId = null;
    this._syncingMissed = false;
    this._sending = false;
    this.clearPendingPhoto();
    this.updateUnreadBadge();
    this.resetViewportLayout();
  },

  resetViewportLayout() {
    document.body.classList.remove("is-dm-tab", "dm-kb-open");
    const dmCard = Utils.$("dmView")?.querySelector(".dm-card");
    if (dmCard) dmCard.style.height = "";
  },

  scheduleViewportSync() {
    if (this._vpRaf) cancelAnimationFrame(this._vpRaf);
    this._vpRaf = requestAnimationFrame(() => {
      this._vpRaf = 0;
      this.syncViewportLayout();
    });
  },

  syncViewportLayout() {
    const isDm = Store.activeTab === "dm" && Boolean(Store.currentUser);
    if (!isDm) {
      this.resetViewportLayout();
      return;
    }

    document.body.classList.add("is-dm-tab");
    const dmCard = Utils.$("dmView")?.querySelector(".dm-card");
    if (!dmCard) return;

    if (window.innerWidth > 640) {
      document.body.classList.remove("dm-kb-open");
      dmCard.style.height = "";
      return;
    }

    const vv = window.visualViewport;
    const vpHeight = vv ? vv.height : window.innerHeight;
    const input = Utils.$("dmInput");
    const isFocused = document.activeElement === input;
    const heightDiff = vv ? window.innerHeight - vv.height : 0;
    const kbOpen = heightDiff > 100 || (isFocused && vpHeight < window.screen.height * 0.72);

    document.body.classList.toggle("dm-kb-open", kbOpen);

    const stickyTop = document.querySelector(".sticky-top");
    const stickyHeight = stickyTop ? stickyTop.getBoundingClientRect().height : 0;
    const gap = kbOpen ? 4 : 6;
    const targetHeight = Math.max(220, Math.floor(vpHeight - stickyHeight - gap));
    dmCard.style.height = `${targetHeight}px`;

    if (kbOpen) {
      if (window.scrollY > 0) {
        window.scrollTo(0, 0);
      }
      this.scrollToBottom();
    }
  },

  async loadMessages({ appendOlder = false } = {}) {
    if (!Store.currentUser) return;
    const reqId = ++Store.dmRequestId;
    const beforeIso = appendOlder && Store.messages.length ? Store.messages[0].created_at : null;

    const res = await Api.fetchMessages(CONFIG.DM_PAGE_SIZE, beforeIso);
    if (reqId !== Store.dmRequestId || res.error) return;

    const rows = (res.data || []).slice().reverse();
    Store.hasMoreMessages = (res.data || []).length === CONFIG.DM_PAGE_SIZE;

    const imgPaths = rows.map((m) => m.image_path).filter(Boolean);
    if (imgPaths.length > 0) {
      await Api.getPhotoUrlsBatch(imgPaths);
    }
    if (reqId !== Store.dmRequestId) return;

    if (appendOlder) {
      const existingIds = new Set(Store.messages.map((m) => m.id));
      const olderOnly = rows.filter((m) => !existingIds.has(m.id));
      Store.messages = [...olderOnly, ...Store.messages];
    } else {
      Store.messages = rows;
    }

    this.updateUnreadBadge();
    this.renderHeader();

    if (Store.activeTab === "dm") {
      this.renderMessages(appendOlder ? "prepend" : "bottom");
      if (document.visibilityState === "visible") {
        this.markAsRead();
      }
    }
  },

  isNearBottom() {
    const listEl = Utils.$("dmList");
    if (!listEl) return true;
    return listEl.scrollHeight - listEl.scrollTop - listEl.clientHeight < 120;
  },

  scrollToBottom() {
    const listEl = Utils.$("dmList");
    if (!listEl) return;
    listEl.scrollTop = listEl.scrollHeight;
  },

  appendMessageNode(msg, { scroll = true } = {}) {
    if (!msg) return;
    const listEl = Utils.$("dmList");
    if (!listEl) return;

    listEl.querySelector(".dm-empty")?.remove();

    let html = "";
    const dividers = listEl.querySelectorAll(".dm-day-divider");
    const lastDivider = dividers[dividers.length - 1];
    const lastDayKey = lastDivider?.getAttribute("data-day-key") || "";
    const dayKey = Utils.formatDateKey(msg.created_at);
    if (dayKey && dayKey !== lastDayKey) {
      html += `<div class="dm-day-divider" data-day-key="${Utils.escapeHtml(dayKey)}">${Utils.escapeHtml(Utils.formatDayLabel(msg.created_at))}</div>`;
    }
    html += this.renderBubble(msg);
    listEl.insertAdjacentHTML("beforeend", html);

    if (!scroll) return;

    this.scrollToBottom();
    const img = listEl.querySelector(`.dm-row[data-msg-id="${msg.id}"] .dm-bubble-img`);
    if (img) {
      img.addEventListener(
        "load",
        () => {
          this.scrollToBottom();
        },
        { once: true }
      );
    }
  },

  removeMessageNode(msgId) {
    const listEl = Utils.$("dmList");
    if (!listEl) return;
    const row = listEl.querySelector(`.dm-row[data-msg-id="${msgId}"]`);
    if (!row) return;

    let divider = row.previousElementSibling;
    while (divider && !divider.classList.contains("dm-day-divider")) {
      divider = divider.previousElementSibling;
    }

    row.remove();

    if (divider) {
      let next = divider.nextElementSibling;
      while (next && !next.classList.contains("dm-day-divider")) {
        if (next.classList.contains("dm-row")) break;
        next = next.nextElementSibling;
      }
      if (!next || next.classList.contains("dm-day-divider")) {
        divider.remove();
      }
    }

    if (!listEl.querySelector(".dm-row")) {
      listEl.innerHTML = '<div class="dm-empty">아직 나눈 메시지가 없어요.<br/>첫 속삭임을 보내보세요 💌</div>';
    }
  },

  async syncMissedMessages() {
    if (this._syncingMissed || !Store.currentUser) return;
    if (!Store.messages.length) return;

    const lastIso = Store.messages[Store.messages.length - 1].created_at;
    if (!lastIso) return;

    this._syncingMissed = true;
    const lastIdBefore = Store.messages[Store.messages.length - 1].id;
    const nearBottom = this.isNearBottom();

    try {
      const res = await Api.fetchMessagesSince(lastIso);
      if (res.error || !Array.isArray(res.data) || !res.data.length) return;
      if (!Store.currentUser) return;

      const knownIds = new Set(Store.messages.map((m) => m.id));
      const fetched = res.data.filter((m) => !knownIds.has(m.id));
      if (!fetched.length) return;

      const imagePaths = fetched.map((m) => m.image_path).filter(Boolean);
      if (imagePaths.length > 0) {
        await Api.getPhotoUrlsBatch(imagePaths);
      }
      if (!Store.currentUser) return;

      const currentKnownIds = new Set(Store.messages.map((m) => m.id));
      const messagesToAdd = fetched.filter((m) => !currentKnownIds.has(m.id));
      if (!messagesToAdd.length) return;

      const lastIdNow = Store.messages[Store.messages.length - 1]?.id;
      const storeChangedDuringSync = lastIdNow !== lastIdBefore;

      Store.messages.push(...messagesToAdd);
      Store.messages.sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
      this.updateUnreadBadge();

      if (Store.activeTab === "dm") {
        if (storeChangedDuringSync) {
          this.renderMessages("preserve");
        } else {
          messagesToAdd.forEach((msg) => {
            this.appendMessageNode(msg, { scroll: nearBottom || msg.sender_id === Store.currentUser.id });
          });
        }
        if (document.visibilityState === "visible") {
          await this.markAsRead();
        }
      }
    } catch (err) {
      console.error("[Dm.syncMissedMessages]", err);
    } finally {
      this._syncingMissed = false;
    }
  },

  async handleRealtimeInsert(msg) {
    if (!Store.currentUser) return;
    const exists = Store.messages.some((m) => m.id === msg.id);
    if (exists) return;

    if (msg.image_path) {
      await Api.getPhotoUrlsBatch([msg.image_path]);
    }
    if (!Store.currentUser) return;
    if (Store.messages.some((m) => m.id === msg.id)) return;

    const nearBottom = this.isNearBottom();
    Store.messages.push(msg);
    Store.messages.sort((a, b) => new Date(a.created_at) - new Date(b.created_at));

    const isFromPartner = msg.sender_id !== Store.currentUser.id;
    const isViewingDm = Store.activeTab === "dm" && document.visibilityState === "visible";
    const isLastMessage = Store.messages[Store.messages.length - 1]?.id === msg.id;

    if (Store.activeTab === "dm") {
      if (isLastMessage) {
        this.appendMessageNode(msg, { scroll: nearBottom || !isFromPartner });
      } else {
        this.renderMessages(isFromPartner ? "preserve" : "bottom");
      }
    }

    if (isFromPartner && isViewingDm) {
      await this.markAsRead();
    } else if (isFromPartner) {
      this.updateUnreadBadge();
      Utils.showToast(`💌 ${Store.displayName(msg.sender_id)} 님의 새 메시지`);
    }
  },

  handleRealtimeUpdate(updated) {
    const idx = Store.messages.findIndex((m) => m.id === updated.id);
    if (idx === -1) return;
    Store.messages[idx] = { ...Store.messages[idx], ...updated };
    this.updateUnreadBadge();

    if (Store.activeTab === "dm" && updated.read_at) {
      const unreadEl = Utils.$("dmList")?.querySelector(`.dm-row[data-msg-id="${updated.id}"] .dm-unread-num`);
      if (unreadEl) unreadEl.remove();
    }
  },

  handleRealtimeDelete(deletedId) {
    const prevLen = Store.messages.length;
    Store.messages = Store.messages.filter((m) => m.id !== deletedId);
    if (Store.messages.length === prevLen) return;

    this.updateUnreadBadge();
    if (Store.activeTab === "dm") {
      this.removeMessageNode(deletedId);
    }
  },

  async markAsRead() {
    if (!Store.currentUser) return;
    const unreadPartnerMsgs = Store.messages.filter(
      (m) => m.sender_id !== Store.currentUser.id && !m.read_at
    );
    if (!unreadPartnerMsgs.length) {
      this.updateUnreadBadge();
      return;
    }

    const nowIso = new Date().toISOString();
    unreadPartnerMsgs.forEach((m) => { m.read_at = nowIso; });
    this.updateUnreadBadge();

    await Api.markMessagesRead(Store.currentUser.id);
  },

  updateUnreadBadge() {
    const badge = Utils.$("dmUnreadBadge");
    if (!badge) return;
    const count = Store.unreadDmCount();
    if (count > 0) {
      badge.textContent = count > 99 ? "99+" : String(count);
      badge.classList.remove("hidden");
    } else {
      badge.classList.add("hidden");
    }
  },

  onTabEnter() {
    this.renderHeader();
    this.syncViewportLayout();
    this.renderMessages("bottom");
    this.markAsRead();
  },

  renderHeader() {
    const headerEl = Utils.$("dmHeader");
    if (!headerEl || !Store.currentUser) return;

    const partner = Store.partnerProfile();
    if (!partner) {
      headerEl.innerHTML = `<span class="sub">💌 Love Whisper</span>`;
      return;
    }

    headerEl.innerHTML = `
      <div class="dm-partner-wrap">
        ${Components.avatar(partner.id, "avatar-md", true)}
        <div>
          <div class="dm-partner-name">${Utils.escapeHtml(partner.nickname || "상대방")}</div>
          <div class="profile-mini-status" data-user-id="${Utils.escapeHtml(partner.id)}">
            ${Components.statusPill(partner.id, false)}
          </div>
        </div>
      </div>
      <span class="sub">💌 Love Whisper</span>
    `;
  },

  renderBubble(msg) {
    const isMine = Boolean(Store.currentUser && msg.sender_id === Store.currentUser.id);
    const imgUrl = msg.image_path ? Store.cachedUrl(msg.image_path) : "";

    const imgHtml = imgUrl
      ? `<img src="${Utils.escapeHtml(imgUrl)}" alt="전송된 사진" class="dm-bubble-img" data-storage-path="${Utils.escapeHtml(msg.image_path)}" data-dm-open-img="${Utils.escapeHtml(imgUrl)}" loading="lazy" />`
      : "";
    const textHtml = msg.content ? `<div>${Utils.escapeHtml(msg.content)}</div>` : "";
    const unreadHtml = isMine && !msg.read_at ? `<span class="dm-unread-num">1</span>` : "";
    const delHtml = isMine
      ? `<button type="button" class="dm-del-btn" data-dm-del="${msg.id}">삭제</button>`
      : "";
    const timeHtml = `<span>${Utils.escapeHtml(Utils.formatTimeOnly(msg.created_at))}</span>`;

    if (isMine) {
      return `
        <div class="dm-row is-mine" data-msg-id="${msg.id}">
          <div class="dm-meta">
            ${unreadHtml}
            ${timeHtml}
            ${delHtml}
          </div>
          <div class="dm-bubble-col">
            <div class="dm-bubble">${imgHtml}${textHtml}</div>
          </div>
        </div>
      `;
    }

    return `
      <div class="dm-row" data-msg-id="${msg.id}">
        ${Components.avatar(msg.sender_id, "avatar-md", true)}
        <div class="dm-bubble-col">
          <div class="dm-bubble">${imgHtml}${textHtml}</div>
        </div>
        <div class="dm-meta">${timeHtml}</div>
      </div>
    `;
  },

  renderMessages(scrollMode = "preserve") {
    const listEl = Utils.$("dmList");
    if (!listEl) return;

    const prevScrollHeight = listEl.scrollHeight;
    const prevScrollTop = listEl.scrollTop;

    if (!Store.messages.length) {
      listEl.innerHTML =
        '<div class="dm-empty">아직 나눈 메시지가 없어요.<br/>첫 속삭임을 보내보세요 💌</div>';
      return;
    }

    let html = "";
    if (Store.hasMoreMessages) {
      html += `<button type="button" id="dmLoadOlderBtn" class="btn-light btn-sm dm-load-older">이전 대화 더 보기</button>`;
    }

    let lastDayKey = "";
    Store.messages.forEach((msg) => {
      const dayKey = Utils.formatDateKey(msg.created_at);
      if (dayKey && dayKey !== lastDayKey) {
        html += `<div class="dm-day-divider" data-day-key="${Utils.escapeHtml(dayKey)}">${Utils.escapeHtml(Utils.formatDayLabel(msg.created_at))}</div>`;
        lastDayKey = dayKey;
      }
      html += this.renderBubble(msg);
    });

    listEl.innerHTML = html;

    if (scrollMode === "bottom") {
      listEl.scrollTop = listEl.scrollHeight;
    } else if (scrollMode === "prepend") {
      listEl.scrollTop = listEl.scrollHeight - prevScrollHeight;
    } else {
      listEl.scrollTop = prevScrollTop;
    }
  },

  setPendingPhoto(file) {
    if (!file || !file.type.startsWith("image/")) return;
    this.clearPendingPhoto();
    Store.dmPendingPhoto = {
      file,
      previewUrl: URL.createObjectURL(file)
    };
    const box = Utils.$("dmPhotoPreview");
    if (box) {
      box.innerHTML = `
        <div class="preview-thumb" style="width:58px; height:58px;">
          <img src="${Utils.escapeHtml(Store.dmPendingPhoto.previewUrl)}" alt="첨부 사진" />
          <button type="button" class="preview-remove" data-dm-clear-photo="1" aria-label="사진 취소">✕</button>
        </div>
        <span class="sub">사진 1장 첨부됨</span>
      `;
      box.classList.remove("hidden");
    }
  },

  clearPendingPhoto() {
    if (Store.dmPendingPhoto?.previewUrl) {
      URL.revokeObjectURL(Store.dmPendingPhoto.previewUrl);
    }
    Store.dmPendingPhoto = null;
    const box = Utils.$("dmPhotoPreview");
    if (box) {
      box.innerHTML = "";
      box.classList.add("hidden");
    }
  },

  async handleSubmit(e) {
    if (e && typeof e.preventDefault === "function") e.preventDefault();
    if (!Store.currentUser || this._sending) return;

    const input = Utils.$("dmInput");
    const sendBtn = Utils.$("dmSendBtn");
    const content = input.value.trim();
    const pendingFile = Store.dmPendingPhoto?.file || null;

    if (!content && !pendingFile) return;

    const wasFocused = document.activeElement === input;
    this._sending = true;
    sendBtn.disabled = true;

    // 전송 직후 입력창을 비워 연속 입력이 가능하게 하고, 포커스(자판)를 유지한다.
    input.value = "";
    input.style.height = "";
    if (wasFocused) {
      input.focus({ preventScroll: true });
    }

    let imagePath = null;

    try {
      if (pendingFile) {
        const upRes = await Api.uploadPhoto(Store.currentUser.id, pendingFile, "dm");
        if (upRes.error) {
          if (!input.value && content) input.value = content;
          Utils.showToast(`사진 전송 실패: ${upRes.error.message}`, true);
          return;
        }
        imagePath = upRes.imagePath;
      }

      const res = await Api.sendMessage({
        sender_id: Store.currentUser.id,
        content,
        image_path: imagePath
      });

      if (res.error || !res.data) {
        if (imagePath) await Api.removePhotos([imagePath]);
        if (!input.value && content) input.value = content;
        Utils.showToast(`메시지 전송 실패: ${res.error?.message || "오류"}`, true);
        return;
      }

      this.clearPendingPhoto();

      if (res.data.image_path) {
        await Api.getPhotoUrlsBatch([res.data.image_path]);
      }

      if (!Store.messages.some((m) => m.id === res.data.id)) {
        Store.messages.push(res.data);
        Store.messages.sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
        this.updateUnreadBadge();

        if (Store.activeTab === "dm") {
          const isLastMessage = Store.messages[Store.messages.length - 1]?.id === res.data.id;
          if (isLastMessage) {
            this.appendMessageNode(res.data, { scroll: true });
          } else {
            this.renderMessages("bottom");
          }
        }
      }
    } finally {
      this._sending = false;
      sendBtn.disabled = false;
    }
  },

  async handleClick(e) {
    const avatarBtn = e.target.closest("[data-view-profile]");
    if (avatarBtn && Store.currentUser) {
      const targetUid = avatarBtn.getAttribute("data-view-profile");
      if (targetUid) Bus.emit("nav:open-profile", targetUid);
      return;
    }

    if (e.target.closest("#dmLoadOlderBtn")) {
      const btn = e.target.closest("#dmLoadOlderBtn");
      btn.disabled = true;
      btn.textContent = "불러오는 중...";
      await this.loadMessages({ appendOlder: true });
      return;
    }

    if (e.target.closest("[data-dm-clear-photo]")) {
      this.clearPendingPhoto();
      return;
    }

    const imgEl = e.target.closest("[data-dm-open-img]");
    if (imgEl) {
      const url = imgEl.getAttribute("data-dm-open-img");
      if (url) Bus.emit("lightbox:open", { urls: [url], index: 0 });
      return;
    }

    const delBtn = e.target.closest("[data-dm-del]");
    if (delBtn && Store.currentUser) {
      if (!confirm("이 메시지를 삭제할까요?")) return;
      const msgId = Number(delBtn.getAttribute("data-dm-del"));
      const target = Store.messages.find((m) => m.id === msgId);
      delBtn.disabled = true;

      const res = await Api.deleteMessage(msgId);
      if (res.error) {
        delBtn.disabled = false;
        Utils.showToast("메시지 삭제에 실패했습니다.", true);
        return;
      }

      if (target?.image_path) {
        try {
          const rmRes = await Api.removePhotos([target.image_path]);
          if (rmRes?.error) console.warn("[Dm.deleteMessage] photo cleanup failed", rmRes.error);
        } catch (err) {
          console.warn("[Dm.deleteMessage] photo cleanup failed", err);
        }
      }

      Store.messages = Store.messages.filter((m) => m.id !== msgId);
      this.updateUnreadBadge();
      if (Store.activeTab === "dm") this.removeMessageNode(msgId);
      Utils.showToast("메시지를 삭제했습니다.");
    }
  },

  bind() {
    const input = Utils.$("dmInput");
    const sendBtn = Utils.$("dmSendBtn");
    const dmList = Utils.$("dmList");
    const dmForm = Utils.$("dmForm");

    Utils.$("dmPhotoBtn").addEventListener("click", () => Utils.$("dmPhotoInput").click());

    Utils.$("dmPhotoInput").addEventListener("change", () => {
      const file = Utils.$("dmPhotoInput").files[0];
      if (file) this.setPendingPhoto(file);
      Utils.$("dmPhotoInput").value = "";
    });

    input.addEventListener("input", () => {
      input.style.height = "auto";
      input.style.height = `${Math.min(input.scrollHeight, 110)}px`;
    });

    input.addEventListener("keydown", (e) => {
      const isTouch = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
      if (!isTouch && e.key === "Enter" && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        dmForm.requestSubmit();
      }
    });

    // 키보드 열림/닫힘 시 DM 높이 동기화 (iOS/안드로이드 공용)
    input.addEventListener("focus", () => {
      this.scheduleViewportSync();
      setTimeout(() => this.syncViewportLayout(), 150);
      setTimeout(() => this.syncViewportLayout(), 350);
    });

    input.addEventListener("blur", () => {
      setTimeout(() => this.syncViewportLayout(), 100);
    });

    if (window.visualViewport) {
      window.visualViewport.addEventListener("resize", () => this.scheduleViewportSync());
      window.visualViewport.addEventListener("scroll", () => this.scheduleViewportSync());
    }
    window.addEventListener("resize", () => this.scheduleViewportSync());

    // 데스크톱/안드로이드에서 전송 버튼 클릭 시 입력창 포커스 유지
    sendBtn.addEventListener("mousedown", (e) => {
      e.preventDefault();
    });

    // 모바일(iOS/안드로이드)에서 전송 버튼 탭 시 자판이 내려가지 않도록 포커스 유지 후 전송
    let sendTouchActive = false;
    sendBtn.addEventListener("touchstart", () => {
      sendTouchActive = true;
    }, { passive: true });

    sendBtn.addEventListener("touchcancel", () => {
      sendTouchActive = false;
    }, { passive: true });

    sendBtn.addEventListener("touchend", (e) => {
      if (!sendTouchActive) return;
      sendTouchActive = false;

      const touch = e.changedTouches && e.changedTouches[0];
      if (!touch) return;
      const hit = document.elementFromPoint(touch.clientX, touch.clientY);
      if (!hit || !sendBtn.contains(hit)) return;

      e.preventDefault();
      if (!this._sending) {
        this.handleSubmit(e);
      }
    });

    // 채팅창 터치 또는 스크롤 시 자판 내리기
    let listTouchStartY = 0;
    dmList.addEventListener("touchstart", (e) => {
      if (e.touches && e.touches[0]) {
        listTouchStartY = e.touches[0].clientY;
      }
    }, { passive: true });

    dmList.addEventListener("touchmove", (e) => {
      if (document.activeElement !== input) return;
      const touch = e.touches && e.touches[0];
      if (!touch) return;
      if (Math.abs(touch.clientY - listTouchStartY) > 10) {
        input.blur();
      }
    }, { passive: true });

    dmList.addEventListener("click", () => {
      if (document.activeElement === input) {
        input.blur();
      }
    });

    // 입력창 영역을 아래로 슬라이드하면 자판 내리기
    const composer = dmForm.closest(".dm-composer");
    if (composer) {
      let compStartX = 0;
      let compStartY = 0;

      composer.addEventListener("touchstart", (e) => {
        if (e.touches && e.touches[0]) {
          compStartX = e.touches[0].clientX;
          compStartY = e.touches[0].clientY;
        }
      }, { passive: true });

      composer.addEventListener("touchmove", (e) => {
        if (document.activeElement !== input) return;
        const touch = e.touches && e.touches[0];
        if (!touch) return;
        const dy = touch.clientY - compStartY;
        const dx = Math.abs(touch.clientX - compStartX);
        if (dy > 24 && dy > dx) {
          input.blur();
        }
      }, { passive: true });
    }

    dmForm.addEventListener("submit", (e) => this.handleSubmit(e));
    Utils.$("dmView").addEventListener("click", (e) => this.handleClick(e));

    Bus.on("tab:changed", (tab) => {
      if (tab === "dm") {
        this.onTabEnter();
      } else {
        this.resetViewportLayout();
      }
    });
    Bus.on("data:loaded", () => {
      this.renderHeader();
    });

    Bus.on("profile:updated", () => this.renderHeader());
  }
};
