// For problem reports, on X's pages: what our scripts can and can't find there, and messages with a
// Report button. When X changes its page nothing fails, our buttons just aren't there, so that's worth saying.
(() => {
  const { placeOf } = globalThis.XKeepAllowed;
  const { toast, connected } = globalThis.XKeepUI;
  // The extension's own scripts add theirs.
  const found = { posts: () => Boolean(document.querySelector("article")) };
  let gridOpen = () => false;

  // Only what kind of page it is. Its address has names and posts in it.
  const PAGES = [
    ["home", /^\/home\/?$/], ["bookmarks", /^\/i\/(history|bookmarks)\/?$/], ["likes", /^\/i\/history\/likes\/?$/],
    ["folder", /^\/i\/(history\/)?bookmarks\/\d+/], ["post", /^\/\w+\/status\/\d+/], ["search", /^\/search/],
    ["other", /^\/(explore|notifications|messages|i|settings|compose|jobs|login|logout|signup|tos|privacy|about|communities|hashtag|intent|share|download)(\/|$)/i],
    ["profile", /^\/\w{1,15}(\/(with_replies|reposts|media|highlights|likes|photos|videos))?\/?$/],
  ];
  const look = () => ({
    layout: document.querySelector("[data-engagement-action]") ? "new" : document.querySelector('[role="group"] [data-testid="reply"]') ? "old" : "unknown",
    page: PAGES.find(([, pattern]) => pattern.test(location.pathname))?.[0] ?? "other",
    grid: gridOpen(),
    found: Object.entries(found).map(([name, isThere]) => `${name} ${isThere() ? "yes" : "no"}`),
    language: document.documentElement.lang,
  });

  const tell = (message) => (connected() ? chrome.runtime.sendMessage({ to: "background", ...message }).catch(() => {}) : null);
  const lately = new Map(); // some things fail again with every change on the page
  function note(code, error = null) {
    const place = connected() ? placeOf(error, chrome.runtime.getURL("")) : "";
    const name = `${code} ${place}`;
    if (Date.now() - (lately.get(name) ?? -Infinity) < 10_000) return;
    lately.set(name, Date.now());
    tell({ type: "problem", code, place });
  }
  const report = (code, kind) => tell({ type: "report", code, kind, look: look() });
  /** A message about something that shouldn't have failed, with a way to report it. */
  const offer = (text, code, kind = null) => toast(text, { label: "Report", run: () => report(code, kind) });
  const failed = (text, code) => {
    note(code);
    offer(text, code);
  };

  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (message?.type === "look") respond(look());
  });

  globalThis.XKeepLook = { found, note, offer, failed, setGrid: (isOpen) => (gridOpen = isOpen) };
})();
