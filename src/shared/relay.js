// Passes on what the other extension says to this one's scripts in the same tab. See beside.js.
(() => {
  const { BESIDE } = globalThis.XKeep;
  // Only the one you approved in settings gets through. Chrome says who sent a message, so that can't be faked.
  const isApproved = (id) => chrome.storage.local.get("partner").then(({ partner }) => Boolean(id) && partner === id, () => false);
  // Websites can't send anything here, only extensions.
  chrome.runtime.onMessageExternal.addListener((message, sender, respond) => {
    if (message?.to !== "beside") return;
    if (message.type === "here") { // asked by its settings page, and to see whether it's one of ours
      isApproved(sender.id).then((approved) => respond({ version: BESIDE, approved }));
      return true;
    }
    if (!sender.tab?.id || sender.frameId !== 0 || sender.origin !== "https://x.com" || !sender.documentId) return;
    const pass = async () => {
      if (!(await isApproved(sender.id))) return { refused: true };
      const reply = await chrome.tabs.sendMessage(sender.tab.id, { type: "beside", from: sender.id, what: message.type, data: message.data }, { documentId: sender.documentId })
        .catch(() => null);
      return (await isApproved(sender.id)) ? reply : { refused: true }; // you may have taken it back meanwhile
    };
    pass().then(respond, () => respond(null));
    return true;
  });
})();
