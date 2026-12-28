// Keeps the last few problems for a report, as codes, and opens the page for writing one. They're only
// kept in memory, so they're gone once Chrome closes.
(() => {
  const { knownCode, knownPlace, placeOf, MOST_PROBLEMS } = globalThis.XKeepAllowed;
  let queue = Promise.resolve();

  /** `where` is the error, or its place if that's been found already. */
  function note(code, where = null) {
    const known = { code: knownCode(code), place: typeof where === "string" ? knownPlace(where) : placeOf(where, chrome.runtime.getURL("")) };
    queue = queue.then(async () => {
      const { problems = [] } = await chrome.storage.session.get(["problems"]);
      const before = problems.find((problem) => problem.code === known.code && problem.place === known.place);
      const others = problems.filter((problem) => problem !== before);
      await chrome.storage.session.set({ problems: [{ ...known, count: Math.min(9999, (before?.count ?? 0) + 1) }, ...others].slice(0, MOST_PROBLEMS) });
    }).catch(() => {});
    return queue;
  }

  // Asks the X tab that was used last what our scripts see there.
  async function lookAtX() {
    const tabs = (await chrome.tabs.query({})).sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0) || b.active - a.active);
    for (const { id } of tabs) {
      const look = await Promise.race([chrome.tabs.sendMessage(id, { type: "look" }).catch(() => null), new Promise((done) => setTimeout(done, 500, null))]);
      if (look) return look;
    }
    return null;
  }

  async function openReport({ code = null, kind = null, look = null }, tab) {
    await queue;
    await chrome.storage.session.set({ report: { code: code && knownCode(code), kind, look: look ?? await lookAtX() } });
    await chrome.tabs.create({ url: chrome.runtime.getURL("src/report.html"), ...(tab && { openerTabId: tab.id }) });
  }

  // Whatever nothing else caught here. Its place in the code is all there is to go by.
  addEventListener("error", (event) => note("unknown", event.error));
  addEventListener("unhandledrejection", (event) => note("unknown", event.reason));

  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id || message?.to !== "background") return;
    if (message.type === "problem") note(message.code, message.place);
    if (message.type !== "report") return;
    openReport(message, sender.tab).then(() => respond(true), () => respond(false));
    return true;
  });

  globalThis.XKeepProblems = { note };
})();
