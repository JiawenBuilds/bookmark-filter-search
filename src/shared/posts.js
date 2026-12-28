// Finds out what's in a post, from what X has already loaded into the page. Nothing here asks X for
// anything.
(() => {
  const core = globalThis.XKeep;
  const posts = new Map(); // postId -> { items, quoted, kinds }

  // ---------- finding posts ----------

  // The post's own timestamp links to exactly /name/status/id; photo and analytics links go deeper.
  function identify(scope) {
    if (scope) {
      const all = [...scope.querySelectorAll('a[href*="/status/"]')];
      // On a post's own page its date comes last, after any post it quotes, so those in the quote don't count.
      const quoted = (link) => {
        const card = link.closest('[role="link"], article');
        return Boolean(card) && card !== scope && card !== link && scope.contains(card);
      };
      const outside = all.filter((link) => !quoted(link));
      const links = (outside.length ? outside : all).map((a) => a.pathname);
      const own = links.find((path) => /^\/\w+\/status\/\d+\/?$/.test(path)) ?? links[0];
      const match = own?.match(/^\/(\w+)\/status\/(\d+)/);
      if (match) return { username: match[1], postId: match[2] };
    }
    const match = location.pathname.match(/^\/(\w+)\/status\/(\d+)/);
    return match ? { username: match[1], postId: match[2] } : null;
  }

  function photosOnScreen(scope) {
    const seen = new Map();
    for (const image of scope?.querySelectorAll('img[src*="pbs.twimg.com/media/"]') ?? []) {
      // A video's thumbnail lives under /media/ too, so skip pictures sitting in a player.
      if (image.closest('[role="group"][aria-label]:has(video), [data-testid="videoPlayer"], [data-testid="videoComponent"]')) continue;
      const item = core.photoFromUrl(image.src);
      if (item) seen.set(item.key, item);
    }
    return [...seen.values()];
  }

  // X plays its GIFs from a plain MP4 address, so those can be read straight off the player.
  function gifsOnScreen(scope) {
    return [...(scope?.querySelectorAll("video") ?? [])]
      .map((video) => [video.currentSrc || video.src, video.poster])
      .filter(([url]) => /^https:\/\/video\.twimg\.com\/tweet_video\/[\w-]+\.mp4/.test(url))
      .map(([url, poster]) => ({ kind: "gif", key: core.mediaKey(url), thumb: core.thumbFromUrl(poster), seconds: 0, variants: [{ url, bitrate: 0, width: 0, height: 0 }] }));
  }

  // Asks page.js to look the post up. The answer arrives before dispatchEvent returns.
  // A post can be published before its media is filled in, so an empty answer is looked up again.
  function lookUp(postId, { insist = false } = {}) {
    const post = posts.get(postId);
    if (post && (insist ? post.items.length : post.items.length || post.kinds.length)) return;
    document.dispatchEvent(new CustomEvent("xkeep:need", { detail: insist ? `${postId} thorough` : postId }));
  }

  function mediaFor(postId, scope, options) {
    lookUp(postId, options);
    const post = posts.get(postId);
    if (!post?.items.length && post?.quoted) lookUp(post.quoted, options);
    if (post?.items.length) return post.items;
    const quoted = post?.quoted && posts.get(post.quoted);
    if (quoted?.items.length) return quoted.items;
    return [...photosOnScreen(scope), ...gifsOnScreen(scope)];
  }

  // A long session scrolls past thousands of posts. Old ones can always be looked up again.
  const MOST_POSTS = 3000;
  function trimPosts() {
    if (posts.size <= MOST_POSTS) return;
    let extra = posts.size - MOST_POSTS * 0.75;
    for (const id of posts.keys()) {
      if (extra-- <= 0) break;
      posts.delete(id);
    }
  }

  document.addEventListener("xkeep:posts", (event) => {
    try {
      for (const [id, post] of Object.entries(JSON.parse(event.detail))) {
        const items = post.items.map(core.finishItem).filter(Boolean);
        if (items.length || !posts.get(id)?.items.length) posts.set(id, { items, quoted: post.quoted, kinds: post.kinds });
      }
    } catch {
      // Ignore anything that isn't ours.
    }
    trimPosts();
  });

  globalThis.XKeepPosts = {
    identify, lookUp, photosOnScreen, gifsOnScreen, mediaFor,
    /** What's known of a post, if anything: { items, quoted, kinds } */
    known: (postId) => posts.get(postId),
  };
})();
