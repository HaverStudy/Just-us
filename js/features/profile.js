import { Utils } from "../utils.js";
import { Bus } from "../bus.js";
import { Store } from "../store.js";
import { Api } from "../api.js";
import { Components } from "../ui/components.js";
import { Shell } from "../ui/shell.js";
import { Media } from "../ui/media.js";
import { PostCard } from "../ui/post-card.js";
import { Comments } from "./comments.js";

export const Profile = {
  _postLoads: {},
  _profileLoadErrors: {},
  _interactionLoads: {},

  openUserProfile(userId) {
    if (!Store.currentUser || !userId) return;
    this.closePostModal();
    Store.viewingProfileId = userId;
    Shell.switchTab("profile");
    window.scrollTo({ top: 0, behavior: "smooth" });
  },

  render() {
    const targetId = Store.getActiveProfileId();
    if (!targetId) return;
    this.renderHeader(targetId);
    this.renderPostsGrid(targetId);
  },

  renderHeader(targetId) {
    const isMe = Boolean(Store.currentUser && targetId === Store.currentUser.id);
    const profile = Store.getProfile(targetId);
    const cachedPosts = Store.getProfilePosts(targetId);
    const hasLoadedPosts = Array.isArray(cachedPosts);
    const userPosts = hasLoadedPosts ? cachedPosts : [];
    const totalPhotoCount = userPosts.reduce((sum, p) => sum + Utils.postImagePaths(p).length, 0);
    const bioText = profile?.bio?.trim() || "";

    const actionHtml = isMe
      ? `<button type="button" id="openProfileEditBtn" class="icon-btn" title="내 프로필 수정" aria-label="내 프로필 수정">⚙️</button>`
      : `<button type="button" class="btn-soft btn-sm back-my-profile-btn">← 내 프로필</button>`;

    const logoutHtml = isMe
      ? `<button type="button" id="logoutBtn" class="btn-light btn-sm">로그아웃</button>`
      : "";

    const emptyBioText = isMe
      ? "톱니바퀴(⚙️)를 눌러 상태메시지를 적어보세요"
      : "상태메시지가 없어요";

    Utils.$("profileHeaderCard").innerHTML = `
      <div class="ig-profile">
        ${Components.avatar(targetId, "avatar-xl", false)}
        <div class="ig-profile-info">
          <div class="ig-profile-top">
            <div class="ig-profile-name-wrap">
              <h2 class="ig-profile-name">${Utils.escapeHtml(profile?.nickname || "멤버")}</h2>
              ${actionHtml}
            </div>
            <div class="ig-profile-right">
              <span class="profile-mini-status" data-user-id="${Utils.escapeHtml(targetId)}">
                ${Components.statusPill(targetId, false)}
              </span>
              ${logoutHtml}
            </div>
          </div>
          <div class="ig-stats">
            <span>게시물 <strong>${hasLoadedPosts ? userPosts.length : "—"}</strong></span>
            <span>사진 <strong>${hasLoadedPosts ? totalPhotoCount : "—"}</strong></span>
          </div>
          <div class="ig-bio${bioText ? "" : " is-empty"}">
            ${bioText ? Utils.escapeHtml(bioText) : emptyBioText}
          </div>
        </div>
      </div>
    `;
  },

  renderPostTile(post) {
    const paths = Utils.postImagePaths(post);
    const coverUrl = paths.length > 0 ? Store.cachedUrl(paths[0]) : "";

    if (coverUrl) {
      const multiBadge = paths.length > 1
        ? `<span class="archive-multi-badge">❐ ${paths.length}</span>`
        : "";

      return `
        <button type="button" class="archive-tile" data-open-post="${post.id}" aria-label="게시물 상세 보기">
          <img src="${Utils.escapeHtml(coverUrl)}" alt="게시물 사진" loading="lazy" data-storage-path="${Utils.escapeHtml(paths[0])}" />
          ${multiBadge}
        </button>
      `;
    }

    const previewText = post.content?.trim() || "(내용 없음)";
    return `
      <button type="button" class="archive-tile is-text" data-open-post="${post.id}" aria-label="글 게시물 상세 보기">
        <span class="text-tile-body">${Utils.escapeHtml(previewText)}</span>
        <span class="text-tile-meta">${Utils.escapeHtml(Utils.formatShortDate(post.created_at))}</span>
      </button>
    `;
  },

  renderPostsGrid(targetId) {
    const isMe = Boolean(Store.currentUser && targetId === Store.currentUser.id);
    const cachedPosts = Store.getProfilePosts(targetId);

    Utils.$("profilePostTitle").textContent = isMe
      ? "내 게시물"
      : `${Store.displayName(targetId)}의 게시물`;

    if (cachedPosts === null) {
      const hasError = Boolean(this._profileLoadErrors[targetId]);
      Utils.$("profilePostCount").textContent = hasError ? "불러오지 못했어요" : "불러오는 중...";
      Utils.$("profilePostGrid").innerHTML = hasError
        ? '<div class="archive-empty">게시물을 불러오지 못했어요.<br/>잠시 후 다시 시도해 주세요.</div>'
        : '<div class="archive-empty">게시물을 불러오는 중...</div>';
      return;
    }

    const userPosts = cachedPosts;
    Utils.$("profilePostCount").textContent = `${userPosts.length}개`;

    if (!userPosts.length) {
      Utils.$("profilePostGrid").innerHTML = isMe
        ? '<div class="archive-empty">아직 작성한 게시물이 없어요.<br/>피드에 첫 기록을 남겨보세요!</div>'
        : '<div class="archive-empty">아직 올라온 게시물이 없어요.</div>';
      return;
    }

    const tilesHtml = userPosts.map((post) => this.renderPostTile(post)).join("");
    Utils.$("profilePostGrid").innerHTML = `<div class="archive-grid">${tilesHtml}</div>`;
  },

  isViewingProfile(targetId) {
    return Store.activeTab === "profile" && Store.getActiveProfileId() === targetId;
  },

  async loadProfilePosts(targetId, { force = false } = {}) {
    if (!targetId) return null;
    if (!force && Store.hasProfilePosts(targetId)) {
      return Store.getProfilePosts(targetId);
    }
    if (this._postLoads[targetId]) return this._postLoads[targetId];

    const promise = (async () => {
      delete this._profileLoadErrors[targetId];
      try {
        const res = await Api.fetchPostsByAuthor(targetId);
        if (res.error) {
          this._profileLoadErrors[targetId] = true;
          Utils.showToast(`프로필 게시물 불러오기 실패: ${res.error.message}`, true);
          return null;
        }

        const rows = res.data || [];
        const imagePaths = rows.flatMap((p) => Utils.postImagePaths(p));
        const avatarPath = Store.getProfile(targetId)?.avatar_path;
        if (avatarPath) imagePaths.push(avatarPath);
        if (imagePaths.length > 0) {
          await Api.getPhotoUrlsBatch(imagePaths);
        }

        Store.setProfilePosts(targetId, rows);
        return rows;
      } catch (err) {
        this._profileLoadErrors[targetId] = true;
        Utils.showToast("프로필 게시물 불러오기 실패", true);
        return null;
      } finally {
        delete this._postLoads[targetId];
      }
    })();

    this._postLoads[targetId] = promise;
    return promise;
  },

  async onTabEnter() {
    const targetId = Store.getActiveProfileId();
    if (!targetId) return;

    if (Store.hasProfilePosts(targetId)) {
      this.render();
      return;
    }

    const promise = this.loadProfilePosts(targetId);
    this.render();
    await promise;
    if (this.isViewingProfile(targetId)) this.render();
  },

  async onDataLoaded() {
    if (Store.activeTab === "profile") {
      const targetId = Store.getActiveProfileId();
      if (targetId) {
        const promise = this.loadProfilePosts(targetId, { force: true });
        this.render();
        await promise;
        if (this.isViewingProfile(targetId)) this.render();
      }
    }
    await this.syncOpenPostModal();
  },

  async ensurePostInteractions(postId) {
    const needComments = !Store.commentsByPost[postId];
    const needLikes = !Store.likesByPost[postId];
    if (!needComments && !needLikes) return;
    if (this._interactionLoads[postId]) return this._interactionLoads[postId];

    const promise = (async () => {
      const jobs = [];

      if (!Store.commentsByPost[postId]) {
        jobs.push(
          Api.fetchCommentsByPostIds([postId])
            .then((res) => {
              if (!res.error && !Store.commentsByPost[postId]) {
                Store.commentsByPost[postId] = res.data || [];
              }
            })
            .catch(() => {})
        );
      }

      if (!Store.likesByPost[postId]) {
        jobs.push(
          Api.fetchLikesByPostIds([postId])
            .then((res) => {
              if (!res.error && !Store.likesByPost[postId]) {
                Store.likesByPost[postId] = new Set((res.data || []).map((l) => l.user_id));
              }
            })
            .catch(() => {})
        );
      }

      await Promise.all(jobs);
    })();

    this._interactionLoads[postId] = promise;
    try {
      await promise;
    } finally {
      delete this._interactionLoads[postId];
    }
  },

  async renderPostModalContent(postId) {
    if (!Store.getPost(postId)) return false;

    await this.ensurePostInteractions(postId);
    if (Store.activeModalPostId !== postId) return false;

    const post = Store.getPost(postId);
    if (!post) return false;

    const imagePaths = Utils.postImagePaths(post);
    if (imagePaths.length > 0) {
      try {
        await Api.getPhotoUrlsBatch(imagePaths);
      } catch (err) {}
    }
    if (Store.activeModalPostId !== postId) return false;

    const body = Utils.$("postDetailBody");
    if (!body) return false;

    body.innerHTML = PostCard.render(
      post,
      Comments.renderSection(postId, Store.commentsByPost[postId] || [])
    );
    Media.resetCarousels(body);
    return true;
  },

  async syncOpenPostModal() {
    const postId = Store.activeModalPostId;
    if (!postId) return;
    if (!Store.getPost(postId)) {
      this.closePostModal();
      return;
    }
    await this.renderPostModalContent(postId);
  },

  handlePostCreated(post) {
    if (!post) return;
    Store.addProfilePost(post);
    if (Store.activeTab === "profile" && Store.getActiveProfileId() === post.author_id) {
      if (Store.hasProfilePosts(post.author_id)) {
        this.render();
      } else {
        this.onTabEnter();
      }
    }
  },

  handlePostRemoved(postId) {
    if (Store.activeModalPostId === postId) this.closePostModal();
    if (Store.activeTab === "profile" && Store.getActiveProfileId()) this.render();
  },

  openEditModal() {
    if (!Store.currentUser) return;

    const myId = Store.currentUser.id;
    const me = Store.getProfile(myId);
    const myUrl = Store.avatarUrl(myId);
    const myName = Store.displayName(myId);

    Utils.$("myAvatarPreview").innerHTML = myUrl
      ? `<img src="${Utils.escapeHtml(myUrl)}" alt="${Utils.escapeHtml(myName)}" />`
      : Utils.escapeHtml(myName.trim().charAt(0) || "?");

    Utils.$("nicknameInput").value = me?.nickname || "";
    Utils.$("bioInput").value = me?.bio || "";
    Utils.$("avatarInput").value = "";
    Utils.$("profileMsg").textContent = "";
    Utils.$("removeAvatarBtn").disabled = !me?.avatar_path;

    Utils.$("profileEditModal").classList.remove("hidden");
    Utils.syncBodyModalLock();
  },

  closeEditModal() {
    if (Store.avatarPreviewUrl) {
      URL.revokeObjectURL(Store.avatarPreviewUrl);
      Store.avatarPreviewUrl = "";
    }
    Utils.$("profileEditModal").classList.add("hidden");
    Utils.syncBodyModalLock();
  },

  async openPostModal(postId) {
    const post = Store.getPost(postId);
    if (!post) return;

    Store.activeModalPostId = postId;
    Utils.$("postDetailBody").innerHTML =
      '<div class="sub" style="text-align:center; padding:24px 0;">게시물을 불러오는 중...</div>';
    Utils.$("postDetailModal").classList.remove("hidden");
    Utils.syncBodyModalLock();

    await this.renderPostModalContent(postId);
  },

  closePostModal() {
    Store.activeModalPostId = null;
    Utils.$("postDetailModal").classList.add("hidden");
    Utils.$("postDetailBody").innerHTML = "";
    Utils.syncBodyModalLock();
  },

  closeAllModals() {
    this.closeEditModal();
    this.closePostModal();
  },

  async saveProfile(e) {
    e.preventDefault();
    if (!Store.currentUser) return;

    const myId = Store.currentUser.id;
    const nickname = Utils.$("nicknameInput").value.trim();
    const bio = Utils.$("bioInput").value.trim();
    const file = Utils.$("avatarInput").files[0];

    if (!nickname) {
      Utils.showToast("닉네임을 입력해 주세요.", true);
      return;
    }

    const saveBtn = Utils.$("saveProfileBtn");
    const profileMsg = Utils.$("profileMsg");
    saveBtn.disabled = true;
    profileMsg.textContent = file ? "프로필 사진 업로드 중..." : "저장 중...";

    const prevAvatarPath = Store.getProfile(myId)?.avatar_path || null;
    let nextAvatarPath = prevAvatarPath;

    if (file) {
      const upRes = await Api.uploadAvatar(myId, file);
      if (upRes.error) {
        saveBtn.disabled = false;
        profileMsg.textContent = "";
        Utils.showToast(`사진 업로드 실패: ${upRes.error.message}`, true);
        return;
      }
      nextAvatarPath = upRes.imagePath;
    }

    const res = await Api.updateProfile(myId, { nickname, bio, avatar_path: nextAvatarPath });

    saveBtn.disabled = false;
    profileMsg.textContent = "";

    if (res.error || !res.data) {
      if (file && nextAvatarPath && nextAvatarPath !== prevAvatarPath) {
        try {
          await Api.removePhotos([nextAvatarPath]);
        } catch (err) {}
      }
      Utils.showToast(`프로필 저장 실패: ${res.error?.message || "오류"}`, true);
      return;
    }

    const updated = res.data;
    Store.upsertProfile(updated);

    if (nextAvatarPath) {
      try {
        await Api.getPhotoUrlsBatch([nextAvatarPath]);
      } catch (err) {}
    }

    if (file && prevAvatarPath && prevAvatarPath !== nextAvatarPath) {
      try {
        await Api.removePhotos([prevAvatarPath]);
      } catch (err) {}
    }

    this.closeEditModal();
    Utils.showToast("프로필이 저장되었습니다!");
    Bus.emit("profile:updated", updated);
    if (Store.activeTab === "profile") this.render();
  },

  async removeAvatar() {
    if (!Store.currentUser) return;
    const myId = Store.currentUser.id;
    const prevPath = Store.getProfile(myId)?.avatar_path;
    if (!prevPath) return;
    if (!confirm("프로필 사진을 지울까요?")) return;

    const btn = Utils.$("removeAvatarBtn");
    btn.disabled = true;
    const res = await Api.updateProfile(myId, { avatar_path: null });
    if (res.error || !res.data) {
      btn.disabled = false;
      Utils.showToast("사진 삭제에 실패했습니다.", true);
      return;
    }

    const updated = res.data;
    Store.upsertProfile(updated);
    Store.invalidateCachedUrl(prevPath);

    try {
      await Api.removePhotos([prevPath]);
    } catch (err) {}

    this.closeEditModal();
    Utils.showToast("프로필 사진을 지웠습니다.");
    Bus.emit("profile:updated", updated);
    if (Store.activeTab === "profile") this.render();
  },

  bind() {
    // 프로필 화면 클릭 (⚙️ 수정 / 로그아웃 / ← 내 프로필 / 게시물 타일)
    Utils.$("profileView").addEventListener("click", (e) => {
      if (e.target.closest("#openProfileEditBtn")) {
        this.openEditModal();
        return;
      }
      const logoutBtn = e.target.closest("#logoutBtn");
      if (logoutBtn) {
        Bus.emit("auth:logout", logoutBtn);
        return;
      }
      if (e.target.closest(".back-my-profile-btn") && Store.currentUser) {
        this.openUserProfile(Store.currentUser.id);
        return;
      }
      const tile = e.target.closest("[data-open-post]");
      if (tile) {
        const postId = Number(tile.getAttribute("data-open-post"));
        if (postId) this.openPostModal(postId);
      }
    });

    // 모달 닫기
    Utils.$("closeProfileEditBtn").addEventListener("click", () => this.closeEditModal());
    Utils.$("closePostDetailBtn").addEventListener("click", () => this.closePostModal());
    Utils.$("profileEditModal").addEventListener("click", (e) => {
      if (e.target === Utils.$("profileEditModal")) this.closeEditModal();
    });
    Utils.$("postDetailModal").addEventListener("click", (e) => {
      if (e.target === Utils.$("postDetailModal")) this.closePostModal();
    });

    // 프로필 사진 미리보기
    Utils.$("avatarInput").addEventListener("change", () => {
      const file = Utils.$("avatarInput").files[0];
      if (!file) return;
      if (Store.avatarPreviewUrl) URL.revokeObjectURL(Store.avatarPreviewUrl);
      Store.avatarPreviewUrl = URL.createObjectURL(file);
      Utils.$("myAvatarPreview").innerHTML = `<img src="${Store.avatarPreviewUrl}" alt="미리보기" />`;
    });

    // 프로필 저장 / 사진 지우기
    Utils.$("profileForm").addEventListener("submit", (e) => this.saveProfile(e));
    Utils.$("removeAvatarBtn").addEventListener("click", () => this.removeAvatar());

    // 탭 / 데이터 / 게시물 제거 / 프로필 이동 이벤트 구독
    Bus.on("nav:open-profile", (uid) => this.openUserProfile(uid));
    Bus.on("tab:changed", (tab) => {
      if (tab === "profile") this.onTabEnter();
    });
    Bus.on("data:loaded", () => this.onDataLoaded());
    Bus.on("post:created", (post) => this.handlePostCreated(post));
    Bus.on("post:removed", (postId) => this.handlePostRemoved(postId));
  }
};
