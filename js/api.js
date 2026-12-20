import { CONFIG } from "./config.js";
import { Utils } from "./utils.js";
import { Store } from "./store.js";

/* =============================================================================
   5. Api — Supabase 호출 전담
   -----------------------------------------------------------------------------
   Supabase 클라이언트(sb)는 이 모듈 안에만 둔다. 다른 모듈은 반드시 Api를 통해서만
   Auth · DB · Storage · Realtime에 접근한다.
   ============================================================================= */
let sb = null;

export const Api = {
  init() {
    sb = window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_KEY, {
      auth: {
        storage: window.localStorage,
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false
      }
    });
  },

  /* ---------------------------------------------------------------------------
     Auth
     --------------------------------------------------------------------------- */
  signIn(email, password) { return sb.auth.signInWithPassword({ email, password }); },
  signOut() { return sb.auth.signOut(); },
  onAuthChange(handler) { return sb.auth.onAuthStateChange(handler); },

  /* ---------------------------------------------------------------------------
     Profiles
     --------------------------------------------------------------------------- */
  fetchProfiles() { return sb.from("profiles").select("*"); },

  updateProfile(userId, patch) {
    return sb
      .from("profiles")
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq("id", userId)
      .select()
      .single();
  },

  touchLastSeen(userId) {
    return sb
      .from("profiles")
      .update({ last_seen_at: new Date().toISOString() })
      .eq("id", userId);
  },

  /* ---------------------------------------------------------------------------
     Posts · Comments · Likes (페이지/배치 단위 조회)
     --------------------------------------------------------------------------- */
  fetchPosts({ limit = CONFIG.FEED_PAGE_SIZE, beforeIso = null } = {}) {
    let q = sb
      .from("posts")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(limit);
    if (beforeIso) q = q.lt("created_at", beforeIso);
    return q;
  },

  fetchPostsByAuthor(authorId) {
    return sb
      .from("posts")
      .select("*")
      .eq("author_id", authorId)
      .order("created_at", { ascending: false });
  },

  fetchCommentsByPostIds(postIds) {
    const ids = (postIds || []).filter((id) => id != null);
    if (!ids.length) return Promise.resolve({ data: [], error: null });
    return sb
      .from("comments")
      .select("*")
      .in("post_id", ids)
      .order("created_at", { ascending: true });
  },

  fetchLikesByPostIds(postIds) {
    const ids = (postIds || []).filter((id) => id != null);
    if (!ids.length) return Promise.resolve({ data: [], error: null });
    return sb.from("likes").select("post_id, user_id").in("post_id", ids);
  },

  /* ---------------------------------------------------------------------------
     Messages (Love Whisper)
     --------------------------------------------------------------------------- */
  fetchMessages(limit = CONFIG.DM_PAGE_SIZE, beforeIso = null) {
    let q = sb
      .from("messages")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(limit);
    if (beforeIso) q = q.lt("created_at", beforeIso);
    return q;
  },

  fetchMessagesSince(afterIso) {
    if (!afterIso) return Promise.resolve({ data: [], error: null });
    return sb
      .from("messages")
      .select("*")
      .gt("created_at", afterIso)
      .order("created_at", { ascending: true });
  },

  sendMessage({ sender_id, content, image_path = null }) {
    return sb
      .from("messages")
      .insert({ sender_id, content, image_path })
      .select()
      .single();
  },

  markMessagesRead(myUserId) {
    return sb
      .from("messages")
      .update({ read_at: new Date().toISOString() })
      .neq("sender_id", myUserId)
      .is("read_at", null);
  },

  deleteMessage(messageId) {
    return sb.from("messages").delete().eq("id", messageId);
  },

  /* ---------------------------------------------------------------------------
     Storage
     --------------------------------------------------------------------------- */
  async uploadPhoto(userId, rawFile, prefix = "") {
    const file = await Utils.resizeImage(rawFile);
    const ext = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "");
    const folder = prefix ? `${prefix}/${userId}` : userId;
    const imagePath = `${folder}/${Date.now()}_${Math.random().toString(36).slice(2, 7)}.${ext || "jpg"}`;
    const res = await sb.storage.from(CONFIG.PHOTO_BUCKET).upload(imagePath, file, { upsert: false });
    return { imagePath, error: res.error };
  },

  async uploadPhotosBatch(userId, rawFiles) {
    const results = await Promise.all(rawFiles.map((file) => this.uploadPhoto(userId, file)));
    const failed = results.find((r) => r.error);
    const uploadedPaths = results.filter((r) => !r.error && r.imagePath).map((r) => r.imagePath);

    if (failed) {
      if (uploadedPaths.length > 0) await this.removePhotos(uploadedPaths);
      return { imagePaths: [], error: failed.error };
    }
    return { imagePaths: uploadedPaths, error: null };
  },

  async uploadAvatar(userId, rawFile) {
    const file = await Utils.resizeAvatar(rawFile);
    const imagePath = `avatars/${userId}/${Date.now()}.jpg`;
    const res = await sb.storage.from(CONFIG.PHOTO_BUCKET).upload(imagePath, file, { upsert: false });
    return { imagePath, error: res.error };
  },

  removePhotos(paths) {
    const clean = (paths || []).filter(Boolean);
    if (!clean.length) return Promise.resolve({ error: null });
    return sb.storage.from(CONFIG.PHOTO_BUCKET).remove(clean);
  },

  async getPhotoUrlsBatch(paths) {
    const result = {};
    const missing = [];
    const uniquePaths = [...new Set((paths || []).filter(Boolean))];

    uniquePaths.forEach((p) => {
      const cached = Store.cachedUrl(p);
      if (cached) result[p] = cached;
      else missing.push(p);
    });

    if (missing.length > 0) {
      const chunks = Utils.chunkArray(missing, CONFIG.SIGNED_URL_CHUNK);
      await Promise.all(
        chunks.map(async (chunk) => {
          const res = await sb.storage
            .from(CONFIG.PHOTO_BUCKET)
            .createSignedUrls(chunk, CONFIG.SIGNED_URL_TTL);

          if (!res.error && Array.isArray(res.data)) {
            res.data.forEach((item) => {
              if (item.path && item.signedUrl) {
                Store.setCachedUrl(item.path, item.signedUrl);
                result[item.path] = item.signedUrl;
              }
            });
          }
        })
      );
    }
    return result;
  },

  async getSingleSignedUrl(path) {
    if (!path) return "";
    const res = await sb.storage
      .from(CONFIG.PHOTO_BUCKET)
      .createSignedUrl(path, CONFIG.SIGNED_URL_TTL);

    if (res.error || !res.data?.signedUrl) {
      Store.invalidateCachedUrl(path);
      return "";
    }

    Store.setCachedUrl(path, res.data.signedUrl);
    return res.data.signedUrl;
  },

  /* ---------------------------------------------------------------------------
     Post · Like · Comment mutations
     --------------------------------------------------------------------------- */
  createPost({ author_id, content, image_paths = [] }) {
    return sb
      .from("posts")
      .insert({
        author_id,
        content,
        image_path: image_paths[0] || null,
        image_paths
      })
      .select()
      .single();
  },

  deletePost(postId) { return sb.from("posts").delete().eq("id", postId); },

  toggleLike(postId, userId, shouldLike) {
    if (shouldLike) {
      return sb.from("likes").upsert({ post_id: postId, user_id: userId });
    }
    return sb.from("likes").delete().eq("post_id", postId).eq("user_id", userId);
  },

  createComment({ post_id, author_id, content, parent_id = null }) {
    return sb
      .from("comments")
      .insert({ post_id, author_id, content, parent_id })
      .select()
      .single();
  },

  deleteComment(commentId) { return sb.from("comments").delete().eq("id", commentId); },

  /* ---------------------------------------------------------------------------
     Realtime (채널 생성/구독/해제를 이 모듈 안으로 캡슐화)
     --------------------------------------------------------------------------- */
  subscribePresence(channelName, userId, { onSync, onSubscribed } = {}) {
    let channel = sb.channel(channelName, {
      config: { presence: { key: userId } }
    });

    if (typeof onSync === "function") {
      channel = channel.on("presence", { event: "sync" }, onSync);
    }

    channel.subscribe((status) => {
      if (typeof onSubscribed === "function") onSubscribed(status);
    });
    return channel;
  },

  subscribeDm(channelName, { onInsert, onUpdate, onDelete } = {}) {
    let channel = sb.channel(channelName);

    if (typeof onInsert === "function") {
      channel = channel.on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages" },
        (payload) => { if (payload.new) onInsert(payload.new); }
      );
    }

    if (typeof onUpdate === "function") {
      channel = channel.on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "messages" },
        (payload) => { if (payload.new) onUpdate(payload.new); }
      );
    }

    if (typeof onDelete === "function") {
      channel = channel.on(
        "postgres_changes",
        { event: "DELETE", schema: "public", table: "messages" },
        (payload) => { if (payload.old?.id) onDelete(payload.old.id); }
      );
    }

    channel.subscribe();
    return channel;
  },

  removeChannel(channel) {
    if (!sb || !channel) return Promise.resolve();
    return sb.removeChannel(channel);
  },

  /* ---------------------------------------------------------------------------
     Push subscriptions
     --------------------------------------------------------------------------- */
  savePushSubscription({ user_id, endpoint, p256dh, auth }) {
    return sb
      .from("push_subscriptions")
      .upsert({ user_id, endpoint, p256dh, auth }, { onConflict: "endpoint" });
  },

  setPushActive(endpoint, activeUntil) {
    return sb
      .from("push_subscriptions")
      .update({ active_until: activeUntil })
      .eq("endpoint", endpoint);
  },

  deletePushSubscription(endpoint) {
    return sb.from("push_subscriptions").delete().eq("endpoint", endpoint);
  }
};
