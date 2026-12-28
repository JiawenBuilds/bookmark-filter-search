// What the filters and the grid ask about a post, on top of what shared/posts.js finds out.
(() => {
  const { identify, lookUp, photosOnScreen, gifsOnScreen, mediaFor, known } = globalThis.XKeepPosts;

  const gaps = new Map(); // a video's key -> the shortest time seen between two of its pictures, in seconds

  /** Which kinds of media a post has, or null when that isn't known yet. */
  function kindsOf(postId, row) {
    lookUp(postId);
    const post = known(postId);
    if (post?.quoted) lookUp(post.quoted);
    // "Text" means no pictures at all, so a post that quotes one with a photo doesn't count.
    if (post?.kinds.length) return post.kinds;
    const quoted = post?.quoted ? known(post.quoted) : null;
    if (quoted?.kinds.length) return [];
    if (gifsOnScreen(row).length) return ["gif"];
    if (row.querySelector("video")) return ["video"];
    if (photosOnScreen(row).length) return ["photo"];
    // Known, with nothing of its own: text, unless a quoted post is still being looked up.
    if (post) return post.quoted && !quoted ? null : ["text"];
    return null;
  }

  Object.assign(globalThis.XKeepPosts, {
    kindsOf,
    noteGap: (key, gap) => gaps.set(key, gap),
    gapOf: (key) => gaps.get(key),
    /** What a tile needs to know about the post in `row`, or null while that's still loading. */
    read(postId, row) {
      const items = mediaFor(postId, row, { insist: true });
      if (!items.length && !known(postId)) return null;
      const own = identify(row);
      const words = row.querySelector('[data-testid="tweetText"], article [lang]')?.textContent.trim() ?? "";
      return { postId, username: own?.postId === postId ? own.username : "i", items, text: words, article: row.matches("article") ? row : row.querySelector("article") };
    },
    /**
     * Bookmarks X has loaded, in order: up to `most` of them after the first `count`, or from the top
     * if the list no longer starts with `first`. Null where X's data can't be read this way.
     */
    listed(first, count, most) {
      let answer = null;
      const hear = ({ detail }) => (answer = JSON.parse(detail));
      document.addEventListener("xkeep:listed", hear, { once: true });
      document.dispatchEvent(new CustomEvent("xkeep:list", { detail: `${first} ${count} ${most}` }));
      document.removeEventListener("xkeep:listed", hear);
      if (!answer) return null;
      for (const post of answer.posts) {
        post.items = mediaFor(post.id, null);
        const { kinds = [], quoted } = known(post.id) ?? {};
        post.kinds = kinds.length ? kinds : known(quoted)?.kinds.length ? [] : ["text"];
        post.text = post.text.replace(/\s*https:\/\/t\.co\/\w+$/, "").replace(/&(amp|lt|gt);/g, (_, name) => ({ amp: "&", lt: "<", gt: ">" })[name]);
      }
      return answer;
    },
  });
})();
