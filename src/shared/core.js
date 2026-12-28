// Side-effect-free helpers: X's media addresses, dates and backup files. An extension's own rules are
// added to these by its own scripts.
(() => {
  // ---------- media ----------

  // "https://pbs.twimg.com/media/AbC.jpg" and "...media/AbC?format=jpg&name=small" both give "AbC".
  function mediaKey(url) {
    const file = String(url).split(/[?#]/)[0].split("/").pop();
    return file.replace(/\.[a-z0-9]+$/i, "").replace(/:\w+$/, "");
  }

  function photoFromUrl(url) {
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      return null;
    }
    if (parsed.hostname !== "pbs.twimg.com" || !parsed.pathname.startsWith("/media/")) return null;
    const fromPath = parsed.pathname.match(/\.(jpe?g|png|webp)$/i)?.[1];
    const ext = (fromPath ?? parsed.searchParams.get("format") ?? "jpg").toLowerCase();
    const key = mediaKey(url);
    return {
      kind: "photo",
      key,
      ext,
      url: `https://pbs.twimg.com/media/${key}?format=${ext}&name=orig`,
      thumb: `https://pbs.twimg.com/media/${key}?format=${ext}&name=small`,
      large: `https://pbs.twimg.com/media/${key}?format=${ext}&name=large`,
    };
  }

  // A small version of a video's or GIF's still picture.
  function thumbFromUrl(url) {
    const [, base, ext] = String(url ?? "").match(/^(https:\/\/pbs\.twimg\.com\/[^?#]+?)(?:\.(jpe?g|png|webp))?(?:[?#]|$)/i) ?? [];
    return base ? `${base}?format=${(ext ?? new URL(url).searchParams.get("format") ?? "jpg").toLowerCase()}&name=small` : "";
  }

  // Fills in what the page reader leaves out: a stable key, and the full-size address of photos.
  function finishItem(item) {
    return item.kind === "photo" ? photoFromUrl(item.image) : { ...item, key: mediaKey(item.image), thumb: thumbFromUrl(item.image) };
  }

  // ---------- quality ----------

  const shortSide = (v) => Math.min(v.width, v.height);

  // ---------- dates ----------

  // Post ids carry their creation time, so the date needs no extra lookup.
  function postDate(postId) {
    if (!/^\d+$/.test(postId ?? "")) return new Date();
    return new Date(Number((BigInt(postId) >> 22n) + 1288834974657n));
  }

  function isoDay(date) {
    const pad = (n) => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }

  // ---------- safety ----------

  function isAllowedMediaUrl(url) {
    try {
      const { protocol, hostname, username, port } = new URL(url);
      return (
        protocol === "https:" && !username && !port &&
        (hostname === "pbs.twimg.com" || hostname === "video.twimg.com")
      );
    } catch {
      return false;
    }
  }

  // ---------- backup ----------

  const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
  /** The entries of `from` that `model` has too, with the same kind of value. */
  const sameKind = (model, from) => Object.fromEntries(Object.entries(isObject(from) ? from : {})
    .filter(([key, value]) => Object.hasOwn(model, key) && typeof value === typeof model[key]));

  // Every version makes the same kind of file, so each can bring in what another saved. What's in it still
  // has to be checked by whoever reads it. Throws if it isn't a backup at all.
  function openBackup(text) {
    const file = JSON.parse(text);
    if (file?.app !== "bookmark-filter") throw new Error("not a backup");
    return file;
  }

  // The version of how two extensions that are made to go together talk to each other, see beside.js. It goes
  // up when an older one wouldn't understand it any more, and then they leave each other alone.
  const BESIDE = 2;

  globalThis.XKeep = {
    BESIDE,
    finishItem, mediaKey, photoFromUrl, thumbFromUrl, shortSide,
    postDate, isoDay, isAllowedMediaUrl, isObject, sameKind, openBackup,
  };
})();
