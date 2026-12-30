// Two extensions finding each other in a page, and what a page can't do to that.
import test from "node:test";
import assert from "node:assert/strict";
import { read, run, settle, storage, XKeep } from "./helpers.mjs";

const IDS = { posts: "a".repeat(32), files: "b".repeat(32) };

/** A tab of X's, in a browser with either or both. */
function tab() {
  const listeners = [];
  const watching = new Set();
  const timers = [];
  const installed = new Map(); // id -> { relay, script }
  const document = {
    head: null, body: null, contentType: "text/html",
    addEventListener: (type, run) => listeners.push([type, run]),
    removeEventListener: (type, run) => listeners.splice(0, listeners.length, ...listeners.filter((each) => each[0] !== type || each[1] !== run)),
    dispatchEvent: (event) => [...listeners].forEach(([type, run]) => type === event.type && run(event)),
  };
  class CustomEvent { constructor(type, { detail = null } = {}) { Object.assign(this, { type, detail }); } }
  class MutationObserver { constructor(run) { this.run = run; } observe() { watching.add(this); } disconnect() { watching.delete(this); } }
  const seen = []; // everything the page could have heard
  document.addEventListener("beside:hello", ({ detail }) => seen.push(detail));

  function install(is, { version = XKeep.BESIDE, answers = {}, sender = {}, id = IDS[is], partner = IDS[is === "posts" ? "files" : "posts"] } = {}) {
    const state = { alive: true, changes: [], ended: 0, off: false };
    const local = storage(partner ? { partner } : {});
    const watchers = [];
    const store = { local, onChanged: { addListener: (run) => watchers.push(run) } };
    const reach = (to, message) => new Promise((done, fail) => {
      const relay = installed.get(to)?.relay;
      if (!relay) return fail(new Error("Could not establish connection"));
      relay(message, { id, frameId: 0, origin: "https://x.com", documentId: "doc", tab: { id: 1 }, ...sender }, done);
    });
    const mine = { ...XKeep, BESIDE: version };
    const hear = {};
    run("shared/relay.js", { globalThis: { XKeep: mine }, chrome: {
      storage: store,
      runtime: { onMessageExternal: { addListener: (run) => (hear.relay = run) } },
      tabs: { sendMessage: (_, message, { documentId }) => new Promise((done, fail) => (documentId === "doc" && hear.script && state.alive ? hear.script(message, { id }, done) : fail(new Error("gone")))) },
    } });
    installed.set(id, hear);
    const { XKeepBeside } = run("shared/beside.js", {
      document, CustomEvent, MutationObserver, setTimeout: (run) => setImmediate(run), clearInterval() {}, setInterval: (run) => timers.push(run),
      chrome: { storage: store, runtime: { id, sendMessage: reach, onMessage: { addListener: (run) => (hear.script = run) } } },
      globalThis: { XKeep: mine, XKeepUI: { connected: () => state.alive } },
    });
    XKeepBeside.start({ is, wants: is === "posts" ? "files" : "posts", answers, onChange: () => state.changes.push(XKeepBeside.on), onEnd: () => (state.ended += 1) });
    return Object.assign(state, {
      beside: XKeepBeside, hear, local,
      approve(next) {
        if (next) local.held.partner = next;
        else delete local.held.partner;
        watchers.forEach((run) => run({ partner: { newValue: next ?? undefined } }, "local"));
      },
      turnOff() {
        installed.delete(id);
        state.alive = false;
      },
    });
  }
  return {
    document, install, seen,
    /** X's page begins to arrive. */
    fill() {
      document.head = {};
      [...watching].forEach(({ run }) => run());
    },
    say: (type, detail) => document.dispatchEvent(new CustomEvent(type, { detail })),
    tick: () => timers.forEach((run) => run()),
  };
}

for (const order of [["posts", "files"], ["files", "posts"]]) {
  test(`they find each other, with "${order[0]}" there first`, async () => {
    const page = tab();
    const answers = { twice: (n) => n * 2, fails() { throw new Error("no"); } };
    const [a, b] = order.map((is) => page.install(is, { answers }));
    page.fill();
    await settle();
    assert.deepEqual([a.changes, b.changes], [[true], [true]]);
    assert.equal(await a.beside.ask("twice", 21), 42);
    assert.equal(await b.beside.ask("twice", 4), 8);
    assert.equal(await a.beside.ask("fails"), null);
    assert.equal(await a.beside.ask("constructor"), null, "only what's in the list can be asked");
    assert.ok(page.seen.every((said) => Object.keys(JSON.parse(said)).sort().join() === "id,is,version"), "a page hears no more than that they're there");
  });
}

test("alone, each knows that once X's page begins", async () => {
  const page = tab();
  const { changes, beside } = page.install("posts");
  await settle();
  assert.deepEqual([changes, beside.settled], [[], false]);
  page.fill();
  await settle();
  assert.deepEqual([changes, beside.settled, beside.on, beside.here], [[false], true, false, false]);
  assert.equal(await beside.ask("anything"), null);
});

test("versions that don't understand each other leave each other alone", async () => {
  const page = tab();
  const [a, b] = [page.install("posts"), page.install("files", { version: XKeep.BESIDE + 1 })];
  page.fill();
  await settle();
  assert.deepEqual([a.beside.on, b.beside.on], [false, false]);
});

test("a page can't join in: by the time it runs, nobody listens", async () => {
  const page = tab();
  const { beside } = page.install("posts", { answers: { tags: () => ["secret"] } });
  page.fill();
  page.document.head = null; // it takes its own <head> away again
  page.say("beside:hello", JSON.stringify({ id: IDS.files, is: "files", version: XKeep.BESIDE }));
  await settle();
  assert.equal(beside.on, false);
});

test("nor can it break them up, or make them take something for true", async () => {
  const page = tab();
  const [a, b] = [page.install("posts"), page.install("files")];
  page.fill();
  await settle();
  page.say("beside:check", "gone");
  page.say("beside:hello", JSON.stringify({ id: "c".repeat(32), is: "files", version: XKeep.BESIDE }));
  await settle();
  assert.deepEqual([a.beside.on, b.beside.on, a.beside.peer], [true, true, IDS.files]);
});

test("nonsense in a hello is ignored", async () => {
  const page = tab();
  const { beside } = page.install("posts");
  for (const said of ["", "null", "{", `{"is":"files","version":${XKeep.BESIDE},"id":"short"}`, `{"is":"posts","version":${XKeep.BESIDE},"id":"${IDS.files}"}`]) page.say("beside:hello", said);
  page.install("files");
  page.fill();
  await settle();
  assert.equal(beside.on, true);
});

test("only the one that was met here gets an answer, and only from x.com", async () => {
  const page = tab();
  const { hear } = page.install("posts", { answers: { tags: () => ["cats"] } });
  page.install("files");
  page.fill();
  await settle();
  const from = { id: IDS.files, frameId: 0, origin: "https://x.com", documentId: "doc", tab: { id: 1 } };
  const ask = (sender, message = { to: "beside", type: "tags" }) => new Promise((done) => hear.relay(message, { ...from, ...sender }, done) || done("ignored"));
  assert.deepEqual(await ask({}), { ok: true, value: ["cats"] });
  assert.deepEqual(await ask({ id: "c".repeat(32) }), { refused: true }, "another extension is one too many");
  for (const wrong of [{ origin: "https://example.com" }, { frameId: 3 }, { tab: undefined }, { documentId: undefined }]) assert.equal(await ask(wrong), "ignored");
  assert.equal(await ask({}, { type: "tags" }), "ignored");
  assert.deepEqual(await new Promise((done) => hear.relay({ to: "beside", type: "here" }, { id: IDS.files }, done)), { version: XKeep.BESIDE, approved: true }, "its settings page may ask whether it's there");
});

test("when one is turned off, the other goes on alone, and stays so", async () => {
  const page = tab();
  const [a, b] = [page.install("posts"), page.install("files")];
  page.fill();
  await settle();
  b.turnOff();
  page.tick(); // the one that was cut off notices, and says so
  await settle();
  assert.deepEqual([b.ended, a.changes, a.ended], [1, [true, false], 0]);
  assert.equal(await a.beside.ask("ping"), null);
  page.say("beside:check");
  await settle();
  assert.deepEqual(a.changes, [true, false]);
});

test("one that vanished without a word is noticed when it's asked something", async () => {
  const page = tab();
  const [a, b] = [page.install("posts"), page.install("files")];
  page.fill();
  await settle();
  b.turnOff();
  assert.equal(await a.beside.ask("ping"), null);
  await settle();
  assert.deepEqual(a.changes, [true, false]);
});

// ---------- approving ----------

const OTHER = "c".repeat(32);
const asking = (hear, id, type = "tags") => new Promise((done) => hear.relay({ to: "beside", type, data: { id: "1" } }, { id, frameId: 0, origin: "https://x.com", documentId: "doc", tab: { id: 1 } }, done) || done("ignored"));

test("until you've approved it, an extension gets nothing and is sent nothing", async () => {
  const page = tab();
  const asked = [];
  const answers = { tags: () => asked.push("tags") && ["secret"], post: () => asked.push("post") && {}, saved: () => asked.push("saved") && {} };
  const a = page.install("posts", { partner: null, answers });
  const b = page.install("files", { partner: null, answers });
  page.fill();
  await settle();
  assert.deepEqual([a.changes, b.changes, a.beside.here, b.beside.here], [[false], [false], true, true]);
  for (const type of ["tags", "post", "saved"]) {
    assert.deepEqual(await asking(a.hear, IDS.files, type), { refused: true });
    assert.deepEqual(await asking(b.hear, IDS.posts, type), { refused: true });
    assert.equal(await a.beside.ask(type), null);
    assert.equal(await b.beside.ask(type), null);
  }
  assert.deepEqual(asked, []);
  assert.deepEqual([a.local.held, b.local.held], [{ met: [IDS.files] }, { met: [IDS.posts] }], "it's only kept for settings to offer");
});

test("approving on one side only isn't enough", async () => {
  const page = tab();
  const asked = [];
  const a = page.install("posts", { answers: { tags: () => asked.push(1) && ["secret"] } });
  const b = page.install("files", { partner: null });
  page.fill();
  await settle();
  assert.deepEqual([a.beside.on, b.beside.on], [false, false]);
  assert.deepEqual(await asking(b.hear, IDS.posts), { refused: true });
  assert.deepEqual(asked, []);
});

test("an extension posing as the partner gets nothing, and can't keep the real one out", async () => {
  const page = tab();
  const asked = [];
  const fake = page.install("files", { id: OTHER });
  const a = page.install("posts", { answers: { tags: () => asked.push(1) && ["secret"] } });
  const b = page.install("files");
  page.fill();
  await settle();
  assert.deepEqual([a.beside.peer, b.beside.on, fake.beside.on], [IDS.files, true, false]);
  assert.deepEqual(await asking(a.hear, OTHER), { refused: true });
  assert.deepEqual(await new Promise((done) => a.hear.relay({ to: "beside", type: "here" }, { id: OTHER }, done)), { version: XKeep.BESIDE, approved: false });
  assert.equal(await new Promise((done) => a.hear.script({ type: "beside", from: OTHER, what: "tags" }, { id: IDS.posts }, done)), null, "nor in the tab itself");
  assert.deepEqual(asked, []);
});

test("taking the approval back ends it at once, on both sides", async () => {
  const page = tab();
  const [a, b] = [page.install("posts"), page.install("files")];
  page.fill();
  await settle();
  a.approve(null);
  await settle();
  assert.deepEqual([a.changes, b.changes], [[true, false], [true, false]]);
  assert.deepEqual(await asking(a.hear, IDS.files), { refused: true });
});

test("an approval taken back while an answer is on its way stops that answer", async () => {
  const page = tab();
  let give;
  const a = page.install("posts", { answers: { tags: () => new Promise((done) => (give = done)) } });
  page.install("files");
  page.fill();
  await settle();
  const reply = asking(a.hear, IDS.files);
  await settle();
  a.approve(null);
  give(["secret"]);
  assert.deepEqual(await reply, { refused: true });
});

test("a partner installed again under a new ID has to be approved again", async () => {
  const page = tab();
  const a = page.install("posts", { answers: { tags: () => ["secret"] } });
  const b = page.install("files", { id: OTHER, partner: null });
  page.fill();
  await settle();
  assert.deepEqual([a.beside.on, b.beside.on], [false, false]);
  assert.deepEqual(await asking(a.hear, OTHER), { refused: true });
  assert.deepEqual(a.local.held, { partner: IDS.files, met: [OTHER] });
});

test("only the settings page approves a partner, and keeps it on this computer", () => {
  for (const file of ["shared/beside.js", "shared/relay.js", "shared/core.js"]) assert.doesNotMatch(read(`src/${file}`), /set\(\{[^}]*\bpartner\b/, file);
  const code = read("src/shared/settings.js");
  assert.match(code, /chrome\.storage\.local\.set\(\{ partner: id \}\)/);
  assert.doesNotMatch(code, /storage\.sync|onMessage/);
  assert.match(read("src/settings.html"), /<fieldset id="partner" hidden>/, "nothing shows until there's one");
});

/** The part of the settings page for approving. `there` is which others answer, and whether they approved this one. */
function settingsPage(held, there = {}) {
  const node = (tag) => ({
    tag, children: [], listeners: {}, hidden: false, textContent: "",
    append(...more) { this.children.push(...more); },
    replaceChildren(...more) { this.children = more; },
    addEventListener(type, run) { this.listeners[type] = run; },
  });
  const nodes = Object.fromEntries(["partner", "partnerList", "ownId", "state"].map((id) => [id, node(id)]));
  nodes.partner.hidden = true;
  const local = storage(held);
  const sync = storage();
  let changed;
  const { set, remove } = local;
  local.set = async (values) => (await set(values), changed(values, "local"));
  local.remove = async (key) => (await remove(key), changed({ [key]: {} }, "local"));
  run("shared/settings.js", {
    document: { createElement: node, getElementById: (id) => (nodes[id] ??= node(id)) }, addEventListener() {}, location: { hash: "" },
    chrome: {
      storage: { local, sync, onChanged: { addListener: (run) => (changed = run) } },
      runtime: { id: IDS.posts, sendMessage: async (id) => (id in there ? { version: XKeep.BESIDE, approved: there[id] } : Promise.reject(new Error("gone"))) },
    },
  });
  const all = (from = nodes.partnerList) => from.children.flatMap((each) => (typeof each === "string" ? [each] : [each, ...all(each)]));
  const buttons = () => all().filter(({ tag }) => tag === "button");
  return {
    nodes, local, sync,
    shown: () => !nodes.partner.hidden,
    words: () => all().map((each) => (typeof each === "string" ? each : each.textContent)).filter(Boolean).join(" | "),
    labels: () => buttons().map(({ textContent }) => textContent),
    async press(label, isTrusted = true) {
      await buttons().find(({ textContent }) => textContent === label).listeners.click({ isTrusted });
      await settle();
    },
  };
}

test("settings show nothing about a partner while there's none", async () => {
  const alone = settingsPage({});
  const gone = settingsPage({ met: [IDS.files] });
  await settle();
  assert.deepEqual([alone.shown(), gone.shown()], [false, false]);
});

test("settings approve a partner only when you press the button, and can undo it", async () => {
  const page = settingsPage({ met: [IDS.files] }, { [IDS.files]: false });
  await settle();
  assert.ok(page.shown());
  assert.equal(page.nodes.ownId.textContent, IDS.posts);
  assert.match(page.words(), new RegExp(IDS.files));
  await page.press("Approve", false);
  assert.equal(page.local.held.partner, undefined, "not for a script");
  await page.press("Approve");
  assert.equal(page.local.held.partner, IDS.files);
  assert.deepEqual(page.sync.held, {}, "it isn't synced");
  assert.match(page.words(), /approve this extension in the other one's settings too/);
  await page.press("Disconnect");
  assert.equal(page.local.held.partner, undefined);
  assert.deepEqual(page.labels(), ["Approve"]);
});

test("settings offer the new ID of a partner that was installed again", async () => {
  const page = settingsPage({ partner: IDS.files, met: [OTHER, IDS.files] }, { [OTHER]: true });
  await settle();
  assert.match(page.words(), /isn't answering/);
  assert.deepEqual(page.labels(), ["Disconnect", "Use this one instead"]);
  await page.press("Use this one instead");
  assert.equal(page.local.held.partner, OTHER);
  assert.match(page.words(), /Both are approved/);
});
