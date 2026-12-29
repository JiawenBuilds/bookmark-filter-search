// The support links and the website link in settings: plain links, nothing loaded from those sites, and the same permissions.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { ROOT, read } from "./helpers.mjs";
import { HOSTS } from "../tools/package.mjs";

const link = (href, label) => `<a href="${href}" target="_blank" rel="noopener noreferrer">${label}</a>`;
const KOFI = link("https://ko-fi.com/jiawenbuilds", "Ko-fi");
const PATREON = link("https://www.patreon.com/cw/JiawenBuilds", "Patreon");
const WEBSITE = link("https://jiawen-builds.pages.dev/", "Jiawen Builds website");
const LINE = `<p class="hint">Bookmark Filter &amp; Search is free, and every feature is open to everyone. If you'd like to support it, you can leave a tip or become a member on ${KOFI}, or become a member on ${PATREON}.</p>`;
const SITES = /ko-fi|patreon|pages\.dev/i;

test("settings has the support links and the website link, loads nothing from those sites, and asks for no new permission", () => {
  const html = read("src/settings.html");
  const manifest = JSON.parse(read("manifest.json"));
  assert.deepEqual(manifest.permissions, ["storage", "unlimitedStorage"]);
  assert.equal("host_permissions" in manifest || "optional_permissions" in manifest || "optional_host_permissions" in manifest, false);
  assert.deepEqual([...new Set(manifest.content_scripts.flatMap(({ matches }) => matches))], ["https://x.com/*"]);

  assert.deepEqual(html.match(/<a\b.*?<\/a>/g), [KOFI, PATREON, WEBSITE], "three plain links, with nothing added to them");
  const end = html.slice(html.indexOf("Report a problem</button>"), html.indexOf('<p class="hint" id="state"'));
  assert.deepEqual(end.trim().split("\n").slice(2).map((each) => each.trim()), [LINE, `<p class="hint" id="website">${WEBSITE}</p>`], "they come last, under Report a problem");

  // With the three links taken out, nothing else on the page names those sites.
  assert.doesNotMatch([KOFI, PATREON, WEBSITE].reduce((rest, each) => rest.replace(each, ""), html), SITES);
  // Everything the page loads comes from inside the extension.
  const loaded = [...html.matchAll(/\s(?:src|srcset|href|data|action|poster)="([^"]*)"/g)].map(([, address]) => address).filter((address) => ![KOFI, PATREON, WEBSITE].some((each) => each.includes(`href="${address}"`)));
  assert.ok(loaded.length);
  for (const address of loaded) assert.match(address, /^(?:shared|bookmarks)\/[\w.]+$/);
  assert.doesNotMatch(html, /<(?:img|iframe|link|object|embed)\b|url\(|@import/i);

  for (const host of ["ko-fi.com", "www.patreon.com", "jiawen-builds.pages.dev"]) assert.ok(HOSTS.includes(host), host);
  for (const entry of readdirSync(join(ROOT, "src"), { recursive: true, withFileTypes: true }).filter((each) => each.isFile())) {
    const name = relative(ROOT, join(entry.parentPath, entry.name));
    if (name !== join("src", "settings.html")) assert.doesNotMatch(read(name), SITES, `${name} has one of those sites`);
  }
});
