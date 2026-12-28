// Problem reports: that what's sent is what was shown. What an extension adds has tests of its own.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { REPORTS } from "../tools/package.mjs";
import { extension, plain, read, reportPage, ROOT, settle } from "./helpers.mjs";

// The background's scripts up to problems.js, with the extension's own list, which report.html has too.
const LISTS = [...read("src/report.html").matchAll(/<script src="(.+?)"/g)].map(([, file]) => `src/${file}`).filter((file) => !/addresses|report/.test(file));
const WORKER = [...LISTS, "src/shared/problems.js"];

test("what's sent, copied and opened is what the preview shows, and nothing else", async () => {
  const session = { report: { code: "worker.stopped", look: { layout: "new", page: "home", language: "en", found: ["posts yes"] } }, problems: [{ code: "worker.stopped", place: "src/shared/ui.js:108", count: 3 }] };
  const { node, sent, copied, links, write, press, XKeepAllowed } = await reportPage({ session, addresses: { service: "https://reports.example", repo: "me/app" } });
  write("  It spins\u202e and\u200b fails.\r\nEvery time.\u0007 ");
  const shown = node("preview").textContent;
  assert.ok(shown.startsWith("It spins and fails.\nEvery time.\n\nProblem "), shown);
  await press("send");
  const { url, method, headers, body, credentials, referrerPolicy } = sent[0];
  assert.deepEqual({ url, method, headers, credentials, referrerPolicy }, { url: "https://reports.example/report", method: "POST", headers: { "Content-Type": "application/json" }, credentials: "omit", referrerPolicy: "no-referrer" });
  const { words, facts, ...more } = JSON.parse(body);
  assert.deepEqual(more, {});
  assert.equal([words, XKeepAllowed.factsText(facts)].join("\n\n"), shown);
  assert.equal(node("state").textContent, "Sent, thank you. Your report is number 142.");
  assert.equal(node("send").disabled, true, "once is enough");
  await press("copy");
  assert.equal(copied[0], shown);
  await press("github");
  const link = new URL(links[0]);
  assert.equal(link.origin + link.pathname, "https://github.com/me/app/issues/new");
  assert.equal(link.searchParams.get("body").replace(/^```(text)?\n/gm, "").replace(/\n```(?=\n|$)/g, ""), shown);
  assert.deepEqual(plain(XKeepAllowed.readFacts(XKeepAllowed.factsText(facts))), facts, "and it can be read back");
});

test("without addresses there's only Copy", async () => {
  const { node, copied, write, press } = await reportPage({ addresses: { service: "", repo: "" } });
  assert.deepEqual(["send", "github", "who", "aboutGithub", "nowhere", "copy"].map((id) => node(id).hidden), [true, true, true, true, false, false]);
  assert.equal(node("copy").disabled, true, "nothing to say yet");
  write("It is gone");
  assert.equal(node("copy").disabled, false);
  await press("copy");
  assert.match(copied[0], /^It is gone\n\nExtension /);
  for (const service of ["http://reports.example", "https://reports.example/path", "reports.example", undefined]) {
    assert.equal((await reportPage({ addresses: { service, repo: "just-a-name" } })).node("send").hidden, true, `${service} isn't an address`);
  }
});

test("a report that doesn't go through is still there", async () => {
  const addresses = { service: "https://reports.example", repo: "me/app" };
  for (const [status, answer, said] of [[502, {}, /didn't send/], [429, { error: "slow" }, /in an hour/], [429, { error: "full" }, /tomorrow/], [200, { number: "<b>" }, /didn't send/]]) {
    const { node, write, press } = await reportPage({ addresses, reply: { ok: status === 200, status, json: async () => answer } });
    write("It broke");
    await press("send");
    assert.match(node("state").textContent, said);
    assert.equal(node("words").value, "It broke");
    assert.equal(node("words").readOnly, false);
    assert.equal(node("send").disabled, false);
  }
});

test("a long report is copied instead of put in a link GitHub would refuse", async () => {
  const { write, press, copied, links } = await reportPage({ addresses: { service: "", repo: "me/app" } });
  write("長い".repeat(900));
  await press("github");
  assert.equal(copied.length, 1);
  assert.ok(links[0].length < 300);
  assert.equal(new URL(links[0]).searchParams.has("body"), false);
});

test("names, links and addresses in the user's words are pointed out and can be taken out", async () => {
  const { node, write, press } = await reportPage();
  write("It stops at 3:20, at 100%");
  assert.equal(node("private").hidden, true);
  write("Ask @anna_b or anna@example.com, see https://x.com/anna/status/1 and C:\\Users\\Anna\\x.gif");
  assert.equal(node("private").hidden, false);
  assert.equal(node("privateWhat").textContent, "You've written an email address and a link and an @name and a file location. It will be included unless you take it out.");
  await press("takeOut");
  assert.equal(node("words").value, "Ask [name] or [email], see [link] and [file]");
  assert.equal(node("private").hidden, true);
});

test("only the last few problems are kept, and the same one is counted", async () => {
  const { XKeepProblems, session } = extension(WORKER);
  for (let i = 0; i < 30; i++) XKeepProblems.note("worker.stopped", `src/shared/ui.js:${i}`);
  for (let i = 0; i < 3; i++) XKeepProblems.note("worker.stopped", "src/shared/ui.js:29");
  await settle(200);
  assert.equal(session.problems.length, 20);
  assert.deepEqual(plain(session.problems[0]), { code: "worker.stopped", place: "src/shared/ui.js:29", count: 4 });
});

test("the list has every script by name, and every problem the shared ones can have", () => {
  const { XKeepAllowed: allowed } = extension(LISTS);
  const onDisk = readdirSync(join(ROOT, "src"), { recursive: true }).map((name) => `src/${name.replaceAll("\\", "/")}`).filter((name) => /^src\/\w+\/[\w-]+\.js$/.test(name) && !name.endsWith("addresses.js"));
  assert.deepEqual([...allowed.files].sort(), onDisk.sort());
  let used = 0;
  for (const file of onDisk) {
    for (const [, name] of read(file).matchAll(/look\.(?:note|failed)\([^;]*?"([a-z.-]+)"(?:, error)?\);/g)) {
      used += 1;
      assert.ok(allowed.codes.has(name), `${file}: ${name}`);
    }
  }
  assert.ok(used > 2);
});

test("reports go only where they should, and only once Send is pressed", async () => {
  const { service, repo } = extension(["src/shared/addresses.js"]).XKeepAddresses;
  assert.deepEqual({ service, repo }, REPORTS, "when these change, change what the README says under Privacy");
  const { node, sent, links, write, press } = await reportPage();
  write("It broke");
  assert.deepEqual([node("send").hidden, node("github").hidden, node("nowhere").hidden], [false, !repo, true]);
  assert.deepEqual([sent, links], [[], []]);
  await press("send");
  assert.equal(sent[0].url, `${service}/report`);
});
