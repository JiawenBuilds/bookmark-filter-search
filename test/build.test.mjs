// The zip: that it is put together right, and that nothing gets in that has not been decided on.
import { test } from "node:test";
import assert from "node:assert/strict";
import { inflateRawSync } from "node:zlib";
import { check, FILES, readFiles, zip } from "../tools/build.mjs";
import { REPORTS } from "../tools/package.mjs";
import { checked, files, line, manifest } from "./zipped.mjs";

test("the files as they are can be built", () => {
  assert.deepEqual(check(files), []);
});

test("the zip has the listed files with the manifest at its top, and is the same every time", () => {
  const made = zip(files);
  assert.ok(made.equals(zip(readFiles())));
  const found = {};
  for (let at = 0; made.readUInt32LE(at) === 0x04034b50;) {
    const [packed, title] = [made.readUInt32LE(at + 18), made.readUInt16LE(at + 26)];
    const from = at + 30 + title;
    found[made.toString("utf8", at + 30, from)] = inflateRawSync(made.subarray(from, from + packed));
    at = from + packed;
  }
  assert.deepEqual(Object.keys(found), FILES);
  assert.equal(FILES[0], "manifest.json");
  for (const name of FILES) assert.ok(found[name].equals(files[name]), name);
});

test("nothing gets in that hasn't been decided on", () => {
  const cases = [
    [manifest(() => ({ optional_permissions: ["tabs"] })), /has optional_permissions/],
    [manifest(({ content_scripts: [first, ...more] }) => ({ content_scripts: [{ ...first, matches: ["https://twitter.com/*"] }, ...more] })), /runs on https:\/\/twitter/],
    [manifest(() => ({ background: { service_worker: "src/other.js" } })), /src\/other\.js, which isn't there/],
    [{ "src/more/new.js": "" }, /new\.js isn't in the list/],
    [{ "src/shared/ui.js": null }, /ui\.js is missing/],
    [line("src/settings.html", '<script src="https://cdn.example/a.js"></script>'), /isn't there/],
    [line("src/background.js", 'importScripts("shared/other.js");'), /isn't there/],
    [line("src/shared/core.js", 'import { x } from "./missing.js";'), /missing\.js, which isn't there/],
    [line("src/shared/core.js", 'chrome.runtime.getURL("src/shared/missing.html");'), /missing\.html, which isn't there/],
    [line("src/shared/core.js", "chrome.cookies.getAll();"), /chrome\.cookies/],
    [line("src/shared/core.js", 'fetch("https://x.com/i/api");'), /sends a request/],
    [line("src/shared/core.js", 'new WebSocket("wss://evil.example");'), /WebSocket isn't allowed[\s\S]*address evil\.example/],
    [line("src/shared/core.js", 'image.src = "https://evil.example/a.gif";'), /address evil\.example/],
    [line("src/shared/ui.css", "a { background: url(https://fonts.example/a); }"), /address fonts\.example/],
    [line("src/report.html", "<p>{{MORE}}</p>"), /was never filled in/],
    [{ "src/shared/addresses.js": (text) => text.replace(/service: "[^"]*"/, 'service: "https://github.com"') }, /service isn't the one/],
    [{ "src/shared/addresses.js": (text) => text.replace(/repo: "[^"]*"/, 'repo: "me/app"') }, /repo isn't the one/],
    [line("src/shared/report.js", `// ${REPORTS.service}`), /has the feedback service's address/],
    [line("src/shared/addresses.js", 'globalThis.XKeepAddresses = { service: "https://github.com" };'), /service isn't the one/],
  ];
  for (const [change, said] of cases) assert.match(checked(change).join("\n"), said);
});
