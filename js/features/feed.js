import { CONFIG } from "../config.js";
import { Utils } from "../utils.js";
import { Bus } from "../bus.js";
import { Store } from "../store.js";
import { Api } from "../api.js";
import { Components } from "../ui/components.js";
import { Media } from "../ui/media.js";
import { PostCard } from "../ui/post-card.js";
import { Shell } from "../ui/shell.js";
import { Comments } from "./comments.js";

export const Feed = {
  _pointerStart: null,
  _loadingMorePosts: false,
  _loadMoreBound: false,

  emptyState() {
    return '<div class="card empty-state" style="text-align:center; color:#6b7280;">아직 올라온 글이 없어요. 첫 기록을 남겨보세요!</div>';
  },

  syncLikeButtons(postId) {
    const likesSet = Store.likesByPost[postId];
    const count = likesSet ? likesSet.size : 0;
    const isLiked = Boolean(Store.currentUser && likesSet && likesSet.has(Store.currentUser.id));

    Utils.$$(`.like-btn[data-id="${postId}"]`).forEach((btn) => {
      btn.classList.toggle("btn-primary", isLiked);
      btn.classList.toggle("btn-soft", !isLiked);
      btn.setAttribute("data-liked", isLiked ? "1" : "0");
      btn.setAttribute("data-count", String(count));
      btn.textContent = `${isLiked ? "♥ 좋아요 " : "♡ 좋아요 "}${count}`;
    });
  },

  refreshAuthorDisplay(profile) {
    if (!profile || !profile.id) return;
    Utils.$$(".author-wrap").forEach((wrap) => {
      const avatarBtn = wrap.querySelector(".avatar-clickable");
      if (!avatarBtn || avatarBtn.getAttribute("data-view-profile") !== profile.id) return;
      avatarBtn.outerHTML = Components.avatar(profile.id, "avatar-md", true);
      const nameEl = wrap.querySelector("strong");
      if (nameEl) nameEl.textContent = Store.displayName(profile.id);
    });
  },

  async load({ notify = false } = {}) {
    const reqId = ++Store.feedRequestId;
    this._loadingMorePosts = false;
    const refreshBtn = Utils.$("refreshBtn");
    const loadMoreWrap = Utils.$("feedLoadMoreWrap");
    const loadMoreBtn = Utils.$("feedLoadMoreBtn");
    if (refreshBtn) refreshBtn.disabled = true;
    if (loadMoreWrap) loadMoreWrap.classList.add("hidden");
    Utils.$("postMsg").textContent = "불러오는 중...";

    const [profilesRes, postsRes] = await Promise.all([
      Api.fetchProfiles(),
      Api.fetchPosts({ limit: CONFIG.FEED_PAGE_SIZE })
    ]);

    if (reqId !== Store.feedRequestId) return;
    if (refreshBtn) refreshBtn.disabled = false;

    if (!profilesRes.error && profilesRes.data) {
      Store.setProfiles(profilesRes.data);
      Shell.renderHeader();
    }

    if (postsRes.error) {
      Utils.$("postMsg").textContent = "";
      if (loadMoreWrap) loadMoreWrap.classList.toggle("hidden", !Store.hasMorePosts);
      if (loadMoreBtn) {
        loadMoreBtn.disabled = false;
        loadMoreBtn.textContent = "이전 글 더 보기";
      }
      Utils.showToast(`피드 불러오기 실패: ${postsRes.error.message}`, true);
      return;
    }

    const rows = postsRes.data || [];
    const postIds = rows.map((p) => p.id);
    const [commentsRes, likesRes] = postIds.length
      ? await Promise.all([
          Api.fetchCommentsByPostIds(postIds),
          Api.fetchLikesByPostIds(postIds)
        ])
      : [{ data: [], error: null }, { data: [], error: null }];

    if (reqId !== Store.feedRequestId) return;

    const commentsByPost = {};
    postIds.forEach((id) => { commentsByPost[id] = []; });
    (commentsRes.data || []).forEach((c) => {
      if (!commentsByPost[c.post_id]) commentsByPost[c.post_id] = [];
      commentsByPost[c.post_id].push(c);
    });

    const likesByPost = {};
    postIds.forEach((id) => { likesByPost[id] = new Set(); });
    (likesRes.data || []).forEach((l) => {
      if (!likesByPost[l.post_id]) likesByPost[l.post_id] = new Set();
      likesByPost[l.post_id].add(l.user_id);
    });

    Store.posts = rows;
    Store.hasMorePosts = rows.length === CONFIG.FEED_PAGE_SIZE;
    Store.commentsByPost = commentsByPost;
    Store.likesByPost = likesByPost;

    const avatarPaths = Object.values(Store.profiles).map((p) => p.avatar_path).filter(Boolean);
    const postImagePaths = rows.flatMap((p) => Utils.postImagePaths(p));
    await Api.getPhotoUrlsBatch([...avatarPaths, ...postImagePaths]);

    if (reqId !== Store.feedRequestId) return;

    Utils.$("postMsg").textContent = "";

    const feedList = Utils.$("feedList");
    feedList.innerHTML = rows.length
      ? rows.map((p) => PostCard.render(p, Comments.renderSection(p.id, Store.commentsByPost[p.id] || []))).join("")
      : this.emptyState();
    Media.resetCarousels(feedList);

    if (loadMoreWrap) loadMoreWrap.classList.toggle("hidden", !Store.hasMorePosts);
    if (loadMoreBtn) {
      loadMoreBtn.disabled = false;
      loadMoreBtn.textContent = "이전 글 더 보기";
    }

    if (notify) Utils.showToast("새로고침 완료!");

    Bus.emit("data:loaded");
  },

  async loadMore() {
    if (this._loadingMorePosts || !Store.hasMorePosts || !Store.currentUser) return;

    const lastPost = Store.posts[Store.posts.length - 1];
    if (!lastPost?.created_at) return;

    const reqId = Store.feedRequestId;
    const button = Utils.$("feedLoadMoreBtn");
    this._loadingMorePosts = true;
    if (button) {
      button.disabled = true;
      button.textContent = "불러오는 중...";
    }

    try {
      const postsRes = await Api.fetchPosts({
        limit: CONFIG.FEED_PAGE_SIZE,
        beforeIso: lastPost.created_at
      });

      if (reqId !== Store.feedRequestId || !Store.currentUser) return;
      if (postsRes.error) {
        Utils.showToast(`이전 글을 불러오지 못했습니다: ${postsRes.error.message}`, true);
        return;
      }

      const rows = postsRes.data || [];
      const postIds = rows.map((p) => p.id);
      const [commentsRes, likesRes] = postIds.length
        ? await Promise.all([
            Api.fetchCommentsByPostIds(postIds),
            Api.fetchLikesByPostIds(postIds)
          ])
        : [{ data: [], error: null }, { data: [], error: null }];

      if (reqId !== Store.feedRequestId || !Store.currentUser) return;

      const commentsByPost = {};
      postIds.forEach((id) => { commentsByPost[id] = []; });
      (commentsRes.data || []).forEach((c) => {
        if (!commentsByPost[c.post_id]) commentsByPost[c.post_id] = [];
        commentsByPost[c.post_id].push(c);
      });

      const likesByPost = {};
      postIds.forEach((id) => { likesByPost[id] = new Set(); });
      (likesRes.data || []).forEach((l) => {
        if (!likesByPost[l.post_id]) likesByPost[l.post_id] = new Set();
        likesByPost[l.post_id].add(l.user_id);
      });

      if (rows.length > 0) {
        const imagePaths = rows.flatMap((p) => Utils.postImagePaths(p));
        await Api.getPhotoUrlsBatch(imagePaths);
        if (reqId !== Store.feedRequestId || !Store.currentUser) return;
      }

      Store.commentsByPost = { ...Store.commentsByPost, ...commentsByPost };
      Store.likesByPost = { ...Store.likesByPost, ...likesByPost };

      const added = Store.appendPosts(rows);
      Store.hasMorePosts = rows.length === CONFIG.FEED_PAGE_SIZE;

      if (added.length > 0) {
        const feedList = Utils.$("feedList");
        feedList.insertAdjacentHTML(
          "beforeend",
          added.map((p) => PostCard.render(p, Comments.renderSection(p.id, Store.commentsByPost[p.id] || []))).join("")
        );
        Media.resetCarousels(feedList, { onlyPending: true });
      }

      const loadMoreWrap = Utils.$("feedLoadMoreWrap");
      if (loadMoreWrap) loadMoreWrap.classList.toggle("hidden", !Store.hasMorePosts);
    } catch (err) {
      if (reqId === Store.feedRequestId) {
        Utils.showToast("이전 글을 불러오지 못했습니다.", true);
      }
    } finally {
      this._loadingMorePosts = false;
      const btn = Utils.$("feedLoadMoreBtn");
      if (btn && reqId === Store.feedRequestId) {
        btn.disabled = false;
        btn.textContent = "이전 글 더 보기";
      }
    }
  },

  async toggleLike(likeBtn) {
    const postId = Number(likeBtn.getAttribute("data-id"));
    const uid = Store.currentUser.id;
    if (!Store.likesByPost[postId]) Store.likesByPost[postId] = new Set();

    const prevLiked = Store.likesByPost[postId].has(uid);
    const nextLiked = !prevLiked;

    if (nextLiked) Store.likesByPost[postId].add(uid);
    else Store.likesByPost[postId].delete(uid);

    Utils.$$(`.like-btn[data-id="${postId}"]`).forEach((b) => (b.disabled = true));
    this.syncLikeButtons(postId);

    const res = await Api.toggleLike(postId, uid, nextLiked);
    Utils.$$(`.like-btn[data-id="${postId}"]`).forEach((b) => (b.disabled = false));

    if (res.error) {
      if (prevLiked) Store.likesByPost[postId].add(uid);
      else Store.likesByPost[postId].delete(uid);
      this.syncLikeButtons(postId);
      Utils.showToast("좋아요 처리에 실패했습니다.", true);
    }
  },

  async deletePost(delBtn) {
    if (!confirm("이 글을 삭제할까요?")) return;

    delBtn.disabled = true;
    const postId = Number(delBtn.getAttribute("data-id"));
    const post = Store.getPost(postId);
    const paths = Utils.postImagePaths(post);

    const delRes = await Api.deletePost(postId);
    if (delRes.error) {
      delBtn.disabled = false;
      Utils.showToast("글 삭제에 실패했습니다.", true);
      return;
    }

    if (paths.length > 0) {
      try {
        const rmRes = await Api.removePhotos(paths);
        if (rmRes?.error) console.warn("[Feed.deletePost] photo cleanup failed", rmRes.error);
      } catch (err) {
        console.warn("[Feed.deletePost] photo cleanup failed", err);
      }
    }

    Store.removePost(postId);
    const feedList = Utils.$("feedList");
    feedList.querySelector(`.card[data-post-id="${postId}"]`)?.remove();
    if (!feedList.querySelector(".card[data-post-id]")) {
      feedList.innerHTML = this.emptyState();
    }

    Bus.emit("post:removed", postId);
    Utils.showToast("글을 삭제했습니다.");
  },

  async handleClick(e) {
    // 1) 프로필 이동
    const profileBtn = e.target.closest("[data-view-profile]");
    if (profileBtn && Store.currentUser) {
      const targetUserId = profileBtn.getAttribute("data-view-profile");
      if (targetUserId) Bus.emit("nav:open-profile", targetUserId);
      return;
    }

    // 2) 캐러셀 네비게이션
    if (Media.handleCarouselClick(e)) return;

    // 3) 사진 클릭 -> 라이트박스 전체보기
    const photoEl = e.target.closest("[data-lightbox-post]");
    if (photoEl) {
      if (this._pointerStart) {
        const dx = Math.abs(e.clientX - this._pointerStart.x);
        const dy = Math.abs(e.clientY - this._pointerStart.y);
        if (dx > 10 || dy > 10) return;
      }
      const postId = Number(photoEl.getAttribute("data-lightbox-post"));
      const startIdx = Number(photoEl.getAttribute("data-photo-index")) || 0;
      const post = Store.getPost(postId);
      const urls = Utils.postImagePaths(post).map((p) => Store.cachedUrl(p)).filter(Boolean);
      if (urls.length) Bus.emit("lightbox:open", { urls, index: startIdx });
      return;
    }

    // 4) 좋아요
    const likeBtn = e.target.closest(".like-btn");
    if (likeBtn && Store.currentUser) {
      if (likeBtn.disabled) return;
      await this.toggleLike(likeBtn);
      return;
    }

    // 5) 글 삭제
    const delBtn = e.target.closest(".del-post-btn");
    if (delBtn && Store.currentUser) {
      await this.deletePost(delBtn);
      return;
    }

    // 6) 댓글/대댓글
    await Comments.handleClick(e);
  },

  bindComposer() {
    const addBtn = Utils.$("addPhotoBtn");
    const photoInput = Utils.$("photoInput");
    const previewList = Utils.$("photoPreviewList");

    addBtn.addEventListener("click", () => photoInput.click());

    photoInput.addEventListener("change", () => {
      Media.addFiles(photoInput.files);
      photoInput.value = "";
    });

    previewList.addEventListener("click", (e) => {
      const removeBtn = e.target.closest("[data-remove-photo]");
      if (removeBtn) Media.removeFile(removeBtn.getAttribute("data-remove-photo"));
    });

    Utils.$("postForm").addEventListener("submit", (e) => this.submitNewPost(e));
  },

  bind(containers) {
    if (!this._loadMoreBound) {
      const loadMoreBtn = Utils.$("feedLoadMoreBtn");
      if (loadMoreBtn) {
        this._loadMoreBound = true;
        loadMoreBtn.addEventListener("click", () => this.loadMore());
      }
    }

    containers.forEach((container) => {
      container.addEventListener("click", (e) => this.handleClick(e));
      container.addEventListener("submit", (e) => Comments.handleSubmit(e));
      container.addEventListener(
        "pointerdown",
        (e) => {
          this._pointerStart = { x: e.clientX, y: e.clientY };
          const carousel = e.target.closest(".carousel");
          if (carousel && !e.target.closest(".carousel-nav")) {
            delete carousel.dataset.navLockUntil;
          }
        },
        true
      );
      container.addEventListener(
        "scroll",
        (e) => {
          if (e.target.classList && e.target.classList.contains("carousel-track")) {
            Media.updateCarouselIndicators(e.target);
          }
        },
        true
      );
    });

    Bus.on("tab:changed", (tab) => {
      if (tab === "feed") {
        Media.resetCarousels(Utils.$("feedList"), { onlyPending: true });
      }
    });

    Bus.on("profile:updated", (profile) => this.refreshAuthorDisplay(profile));
  },

  async submitNewPost(e) {
    e.preventDefault();
    if (!Store.currentUser) return;

    const content = Utils.$("postContent").value.trim();
    const files = Store.pendingFiles.map((item) => item.file);
    if (!content && !files.length) {
      Utils.showToast("글이나 사진 중 하나는 넣어주세요.", true);
      return;
    }

    const postBtn = Utils.$("postBtn");
    const postMsg = Utils.$("postMsg");
    postBtn.disabled = true;
    postMsg.textContent = files.length
      ? `사진 ${files.length}장 최적화 및 업로드 중...`
      : "저장 중...";

    let imagePaths = [];
    if (files.length > 0) {
      const upRes = await Api.uploadPhotosBatch(Store.currentUser.id, files);
      if (upRes.error) {
        postBtn.disabled = false;
        postMsg.textContent = "";
        Utils.showToast(`사진 업로드 실패: ${upRes.error.message}`, true);
        return;
      }
      imagePaths = upRes.imagePaths;
    }

    const insRes = await Api.createPost({
      author_id: Store.currentUser.id,
      content,
      image_paths: imagePaths
    });

    postBtn.disabled = false;
    postMsg.textContent = "";

    if (insRes.error) {
      if (imagePaths.length > 0) await Api.removePhotos(imagePaths);
      Utils.showToast(`글 저장 실패: ${insRes.error.message}`, true);
      return;
    }

    const post = insRes.data;
    if (!post) {
      if (imagePaths.length > 0) await Api.removePhotos(imagePaths);
      Utils.showToast("글 저장 결과를 받지 못했습니다.", true);
      return;
    }

    const newPostImagePaths = Utils.postImagePaths(post);
    if (newPostImagePaths.length > 0) {
      await Api.getPhotoUrlsBatch(newPostImagePaths);
    }

    Store.commentsByPost[post.id] = Store.commentsByPost[post.id] || [];
    Store.likesByPost[post.id] = Store.likesByPost[post.id] || new Set();
    Store.prependPost(post);

    const feedList = Utils.$("feedList");
    feedList.querySelector(".empty-state")?.remove();
    feedList.insertAdjacentHTML(
      "afterbegin",
      PostCard.render(post, Comments.renderSection(post.id, Store.commentsByPost[post.id] || []))
    );
    Media.resetCarousels(feedList, { onlyPending: true });

    Utils.$("postContent").value = "";
    Media.clearFiles();
    Bus.emit("post:created", post);
    Utils.showToast("게시글이 등록되었습니다!");
  }
};
