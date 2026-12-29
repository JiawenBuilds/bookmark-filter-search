// What goes into the zip for the Chrome Web Store, and what may be in it. build.mjs goes by this.
export const NAME = "bookmark-filter-search";

/** Its own files, besides the ones that build.mjs lists. */
export const OWN_FILES = ["allowlist.js", "background.js", "filter.css", "filter.js", "grid.css", "grid.js", "list.js", "lists.js", "memory.js", "picks.js", "posts.js", "search.js", "settings.js", "stage.js", "ui.css", "ui.js"].map((name) => `src/bookmarks/${name}`);

export const PERMISSIONS = ["storage", "unlimitedStorage"];
export const SITES = []; // that it may read from, besides running on x.com
// Anything else, such as optional permissions or pages that sites may open, needs a decision first.
export const MANIFEST_KEYS = ["manifest_version", "name", "version", "description", "minimum_chrome_version", "permissions", "background", "content_scripts", "action", "options_ui", "icons"];
export const CHROME_APIS = ["runtime", "storage", "tabs", "i18n"];
export const MAY_FETCH = ["src/shared/report.js"];
// X and its pictures and videos, X's short links, the feedback service, GitHub for a report you open there yourself,
// Ko-fi, Patreon and our website for the links in settings, and the name that SVG goes by.
export const HOSTS = ["x.com", "pbs.twimg.com", "video.twimg.com", "t.co", "bookmark-filter-feedback.jiawenbuilds.workers.dev", "github.com", "ko-fi.com", "www.patreon.com", "jiawen-builds.pages.dev", "www.w3.org"];
// Where problem reports go.
export const REPORTS = { service: "https://bookmark-filter-feedback.jiawenbuilds.workers.dev", repo: "JiawenBuilds/bookmark-filter-search" };

/** [what no line may have, what's said about it, lines where it's fine] */
export const NEVER = [
  // The backup's link, the names of X's own pages, and taking it out of Chrome's video player.
  [/download/i, "is about downloading", [/^\s*download: `\$\{BACKUP\.file\}-/, /\|share\|download\)/, /controlsList\.add\("nodownload"\)/]],
  [/XKeep(Downloads|ListActions|TagsOf|PostAt|Folder)\b|offscreen(?!canvas)|contextMenus|gifenc|halves/i, "is part of the downloader"],
];
