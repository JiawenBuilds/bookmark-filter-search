// Searches, tags, sorting and backups: the rules that need no page.
import { test } from "node:test";
import assert from "node:assert/strict";
import { XKeep as K } from "./helpers.mjs";
import "../src/bookmarks/search.js";

test("bookmark searches turn into X's codes", () => {
  const q = (words, type) => K.composeQuery({ words, type });
  assert.equal(q("", "all"), "");
  assert.equal(q("", "gif"), "filter:media -filter:images -filter:videos");
  assert.equal(q(" @nasa  cat ", "photo"), "from:nasa cat filter:images");
  assert.equal(q("@a @b", "all"), "(from:a OR from:b)");
  assert.equal(q('"exact words" since:2026-01-01', "video"), '"exact words" since:2026-01-01 filter:native_video');
  assert.equal(K.suggestName({ words: "@nasa", type: "gif" }), "@nasa GIFs");
  assert.equal(q("", "text"), "-filter:media");
  const now = new Date(2026, 11, 23, 1);
  assert.equal(K.composeQuery({ type: "gif", when: "week", lang: "ja" }, now), "filter:media -filter:images -filter:videos lang:ja since:2026-12-16");
  assert.equal(K.composeQuery({ until: "2026-01-02" }), "(filter:media OR -filter:media) until:2026-01-03");
  assert.equal(K.composeQuery({ type: "text", since: "2026-03-01", until: "2026-01-02" }), "-filter:media since:2026-01-02 until:2026-03-02");
  assert.equal(K.composeQuery({ type: "gif", follows: true, lang: "ja" }), "filter:media -filter:images -filter:videos filter:follows lang:ja");
  assert.equal(K.composeQuery({ words: "cat", links: true, replies: true, when: "week" }, now), "cat filter:links filter:replies (filter:media OR -filter:media) since:2026-12-16");
  assert.equal(K.composeQuery({ since: "0002-01-01", lang: "nope" }), "");
  assert.equal(K.suggestName({ words: "cat", type: "text", lang: "ja", when: "week" }), "cat text posts, Japanese, Past week");
  assert.ok(K.sameSearch({ words: "Cat", type: "all" }, { words: " cat ", type: "all" }));
});

test("the last day of a search counts too, though X stops before the one it's given", () => {
  const until = (day) => K.composeQuery({ type: "gif", until: day }).match(/until:(\S+)/)?.[1];
  assert.deepEqual(["2026-01-31", "2026-12-31", "2026-02-28", "2028-02-28", "2028-02-29"].map(until), ["2026-02-01", "2027-01-01", "2026-03-01", "2028-02-29", "2028-03-01"]);
  assert.equal(until("2026-13-01"), undefined); // from a damaged backup
  const { TZ } = process.env;
  try {
    // The clocks change on these days, which are 23 or 25 hours long, and some places are far from UTC.
    for (const zone of ["America/Los_Angeles", "Europe/Berlin", "Pacific/Kiritimati", "Pacific/Pago_Pago"]) {
      process.env.TZ = zone;
      assert.deepEqual(["2026-03-08", "2026-10-25", "2026-11-01", "2026-12-31"].map(until), ["2026-03-09", "2026-10-26", "2026-11-02", "2027-01-01"], zone);
      assert.equal(K.composeQuery({ type: "gif", since: "2026-03-08", until: "2026-03-08" }), "filter:media -filter:images -filter:videos since:2026-03-08 until:2026-03-09");
    }
  } finally {
    if (TZ === undefined) delete process.env.TZ;
    else process.env.TZ = TZ;
  }
  assert.ok(K.sameSearch({ until: "2026-01-02" }, { until: "2026-01-02" }) && !K.sameSearch({ until: "2026-01-02" }, { until: "2026-01-03" }));
  assert.match(K.suggestName({ until: "2026-01-02" }), /^Until .*2/); // still named after the day that was picked
});

test("a backup only brings back what belongs here", () => {
  const read = (file) => K.readBackup(JSON.stringify({ app: "bookmark-filter", ...file }));
  const search = { id: "a", name: " Cats ", words: "cat", type: "gif", lang: "ja", evil: 1 };
  assert.deepEqual(read({ searches: [search, { id: 1 }, null, { ...search, type: "x" }] }), {
    holds: ["bookmarks"], searches: [{ words: "cat", type: "gif", lang: "ja", id: "a", name: "Cats" }], memory: { accounts: {}, looks: {} },
  });
  assert.deepEqual(read({}), { holds: [], searches: [], memory: { accounts: {}, looks: {} } });
  assert.throws(() => K.readBackup('{"app":"other"}'));
  assert.throws(() => K.readBackup("null"));
  assert.throws(() => K.readBackup("nonsense"));
});
test("a backup from a version with more in it gives its bookmarks, tags and searches", () => {
  const search = { id: "a", name: "Cats", words: "cat", type: "gif" };
  const settings = { quality: "max", folder: "Art" };
  const memory = { accounts: { raz: { complete: 1, posts: [], tags: { 5: ["cats"] } } }, looks: {} };
  const read = (file) => K.readBackup(JSON.stringify({ app: "bookmark-filter", version: "1.35.0", ...file }));
  // An older one, with everything in a single file.
  const all = read({ settings, saved: { 12: 5 }, memory, searches: [search, { ...search, id: "b", name: "New cats", hideSaved: true }, { id: "c", name: "New", type: "all", hideSaved: true }] });
  assert.deepEqual(Object.keys(all).sort(), ["holds", "memory", "searches"]);
  assert.deepEqual(all.holds, ["bookmarks"]);
  assert.deepEqual(all.memory, memory);
  assert.deepEqual(all.searches.map(({ id, ...more }) => [id, "hideSaved" in more]), [["a", false], ["b", true], ["c", true]], "what only works beside the other extension is kept for when it's there");
  // The file for the rest has nothing that belongs here.
  assert.deepEqual(read({ settings, saved: { 12: 5 } }).holds, []);
});
test("checks a post against a search without X's help", () => {
  const idOn = (day) => String((BigInt(new Date(`${day}T12:00`).getTime()) - 1288834974657n) << 22n);
  const post = { postId: idOn("2026-07-10"), username: "Night_Owl", text: "A dark-side Cat gives off vibes" };
  const fits = (search) => K.checkHere({ ...K.EMPTY_SEARCH, ...search }, post);
  assert.ok(fits({ type: "gif" }));
  assert.ok(fits({ words: "cat VIBES" }));
  assert.ok(!fits({ words: "cat dog" }));
  assert.ok(fits({ words: "@night_owl cat" }));
  assert.ok(fits({ words: "@nasa @night_owl" }));
  assert.ok(!fits({ words: "@nasa" }));
  assert.ok(fits({ since: "2026-07-10", until: "2026-07-10" }));
  assert.ok(!fits({ since: "2026-07-11" }));
  assert.ok(!fits({ until: "2026-07-09" }));
  const can = (search) => K.canCheckHere({ ...K.EMPTY_SEARCH, ...search });
  assert.deepEqual([{}, { words: "@nasa moon" }, { lang: "ja" }, { follows: true }, { words: "cat OR dog" }, { words: "-cat" }, { words: "min_faves:5" }, { words: '"a b"' }].map(can),
    [true, true, false, false, false, true, false, true]);
  assert.ok(fits({ words: '"dark-side cat"' }));
  assert.ok(!fits({ words: '"cat dark-side"' }));
  assert.ok(fits({ words: "cat -dog" }));
  assert.ok(!fits({ words: "cat -vibes" }));
  assert.ok(!fits({ words: "-@night_owl" }));
  assert.ok(fits({ words: "night" })); // the account's name counts too, as in X's search
  assert.equal(K.composeQuery({ words: '-@nasa "a b" -c @bob' }), 'from:bob -from:nasa "a b" -c');
});
test("pictures that are the same look alike, others don't", () => {
  const make = (value, noise = 0) => Array.from({ length: 81 }, (_, i) => [0, 1, 2].map((c) => value(i % 9, Math.floor(i / 9), c) + ((i * 7 + c) % 3 - 1) * noise).concat(255)).flat();
  const waves = (x, y, c) => 128 + 60 * Math.sin(x * 1.3 + y * 0.7) + 40 * Math.cos(y * 1.9 - x) + c * 5;
  const other = (x, y, c) => 128 + 60 * Math.cos(x * 0.6 - y * 1.7) + 40 * Math.sin(y * 0.8 + x * 2) + c * 5;
  assert.ok(K.alike(K.lookOf(make(waves)), K.lookOf(make(waves, 2))));
  assert.ok(!K.alike(K.lookOf(make(waves)), K.lookOf(make(other))));
  assert.ok(!K.alike(K.lookOf(make(waves)), K.lookOf(make((x, y, c) => waves(x, y, c) + (c ? 0 : 60)))));
  assert.equal(K.lookOf(make(() => 20, 1)), null);
});
test("a backup's bookmarks are checked too", () => {
  const post = { id: "5", pass: 2, order: 1.5, last: false, username: "bob", text: "hi", kinds: ["gif", "x"], items: [{ kind: "gif", key: "k", thumb: "https://evil.test/a", seconds: 0, variants: [{ url: "https://video.twimg.com/a.mp4", bitrate: 1, width: 2, height: 3 }, { url: "https://evil.test/a.mp4" }] }, { kind: "photo", key: "p", url: "javascript:1" }] };
  const { memory } = K.readBackup(JSON.stringify({ app: "bookmark-filter", memory: { accounts: { raz: { complete: 3, posts: [post, { id: "x" }, null], tags: { 5: [" #Cats ", "", "cats"], y: ["z"] } }, "../bad": {} }, looks: { k: [1, 2, 3, 4, 5], bad: [1] } } }));
  assert.deepEqual(memory, { accounts: { raz: { complete: 3, tags: { 5: ["cats"] }, posts: [{ ...post, kinds: ["gif"], items: [{ kind: "gif", key: "k", thumb: "", seconds: 0, variants: [post.items[0].variants[0]] }] }] } }, looks: { k: [1, 2, 3, 4, 5] } });
});

test("sorts, and picks videos by length, shape and quality", () => {
  const vid = (seconds, width, height) => ({ kind: "video", key: "v", seconds, variants: [{ url: "a", bitrate: 1, width: 320, height: 180 }, { url: "b", bitrate: 9, width, height }] });
  const posts = [
    { id: "900", username: "b", items: [vid(20, 1920, 1080)] },
    { id: "1000", username: "A", items: [{ kind: "photo", key: "p" }] },
    { id: "800", username: "a", items: [vid(400, 720, 1280), vid(5, 1080, 1080)] },
  ];
  const ids = (sort) => K.sorted(posts, sort).map(({ id }) => id).join();
  assert.equal(ids(""), "900,1000,800");
  assert.equal(ids("oldest"), "800,1000,900");
  assert.equal(ids("postedNew"), "1000,900,800");
  assert.equal(ids("postedOld"), "800,900,1000");
  assert.equal(ids("account"), "1000,800,900");
  assert.equal(ids("longest"), "800,900,1000");
  const fit = (search) => posts.filter(({ items }) => K.videoFits(search, items)).map(({ id }) => id).join();
  assert.equal(fit({}), "900,1000,800");
  assert.equal(fit({ length: "short" }), "900,800");
  assert.equal(fit({ length: "long" }), "800");
  assert.equal(fit({ shape: "wide" }), "900");
  assert.equal(fit({ shape: "tall", sharp: "1080" }), "", "one and the same video has to fit it all");
  assert.equal(fit({ shape: "square", sharp: "1080" }), "800");
  assert.equal(K.needsMemory({ ...K.EMPTY_SEARCH, sort: "oldest" }), true);
  assert.equal(K.sameSearch(K.EMPTY_SEARCH, { ...K.EMPTY_SEARCH, length: "long" }), false);
  assert.equal(K.suggestName({ ...K.EMPTY_SEARCH, type: "video", length: "long" }), "videos, over 3 minutes");
});

test("flipped, recoloured and older looks still count as alike", () => {
  const paint = (at) => Uint8ClampedArray.from({ length: 324 }, (_, i) => (i % 4 === 3 ? 255 : at((i >> 2) % 9, Math.floor((i >> 2) / 9), i % 4)));
  const scene = (x, y, c) => 40 + x * 18 + (y > 4 ? 60 : 0) * (c === 0) + (x * y) % 7 * 5;
  const look = K.lookOf(paint(scene));
  const flipped = K.lookOf(paint((x, y, c) => scene(8 - x, y, c)));
  const other = K.lookOf(paint((x, y, c) => (c === 2 ? 220 : 30) + ((x * 31 + y * 17) % 11) * 9 - (y > 3 ? 30 : 0)));
  assert.equal(look.length, 21);
  assert.equal(K.difference(look, look), 0);
  assert.ok(K.difference(K.mirrored(look), flipped) < 0.3);
  assert.ok(K.difference(look, other) > 0.6);
  assert.equal(K.difference(look.slice(0, 5), look), 0);
  assert.ok(K.alike(look, look.slice(0, 5)));
});

test("the viewer plays a version that suits the screen", () => {
  const upright = [[2160, 3840, 20], [1080, 1920, 8], [720, 1280, 2], [320, 568, 1]].map(([width, height, bitrate]) => ({ url: `${width}`, width, height, bitrate }));
  const wide = upright.map(({ width, height, bitrate }) => ({ url: `${height}`, width: height, height: width, bitrate }));
  const pick = (variants, width, height) => K.variantFor(variants, width, height).url;
  assert.equal(pick(upright, 2416, 1119), "1080"); // never the 720p one, though it would fill it
  assert.equal(pick(wide, 2416, 1119), "1920");
  assert.equal(pick(wide, 3840, 2160), "3840");
  assert.equal(pick(upright, 2416 * 2, 1119 * 2), "2160");
  assert.equal(pick(upright.slice(2), 2416, 1119), "720"); // the best there is
  assert.equal(pick([{ url: "gif", width: 0, height: 0, bitrate: 0 }], 2416, 1119), "gif");
});

test("the quick way of finding alike pictures finds the same ones", () => {
  let x = 7;
  const rnd = (n) => (x = (x * 1103515245 + 12345) & 0x7fffffff) % n;
  const looks = Array.from({ length: 700 }, () => [rnd(2 ** 31) | 0, rnd(2 ** 31) | 0, -rnd(2 ** 31), rnd(2 ** 31) | 0, (rnd(256) << 16) | (rnd(256) << 8) | rnd(256), 1]);
  for (let i = 0; i < 300; i++) { // some with a few bits and a little colour changed
    const [a, b, c, d, colour] = looks[rnd(700)];
    looks.push([a ^ (1 << rnd(32)) ^ (1 << rnd(32)), b ^ (1 << rnd(32)), c ^ (rnd(2) ? 0xfff : 0), d ^ (1 << rnd(32)), Math.min(0xffffff, colour + rnd(23) * 65536 * rnd(2) + rnd(24) * rnd(2))]);
  }
  const slow = new Set();
  looks.forEach((a, i) => looks.forEach((b, j) => j > i && K.alike(a, b) && slow.add(`${i} ${j}`)));
  const quick = new Set();
  K.eachAlike(looks, (a, b) => quick.add(a < b ? `${a} ${b}` : `${b} ${a}`));
  assert.ok(slow.size > 50);
  assert.deepEqual([...quick].sort(), [...slow].sort());
});

