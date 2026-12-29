// Scrolling the grid with the middle mouse button, on a stand-in page.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run, storage } from "./helpers.mjs";

const TALL = 1000; // how much of the grid is in view
const ROW = 200; // what each post adds to it

/** An open grid, with `count` posts in it. */
function grid({ count = 20, cards = false } = {}) {
  let now = 0;
  let nextId = 0;
  const frames = new Map();
  const timers = new Map();
  const heard = new Map(); // type -> listeners on the window
  const body = node("body");
  const document = {
    body, documentElement: node("html"), activeElement: body, hidden: false,
    createElement: (tag) => node(tag), getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
    addEventListener: listen, removeEventListener: unlisten,
  };

  function listen(type, fn) { heard.set(type, [...(heard.get(type) ?? []), fn]); }
  function unlisten(type, fn) { heard.set(type, (heard.get(type) ?? []).filter((each) => each !== fn)); }

  function node(tag, props = {}) {
    let top = 0;
    const classes = () => self.className.split(" ");
    const one = (selector) => {
      const [, not] = selector.match(/:not\((.+)\)/) ?? [];
      if (not && one(not)) return false;
      if (selector.startsWith("#")) return self.id === selector.slice(1);
      const [, name, cls, attribute, partly, value] = selector.replace(/:not\(.+\)/, "").match(/^([a-z]*)(?:\.([\w-]+))?(?:\[([\w-]+)(?:(\*?)=['"]?([\w-]+)['"]?)?\])?$/) ?? [];
      if (name === undefined) return false;
      if ((name && name !== tag) || (cls && !classes().includes(cls)) || (!name && !cls && !attribute)) return false;
      const has = attribute && (attribute === "href" ? self.href : self.attributes[attribute]);
      return !attribute || (has !== undefined && (value === undefined || (partly ? has.includes(value) : has === value)));
    };
    const all = () => self.children.flatMap((child) => [child, ...child.all()]);
    const self = {
      tag, className: "", textContent: "", dataset: {}, style: {}, attributes: {}, children: [], own: {}, parentElement: null,
      clientWidth: 600, clientHeight: TALL, offsetHeight: 0,
      get scrollHeight() { return Math.max(TALL, all().filter((each) => each.matches(".pk-tile, .pk-card")).length * ROW); },
      get scrollTop() { return top; },
      set scrollTop(to) { top = Math.round(Math.max(0, Math.min(to, this.scrollHeight - TALL))); },
      get firstChild() { return this.children[0]; },
      get lastChild() { return this.children.at(-1); },
      get childElementCount() { return this.children.length; },
      get isConnected() { let at = this; while (at.parentElement) at = at.parentElement; return at === body; },
      classList: { add: (name) => (self.className += ` ${name}`) },
      addEventListener(type, fn) { (this.own[type] ??= []).push(fn); }, removeEventListener() {},
      setAttribute(name, value) { this.attributes[name] = value; }, removeAttribute(name) { delete this.attributes[name]; },
      hasAttribute(name) { return name in this.attributes; }, toggleAttribute(name, on) { if (on) this.attributes[name] = ""; else delete this.attributes[name]; },
      matches: (selector) => selector.split(",").some((each) => one(each.trim())),
      closest(selector) { for (let at = this; at; at = at.parentElement) if (at.matches(selector)) return at; return null; },
      contains(other) { for (let at = other; at; at = at.parentElement) if (at === this) return true; return false; },
      all, querySelectorAll(selector) { return all().filter((each) => each.matches(selector)); },
      querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; },
      append(...nodes) { for (const each of nodes) if (each.tag) { each.remove(); each.parentElement = this; this.children.push(each); } },
      prepend(...nodes) { const rest = this.children.splice(0); this.append(...nodes, ...rest); },
      replaceChildren(...nodes) { this.children.splice(0); this.append(...nodes); },
      remove() { if (this.parentElement) this.parentElement.children.splice(this.parentElement.children.indexOf(this), 1); this.parentElement = null; },
      focus() { document.activeElement = this; }, setPointerCapture(id) { this.captured = id; }, scrollIntoView() {}, checkVisibility: () => true,
      getBoundingClientRect: () => ({ left: 300, top: 0, right: 900, bottom: 100, width: 600, height: 100 }),
    };
    return Object.assign(self, props);
  }

  const window = { open: (url) => opened.push(url) };
  const opened = [];
  const picks = { active: false, selecting: false, picked: [], has: () => false, pick: (id) => picks.picked.push(id), toggle: (on) => (picks.active = on),
    refresh() {}, place() {}, end() {}, forget() {} };
  let asks = 0;
  const { XKeepGrid } = run("bookmarks/grid.js", {
    document, window, chrome: { storage: { local: storage() } }, CSS: { registerProperty() {} }, getComputedStyle: (at) => ({ cursor: at?.cursor }),
    ResizeObserver: class { observe() {} disconnect() {} }, getSelection: () => "", performance: { now: () => now },
    addEventListener: listen, removeEventListener: unlisten,
    requestAnimationFrame: (fn) => (frames.set(++nextId, fn), nextId), cancelAnimationFrame: (id) => frames.delete(id),
    setTimeout: (fn, ms) => (timers.set(++nextId, { fn, at: now + ms }), nextId), clearTimeout: (id) => timers.delete(id),
    globalThis: {
      XKeepUI: { floating: (name) => node("div", { className: `pk-floating ${name}` }), svg: () => node("svg"), connected: () => true,
        icons: new Proxy({}, { get: () => () => node("svg") }) },
      XKeepBeside: { on: false },
      XKeepPicks: Object.assign(() => picks, { leave() {} }),
      XKeepStage: () => ({ node: node("div"), key: () => false, at: () => 0 }),
    },
  });
  const wall = XKeepGrid({ onHungry() {}, onAsk: () => asks++, onPick() {}, onTag: async () => [], onMenu() {}, reaction: () => [], actions: () => [],
    onPlace() {}, similar: () => null, removing: () => null, isText: () => cards, looks: () => false });
  const bar = node("div");
  const page = node("div"); // X's page
  page.append(bar);
  body.append(page);
  wall.open(bar);
  const area = body.querySelector(".pk-wall");
  let made = 0;
  const more = (n) => { for (let i = 0; i < n; i++) wall.add({ postId: String(1900000000000000000n + BigInt(made++)), username: "nasa", text: "Moon", items: [] }); };
  more(count);

  /** Sends an event the way Chrome would: the window first, then from the target outwards. */
  function send(type, target = area, extra = {}) {
    const event = { type, target, isTrusted: true, pointerId: 1, button: 0, buttons: 0, clientX: 500, clientY: 300, detail: 1, prevented: false, stopped: false,
      preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; }, stopImmediatePropagation() { this.stopped = true; },
      composedPath() { const path = []; for (let at = target; at; at = at.parentElement) path.push(at); return path; }, ...extra };
    for (const fn of heard.get(type) ?? []) if (!event.stopped) fn(event);
    for (const at of event.composedPath()) for (const fn of at.own?.[type] ?? []) if (!event.stopped) fn(event);
    return event;
  }
  const BIT = [1, 4, 2];
  const at = (y, button, extra) => ({ clientY: y, button, ...extra });
  const api = {
    wall, area, bar, page, send, more, opened, picks, document, window, node,
    get gap() { return area.querySelector(".pk-tiles, .pk-cards"); },
    get asks() { return asks; },
    get top() { return area.scrollTop; },
    get on() { return Boolean(body.querySelector(".pk-autoscroll")); },
    get tile() { return area.querySelector(".pk-tile-open") ?? area.querySelector(".pk-card"); },
    get listening() { return [...heard.values()].flat().length; },
    press: (button = 1, y = 300, target = api.gap, extra = {}) => {
      const first = send("pointerdown", target, at(y, button, { buttons: BIT[button], ...extra }));
      if (!first.prevented) return send("mousedown", target, at(y, button, { buttons: BIT[button], ...extra }));
      return first;
    },
    release: (button = 1, y = 300, target = api.gap) => {
      send("pointerup", target, at(y, button));
      send("mouseup", target, at(y, button));
      return send(button ? "auxclick" : "click", target, at(y, button));
    },
    click: (button = 1, y = 300, target = api.gap, extra = {}) => (api.press(button, y, target, extra), api.release(button, y, target)),
    move: (y, buttons = 0, extra = {}) => send("pointermove", area, { clientY: y, buttons, ...extra }),
    wait(ms) {
      for (let gone = 0; gone < ms; gone += 16) {
        now += 16;
        for (const [id, timer] of [...timers]) if (timer.at <= now && timers.delete(id)) timer.fn();
        for (const [id, fn] of [...frames]) if (frames.delete(id)) fn(now);
      }
    },
    moved(ms = 320) { const before = area.scrollTop; api.wait(ms); return area.scrollTop - before; },
  };
  return api;
}

test("a middle click on a tile opens the post, as on any link", () => {
  const g = grid();
  const within = g.node("p");
  g.tile.append(within);
  for (const target of [g.tile, within, g.area.querySelector(".pk-pick"), g.area.querySelector(".pk-tile")]) {
    assert.equal(g.press(1, 300, target).prevented, false);
    assert.equal(g.on, false);
    const done = g.release(1, 300, target);
    assert.deepEqual([done.prevented, done.stopped], [false, false], "Chrome is left to open the link");
  }
  assert.equal(g.tile.target, "_blank");
  assert.match(g.tile.href, /\/nasa\/status\/\d+$/);
});

test("a middle click between tiles keeps the grid scrolling, faster the further away the mouse is", () => {
  const g = grid();
  assert.ok(g.click().prevented, "Chrome's own scrolling doesn't start");
  assert.ok(g.on);
  g.move(310);
  assert.equal(g.moved(), 0, "close by, it stays put");
  g.move(350);
  const slow = g.moved();
  assert.ok(slow > 0);
  assert.equal(g.document.documentElement.attributes["data-xkeep-rolling"], "down");
  g.move(420);
  assert.ok(g.moved() > slow * 2);
  g.move(200);
  assert.ok(g.moved() < 0, "and back up");
});

test("even the slowest scrolling gets somewhere", () => {
  const g = grid();
  g.click();
  g.move(317);
  assert.ok(g.moved(1000) >= 10);
});

test("holding the middle button and dragging scrolls until it's let go", () => {
  const g = grid();
  g.press();
  g.move(400, 4);
  assert.ok(g.moved() > 0);
  assert.ok(g.release(1, 400).prevented);
  assert.equal(g.on, false);
  assert.equal(g.moved(), 0);
});

test("the click that ends it opens nothing and presses nothing", () => {
  for (const button of [0, 1, 2]) {
    const g = grid();
    g.click();
    g.move(350);
    g.wait(300);
    const target = g.tile;
    if (button === 2) {
      g.press(button, 350, target);
      assert.ok(g.send("contextmenu", target).prevented);
      g.wait(500); // held for a while
      assert.ok(g.release(button, 350, target).prevented);
    } else assert.ok(g.click(button, 350, target).prevented, `button ${button}`);
    assert.equal(g.on, false, "another middle click doesn't start it again");
    assert.equal(g.wall.showing(), null, "the large view stays shut");
    assert.equal(g.click(1, 350, target).prevented, false, "the next middle click opens the post again");
    g.click(0, 350, target); // straight after
    assert.ok(g.wall.showing(), "the next click works as ever");
  }
});

test("another button pressed while holding the middle one ends it too", () => {
  const g = grid();
  g.press();
  assert.ok(g.send("mousedown", g.tile, { button: 0, buttons: 5 }).prevented);
  assert.equal(g.on, false);
  assert.ok(g.send("mouseup", g.tile, { button: 0, buttons: 4 }).prevented);
  assert.ok(g.send("click", g.tile).prevented);
  assert.ok(g.release().prevented);
  assert.equal(g.wall.showing(), null);
});

test("Escape ends it and nothing else", () => {
  const g = grid();
  g.picks.active = true;
  g.click();
  assert.ok(g.send("keydown", g.area, { key: "Escape" }).prevented);
  assert.equal(g.on, false);
  assert.equal(g.picks.active, true, "what's selected stays");
  g.click();
  assert.equal(g.send("keydown", g.area, { key: "ArrowDown" }).prevented, false, "other keys still do their own thing");
  assert.equal(g.on, false);
});

test("holding Escape down does nothing else either, until it's pressed again", () => {
  const g = grid();
  const escape = (repeat = false) => g.send("keydown", g.area, { key: "Escape", repeat });
  g.picks.active = true;
  assert.equal(escape().prevented, false, "without scrolling, Escape is the grid's as ever");
  assert.equal(g.picks.active, false);
  assert.equal(escape(true).prevented, false);

  g.picks.active = true;
  g.click();
  escape();
  assert.equal(g.on, false);
  g.wait(600);
  for (let i = 0; i < 5; i++) assert.ok(escape(true).prevented, "what a held key repeats");
  assert.equal(g.picks.active, true, "what's selected stays");
  assert.equal(escape().prevented, false, "the next press is the grid's");
  assert.equal(g.picks.active, false);
  assert.equal(escape(true).prevented, false, "and so is what that one repeats");
});

test("going down asks for more, also while waiting at the end, and then carries on", () => {
  const g = grid();
  g.click();
  g.move(310);
  g.wait(1000);
  assert.equal(g.asks, 0, "not while standing still");
  g.move(600);
  g.wait(2000);
  assert.equal(g.top, g.area.scrollHeight - TALL, "at the end");
  const before = g.asks;
  assert.ok(before > 0);
  g.wait(1000);
  assert.ok(g.asks > before && g.asks - before <= 5, "it goes on asking, a few times a second");
  assert.ok(g.on);
  g.more(10);
  assert.ok(g.moved() > 0, "what arrived scrolls into view by itself");

  const then = g.asks;
  g.move(200);
  g.wait(500);
  assert.equal(g.asks, then, "going up asks for nothing");
  g.send("keydown", g.area, { key: "Escape" });
  g.area.scrollTop = g.area.scrollHeight;
  g.wait(1000);
  assert.equal(g.asks, then, "nor does anything once it's ended");
});

test("it can start before a filter has found enough to scroll", () => {
  const g = grid({ count: 2 });
  g.wall.setStatus({ text: "No GIFs in the last 20 posts. Scroll for more.", button: "Load more", more: true, run() {} });
  g.click();
  g.move(400);
  g.wait(500);
  assert.ok(g.on && g.asks > 0);
  g.more(20);
  assert.ok(g.moved() > 0);
});

test("with everything there and nothing to scroll, it doesn't start", () => {
  const g = grid({ count: 2 });
  g.wall.setStatus({ text: "That's everything." });
  assert.ok(g.click().prevented);
  assert.equal(g.on, false);
});

test("it starts from other empty spaces of the grid, the filter bar and the page beside it", () => {
  const g = grid();
  const row = g.node("div", { className: "pk-main" });
  const side = g.node("div");
  g.bar.append(row);
  g.page.append(side);
  const starts = (target, at = {}) => {
    g.click(1, at.y ?? 300, target, at);
    const { on } = g;
    if (on) assert.ok(g.area.contains(g.document.activeElement), "keys go to the grid");
    g.send("keydown", g.area, { key: "Escape" });
    g.wait(200);
    return on;
  };
  g.document.activeElement = row;
  for (const target of [g.area, g.area.querySelector(".pk-foot"), g.area.querySelector(".pk-head"), g.bar, row]) assert.ok(starts(target));
  assert.ok(starts(side, { clientX: 100 }));
  assert.ok(starts(g.document.body, { clientX: 1000 }));
  // X's sidebars, from top to bottom.
  const nav = g.node("header");
  const navInside = g.node("nav");
  const aside = g.node("aside");
  nav.attributes = { role: "banner" };
  aside.attributes = { "data-testid": "sidebarColumn" };
  nav.append(navInside);
  g.page.append(nav, aside);
  g.area.getBoundingClientRect = () => ({ left: 300, top: 150, right: 900, bottom: 1000, width: 600, height: 850 });
  g.bar.getBoundingClientRect = () => ({ left: 300, top: 100, right: 900, bottom: 150, width: 600, height: 50 });
  assert.ok(starts(navInside, { clientX: 200, y: 50 }), "the left sidebar, also higher up than the bar");
  assert.ok(starts(nav, { clientX: 100, y: 900 }), "below its menu");
  assert.ok(starts(aside, { clientX: 1000 }), "the right sidebar");
  g.page.attributes = { tabindex: "0" };
  assert.ok(starts(aside, { clientX: 1000 }), "whatever the whole page is marked with");
  g.page.attributes = {};
  g.wall.close();
  assert.equal(g.click(1, 300, aside, { clientX: 1000 }).prevented, false, "only while the grid is open");
  assert.equal(g.on, false);
  assert.equal(starts(side, { clientX: 500 }), false, "not from above or behind the grid");
});

test("controls in the filter bar and on the page keep the middle button to themselves", () => {
  const g = grid();
  const made = (into, tag, props, attributes = {}) => {
    const each = g.node(tag, props);
    each.attributes = attributes;
    into.append(each);
    return each;
  };
  const inMenu = made(made(g.page, "div", {}, { role: "menu" }), "div");
  const cases = [
    [made(g.bar, "button"), 500], [made(g.bar, "div", { className: "pk-search" }), 500], [made(g.bar, "input"), 500],
    [made(g.page, "button"), 100], [made(g.page, "input"), 1000],
    [made(g.page, "a", { href: "/compose/post" }), 100], [made(g.page, "div", {}, { role: "link", tabindex: "0" }), 1000], [made(g.page, "div", {}, { role: "button" }), 100], [inMenu, 100],
    [made(g.page, "div", { id: "layers" }), 100], [made(g.page, "div", {}, { "data-testid": "GrokDrawer" }), 100],
    [made(g.page, "div", { cursor: "pointer" }), 100], [made(g.document.body, "div", { className: "pk-floating pk-chosen" }), 100],
    [made(g.document.body, "div"), 100],
  ];
  for (const [target, clientX] of cases) {
    assert.equal(g.click(1, 300, target, { clientX }).prevented, false);
    assert.equal(g.on, false);
  }
});

test("with a key held or on X's own links, the middle button does what it always does", () => {
  const g = grid();
  for (const key of ["ctrlKey", "metaKey", "shiftKey"]) {
    assert.equal(g.click(1, 300, g.tile, { [key]: true }).prevented, false, key);
    assert.equal(g.click(1, 300, g.gap, { [key]: true }).prevented, false, key);
    assert.equal(g.on, false);
  }
  const outside = g.node("a", { href: "/home" });
  g.page.append(outside);
  assert.equal(g.click(1, 300, outside, { clientX: 100 }).prevented, false, "X's own links");
  assert.equal(g.on, false);

  const cards = grid({ cards: true });
  const link = cards.node("a", { href: "/nasa" });
  cards.tile.append(link);
  assert.equal(cards.click(1, 300, link).prevented, false, "a link inside a text post");
  assert.equal(cards.on, false);
  assert.deepEqual(cards.opened, []);
  assert.ok(cards.press(1, 300, cards.tile).prevented, "Chrome's own scrolling doesn't start on a text post");
  assert.equal(cards.on, false);
  cards.release(1, 300, cards.tile);
  assert.equal(cards.opened.length, 1, "the rest of a text post opens the post");
  for (const button of [0, 1]) {
    cards.click();
    assert.ok(cards.on, "beside the text posts, it scrolls");
    assert.ok(cards.click(button, 300, cards.tile).prevented);
    assert.equal(cards.opened.length, 1);
  }
});

test("a script on the page can't start it", () => {
  const g = grid();
  g.click(1, 300, g.gap, { isTrusted: false });
  assert.equal(g.on, false);
  g.click();
  g.move(500, 0, { isTrusted: false });
  g.wait(500);
  assert.deepEqual([g.top, g.asks], [0, 0]);
});

test("it ends when you leave the window, and when the grid changes or closes", () => {
  const g = grid();
  const cases = [
    () => g.send("blur", g.window),
    () => { g.document.hidden = true; g.send("visibilitychange", g.document); g.document.hidden = false; },
    () => { g.wall.clear(); g.more(20); },
    () => { g.tile.own.click[0]({ preventDefault() {} }); assert.ok(g.wall.showing()); g.send("keydown", g.area, { key: "Escape" }); },
  ];
  for (const end of cases) {
    g.click();
    assert.ok(g.on);
    g.send("blur", g.tile); // only something inside losing focus
    assert.ok(g.on);
    end();
    assert.equal(g.on, false);
    g.wait(200);
  }
  g.click();
  g.wall.close();
  assert.equal(g.on, false);
  assert.equal(g.listening, 0);
});

test("letting go outside the window doesn't leave it held", () => {
  const g = grid();
  g.press();
  assert.equal(g.area.captured, 1, "the grid keeps hold of the mouse");
  g.move(400, 4);
  g.move(420, 0);
  assert.equal(g.on, false);
});

test("a finger or pen can't steer it, or pass for the mouse being let go", () => {
  const g = grid();
  const other = { pointerId: 2 };
  g.press();
  g.move(500, 0, other);
  g.send("pointerup", g.area, other);
  g.send("pointercancel", g.area, other);
  assert.equal(g.moved(), 0, "another pointer doesn't move it");
  g.move(400, 4);
  assert.ok(g.moved() > 0);
  g.send("pointerdown", g.area, { ...other, buttons: 1 }); // a touch ends it
  assert.equal(g.on, false);
  g.send("pointerup", g.area, other);
  assert.ok(g.send("click", g.tile, other).prevented);
  g.wait(500);
  assert.ok(g.release(1, 400).prevented, "the mouse, still held until now, opens nothing either");
  assert.equal(g.wall.showing(), null);
});

test("letting go of the mouse doesn't end the wait for a finger that's still down", () => {
  const g = grid();
  const finger = { pointerId: 2 };
  g.press();
  g.move(400, 4);
  g.send("pointerdown", g.area, { ...finger, buttons: 1 });
  g.release(1, 400);
  g.wait(500);
  g.send("pointerup", g.area, finger);
  assert.ok(g.send("click", g.tile, finger).prevented);
  assert.equal(g.wall.showing(), null);
});

test("clicks aren't held back for good when something unusual happens", () => {
  const g = grid();
  g.send("pointerdown", g.tile, { button: 2, buttons: 2 });
  g.send("mousedown", g.tile, { button: 2, buttons: 2 });
  g.send("mousedown", g.tile, { button: 1, buttons: 6 }); // the middle button along with the right one
  assert.equal(g.on, false);
  g.release(2);
  g.click();
  g.send("pointerdown", g.area, { pointerId: 2, buttons: 1 }); // never heard letting go
  g.click(0, 300, g.tile);
  assert.ok(g.wall.showing());
});
