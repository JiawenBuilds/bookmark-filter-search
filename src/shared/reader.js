// Finds posts and their media in X's own data. Runs in the page, so it is kept separate from
// core.js: Chrome injects a file only once per page even when two worlds ask for it.
(() => {
  // ---------- reading posts out of X's data ----------

  const isObject = (v) => v !== null && typeof v === "object";
  const NUMERIC = /^\d+$/;

  function isPost(node) {
    if (typeof node.rest_id !== "string" || !NUMERIC.test(node.rest_id)) return false;
    return (
      /^Tweet/.test(node.__typename ?? "") ||
      Array.isArray(node.media_entities2) ||
      typeof node.legacy?.full_text === "string"
    );
  }

  const isMedia = (node) =>
    typeof node.media_url_https === "string" &&
    ["photo", "video", "animated_gif"].includes(node.type);

  function toItem(media) {
    if (!media.video_info) return media.type === "photo" ? { kind: "photo", image: media.media_url_https } : null;
    const variants = (media.video_info.variants ?? [])
      .filter((v) => v.content_type === "video/mp4" && typeof v.url === "string")
      .map((v) => {
        // GIFs don't have it in their address, but X says how big they are.
        const { width, height } = media.type === "animated_gif" ? media.original_info ?? {} : {};
        const size = v.url.match(/\/(\d+)x(\d+)\//) ?? (width > 0 && height > 0 ? [0, width, height] : null);
        return {
          url: v.url,
          bitrate: v.bitrate ?? 0,
          width: size ? Number(size[1]) : 0,
          height: size ? Number(size[2]) : 0,
        };
      })
      .sort((a, b) => b.bitrate - a.bitrate);
    if (!variants.length) return null;
    return {
      kind: media.type === "animated_gif" ? "gif" : "video",
      image: media.media_url_https,
      seconds: (media.video_info.duration_millis ?? 0) / 1000,
      variants,
    };
  }

  // Returns { [postId]: { items, quoted, kinds } } for every post in the data that has media,
  // or that quotes another post. `kinds` also covers media that comes without a file.
  function collectPosts(json) {
    const posts = {};

    const visit = (node, owner, viaKey) => {
      if (Array.isArray(node)) {
        for (const child of node) visit(child, owner, viaKey);
        return;
      }
      if (!isObject(node)) return;

      if (isPost(node)) {
        const id = node.rest_id;
        if (owner && owner !== id && /quoted/i.test(viaKey ?? "")) {
          (posts[owner] ??= { items: [], quoted: null, kinds: [] }).quoted = id;
        }
        owner = id;
      } else if (node.__typename === "User") {
        owner = null;
      }

      if (isMedia(node)) {
        if (!owner) return;
        const post = (posts[owner] ??= { items: [], quoted: null, kinds: [] });
        const kind = node.type === "animated_gif" ? "gif" : node.type;
        if (!post.kinds.includes(kind)) post.kinds.push(kind);
        const item = toItem(node);
        if (!item) return;
        const at = post.items.findIndex((existing) => existing.image === item.image);
        // X sometimes lists a video twice, once as a bare thumbnail photo.
        if (at < 0) post.items.push(item);
        else if (post.items[at].kind === "photo" && item.kind !== "photo") {
          post.items[at] = item;
          if (!post.items.some((other) => other.kind === "photo")) post.kinds = post.kinds.filter((k) => k !== "photo");
        }
        return;
      }

      for (const key in node) {
        // Keep the "quoted" hint through wrappers such as quoted_status_result.result.tweet.
        const hint = /quoted|retweeted/i.test(key) ? key : isPost(node) ? null : viaKey;
        visit(node[key], owner, hint);
      }
    };

    visit(json, null, null);
    return posts;
  }

  // X's in-page store is flat, with records pointing at each other. Rebuild one post as a normal
  // object, leaving out people, replies and the store's own bookkeeping ("$r:..." and "__..."
  // fields). The bookkeeping links to live page state: following it means tens of millions of objects.
  const SKIP = /^(\$|__(?!typename$)|id$|core|author|user)|reply|conversation/i;
  function expand(source, id, trail = new Set()) {
    const record = source.get(id);
    if (!record || trail.has(id) || trail.size > 10) return null;
    const inner = new Set(trail).add(id);
    const out = {};
    for (const key of Object.keys(record)) {
      const name = key.split("(")[0];
      if (SKIP.test(name)) continue;
      const value = record[key];
      if (value?.__ref) out[name] = expand(source, value.__ref, inner);
      else if (value?.__refs) out[name] = value.__refs.map((ref) => ref && expand(source, ref, inner));
      else if (typeof value !== "function") out[name] = value;
    }
    return out;
  }

  globalThis.XKeepReader = { collectPosts, expand };
})();
