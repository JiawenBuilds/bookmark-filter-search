// Answers for what's remembered about your bookmarks, which only this extension's own pages can read.
(() => {
  const ACTIONS = ["add", "finish", "recall", "remove", "putBack", "count", "forget", "search", "get", "stats", "accounts", "tagsOf", "tagNames", "tag", "retag", "look", "changed", "has"];
  const READS = ["recall", "count", "search", "get", "stats", "accounts", "tagsOf", "tagNames", "changed", "has"];
  // Nothing new is remembered until you've agreed to it, or once you've turned it off. What's here
  // already can still be used, tagged, changed and forgotten.
  async function mayDo(action, args) {
    if (!["add", "finish", "look"].includes(action) && !(action === "tag" && args[3])) return true;
    const { remember } = await chrome.storage.local.get("remember");
    return remember === true || (action === "tag" && globalThis.XKeepMemory.has(args[0], args[1]));
  }
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id || message?.to !== "background" || message.type !== "memory" || !ACTIONS.includes(message.action)) return;
    mayDo(message.action, message.args).then((may) => (may ? globalThis.XKeepMemory[message.action](...message.args) : null)).then((value) => respond({ value }), (error) => {
      respond({ failed: true });
      const kind = error?.name === "QuotaExceededError" ? "disk-full" : READS.includes(message.action) ? "not-read" : "not-saved";
      globalThis.XKeepProblems.note(`memory.${kind}`, error);
    });
    return true;
  });
})();
