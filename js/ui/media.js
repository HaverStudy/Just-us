import { CONFIG } from "../config.js";
import { Utils } from "../utils.js";
import { Store } from "../store.js";
import { Api } from "../api.js";

// 만료된 Signed URL 이미지 재발급/사전 갱신 및 캐러셀 초기 위치 가드는 앱 수명 동안 한 번만 등록한다.
let imageRecoveryBound = false;
let carouselGuardBound = false;
const imageRecoveryInFlight = new Map();

export const Media = {
  addFiles(fileList) {
    const incoming = Array.from(fileList || []).filter((f) => f.type.startsWith("image/"));
    if (!incoming.length) return;

    const remaining = CONFIG.MAX_PHOTOS_PER_POST - Store.pendingFiles.length;
    if (remaining <= 0) {
      Utils.showToast(`사진은 최대 ${CONFIG.MAX_PHOTOS_PER_POST}장까지 첨부할 수 있어요.`, true);
      return;
    }

    const accepted = incoming.slice(0, remaining);
    if (incoming.length > remaining) {
      Utils.showToast(`최대 ${CONFIG.MAX_PHOTOS_PER_POST}장까지만 선택되었습니다.`, true);
    }

    accepted.forEach((file) => {
      Store.pendingFiles.push({
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        file,
        previewUrl: URL.createObjectURL(file)
      });
    });

    this.renderComposerPreviews();
  },

  removeFile(tempId) {
    const idx = Store.pendingFiles.findIndex((item) => item.id === tempId);
    if (idx === -1) return;
    URL.revokeObjectURL(Store.pendingFiles[idx].previewUrl);
    Store.pendingFiles.splice(idx, 1);
    this.renderComposerPreviews();
  },

  clearFiles() {
    Store.pendingFiles.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    Store.pendingFiles = [];
    this.renderComposerPreviews();
  },

  renderComposerPreviews() {
    const listEl = Utils.$("photoPreviewList");
    const hintEl = Utils.$("photoCountHint");
    if (!listEl) return;

    listEl.innerHTML = Store.pendingFiles
      .map(
        (item) => `
          <div class="preview-thumb">
            <img src="${Utils.escapeHtml(item.previewUrl)}" alt="선택한 사진" />
            <button type="button" class="preview-remove" data-remove-photo="${Utils.escapeHtml(item.id)}" aria-label="사진 제거">✕</button>
          </div>
        `
      )
      .join("");

    if (hintEl) {
      hintEl.textContent = Store.pendingFiles.length
        ? `${Store.pendingFiles.length} / ${CONFIG.MAX_PHOTOS_PER_POST}장`
        : "";
    }
  },

  renderPostGallery(imagePaths, postId) {
    const items = (imagePaths || [])
      .filter(Boolean)
      .map((path) => ({ path, url: Store.cachedUrl(path) }))
      .filter((item) => item.url);
    if (!items.length) return "";
    if (items.length === 1) {
      return `
        <div class="post-img-wrap">
          <img src="${Utils.escapeHtml(items[0].url)}" alt="첨부 사진" class="post-img" loading="lazy" data-storage-path="${Utils.escapeHtml(items[0].path)}" data-lightbox-post="${postId}" data-photo-index="0" />
        </div>
      `;
    }

    const slidesHtml = items
      .map(
        (item, idx) => `
          <div class="carousel-slide">
            <img src="${Utils.escapeHtml(item.url)}" alt="첨부 사진 ${idx + 1}" loading="${idx === 0 ? "eager" : "lazy"}" draggable="false" data-storage-path="${Utils.escapeHtml(item.path)}" data-lightbox-post="${postId}" data-photo-index="${idx}" />
          </div>
        `
      )
      .join("");

    const dotsHtml = items
      .map((_, idx) => `<span class="carousel-dot${idx === 0 ? " active" : ""}"></span>`)
      .join("");

    return `
      <div class="carousel" data-total="${items.length}" data-index="0" data-needs-reset="1">
        <div class="carousel-track">${slidesHtml}</div>
        <span class="carousel-count">1 / ${items.length}</span>
        <button type="button" class="carousel-nav prev" data-dir="-1" aria-label="이전 사진" disabled>‹</button>
        <button type="button" class="carousel-nav next" data-dir="1" aria-label="다음 사진">›</button>
        <div class="carousel-dots">${dotsHtml}</div>
      </div>
    `;
  },

  syncCarouselUI(carousel, idx) {
    const total = Number(carousel.getAttribute("data-total")) || 1;
    const safeIdx = Math.min(total - 1, Math.max(0, idx));
    carousel.setAttribute("data-index", String(safeIdx));

    const countEl = carousel.querySelector(".carousel-count");
    if (countEl) countEl.textContent = `${safeIdx + 1} / ${total}`;

    carousel.querySelectorAll(".carousel-dot").forEach((dot, i) => {
      dot.classList.toggle("active", i === safeIdx);
    });

    const prevBtn = carousel.querySelector(".carousel-nav.prev");
    const nextBtn = carousel.querySelector(".carousel-nav.next");
    if (prevBtn) prevBtn.disabled = safeIdx <= 0;
    if (nextBtn) nextBtn.disabled = safeIdx >= total - 1;
  },

  ensureCarouselGuard() {
    if (carouselGuardBound) return;
    carouselGuardBound = true;

    const markInteracted = (event) => {
      const target = event.target;
      if (!target || typeof target.closest !== "function") return;
      const carousel = target.closest(".carousel");
      if (!carousel) return;

      carousel.dataset.userInteracted = "1";
      if (carousel._snapResetRaf) {
        cancelAnimationFrame(carousel._snapResetRaf);
        carousel._snapResetRaf = 0;
      }
      const track = carousel.querySelector(".carousel-track");
      if (track && track.style.scrollSnapType === "none") {
        track.style.scrollSnapType = "";
      }
    };

    document.addEventListener("pointerdown", markInteracted, { capture: true, passive: true });
    document.addEventListener("touchstart", markInteracted, { capture: true, passive: true });
    document.addEventListener("wheel", markInteracted, { capture: true, passive: true });
    document.addEventListener("keydown", markInteracted, { capture: true, passive: true });

    // 캐러셀 내 이미지가 비동기로 로드되며 레이아웃이 바뀔 때 0번 위치를 다시 고정한다.
    document.addEventListener(
      "load",
      (event) => {
        const img = event.target;
        if (!img || img.tagName !== "IMG") return;
        const carousel = img.closest(".carousel");
        if (!carousel || carousel.dataset.userInteracted === "1") return;
        Media.forceResetSingle(carousel);
      },
      true
    );
  },

  forceResetSingle(carousel) {
    if (!carousel || !carousel.isConnected) return;
    const track = carousel.querySelector(".carousel-track");
    if (!track || track.clientWidth === 0) return;

    if (carousel._snapResetRaf) {
      cancelAnimationFrame(carousel._snapResetRaf);
      carousel._snapResetRaf = 0;
    }

    track.style.scrollSnapType = "none";
    track.scrollLeft = 0;
    this.syncCarouselUI(carousel, 0);

    carousel._snapResetRaf = requestAnimationFrame(() => {
      carousel._snapResetRaf = 0;
      if (!carousel.isConnected) return;
      if (carousel.dataset.userInteracted !== "1") {
        track.scrollLeft = 0;
        this.syncCarouselUI(carousel, 0);
      }
      track.style.scrollSnapType = "";
    });
  },

  resetCarousels(root = document, { onlyPending = false } = {}) {
    if (!root) return;
    this.ensureCarouselGuard();

    const selector = onlyPending ? '.carousel[data-needs-reset="1"]' : ".carousel";
    Utils.$$(selector, root).forEach((carousel) => {
      const track = carousel.querySelector(".carousel-track");
      if (!track) return;

      if (track.clientWidth === 0) {
        carousel.setAttribute("data-needs-reset", "1");
        return;
      }

      carousel.removeAttribute("data-needs-reset");
      delete carousel.dataset.userInteracted;
      this.forceResetSingle(carousel);
    });
  },

  updateCarouselIndicators(track) {
    const carousel = track.closest(".carousel");
    if (!carousel) return;
    const width = track.clientWidth;
    if (!width) return;

    // 유저가 만지기 전 발생한 브라우저 자동 스냅/레이아웃 스크롤은 무시하고 0번으로 복구한다.
    if (carousel.dataset.userInteracted !== "1") {
      if (track.scrollLeft !== 0) {
        this.forceResetSingle(carousel);
      }
      return;
    }

    if (carousel.dataset.navLockUntil && Date.now() < Number(carousel.dataset.navLockUntil)) {
      return;
    }

    const total = Number(carousel.getAttribute("data-total")) || 1;
    const idx = Math.min(total - 1, Math.max(0, Math.round(track.scrollLeft / width)));
    this.syncCarouselUI(carousel, idx);
  },

  handleCarouselClick(e) {
    const navBtn = e.target.closest(".carousel-nav");
    if (!navBtn) return false;
    const carousel = navBtn.closest(".carousel");
    const track = carousel?.querySelector(".carousel-track");
    if (!track) return true;

    carousel.dataset.userInteracted = "1";
    if (carousel._snapResetRaf) {
      cancelAnimationFrame(carousel._snapResetRaf);
      carousel._snapResetRaf = 0;
    }
    if (track.style.scrollSnapType === "none") {
      track.style.scrollSnapType = "";
    }

    const dir = Number(navBtn.getAttribute("data-dir")) || 1;
    const total = Number(carousel.getAttribute("data-total")) || 1;
    const width = track.clientWidth;
    const rawIdx = carousel.getAttribute("data-index");
    const curIdx = rawIdx !== null && rawIdx !== ""
      ? Number(rawIdx)
      : (width ? Math.round(track.scrollLeft / width) : 0);
    const nextIdx = Math.min(total - 1, Math.max(0, curIdx + dir));
    if (nextIdx === curIdx) return true;

    const slides = track.querySelectorAll(".carousel-slide");
    const targetLeft = slides[nextIdx] ? slides[nextIdx].offsetLeft : nextIdx * width;

    carousel.dataset.navLockUntil = String(Date.now() + 350);
    this.syncCarouselUI(carousel, nextIdx);
    track.scrollTo({ left: targetLeft, behavior: "smooth" });
    return true;
  },

  bindImageRecovery() {
    this.ensureCarouselGuard();
    if (imageRecoveryBound) return;
    imageRecoveryBound = true;

    // 이미지 로드 실패(만료된 Signed URL)를 캡처 단계에서 감지해 1회 재발급한다.
    document.addEventListener(
      "error",
      (event) => {
        const img = event.target;
        if (!img || img.tagName !== "IMG") return;

        const path = img.dataset.storagePath;
        if (!path || img.dataset.urlRetried === "1") return;

        img.dataset.urlRetried = "1";
        Store.invalidateCachedUrl(path);

        let pending = imageRecoveryInFlight.get(path);
        if (!pending) {
          pending = Api.getSingleSignedUrl(path)
            .catch(() => "")
            .finally(() => imageRecoveryInFlight.delete(path));
          imageRecoveryInFlight.set(path, pending);
        }

        pending.then((freshUrl) => {
          if (freshUrl) img.src = freshUrl;
        });
      },
      true
    );

    // 백그라운드 복귀 시 만료 임박 Signed URL을 미리 갱신한다.
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") {
        Media.refreshExpiringUrls();
      }
    });
  },

  async refreshExpiringUrls() {
    const now = Date.now();
    const stalePaths = [];

    Object.entries(Store.signedUrlCache).forEach(([path, entry]) => {
      if (!path || !entry || !entry.expiresAt) return;
      if (entry.expiresAt - now <= CONFIG.CACHE_MARGIN_MS) {
        stalePaths.push(path);
      }
    });

    if (!stalePaths.length) return;

    try {
      await Promise.all(
        stalePaths.map((path) => Api.getSingleSignedUrl(path))
      );
    } catch (e) {
      // 다음 이미지 오류 또는 가시성 전환 시 다시 시도한다.
    }
  }
};
