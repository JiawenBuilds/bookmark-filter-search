// Problem reports: that nothing private gets into one, and what they say.
import { test } from "node:test";
import assert from "node:assert/strict";
import { extension, HOME, plain, read, reportPage, settle } from "./helpers.mjs";

const LISTS = ["src/shared/core.js", "src/shared/allowlist.js", "src/bookmarks/allowlist.js"];
const SECRETS = ["hunter2", "Anna", "nasa_fan", "2135391832578126157", "secret search", "holiday", "media/GxYz"];
const clean = (text, what) => {
  for (const secret of SECRETS) assert.ok(!String(text).toLowerCase().includes(secret.toLowerCase()), `${what} has "${secret}"`);
};
const PRIVATE_STORAGE = {
  sync: { searches: [{ id: 1, name: "holiday", words: "secret search" }] },
  local: { gridWidth: "hunter2", remember: true, "saved:2135391832578126157": 5 },
};

test("private things all around don't get into a report", async () => {
  const session = { other: { postId: "2135391832578126157", username: "nasa_fan", tag: "holiday", url: "https://pbs.twimg.com/media/GxYz.jpg" } };
  const worker = extension([...LISTS, "src/shared/problems.js"], { session });
  // An error that quotes what it was working on, as Chrome's own do, in a real and in a made-up place.
  let quoting;
  try {
    JSON.parse("my secret search");
  } catch (error) {
    quoting = error;
  }
  assert.match(quoting.message, /secret search/);
  quoting.stack = `${quoting.stack.split("\n")[0]}\n    at run (https://x.com/nasa_fan/status/2135391832578126157:1:2)\n    at ${HOME}src/hunter2/Anna.js:4:1\n    at read (${HOME}src/bookmarks/memory.js:12:3)`;
  await worker.XKeepProblems.note("memory.not-read", quoting);
  await worker.XKeepProblems.note("secret search", new Error(`hunter2 ${HOME}src/shared/ui.js:3`));
  await worker.XKeepProblems.note("search.not-opened", `${HOME}Anna.js:3`);
  await worker.XKeepProblems.note("bar.hunter2");
  worker.tell({ type: "problem", code: "bar.failed nasa_fan", place: "src/bookmarks/Anna.js:1" });
  worker.tell({ type: "problem", code: "tag.not-saved", place: "src/bookmarks/filter.js:12 holiday" });
  await settle();
  clean(JSON.stringify(session.problems), "what's kept");
  assert.deepEqual(plain(session.problems).map(({ code, place, count }) => [code, place, count]), [
    ["tag.not-saved", "", 1], ["unknown", "", 3], ["search.not-opened", "", 1], ["memory.not-read", "src/bookmarks/memory.js:12", 1],
  ]);
  // What's on X's page, with names where only known words belong.
  await worker.tell({ type: "report", code: "bar.failed nasa_fan", look: { layout: "hunter2", page: "nasa_fan", grid: "holiday", language: "Anna", found: ["posts yes", "holiday yes", "nasa_fan no"], url: "https://x.com/nasa_fan" } });
  assert.deepEqual(worker.opened, [{ url: `${HOME}src/report.html` }]);

  const { node, sent, copied, links, press } = await reportPage({ session, ...PRIVATE_STORAGE, addresses: { service: "https://reports.example", repo: "me/app" } });
  await press("send");
  await press("copy");
  await press("github");
  clean(node("preview").textContent, "the preview");
  clean(sent[0].body, "what's sent");
  clean(copied[0], "what's copied");
  clean(decodeURIComponent(links[0]), "the link");
  const { facts } = JSON.parse(sent[0].body);
  assert.equal(facts.Settings, undefined);
  assert.equal(facts["Found on X"], "posts yes");
  assert.equal(facts.Language, "Chrome en-US");
  assert.equal(facts["X layout"], undefined);
  assert.equal(facts.Problem, "unknown", "with something else in it, it isn't a code");
  assert.match(facts.Recent, /memory\.not-read x1 \(src\/bookmarks\/memory\.js:12\)/);
});

test("a report says everything it should, and nothing else", async () => {
  const session = { report: { code: "tag.not-saved", look: { layout: "new", page: "bookmarks", grid: true, language: "en", found: ["posts yes", "filter bar yes", "search box no"] } }, problems: [{ code: "tag.not-saved", place: "src/bookmarks/filter.js:108", count: 3 }] };
  const { node, write } = await reportPage({ session, addresses: { service: "https://reports.example", repo: "me/app" } });
  write("  It spins\u202e and\u200b fails.\r\nEvery time.\u0007 ");
  const shown = node("preview").textContent;
  assert.equal(shown, `It spins and fails.
Every time.

Problem      tag.not-saved
Extension    ${JSON.parse(read("manifest.json")).version}, bookmarks only
Browser      Chrome 161, Windows
Language     Chrome en-US, X en
X layout     new
Page         bookmarks, grid open
Found on X   posts yes, filter bar yes, search box no
Recent       tag.not-saved x3 (src/bookmarks/filter.js:108)`);
});

test("reports go to the feedback service, or to the public repository", () => {
  const { service, repo } = extension(["src/shared/addresses.js"]).XKeepAddresses;
  assert.deepEqual([service, repo], ["https://bookmark-filter-feedback.jiawenbuilds.workers.dev", "JiawenBuilds/bookmark-filter-search"], "when these change, change what the README says under Privacy");
});
