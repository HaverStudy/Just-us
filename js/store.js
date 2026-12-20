import { CONFIG } from "./config.js";

/* =============================================================================
   4. Store — 전역 상태 (단일 진실 원천). DOM 조작 없음.
   ============================================================================= */
export const Store = {
  currentUser: null,
  activeTab: "feed",
  viewingProfileId: null,
  profiles: {},                 // { [userId]: profile }
  posts: [],                    // 피드에 로드된 최신순 게시물 (페이지 단위)
  hasMorePosts: false,          // 피드 커서 페이징: 더 불러올 게시물 존재 여부
  profilePostsByUser: {},       // { [userId]: post[] } 프로필 전용 전체 게시물 캐시
  commentsByPost: {},           // { [postId]: comment[] }
  likesByPost: {},              // { [postId]: Set<userId> }
  messages: [],                 // 오래된 순 DM 메시지 배열
  hasMoreMessages: false,
  dmPendingPhoto: null,         // { file, previewUrl } | null
  onlineUserIds: new Set(),
  signedUrlCache: {},           // { [path]: { url, expiresAt } }
  pendingFiles: [],             // [{ id, file, previewUrl }]
  avatarPreviewUrl: "",
  activeModalPostId: null,
  feedRequestId: 0,
  dmRequestId: 0,

  setProfiles(list) {
    const map = {};
    (list || []).forEach((p) => { map[p.id] = p; });
    this.profiles = map;
  },

  upsertProfile(profile) {
    if (!profile || !profile.id) return null;
    this.profiles[profile.id] = {
      ...(this.profiles[profile.id] || {}),
      ...profile
    };
    return this.profiles[profile.id];
  },

  getProfile(userId) {
    return this.profiles[userId] || null;
  },

  getActiveProfileId() {
    return this.viewingProfileId || this.currentUser?.id || null;
  },

  partnerProfile() {
    if (!this.currentUser) return null;
    return Object.values(this.profiles).find((p) => p.id !== this.currentUser.id) || null;
  },

  displayName(userId) {
    return this.profiles[userId]?.nickname || "멤버";
  },

  avatarUrl(userId) {
    const path = this.profiles[userId]?.avatar_path;
    return path ? this.cachedUrl(path) : "";
  },

  getPost(postId) {
    const feedPost = this.posts.find((p) => p.id === postId);
    if (feedPost) return feedPost;

    for (const list of Object.values(this.profilePostsByUser)) {
      if (!Array.isArray(list)) continue;
      const cached = list.find((p) => p.id === postId);
      if (cached) return cached;
    }
    return null;
  },

  postsByUser(userId) {
    if (!userId) return [];
    return this.posts.filter((p) => p.author_id === userId);
  },

  setProfilePosts(userId, posts) {
    if (!userId) return;
    this.profilePostsByUser[userId] = Array.isArray(posts) ? posts.slice() : [];
  },

  hasProfilePosts(userId) {
    return Boolean(userId) && Array.isArray(this.profilePostsByUser[userId]);
  },

  getProfilePosts(userId) {
    const list = this.profilePostsByUser[userId];
    return Array.isArray(list) ? list : null;
  },

  addProfilePost(post) {
    if (!post || post.author_id == null || post.id == null) return;
    const cached = this.profilePostsByUser[post.author_id];
    if (!Array.isArray(cached)) return;
    this.profilePostsByUser[post.author_id] = [
      post,
      ...cached.filter((p) => p.id !== post.id)
    ];
  },

  prependPost(post) {
    if (!post || post.id == null) return;
    this.posts = [post, ...this.posts.filter((p) => p.id !== post.id)];
  },

  appendPosts(posts) {
    if (!Array.isArray(posts) || posts.length === 0) return [];
    const seenIds = new Set(this.posts.map((p) => p.id));
    const added = [];

    posts.forEach((post) => {
      if (!post || post.id == null || seenIds.has(post.id)) return;
      seenIds.add(post.id);
      added.push(post);
    });

    if (added.length > 0) this.posts = [...this.posts, ...added];
    return added;
  },

  removePost(postId) {
    this.posts = this.posts.filter((p) => p.id !== postId);

    Object.keys(this.profilePostsByUser).forEach((userId) => {
      const list = this.profilePostsByUser[userId];
      if (Array.isArray(list)) {
        this.profilePostsByUser[userId] = list.filter((p) => p.id !== postId);
      }
    });

    delete this.commentsByPost[postId];
    delete this.likesByPost[postId];
  },

  unreadDmCount() {
    if (!this.currentUser) return 0;
    return this.messages.filter((m) => m.sender_id !== this.currentUser.id && !m.read_at).length;
  },

  isOnline(userId) {
    return Boolean(userId && this.onlineUserIds.has(userId));
  },

  setOnlineUsers(idList) {
    this.onlineUserIds = new Set(idList || []);
  },

  cachedUrl(path) {
    const entry = this.signedUrlCache[path];
    if (!entry) return "";
    if (Date.now() >= entry.expiresAt) {
      delete this.signedUrlCache[path];
      return "";
    }
    return entry.url;
  },

  setCachedUrl(path, url) {
    this.signedUrlCache[path] = {
      url,
      expiresAt: Date.now() + CONFIG.SIGNED_URL_TTL * 1000 - CONFIG.CACHE_MARGIN_MS
    };
  },

  invalidateCachedUrl(path) {
    delete this.signedUrlCache[path];
  },

  reset() {
    this.profiles = {};
    this.posts = [];
    this.hasMorePosts = false;
    this.profilePostsByUser = {};
    this.commentsByPost = {};
    this.likesByPost = {};
    this.messages = [];
    this.hasMoreMessages = false;
    this.onlineUserIds.clear();
    this.viewingProfileId = null;
    this.activeModalPostId = null;
    this.signedUrlCache = {};
  }
};
