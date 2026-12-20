import { Utils } from "../utils.js";
import { Bus } from "../bus.js";

let lightboxBusBound = false;

export const Lightbox = {
  isOpen: false,
  urls: [],
  index: 0,
  navLockUntil: 0,

  open(urls, startIndex = 0) {
    const clean = (urls || []).filter(Boolean);
    if (!clean.length) return;

    this.urls = clean;
    this.index = Math.min(clean.length - 1, Math.max(0, Number(startIndex) || 0));
    this.navLockUntil = 0;
    this.isOpen = true;

    const multi = clean.length > 1;
    const track = Utils.$("lightboxTrack");
    const dotsEl = Utils.$("lightboxDots");

    track.innerHTML = clean
      .map(
        (url, idx) => `
          <div class="lightbox-slide" data-lb-slide="${idx}">
            <img src="${Utils.escapeHtml(url)}" alt="사진 ${idx + 1}" draggable="false" />
          </div>
        `
      )
      .join("");

    dotsEl.innerHTML = multi
      ? clean
          .map(
            (_, idx) =>
              `<button type="button" class="lightbox-dot${idx === this.index ? " active" : ""}" data-lb-dot="${idx}" aria-label="${idx + 1}번째 사진"></button>`
          )
          .join("")
      : "";

    Utils.$("lightboxCounter").classList.toggle("hidden", !multi);
    Utils.$("lightboxPrevBtn").classList.toggle("hidden", !multi);
    Utils.$("lightboxNextBtn").classList.toggle("hidden", !multi);
    dotsEl.classList.toggle("hidden", !multi);

    Utils.$("photoLightbox").classList.remove("hidden");
    Utils.syncBodyModalLock();

    const align = () => this.alignCurrentSlide();
    align();
    requestAnimationFrame(align);
  },

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.urls = [];
    this.index = 0;
    this.navLockUntil = 0;
    Utils.$("photoLightbox").classList.add("hidden");
    Utils.$("lightboxTrack").innerHTML = "";
    Utils.$("lightboxDots").innerHTML = "";
    Utils.syncBodyModalLock();
  },

  syncUI(idx) {
    const total = this.urls.length;
    if (!total) return;
    const safeIdx = Math.min(total - 1, Math.max(0, idx));
    this.index = safeIdx;

    const counter = Utils.$("lightboxCounter");
    if (counter) counter.textContent = `${safeIdx + 1} / ${total}`;

    Utils.$$(".lightbox-dot", Utils.$("lightboxDots")).forEach((dot, i) => {
      dot.classList.toggle("active", i === safeIdx);
    });

    const prevBtn = Utils.$("lightboxPrevBtn");
    const nextBtn = Utils.$("lightboxNextBtn");
    if (prevBtn) prevBtn.disabled = safeIdx <= 0;
    if (nextBtn) nextBtn.disabled = safeIdx >= total - 1;
  },

  alignCurrentSlide() {
    if (!this.isOpen) return;
    const track = Utils.$("lightboxTrack");
    if (!track || !track.clientWidth) return;
    const slides = track.querySelectorAll(".lightbox-slide");
    const targetLeft = slides[this.index] ? slides[this.index].offsetLeft : this.index * track.clientWidth;
    track.scrollLeft = targetLeft;
    this.syncUI(this.index);
  },

  goTo(targetIdx, smooth = true) {
    if (!this.isOpen || this.urls.length <= 1) return;
    const safeIdx = Math.min(this.urls.length - 1, Math.max(0, targetIdx));
    if (safeIdx === this.index) return;

    const track = Utils.$("lightboxTrack");
    if (!track || !track.clientWidth) return;
    const slides = track.querySelectorAll(".lightbox-slide");
    const targetLeft = slides[safeIdx] ? slides[safeIdx].offsetLeft : safeIdx * track.clientWidth;

    this.navLockUntil = smooth ? Date.now() + 350 : 0;
    this.syncUI(safeIdx);
    track.scrollTo({ left: targetLeft, behavior: smooth ? "smooth" : "auto" });
  },

  step(dir) {
    this.goTo(this.index + dir, true);
  },

  handleScroll() {
    if (!this.isOpen) return;
    if (Date.now() < this.navLockUntil) return;
    const track = Utils.$("lightboxTrack");
    if (!track || !track.clientWidth) return;
    const idx = Math.min(this.urls.length - 1, Math.max(0, Math.round(track.scrollLeft / track.clientWidth)));
    if (idx !== this.index) {
      this.syncUI(idx);
    }
  },

  bind() {
    const overlay = Utils.$("photoLightbox");
    const track = Utils.$("lightboxTrack");

    Utils.$("closeLightboxBtn").addEventListener("click", () => this.close());

    overlay.addEventListener("click", (e) => {
      const navBtn = e.target.closest("[data-lb-dir]");
      if (navBtn) {
        this.step(Number(navBtn.getAttribute("data-lb-dir")) || 1);
        return;
      }

      const dotBtn = e.target.closest("[data-lb-dot]");
      if (dotBtn) {
        this.goTo(Number(dotBtn.getAttribute("data-lb-dot")) || 0, true);
        return;
      }

      if (e.target.classList.contains("lightbox-slide") || e.target === overlay) {
        this.close();
      }
    });

    track.addEventListener(
      "pointerdown",
      () => {
        this.navLockUntil = 0;
      },
      { passive: true }
    );

    track.addEventListener("scroll", () => this.handleScroll(), { passive: true });

    window.addEventListener("resize", () => {
      if (this.isOpen) this.alignCurrentSlide();
    });

    if (!lightboxBusBound) {
      lightboxBusBound = true;
      Bus.on("lightbox:open", ({ urls, index } = {}) => {
        this.open(urls, index || 0);
      });
    }
  }
};
