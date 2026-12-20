import { Utils } from "../utils.js";
import { Store } from "../store.js";
import { Components } from "./components.js";
import { Media } from "./media.js";

/* =============================================================================
   10. PostCard — Feed · Profile 공용 게시물 카드 렌더러
   -----------------------------------------------------------------------------
   commentsHtml는 호출자(Feed/Profile)가 Comments.renderSection(post.id, comments)로
   만들어 전달한다. 이 모듈은 Comments를 직접 import하지 않는다.
   ============================================================================= */
export const PostCard = {
  render(post, commentsHtml = "") {
    const likesSet = Store.likesByPost[post.id];
    const likeCount = likesSet ? likesSet.size : 0;
    const isLiked = Boolean(Store.currentUser && likesSet && likesSet.has(Store.currentUser.id));
    const isMine = Boolean(Store.currentUser && post.author_id === Store.currentUser.id);
    const imagePaths = Utils.postImagePaths(post);

    const delBtnHtml = isMine
      ? `<button type="button" class="btn-light btn-sm del-post-btn" data-id="${post.id}">삭제</button>`
      : "";

    const contentHtml = post.content
      ? `<div class="post-content">${Utils.escapeHtml(post.content)}</div>`
      : "";

    return `
      <div class="card" data-post-id="${post.id}">
        <div class="between">
          <span class="author-wrap post-meta">
            ${Components.avatar(post.author_id, "avatar-md", true)}
            <span><strong>${Utils.escapeHtml(Store.displayName(post.author_id))}</strong> · ${Utils.escapeHtml(Utils.formatDate(post.created_at))}</span>
          </span>
          ${delBtnHtml}
        </div>
        ${contentHtml}
        ${Media.renderPostGallery(imagePaths, post.id)}
        <div class="row">
          <button type="button" class="${isLiked ? "btn-primary" : "btn-soft"} btn-sm like-btn" data-id="${post.id}" data-liked="${isLiked ? "1" : "0"}" data-count="${likeCount}">
            ${isLiked ? "♥ 좋아요 " : "♡ 좋아요 "}${likeCount}
          </button>
        </div>
        ${commentsHtml}
      </div>
    `;
  }
};
