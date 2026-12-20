import { CONFIG } from "./config.js";

let _toastTimer = null;

export const Utils = {
  $(id) {
    return document.getElementById(id);
  },

  $$(selector, root = document) {
    return Array.from(root.querySelectorAll(selector));
  },

  escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  },

  postImagePaths(post) {
    if (!post) return [];
    if (Array.isArray(post.image_paths) && post.image_paths.length > 0) {
      return post.image_paths.filter(Boolean);
    }
    return post.image_path ? [post.image_path] : [];
  },

  chunkArray(arr, size) {
    const chunks = [];
    for (let i = 0; i < arr.length; i += size) {
      chunks.push(arr.slice(i, i + size));
    }
    return chunks;
  },

  formatDate(iso) {
    try {
      return new Date(iso).toLocaleString("ko-KR", {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit"
      });
    } catch (e) {
      return iso;
    }
  },

  formatShortDate(iso) {
    try {
      return new Date(iso).toLocaleDateString("ko-KR", {
        month: "short",
        day: "numeric"
      });
    } catch (e) {
      return "";
    }
  },

  formatTimeOnly(iso) {
    try {
      return new Date(iso).toLocaleTimeString("ko-KR", {
        hour: "2-digit",
        minute: "2-digit"
      });
    } catch (e) {
      return "";
    }
  },

  formatDateKey(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  },

  formatDayLabel(iso) {
    try {
      return new Date(iso).toLocaleDateString("ko-KR", {
        year: "numeric",
        month: "long",
        day: "numeric",
        weekday: "short"
      });
    } catch (e) {
      return "";
    }
  },

  formatRelativeTime(iso) {
    if (!iso) return "접속 기록 없음";
    const ts = new Date(iso).getTime();
    if (Number.isNaN(ts)) return "";
    const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (diffSec < 60) return "방금 전 접속";
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}분 전 접속`;
    const diffHour = Math.floor(diffMin / 60);
    if (diffHour < 24) return `${diffHour}시간 전 접속`;
    const diffDay = Math.floor(diffHour / 24);
    if (diffDay < 7) return `${diffDay}일 전 접속`;
    return `${Utils.formatDate(iso)} 접속`;
  },

  showToast(message, isError = false) {
    const el = document.getElementById("toast");
    if (!el) return;
    el.textContent = message;
    el.classList.toggle("error", isError);
    el.classList.add("show");
    clearTimeout(_toastTimer);
    _toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
  },

  syncBodyModalLock() {
    const hasOpenOverlay = Boolean(
      document.querySelector(".modal-backdrop:not(.hidden), .lightbox-backdrop:not(.hidden)")
    );
    document.body.classList.toggle("modal-open", hasOpenOverlay);
  },

  resizeImage(file, maxWidth = CONFIG.IMAGE_MAX_WIDTH, quality = CONFIG.IMAGE_QUALITY) {
    return new Promise((resolve) => {
      if (!file || !file.type.startsWith("image/") || file.type === "image/gif") {
        resolve(file);
        return;
      }
      const img = new Image();
      const objectUrl = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(objectUrl);
        let { width, height } = img;
        if (width <= maxWidth && file.size < 800 * 1024) {
          resolve(file);
          return;
        }
        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(file);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (blob) => {
            if (!blob) {
              resolve(file);
              return;
            }
            resolve(new File([blob], file.name.replace(/\.[^.]+$/, ".jpg"), { type: "image/jpeg" }));
          },
          "image/jpeg",
          quality
        );
      };
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        resolve(file);
      };
      img.src = objectUrl;
    });
  },

  resizeAvatar(file, size = CONFIG.AVATAR_SIZE, quality = 0.85) {
    return new Promise((resolve) => {
      if (!file || !file.type.startsWith("image/")) {
        resolve(file);
        return;
      }
      const img = new Image();
      const objectUrl = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(objectUrl);
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(file);
          return;
        }
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        canvas.toBlob(
          (blob) => {
            if (!blob) {
              resolve(file);
              return;
            }
            resolve(new File([blob], "avatar.jpg", { type: "image/jpeg" }));
          },
          "image/jpeg",
          quality
        );
      };
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        resolve(file);
      };
      img.src = objectUrl;
    });
  },

  parseQueryTab() {
    try {
      const tab = new URLSearchParams(window.location.search).get("tab");
      return ["feed", "dm", "profile"].includes(tab) ? tab : "";
    } catch (e) {
      return "";
    }
  }
};
