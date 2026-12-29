// The parts that talk to Chrome or to X's page, run with stand-ins for both.
import { test } from "node:test";
import assert from "node:assert/strict";
import { el, read, run, storage, XKeep } from "./helpers.mjs";
import "../src/bookmarks/search.js";

// ---------- bookmarks/list.js ----------

function pageWith(records) {
  const document = new EventTarget();
  let now = 10_000;
  const environment = { getStore: () => ({ getSource: () => ({ get: (id) => records[id], getRecordIDs: () => Object.keys(records) }) }) };
  const article = { __reactFiber$x: { memoizedProps: { value: environment } } };
  Object.assign(document, { querySelectorAll: () => [article], querySelector: () => null });
  const left = run(["bookmarks/list.js", "shared/page.js"], { document, performance: { now: () => now }, globalThis: { XKeepReader: { collectPosts: () => ({}), expand: () => null } } });
  assert.equal("XKeepReader" in left, false, "nothing of ours stays on X's page");
  return {
    wait: (ms) => (now += ms),
    list(first = "0", count = 0) {
      let answer;
      document.addEventListener("xkeep:listed", ({ detail }) => (answer = JSON.parse(detail)), { once: true });
      document.dispatchEvent(new CustomEvent("xkeep:list", { detail: `${first} ${count} 60` }));
      return answer && { ids: answer.posts.map(({ id }) => id).join(), total: answer.total, end: answer.end };
    },
  };
}
const FIRST = 'urt:server:TimelineTimeline:BookmarkTimeline{"count":20,"cursor":null}';
const pageKey = (cursor) => FIRST.replace("null", JSON.stringify(cursor));
function putPage(records, key, ids, cursor) {
  const entries = ids.map((id) => [`entry:${key}:${id}`, { entry_id: `tweet-${id}` }]);
  if (cursor) {
    entries.push([`entry:${key}:bottom`, { entry_id: "cursor-bottom-1", content: { __ref: `cursor:${key}` } }]);
    records[`cursor:${key}`] = { value: cursor };
  }
  Object.assign(records, Object.fromEntries(entries), { [`add:${key}`]: { entries: { __refs: entries.map(([ref]) => ref) } }, [key]: { instructions: { __refs: [`add:${key}`] } } });
}

test("a page of bookmarks that's still being filled in is counted once", () => {
  const records = {};
  putPage(records, FIRST, ["1", "2"], "B");
  const { list, wait } = pageWith(records);
  assert.deepEqual(list(), { ids: "1,2", total: 2, end: false });
  putPage(records, pageKey("B"), ["3"]);
  for (let i = 0; i < 3; i++) assert.deepEqual(list(), { ids: "1,2,3", total: 3, end: false });
  wait(2000);
  putPage(records, pageKey("B"), ["3", "4"]);
  assert.deepEqual(list("1", 3), { ids: "4", total: 4, end: false });
  wait(2000);
  assert.equal(list().end, false, "it was still growing a moment ago");
  putPage(records, pageKey("B"), ["3", "4"], "C");
  assert.deepEqual(list(), { ids: "1,2,3,4", total: 4, end: false });
  wait(60_000);
  assert.equal(list().end, false, "there's more to load");
  putPage(records, pageKey("C"), [], "D");
  assert.deepEqual(list(), { ids: "1,2,3,4", total: 4, end: true });
});

test("a last page of bookmarks without a cursor is the end, once it stays that way", () => {
  const records = {};
  putPage(records, FIRST, ["1", "2"]);
  const { list, wait } = pageWith(records);
  assert.deepEqual(list(), { ids: "1,2", total: 2, end: false });
  wait(4000);
  assert.deepEqual(list(), { ids: "1,2", total: 2, end: true });
  assert.deepEqual(list(), { ids: "1,2", total: 2, end: true });
  putPage(records, FIRST, ["1", "2"], "B");
  putPage(records, pageKey("B"), ["3"], "C");
  assert.deepEqual(list(), { ids: "1,2,3", total: 3, end: false }, "it was only slow after all");
  putPage(records, FIRST, ["9", "1"], "B2");
  assert.deepEqual(list(), { ids: "9,1", total: 2, end: false }, "a new bookmark starts the list again");
});

// ---------- bookmarks/memory.js ----------

function remembering({ posts = [], looks = [], tags = [], open }) {
  const later = (result) => {
    const request = { result };
    queueMicrotask(() => request.onsuccess?.());
    return request;
  };
  const held = { posts, looks, lists: [], tags };
  const db = { transaction: () => ({ objectStore: (name) => ({ getAll: () => later([...held[name]]), get: () => later(undefined), index: () => ({ getAll: () => later([...held[name]]) }) }) }) };
  return run("bookmarks/memory.js", { indexedDB: { open: () => open?.(later) ?? later(db) }, IDBKeyRange: { bound: () => null } }).XKeepMemory;
}

test("finds what looks like a picture whose post isn't remembered yet", async () => {
  const look = (n) => [n, 0, 0, 0, 0x808080];
  const post = (id, key) => ({ account: "me", id, order: Number(id), username: "a", text: "", kinds: ["photo"], items: [{ kind: "photo", key }] });
  const memory = remembering({ posts: [post("1", "near"), post("2", "far")], looks: [{ key: "near", look: look(1) }, { key: "far", look: [-1, -1, -1, -1, 0xff0000] }, { key: "new", look: look(0) }, { key: "plain", look: null }] });
  const similar = (key, id = "9") => memory.search("me", { ...XKeep.EMPTY_SEARCH, like: `${id}:0`, from: { id: "9", username: "b", text: "hi", items: [{ kind: "photo", key }] } });
  const found = await similar("new");
  assert.equal(found.plain, false);
  assert.deepEqual(found.ids, ["9", "1"], "the one it started from comes first");
  assert.equal(found.posts[0].text, "hi");
  assert.equal((await similar("plain")).plain, true);
  assert.deepEqual((await similar("new", "1")).ids, ["1"], "a remembered post goes by what's remembered");
  assert.deepEqual((await similar("new", "8")).ids, [], "and another post's picture isn't used");
});

test("what's remembered is opened again after that failed once", async () => {
  let failing = true;
  const memory = remembering({ posts: [{ account: "me", id: "1", kinds: [], items: [] }], open(later) {
    if (!failing) return null;
    const request = later();
    request.onsuccess = null;
    queueMicrotask(() => request.onerror());
    return Object.defineProperty(request, "onsuccess", { set() {} });
  } });
  await assert.rejects(memory.stats("me"));
  failing = false;
  assert.equal((await memory.stats("me")).total, 1);
});

test("giving a tag a name that's taken says which posts had both", async () => {
  const rows = [["1", ["cat"]], ["2", ["cat", "cats"]], ["3", ["cats"]]].map(([id, tags]) => ({ id, tags }));
  const transaction = {
    objectStore: () => ({ openCursor() {
      const request = {};
      const step = (i) => queueMicrotask(() => {
        request.onsuccess({ target: { result: rows[i] && { value: { ...rows[i] }, update: (value) => (rows[i] = value), delete() {}, continue: () => step(i + 1) } } });
        if (!rows[i]) transaction.oncomplete();
      });
      step(0);
      return request;
    } }),
  };
  const { XKeepMemory } = run("bookmarks/memory.js", { IDBKeyRange: { bound: () => null }, indexedDB: { open() {
    const request = { result: { transaction: () => transaction } };
    queueMicrotask(() => request.onsuccess());
    return request;
  } } });
  assert.deepEqual(await XKeepMemory.retag("me", "cat", "dog"), { had: ["1", "2"], both: [], joined: false });
  assert.deepEqual(await XKeepMemory.retag("me", "dog", "cats"), { had: ["1", "2"], both: ["2"], joined: true });
  assert.deepEqual(rows.map(({ tags }) => tags.join()), ["cats", "cats", "cats"]);
});

// Enough IndexedDB for add, finish, search and count: compound keys, the order index, and cursors.
function bookmarkStore() {
  const rank = (value) => (typeof value === "number" ? 0 : typeof value === "string" ? 1 : Array.isArray(value) ? 2 : 3);
  const cmp = (a, b) => {
    if (Array.isArray(a) && Array.isArray(b)) {
      for (let i = 0; i < Math.min(a.length, b.length); i++) {
        const n = cmp(a[i], b[i]);
        if (n) return n;
      }
      return a.length - b.length;
    }
    if (a === b) return 0;
    const d = rank(a) - rank(b);
    return d || (a < b ? -1 : 1);
  };
  const inRange = (key, range) => {
    if (!range) return true;
    if (range.lower !== undefined) {
      const n = cmp(key, range.lower);
      if (n < 0 || (n === 0 && range.lowerOpen)) return false;
    }
    if (range.upper !== undefined) {
      const n = cmp(key, range.upper);
      if (n > 0 || (n === 0 && range.upperOpen)) return false;
    }
    return true;
  };
  const keyOf = (value, path) => (Array.isArray(path) ? path.map((part) => keyOf(value, part)) : value[path]);
  const stores = new Map();
  const request = () => ({ result: undefined, error: null, onsuccess: null, onerror: null });
  const IDBKeyRange = { bound: (lower, upper, lowerOpen = false, upperOpen = false) => ({ lower, upper, lowerOpen, upperOpen }) };
  const db = {
    onclose: null,
    createObjectStore(name, { keyPath }) {
      const store = { keyPath, rows: new Map(), indexes: new Map() };
      stores.set(name, store);
      return { createIndex(index, path) { store.indexes.set(index, path); } };
    },
    transaction(names, mode) {
      const transaction = { error: null, oncomplete: null, onerror: null, onabort: null, pending: 0, done: false };
      const settle = () => {
        if (transaction.done || transaction.pending) return;
        transaction.done = true;
        queueMicrotask(() => transaction.oncomplete?.());
      };
      const run = (work) => {
        const req = request();
        transaction.pending += 1;
        queueMicrotask(() => {
          try {
            req.result = work();
            req.onsuccess?.({ target: req });
          } catch (error) {
            req.error = transaction.error = error;
            req.onerror?.({ target: req });
            transaction.onerror?.();
          } finally {
            transaction.pending -= 1;
            settle();
          }
        });
        return req;
      };
      const objectStore = (name) => {
        const store = stores.get(name);
        const rows = () => [...store.rows.values()];
        const cursorOn = (list, range, direction, keyOfRow) => {
          const req = request();
          const found = list().filter((row) => inRange(keyOfRow(row), range));
          if (direction === "prev") found.reverse();
          let i = 0;
          const step = () => {
            transaction.pending += 1;
            queueMicrotask(() => {
              const row = found[i];
              req.result = !row ? null : {
                value: structuredClone(row),
                primaryKey: keyOf(row, store.keyPath),
                continue() { i += 1; step(); },
                update(value) { store.rows.set(JSON.stringify(keyOf(value, store.keyPath)), structuredClone(value)); },
                delete() { store.rows.delete(JSON.stringify(keyOf(row, store.keyPath))); },
              };
              req.onsuccess?.({ target: req });
              transaction.pending -= 1;
              if (!req.result && !transaction.pending && !transaction.done) {
                transaction.done = true;
                queueMicrotask(() => transaction.oncomplete?.());
              }
            });
          };
          transaction.pending += 1;
          queueMicrotask(() => { transaction.pending -= 1; step(); });
          return req;
        };
        return {
          get: (key) => run(() => structuredClone(store.rows.get(JSON.stringify(key)))),
          put(value) {
            if (mode !== "readwrite") throw new Error("readonly");
            store.rows.set(JSON.stringify(keyOf(value, store.keyPath)), structuredClone(value));
            return run(() => keyOf(value, store.keyPath));
          },
          delete(key) {
            store.rows.delete(JSON.stringify(key));
            return run(() => undefined);
          },
          clear() { store.rows.clear(); return run(() => undefined); },
          count: () => run(() => store.rows.size),
          getAll: (range) => run(() => rows().filter((row) => inRange(keyOf(row, store.keyPath), range)).map((row) => structuredClone(row))),
          openCursor: (range, direction) => cursorOn(rows, range, direction, (row) => keyOf(row, store.keyPath)),
          index(index) {
            const path = store.indexes.get(index);
            const indexed = () => rows().sort((a, b) => cmp(keyOf(a, path), keyOf(b, path)) || cmp(keyOf(a, store.keyPath), keyOf(b, store.keyPath)));
            return {
              getAll: (range) => run(() => indexed().filter((row) => inRange(keyOf(row, path), range)).map((row) => structuredClone(row))),
              count: (range) => run(() => indexed().filter((row) => inRange(keyOf(row, path), range)).length),
              openCursor: (range, direction) => cursorOn(indexed, range, direction, (row) => keyOf(row, path)),
            };
          },
        };
      };
      transaction.objectStore = objectStore;
      queueMicrotask(settle);
      return transaction;
    },
  };
  const indexedDB = {
    open() {
      const req = request();
      queueMicrotask(() => {
        req.result = db;
        req.onupgradeneeded?.({ oldVersion: stores.size ? 2 : 0, target: req });
        req.onsuccess?.({ target: req });
      });
      return req;
    },
  };
  return run("bookmarks/memory.js", { indexedDB, IDBKeyRange }).XKeepMemory;
}

const bookmark = (id, position) => ({ id: String(id), position, username: "a", text: `t${id}`, kinds: ["text"], items: [] });
const bookmarks = (from, to) => Array.from({ length: to - from }, (_, i) => bookmark(from + i + 1, from + i));

async function rememberAll(memory, n, pass) {
  for (let i = 0; i < n; i += 20) await memory.add("me", pass, bookmarks(i, Math.min(n, i + 20)));
  await memory.finish("me", pass, n - 1);
}

test("a refresh that has only seen the first posts still shows the ones remembered before", async () => {
  const memory = bookmarkStore();
  await rememberAll(memory, 80, 100000);
  await memory.add("me", 200000, bookmarks(0, 2));
  const shown = await memory.search("me", { type: "all" });
  assert.equal(shown.gap, false);
  assert.equal(shown.size, 80);
  assert.equal(shown.ids.length, 80);
  assert.equal((await memory.stats("me")).complete, 100000);
  assert.deepEqual(await memory.count(), [80, 0]);
});

test("calling the list finished after one page does not forget the rest", async () => {
  const memory = bookmarkStore();
  await rememberAll(memory, 40, 100000);
  await memory.add("me", 200000, bookmarks(0, 20));
  await memory.finish("me", 200000, 19);
  assert.deepEqual(await memory.count(), [40, 0]);
  assert.equal((await memory.search("me", { type: "all" })).ids.length, 40);
  assert.equal((await memory.stats("me")).complete, 100000);
});

test("reaching the end still forgets a few bookmarks that are gone", async () => {
  const memory = bookmarkStore();
  await rememberAll(memory, 40, 100000);
  const kept = [...bookmarks(0, 10), ...bookmarks(13, 40).map((post, i) => ({ ...post, position: 10 + i }))];
  for (let i = 0; i < kept.length; i += 20) await memory.add("me", 200000, kept.slice(i, i + 20));
  await memory.finish("me", 200000, kept.length - 1);
  assert.deepEqual(await memory.count(), [37, 0]);
  assert.equal((await memory.stats("me")).complete, 200000);
});

test("forgetting takes the picture fingerprints along, and keeps the tags", async () => {
  const cleared = [];
  const counts = { posts: 3, looks: 5 };
  const transaction = { objectStore: (name) => ({
    clear() {
      cleared.push(name);
      queueMicrotask(() => transaction.oncomplete());
    },
    count() {
      const request = {};
      queueMicrotask(() => Object.assign(request, { result: counts[name] }).onsuccess());
      return request;
    },
  }) };
  const { XKeepMemory } = run("bookmarks/memory.js", { IDBKeyRange: { bound: () => null }, indexedDB: { open() {
    const request = { result: { transaction: () => transaction } };
    queueMicrotask(() => request.onsuccess());
    return request;
  } } });
  assert.deepEqual(await XKeepMemory.count(), [3, 5]);
  await XKeepMemory.forget();
  assert.deepEqual(cleared, ["posts", "lists", "looks"]);
});

// ---------- bookmarks/background.js ----------

function background(held = {}, known = []) {
  let hear;
  const ran = [];
  const local = storage(held);
  const XKeepMemory = new Proxy({ has: async (account, ids) => ids.every((id) => known.includes(id)) }, {
    get: (real, action) => real[action] ?? (async (...args) => (ran.push([action, ...args]), "done")),
  });
  run("bookmarks/background.js", {
    chrome: { runtime: { id: "me", onMessage: { addListener: (callback) => (hear = callback) } }, storage: { local } },
    globalThis: { XKeepMemory, XKeepProblems: { note() {} } },
  });
  const ask = (action, ...args) => new Promise((respond) => hear({ to: "background", type: "memory", action, args }, { id: "me" }, respond));
  return { ask, ran, local };
}
const ADDS = [["add", "me", 1, []], ["finish", "me", 1, 0], ["look", [["key", [1]]]], ["tag", "me", ["1"], "cat", true]];

test("nothing is remembered until that's been agreed to, or after it's turned off", async () => {
  for (const held of [{}, { remember: null }, { remember: false }, { remember: "yes" }]) {
    const { ask, ran } = background(held);
    for (const each of ADDS) assert.deepEqual(await ask(...each), { value: null }, each[0]);
    assert.deepEqual(ran, []);
  }
  const { ask, ran, local } = background({ remember: true });
  for (const each of ADDS) assert.deepEqual(await ask(...each), { value: "done" });
  assert.equal(ran.length, ADDS.length);
  await local.set({ remember: false }); // and at once, not only once the page has heard
  for (const each of ADDS) await ask(...each);
  assert.equal(ran.length, ADDS.length);
});

test("what's remembered already can be used, tagged and forgotten without it", async () => {
  const { ask, ran } = background({}, ["1", "2"]);
  for (const action of ["search", "get", "stats", "recall", "tagNames", "remove", "putBack", "retag", "count", "forget"]) assert.equal((await ask(action, "me")).value, "done", action);
  assert.equal((await ask("tag", "me", ["9"], "cat", false)).value, "done", "taking a tag off");
  assert.equal((await ask("tag", "me", ["1", "2"], "cat", true)).value, "done");
  const before = ran.length;
  assert.equal((await ask("tag", "me", ["1", "9"], "cat", true)).value, null, "one of these is new");
  assert.equal(ran.length, before);
});

// ---------- bookmarks/picks.js ----------

test("the box for selected posts puts what else can be done in one row, and says so for each icon", () => {
  let panel;
  const document = { body: { append: (node) => (panel = node) }, querySelectorAll: () => [], activeElement: null };
  const posts = { 1: { postId: "1", username: "a", items: [{}] }, 2: { postId: "2", username: "b", items: [] } };
  const ran = [];
  let kept = false;
  const { XKeepPicks } = run(["shared/picks.js", "bookmarks/picks.js"], { document, innerHeight: 800, MutationObserver: class { observe() {} disconnect() {} }, globalThis: { XKeepBeside: { on: false, ask() {} }, XKeepUI: { el, floating: (className) => el("div", className), icons: { bookmark: () => el("svg") } } } });
  const picks = XKeepPicks({
    find: (id) => posts[id], order: () => ["1", "2"], draw() {}, area: () => ({ left: 0, width: 600 }),
    actions: (ids, chosen) => [{ label: "Tag…", run: () => ran.push(ids) }, ...(chosen.length === 1 ? [{ icon: "bookmark", label: kept ? "Remove bookmark" : "Bookmark", run: () => ran.push(chosen[0]) }] : [])],
  });
  const row = () => panel.children.find(({ className }) => className === "pk-chosen-row").children;
  picks.pick("2");
  assert.deepEqual(row().map(({ textContent, attributes }) => textContent || attributes["aria-label"]), ["Tag…", "Bookmark"], "a post without files can be selected too");
  row()[1].listeners.click();
  assert.equal(ran.pop(), posts[2]);
  kept = true;
  XKeepPicks.redraw();
  assert.equal(row()[1].title, "Remove bookmark", "redrawn once the post has changed");
  picks.pick("1");
  assert.equal(row().length, 1);
  row()[0].listeners.click();
  assert.deepEqual(ran.pop(), ["2", "1"], "in the order they were picked");
});

test("what the other extension does with the selected posts goes in the same box", () => {
  let panel;
  const document = { body: { append: (node) => (panel = node) }, querySelectorAll: () => [], activeElement: null };
  const posts = { 1: { postId: "1", username: "a", items: [{}] }, 2: { postId: "2", username: "b", items: [] } };
  const told = [];
  const place = el("span", "pk-space");
  const XKeepBeside = { on: true, ask: (type, data) => told.push([type, data]) };
  const { XKeepPicks } = run(["shared/picks.js", "bookmarks/picks.js"], { document, innerHeight: 800, MutationObserver: class { observe() {} disconnect() {} }, globalThis: { XKeepBeside, XKeepSpace: () => place, XKeepUI: { el, floating: (className) => el("div", className), icons: {} } } });
  const make = () => XKeepPicks({ find: (id) => posts[id], order: () => ["1", "2"], draw() {}, area: () => ({ left: 0, width: 600 }), actions: () => [{ label: "Tag…", run() {} }] });
  const [picks, other] = [make(), make()];
  picks.pick("1");
  picks.pick("2");
  assert.equal(panel.children[1], place);
  assert.deepEqual(told.at(-1), ["selection", { number: 2, posts: [["1", 1], ["2", 0]], yours: true }], "it hears which, and how many files each has");
  XKeepPicks.hear({ busy: true, stay: false, drop: ["1"] });
  assert.deepEqual(panel.children.map(({ textContent }) => textContent), ["1 selected", ""], "while it's busy there's nothing else to press");
  picks.pick("1");
  picks.toggle(false);
  other.pick("1");
  assert.deepEqual([picks.has("1"), picks.has("2"), other.active], [false, true, false], "and what's selected stays as it is");
  XKeepPicks.hear({ busy: false, stay: true, drop: ["2"] });
  assert.deepEqual(panel.children.map(({ textContent }) => textContent), ["Select posts", "", "Select all shown", "Done"], "the box stays for how it went");
  other.pick("1");
  assert.deepEqual([picks.active, other.active], [false, true]);
  XKeepBeside.on = false;
  XKeepPicks.besideChanged();
  assert.equal(panel.children.includes(place), false, "gone along with the other extension");
});

// ---------- bookmarks/lists.js ----------

test("by itself, it has a Select button for every post in a list, and only for media on a post's page", () => {
  const scripts = JSON.parse(read("manifest.json")).content_scripts.flatMap(({ js }) => js);
  assert.ok(scripts.includes("src/bookmarks/lists.js"), "nothing puts them there");

  const media = { 2: [{ kind: "photo" }] };
  const location = { pathname: "/i/bookmarks" };
  const beside = { settled: false, on: false };
  let others = null; // a box that another version put there
  let given;
  let scan;
  run("bookmarks/lists.js", { location, document: { querySelector: () => others }, globalThis: {
    XKeepPosts: { mediaFor: (id) => media[id] ?? [], known: (id) => (id === "3" ? undefined : { quoted: null }) },
    XKeepBeside: beside,
    XKeepSelect: (options) => ((given = options), { scan() {}, stop() {} }),
    XKeepSlots: { watch: (callback) => ((scan = callback), { soon() {}, stop() {} }) },
  } }).XKeepLists({ actions: () => [], alive: () => true, onGone() {} });
  const wanted = () => ["1", "2", "3"].map((postId) => given.wants({ postId }));

  assert.deepEqual(wanted(), [null, null, null], "it isn't known yet whether there's another extension");
  beside.settled = true;
  scan();
  assert.deepEqual(wanted(), [true, true, true]);
  location.pathname = "/nasa/status/1";
  assert.deepEqual(wanted(), [false, true, null], "words only, a photo, and one that's still loading");
  location.pathname = "/home";
  others = {};
  scan();
  assert.deepEqual(wanted(), [null, null, null], "never two under one profile picture");
});

// ---------- bookmarks/posts.js ----------

test("a post whose media arrives late is not kept as text", () => {
  const document = new EventTarget();
  let ready = false;
  document.addEventListener("xkeep:need", ({ detail }) => {
    const id = String(detail).split(" ")[0];
    const post = ready
      ? { items: [{ kind: "gif", key: "g", thumb: "https://pbs.twimg.com/media/g.jpg", seconds: 0, variants: [{ url: "https://video.twimg.com/tweet_video/g.mp4", bitrate: 0, width: 0, height: 0 }] }], quoted: null, kinds: ["gif"] }
      : { items: [], quoted: null, kinds: [] };
    document.dispatchEvent(new CustomEvent("xkeep:posts", { detail: JSON.stringify({ [id]: post }) }));
  });
  const row = { querySelector: () => null, querySelectorAll: () => [] };
  const { XKeepPosts } = run(["shared/posts.js", "bookmarks/posts.js"], { document, CustomEvent });
  assert.deepEqual(XKeepPosts.kindsOf("3", row), ["text"], "nothing on screen yet, so it looks like text");
  ready = true;
  assert.deepEqual(XKeepPosts.kindsOf("3", row), ["gif"], "the later answer is used");
});
