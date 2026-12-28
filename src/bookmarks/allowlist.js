// What a problem report may also say. See shared/allowlist.js.
globalThis.XKeepAllowed.add({
  edition: "bookmarks only",
  codes: ["bar.failed", "select.failed", "search.not-opened", "search.not-saved", "bookmark.not-pressed", "tag.not-saved", "tag.not-changed",
    "memory.not-read", "memory.not-saved", "memory.disk-full", "view.photo-not-loaded", "view.video-not-loaded"],
  files: ["allowlist", "background", "filter", "grid", "list", "lists", "memory", "picks", "posts", "search", "settings", "stage", "ui"].map((name) => `src/bookmarks/${name}.js`),
  found: ["filter bar", "search box"],
});
