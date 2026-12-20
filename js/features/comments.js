import { Utils } from "../utils.js";
import { Store } from "../store.js";
import { Api } from "../api.js";
import { Components } from "../ui/components.js";

export const Comments = {
  groupByParent(comments) {
    const roots = [];
    const rootIds = new Set();
    const repliesByParent = {};

    comments.forEach((c) => {
      if (!c.parent_id) {
        roots.push(c);
        rootIds.add(c.id);
      }
    });

    comments.forEach((c) => {
      if (!c.parent_id) return;
      if (rootIds.has(c.parent_id)) {
        if (!repliesByParent[c.parent_id]) repliesByParent[c.parent_id] = [];
        repliesByParent[c.parent_id].push(c);
      } else {
        roots.push(c);
      }
    });

    return { roots, repliesByParent };
  },

  renderItem(comment, rootId, isReply = false) {
    const name = Store.displayName(comment.author_id);
    const isMine = Boolean(Store.currentUser && comment.author_id === Store.currentUser.id);
    const delBtn = isMine
      ? `<button type="button" class="comment-action-btn del-comment-btn" data-id="${comment.id}" data-post-id="${comment.post_id}" data-is-reply="${isReply ? "1" : "0"}">삭제</button>`
      : "";

    return `
      <div class="comment-item${isReply ? " is-reply" : ""}" data-comment-id="${comment.id}">
        <div class="comment-head">
          <div class="comment-author">
            ${Components.avatar(comment.author_id, "avatar-sm", true)}
            <span>${Utils.escapeHtml(name)} · ${Utils.escapeHtml(Utils.formatDate(comment.created_at))}</span>
          </div>
          <div class="comment-actions">
            <button type="button" class="comment-action-btn reply-btn" data-root-id="${rootId}" data-author="${Utils.escapeHtml(name)}">답글</button>
            ${delBtn}
          </div>
        </div>
        <div class="comment-body">${Utils.escapeHtml(comment.content)}</div>
      </div>
    `;
  },

  renderThread(root, replies = []) {
    const repliesHtml = replies.map((r) => this.renderItem(r, root.id, true)).join("");
    return `
      <div class="comment-thread" data-thread-id="${root.id}">
        ${this.renderItem(root, root.id, false)}
        <div class="reply-list">${repliesHtml}</div>
      </div>
    `;
  },

  renderThreadsHtml(comments) {
    const { roots, repliesByParent } = this.groupByParent(comments || []);
    return roots
      .map((root) => this.renderThread(root, repliesByParent[root.id] || []))
      .join("");
  },

  renderSection(postId, comments) {
    return `
      <div class="comments" data-post-id="${postId}">
        <div class="comment-list">${this.renderThreadsHtml(comments)}</div>
        <div class="reply-banner hidden">
          <span class="reply-target-text"></span>
          <button type="button" class="comment-action-btn reply-cancel-btn">취소</button>
        </div>
        <form class="comment-form" data-post-id="${postId}" data-parent-id="">
          <input type="text" class="comment-input" placeholder="댓글 남기기..." required />
          <button type="submit" class="btn-soft btn-sm">등록</button>
        </form>
      </div>
    `;
  },

  syncSiblingLists(postId, originCommentsBox) {
    const html = this.renderThreadsHtml(Store.commentsByPost[postId] || []);
    Utils.$$(`.comments[data-post-id="${postId}"]`).forEach((box) => {
      if (box === originCommentsBox) return;
      const list = box.querySelector(".comment-list");
      if (list) list.innerHTML = html;
    });
  },

  setReplyTarget(commentsBox, rootId, authorName) {
    const form = commentsBox.querySelector(".comment-form");
    const banner = commentsBox.querySelector(".reply-banner");
    const targetText = commentsBox.querySelector(".reply-target-text");
    const input = commentsBox.querySelector(".comment-input");
    if (!form || !banner || !input) return;

    form.setAttribute("data-parent-id", String(rootId));
    targetText.textContent = `↳ ${authorName} 님에게 답글 작성 중`;
    banner.classList.remove("hidden");
    input.placeholder = `${authorName} 님에게 답글 남기기...`;
    input.focus();
  },

  clearReplyTarget(commentsBox) {
    const form = commentsBox?.querySelector(".comment-form");
    const banner = commentsBox?.querySelector(".reply-banner");
    const input = commentsBox?.querySelector(".comment-input");
    if (!form || !banner || !input) return;

    form.setAttribute("data-parent-id", "");
    banner.classList.add("hidden");
    input.placeholder = "댓글 남기기...";
  },

  async handleClick(e) {
    const replyBtn = e.target.closest(".reply-btn");
    if (replyBtn && Store.currentUser) {
      const commentsBox = replyBtn.closest(".comments");
      const rootId = replyBtn.getAttribute("data-root-id");
      const author = replyBtn.getAttribute("data-author") || "멤버";
      if (commentsBox && rootId) {
        this.setReplyTarget(commentsBox, rootId, author);
      }
      return;
    }

    const cancelBtn = e.target.closest(".reply-cancel-btn");
    if (cancelBtn) {
      this.clearReplyTarget(cancelBtn.closest(".comments"));
      return;
    }

    const delBtn = e.target.closest(".del-comment-btn");
    if (delBtn && Store.currentUser) {
      const commentId = Number(delBtn.getAttribute("data-id"));
      const postId = Number(delBtn.getAttribute("data-post-id"));
      const isReply = delBtn.getAttribute("data-is-reply") === "1";
      const thread = delBtn.closest(".comment-thread");
      const hasReplies = !isReply && thread?.querySelector(".reply-list")?.children.length > 0;
      const confirmMsg = isReply
        ? "이 답글을 삭제할까요?"
        : hasReplies
          ? "이 댓글과 달린 답글을 모두 삭제할까요?"
          : "이 댓글을 삭제할까요?";

      if (!confirm(confirmMsg)) return;

      delBtn.disabled = true;
      const res = await Api.deleteComment(commentId);
      if (res.error) {
        delBtn.disabled = false;
        Utils.showToast("댓글 삭제에 실패했습니다.", true);
        return;
      }

      if (Store.commentsByPost[postId]) {
        Store.commentsByPost[postId] = Store.commentsByPost[postId].filter(
          (c) => c.id !== commentId && c.parent_id !== commentId
        );
      }

      const commentsBox = delBtn.closest(".comments");
      if (isReply) {
        delBtn.closest(".comment-item")?.remove();
      } else {
        const activeParent = commentsBox?.querySelector(".comment-form")?.getAttribute("data-parent-id");
        if (activeParent && Number(activeParent) === commentId) {
          this.clearReplyTarget(commentsBox);
        }
        thread?.remove();
      }

      this.syncSiblingLists(postId, commentsBox);
      Utils.showToast(isReply ? "답글을 삭제했습니다." : "댓글을 삭제했습니다.");
    }
  },

  async handleSubmit(e) {
    const form = e.target.closest(".comment-form");
    if (!form || !Store.currentUser) return;

    e.preventDefault();
    const input = form.querySelector(".comment-input");
    const submitBtn = form.querySelector('button[type="submit"]');
    const text = input.value.trim();
    if (!text) return;

    const postId = Number(form.getAttribute("data-post-id"));
    const rawParentId = form.getAttribute("data-parent-id");
    const parentId = rawParentId ? Number(rawParentId) : null;

    if (submitBtn) submitBtn.disabled = true;

    const res = await Api.createComment({
      post_id: postId,
      author_id: Store.currentUser.id,
      content: text,
      parent_id: parentId
    });

    if (submitBtn) submitBtn.disabled = false;

    if (res.error || !res.data) {
      Utils.showToast(parentId ? "답글 등록에 실패했습니다." : "댓글 등록에 실패했습니다.", true);
      return;
    }

    input.value = "";
    const commentsBox = form.closest(".comments");
    const created = res.data;

    if (!Store.commentsByPost[postId]) Store.commentsByPost[postId] = [];
    Store.commentsByPost[postId].push(created);

    if (created.parent_id) {
      const replyList = commentsBox?.querySelector(`.comment-thread[data-thread-id="${created.parent_id}"] .reply-list`);
      if (replyList) {
        replyList.insertAdjacentHTML("beforeend", this.renderItem(created, created.parent_id, true));
      } else {
        commentsBox?.querySelector(".comment-list")?.insertAdjacentHTML("beforeend", this.renderThread(created, []));
      }
      this.clearReplyTarget(commentsBox);
    } else {
      commentsBox?.querySelector(".comment-list")?.insertAdjacentHTML("beforeend", this.renderThread(created, []));
    }

    this.syncSiblingLists(postId, commentsBox);
  }
};
