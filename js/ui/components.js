import { Utils } from "../utils.js";
import { Store } from "../store.js";

export const Components = {
  avatar(userId, sizeClass = "avatar-md", clickable = false) {
    const name = Store.displayName(userId);
    const path = Store.getProfile(userId)?.avatar_path || "";
    const url = path ? Store.cachedUrl(path) : "";
    const storagePathAttr = path ? ` data-storage-path="${Utils.escapeHtml(path)}"` : "";
    const inner = url
      ? `<img src="${Utils.escapeHtml(url)}" alt="${Utils.escapeHtml(name)}"${storagePathAttr} />`
      : Utils.escapeHtml(name.trim().charAt(0) || "?");

    if (clickable && userId) {
      return `<button type="button" class="avatar ${sizeClass} avatar-clickable" data-view-profile="${Utils.escapeHtml(userId)}" title="${Utils.escapeHtml(name)} 프로필 보기" aria-label="${Utils.escapeHtml(name)} 프로필 보기">${inner}</button>`;
    }
    return `<span class="avatar ${sizeClass}">${inner}</span>`;
  },

  statusPill(userId, includeName = false) {
    const profile = Store.getProfile(userId);
    const isOnline = Store.isOnline(userId);
    const namePrefix = includeName ? `${Utils.escapeHtml(profile?.nickname || "상대방")} ` : "";
    const label = isOnline
      ? `${namePrefix}접속 중`
      : includeName
        ? `${namePrefix}· ${Utils.escapeHtml(Utils.formatRelativeTime(profile?.last_seen_at))}`
        : Utils.escapeHtml(Utils.formatRelativeTime(profile?.last_seen_at));

    return `<span class="status-pill${isOnline ? " is-online" : ""}"><span class="status-dot"></span>${label}</span>`;
  },

  renderPresenceStatus() {
    const badgeEl = Utils.$("partnerStatus");

    if (!Store.currentUser) {
      if (badgeEl) badgeEl.classList.add("hidden");
      return;
    }

    const partner = Store.partnerProfile();
    if (badgeEl && partner) {
      const isOnline = Store.isOnline(partner.id);
      badgeEl.classList.remove("hidden");
      badgeEl.classList.toggle("is-online", isOnline);
      const text = isOnline
        ? `${Utils.escapeHtml(partner.nickname || "상대방")} 접속 중`
        : `${Utils.escapeHtml(partner.nickname || "상대방")} · ${Utils.escapeHtml(Utils.formatRelativeTime(partner.last_seen_at))}`;
      badgeEl.innerHTML = `<span class="status-dot"></span>${text}`;
    } else if (badgeEl) {
      badgeEl.classList.add("hidden");
    }

    Utils.$$(".profile-mini-status[data-user-id]").forEach((el) => {
      const uid = el.getAttribute("data-user-id");
      if (uid) el.innerHTML = Components.statusPill(uid, false);
    });
  }
};
