// What this extension asks for, and that nothing gets in that belongs somewhere else.
import { test } from "node:test";
import assert from "node:assert/strict";
import { checked, files, line, manifest } from "./zipped.mjs";

test("it asks for two permissions and runs on x.com only", () => {
  const made = JSON.parse(files["manifest.json"]);
  assert.deepEqual(made.permissions, ["storage", "unlimitedStorage"]);
  assert.equal("host_permissions" in made || "optional_permissions" in made || "optional_host_permissions" in made, false);
  assert.deepEqual([...new Set(made.content_scripts.flatMap(({ matches }) => matches))], ["https://x.com/*"]);
  assert.equal(made.name, "Bookmark Filter & Search");
  assert.ok(made.description.length <= 132, "the store's limit");
});

test("nothing gets in that the store version shouldn't have", () => {
  const cases = [
    [manifest(() => ({ permissions: ["storage", "downloads"] })), /asks for downloads/],
    [manifest(() => ({ host_permissions: ["https://x.com/*"] })), /has host_permissions/],
    [{ "src/downloader/button.js": "" }, /button\.js isn't in the list/],
    [{ "src/settings.html": (text) => text.replace("shared/core.js", "downloader/files.js") }, /src\/downloader\/files\.js, which isn't there/],
    [line("src/background.js", 'importScripts("downloader/background.js");'), /isn't there/],
    [line("src/bookmarks/grid.js", "// The Download button"), /grid\.js:\d+: Download is about downloading/],
    [line("src/bookmarks/grid.js", "globalThis.XKeepDownloads;"), /part of the downloader/],
    [line("src/bookmarks/grid.js", "chrome.offscreen.createDocument();"), /chrome\.offscreen/],
  ];
  for (const [change, said] of cases) assert.match(checked(change).join("\n"), said);
});
