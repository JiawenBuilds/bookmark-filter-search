// Which player a grid click opens, on a stand-in page.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run, storage } from "./helpers.mjs";

const VIDEO = { kind: "video", key: "clip", thumb: "https://pbs.twimg.com/media/clip.jpg", seconds: 8, variants: [{ url: "https://video.twimg.com/clip.mp4", width: 640, height: 360 }] };
const GIF = { kind: "gif", key: "loop", thumb: "https://pbs.twimg.com/media/loop.jpg", variants: [{ url: "https://video.twimg.com/loop.mp4", width: 320, height: 320 }] };
const PHOTO = { kind: "photo", key: "still", thumb: "https://pbs.twimg.com/media/still.jpg", large: "https://pbs.twimg.com/media/still.jpg" };

function grid({ here = false } = {}) {
  const body = node("body");
  const document = {
    body, documentElement: node("html"), activeElement: body,
    createElement: (tag) => node(tag), getElementById: () => null, querySelector: (selector) => body.querySelector(selector), querySelectorAll: (selector) => body.querySelectorAll(selector),
    addEventListener() {}, removeEventListener() {},
  };
  function node(tag) {
    const classes = () => self.className.split(" ").filter(Boolean);
    const one = (selector) => {
      const [, name, cls] = selector.match(/^([a-z]*)(?:\.([\w-]+))?$/) ?? [];
      if (name === undefined) return false;
      return (!name || name === tag) && (!cls || classes().includes(cls)) && Boolean(name || cls);
    };
    const all = () => self.children.flatMap((child) => [child, ...child.all()]);
    const self = {
      tag, className: "", textContent: "", dataset: {}, style: {}, attributes: {}, children: [], own: {}, parentElement: null,
      clientWidth: 600, clientHeight: 800, offsetHeight: 0, scrollHeight: 800, scrollTop: 0,
      controlsList: { add() {} },
      get firstChild() { return this.children[0]; },
      get lastChild() { return this.children.at(-1); },
      get isConnected() { let at = this; while (at.parentElement) at = at.parentElement; return at === body; },
      classList: { add: (name) => { if (!classes().includes(name)) self.className = `${self.className} ${name}`.trim(); }, remove() {} },
      addEventListener(type, fn) { (this.own[type] ??= []).push(fn); }, removeEventListener() {},
      setAttribute(name, value) { this.attributes[name] = value; }, removeAttribute(name) { delete this.attributes[name]; },
      hasAttribute(name) { return name in this.attributes; }, toggleAttribute(name, on) { if (on) this.attributes[name] = ""; else delete this.attributes[name]; },
      matches: (selector) => selector.split(",").some((each) => one(each.trim())),
      closest(selector) { for (let at = this; at; at = at.parentElement) if (at.matches(selector)) return at; return null; },
      contains(other) { for (let at = other; at; at = at.parentElement) if (at === this) return true; return false; },
      all, querySelectorAll(selector) { return all().filter((each) => each.matches(selector)); },
      querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; },
      append(...nodes) { for (const each of nodes) if (each?.tag) { each.remove(); each.parentElement = this; this.children.push(each); } },
      prepend(...nodes) { const rest = this.children.splice(0); this.append(...nodes, ...rest); },
      replaceChildren(...nodes) { this.children.splice(0); this.append(...nodes); },
      remove() { if (this.parentElement) this.parentElement.children.splice(this.parentElement.children.indexOf(this), 1); this.parentElement = null; },
      focus() { document.activeElement = this; }, scrollIntoView() {}, checkVisibility: () => true,
      getBoundingClientRect: () => ({ left: 0, top: 0, right: 600, bottom: 100, width: 600, height: 100 }),
    };
    return Object.assign(self, arguments[1] ?? {});
  }
  const opened = [];
  const beside = { on: false, here };
  const picks = { active: false, selecting: false, has: () => false, pick() {}, toggle() {}, refresh() {}, place() {}, end() {}, forget() {} };
  const { XKeepGrid } = run("bookmarks/grid.js", {
    document, window: { open: (url) => opened.push(url) }, chrome: { storage: { local: storage() } },
    CSS: { registerProperty() {} }, getComputedStyle: () => ({ cursor: "" }),
    ResizeObserver: class { observe() {} disconnect() {} }, IntersectionObserver: class { observe() {} disconnect() {} },
    getSelection: () => "", localStorage: { getItem: () => null }, performance: { now: () => 0 },
    addEventListener() {}, removeEventListener() {}, requestAnimationFrame: (fn) => fn(),
    setTimeout: (fn) => (fn(), 0), clearTimeout() {},
    globalThis: {
      XKeepUI: { floating: (name) => node("div", { className: `pk-floating ${name}` }), svg: () => node("svg"), connected: () => true,
        icons: new Proxy({}, { get: () => () => node("svg") }) },
      XKeepBeside: beside,
      XKeepPicks: Object.assign(() => picks, { leave() {} }),
      XKeepStage: Object.assign(() => ({ node: node("div"), bar: null, key: () => false, at: () => 0 }), { fit: () => ({ url: "https://video.twimg.com/clip.mp4" }) }),
      XKeep: { postDate: () => new Date() },
    },
  });
  const asked = [];
  const wall = XKeepGrid({ onHungry() {}, onAsk() { asked.push(true); }, onPick() {}, onTag: async () => [], onMenu() {}, reaction: () => [], actions: () => [],
    onPlace() {}, similar: () => null, removing: () => null, isText: () => false, looks: () => false });
  const bar = node("div");
  body.append(bar);
  wall.open(bar);
  const add = (postId, item, text = "Clip") => wall.add({ postId, username: "nasa", text, items: item ? (Array.isArray(item) ? item : [item]) : [] });
  const press = (selector) => {
    const button = body.querySelector(selector);
    for (const fn of button.own.click ?? []) fn({ type: "click", target: button, preventDefault() {} });
  };
  const shown = () => body.querySelector(".pk-viewer")?.attributes["aria-label"] ?? "";
  const click = (postId) => {
    const tile = body.querySelectorAll(".pk-tile").find((each) => each.dataset.post === postId);
    const open = tile.querySelector(".pk-tile-open");
    const event = { type: "click", target: open, shiftKey: false, ctrlKey: false, metaKey: false, prevented: false,
      preventDefault() { this.prevented = true; }, composedPath: () => [open, tile] };
    for (const fn of open.own.click ?? []) fn(event);
    return event;
  };
  return { add, click, press, shown, opened, asked, body, beside, wall };
}

test("without the other extension, a grid video or GIF does not open the custom player", () => {
  const page = grid();
  page.add("1", VIDEO);
  page.add("2", GIF);
  const video = page.click("1");
  const gif = page.click("2");
  assert.equal(video.prevented, false);
  assert.equal(gif.prevented, false);
  assert.equal(page.body.querySelector(".pk-viewer"), null);
});

test("with the other extension installed, a grid video opens the custom player", () => {
  const page = grid({ here: true });
  page.add("1", VIDEO);
  const event = page.click("1");
  assert.equal(event.prevented, true);
  assert.ok(page.body.querySelector(".pk-viewer"));
  assert.deepEqual(page.opened, []);
});

test("a grid photo still opens the large view when the other extension is not installed", () => {
  const page = grid();
  page.add("1", PHOTO);
  const event = page.click("1");
  assert.equal(event.prevented, true);
  assert.ok(page.body.querySelector(".pk-viewer"));
});

test("without the other extension, moving in the large view does not open a video post", () => {
  const page = grid();
  page.add("1", PHOTO, "First");
  page.add("2", VIDEO, "Clip");
  page.add("3", { ...PHOTO, key: "later" }, "Later");
  page.click("1");
  page.press(".pk-arrow-next");
  assert.ok(page.body.querySelector(".pk-viewer"));
  assert.match(page.shown(), /Later/);
  assert.deepEqual(page.opened, []);
  page.press(".pk-arrow-back");
  assert.match(page.shown(), /First/);
  assert.deepEqual(page.opened, []);
  page.wall.drop("1");
  assert.ok(page.body.querySelector(".pk-viewer"));
  assert.match(page.shown(), /Later/);
  assert.deepEqual(page.opened, []);
});

test("without the other extension, Next stays available and asks for more when only videos are loaded ahead", () => {
  const page = grid();
  page.add("1", PHOTO, "First");
  for (let n = 0; n < 12; n += 1) page.add(`v${n}`, VIDEO);
  page.click("1");
  const root = page.body.querySelector(".pk-wall");
  root.scrollHeight = 4000;
  root.clientHeight = 800;
  root.scrollTop = 0;
  assert.equal(page.wall.isHungry, true);
  assert.equal(page.body.querySelector(".pk-arrow-next").hidden, false);
  page.press(".pk-arrow-next");
  assert.match(page.shown(), /First/);
  assert.deepEqual(page.opened, []);
  assert.equal(page.asked.length, 1);
  assert.equal(page.wall.isHungry, true);
  page.add("later", { ...PHOTO, key: "later" }, "Later");
  page.press(".pk-arrow-next");
  assert.match(page.shown(), /Later/);
  assert.deepEqual(page.opened, []);
});

test("without the other extension, Next hides at the last photo when nothing more will load", () => {
  const page = grid();
  page.add("1", PHOTO, "First");
  page.add("2", VIDEO);
  page.wall.setStatus({ more: false, text: "That's all." });
  page.click("1");
  assert.equal(page.body.querySelector(".pk-arrow-next").hidden, true);
  page.press(".pk-arrow-next");
  assert.match(page.shown(), /First/);
  assert.deepEqual(page.opened, []);
});

test("without the other extension, a load failure keeps Next and lets it retry", () => {
  const page = grid();
  page.add("1", PHOTO, "First");
  page.add("2", VIDEO);
  let retried = 0;
  page.wall.setStatus({ text: "X had trouble sending more posts.", button: "Try again", retry: true, run() { retried += 1; } });
  page.click("1");
  assert.equal(page.body.querySelector(".pk-arrow-next").hidden, false);
  page.press(".pk-arrow-next");
  assert.equal(retried, 1);
  assert.match(page.shown(), /First/);
  assert.ok(page.body.querySelector(".pk-viewer"));
  assert.deepEqual(page.opened, []);
});

test("with the other extension, moving from a photo onto a video stays in the large view", () => {
  const page = grid({ here: true });
  page.add("1", PHOTO);
  page.add("2", VIDEO);
  page.click("1");
  page.press(".pk-arrow-next");
  assert.ok(page.body.querySelector(".pk-viewer"));
  assert.match(page.shown(), /^Video/);
  assert.deepEqual(page.opened, []);
});
