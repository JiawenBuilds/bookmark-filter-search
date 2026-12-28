// What the settings page says and does about remembered bookmarks.

// The same answer as to the question on X's page. Not having answered yet counts as no.
chrome.storage.local.get({ remember: null }).then(({ remember }) => ($("remember").checked = remember === true));
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.remember) $("remember").checked = changes.remember.newValue === true;
});
$("remember").addEventListener("change", async () => {
  const on = $("remember").checked;
  try {
    await chrome.storage.local.set({ remember: on });
    $("state").textContent = on ? "Bookmarks you scroll past are remembered from now on." : "Nothing new will be remembered.";
  } catch {
    $("remember").checked = !on;
    $("state").textContent = "Couldn't save that. Try again.";
  }
});

// Null when there was no answer, which isn't the same as having nothing.
const askMemory = (action) => chrome.runtime.sendMessage({ to: "background", type: "memory", action, args: [] }).then((reply) => (reply && !reply.failed ? reply.value : null), () => null);
async function refreshMemory(tries = 4) {
  const counts = await askMemory("count");
  $("forget").disabled = !counts?.some(Boolean); // fingerprints can be there without bookmarks
  if (!counts) {
    $("memory").textContent = tries ? "Counting bookmarks…" : "Couldn't count your bookmarks";
    if (tries) setTimeout(refreshMemory, 800, tries - 1);
    return;
  }
  $("memory").textContent = `${say(counts[0], "bookmark", "bookmarks")} remembered`;
}
sure($("forget"), "Really forget all?", async () => {
  await askMemory("forget");
  await refreshMemory();
});
refreshMemory();

BACKUP.file = "bookmark-filter-search";
BACKUP.wrong = "That isn't a Bookmark Filter backup.";
BACKUP.lacks = ({ holds }) => (holds.includes("bookmarks") ? "" : "That file has no bookmarks in it. If your backup is two files, pick the one with \"bookmarks\" in its name.");
BACKUP.read = async () => {
  const [memory, { searches }] = await Promise.all([globalThis.XKeepMemory.dump(), chrome.storage.sync.get({ searches: [] })]);
  const count = Object.values(memory.accounts).reduce((sum, { posts }) => sum + posts.length, 0);
  return { data: { memory, searches }, what: `${say(count, "bookmark", "bookmarks")}, your tags and ${say(searches.length, "search", "searches")}` };
};
BACKUP.add = async ({ memory, searches: theirs }) => {
  const added = await globalThis.XKeepMemory.restore(memory);
  await askMemory("changed");
  await refreshMemory();
  const { searches } = await chrome.storage.sync.get({ searches: [] });
  const known = (search) => searches.some((other) => other.id === search.id
    || (other.name === search.name && globalThis.XKeep.sameSearch(other, search)));
  const news = theirs.filter((search) => !known(search));
  if (news.length) await chrome.storage.sync.set({ searches: [...searches, ...news] });
  return `Added ${say(added, "bookmark", "bookmarks")}, any tags, and ${say(news.length, "search", "searches")}.`;
};
