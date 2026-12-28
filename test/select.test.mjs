// Selecting posts in X's own lists.
import test from "node:test";
import assert from "node:assert/strict";
import { el, run } from "./helpers.mjs";

/** A page of X with some posts, { id, items, narrow }, and the Select buttons that they get. */
export function page(posts, { pathname = "/home", wants = () => true, skip } = {}) {
  const rows = posts.map((post) => {
    const row = {
      slot: null,
      querySelector: () => row.slot,
      prepend(slot) { slot.parentElement = row; row.slot = slot; },
      getBoundingClientRect: () => ({ left: post.narrow ? 10 : 60 }),
    };
    row.article = { post, checkVisibility: () => true, getBoundingClientRect: () => ({ left: 0, top: 0 }) };
    row.share = { closest: () => row.article };
    return row;
  });
  const slots = () => rows.flatMap(({ slot }) => (slot ? [slot] : []));
  const built = (row, press) => Object.assign(el("div"), {
    press, ownButton: Object.assign(el("button"), { classList: { toggle() {} } }),
    checkVisibility: () => true, closest: () => row.article, getBoundingClientRect: () => ({ top: rows.indexOf(row) * 100 }),
    remove() { row.slot = null; },
  });
  let options;
  const box = { picked: [], refreshed: [], has: () => false, pick: (id, through) => box.picked.push([id, through]), refresh: (post) => box.refreshed.push(post) };
  const location = { pathname };
  const { XKeepSelect } = run("shared/select.js", {
    document: { querySelectorAll: slots }, location, scrollY: 0, MutationObserver: class {}, setTimeout: () => 1, clearTimeout() {},
    globalThis: {
      XKeepPosts: { identify: ({ post }) => ({ postId: post.id, username: "nasa" }), mediaFor: (id, { post }) => post.items ?? [] },
      XKeepSlots: {
        shareSlots: (skipped = () => false) => rows.filter(({ share }) => !skipped(share)).map(({ share }) => ({ share, design: "new" })),
        rowOf: (share) => rows.find((row) => row.share === share), tidy() {}, setIcon() {},
        build: (share, _, __, press) => built(rows.find((row) => row.share === share), press),
      },
    },
  });
  const { scan, stop } = XKeepSelect({ wants, skip, name: (button, label) => (button.label = label), box: (given) => ((options = given), box) });
  scan();
  return { scan, stop, box, location, options: () => options, boxes: () => rows.map(({ slot }) => slot?.ownPost ?? null), press: (n, more) => rows[n].slot.press({ ...more }) };
}

test("every post that should have one gets a Select button", () => {
  const { boxes, scan, stop } = page([{ id: "1" }, { id: "2" }, { id: "3" }], { wants: ({ postId }) => postId !== "2" });
  assert.deepEqual(boxes(), ["1", null, "3"]);
  scan();
  assert.deepEqual(boxes(), ["1", null, "3"]);
  stop();
  assert.deepEqual(boxes(), [null, null, null]);
});

test("one that's no longer wanted goes, and a row X uses for another post follows it", () => {
  let wanted = true;
  const posts = [{ id: "1" }];
  const { boxes, scan } = page(posts, { wants: () => wanted });
  posts[0].id = "2";
  scan();
  assert.deepEqual(boxes(), ["2"]);
  wanted = false;
  scan();
  assert.deepEqual(boxes(), [null]);
});

test("a post's own page has none for the post itself, nor where there's no room", () => {
  const posts = [{ id: "1" }, { id: "2" }, { id: "3", narrow: true }];
  assert.deepEqual(page(posts, { pathname: "/nasa/status/1" }).boxes(), [null, "2", null]);
  assert.deepEqual(page(posts).boxes(), ["1", "2", "3"]);
});

test("a click selects a post, and one with Shift a whole stretch", () => {
  const { box, press } = page([{ id: "1" }, { id: "2" }]);
  press(0);
  press(1, { shiftKey: true });
  assert.deepEqual(box.picked, [["1", undefined], ["2", true]]);
  box.busy = true;
  press(0);
  assert.equal(box.picked.length, 2);
});

test("a post to select gets its files once X has loaded them", () => {
  const posts = [{ id: "1", items: [] }];
  const { options, box } = page(posts);
  const now = () => (options().order(), options().find("1")?.items);
  assert.deepEqual(now(), []);
  posts[0].items = [{ key: "a" }];
  assert.deepEqual(now(), [{ key: "a" }]);
  posts[0].items = [{ key: "a" }, { key: "b" }];
  assert.equal(now().length, 2);
  assert.equal(box.refreshed.at(-1).items.length, 2, "also where it's selected already");
  posts[0].items = [];
  assert.equal(now().length, 2, "X letting go of a post doesn't lose them");
});

test("a row X has given to another post doesn't change the one before", () => {
  const posts = [{ id: "1", items: [{ key: "a" }] }];
  const { options } = page(posts);
  options().order();
  Object.assign(posts[0], { id: "2", items: [{ key: "x" }, { key: "y" }] });
  options().order();
  assert.deepEqual(options().find("1").items, [{ key: "a" }]);
});
