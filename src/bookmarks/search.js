// The rules for searches, tags, what's remembered, and pictures that look alike.
(() => {
  const { isAllowedMediaUrl, isObject, isoDay, openBackup, photoFromUrl, postDate, sameKind, shortSide } = globalThis.XKeep;

  // ---------- bookmark searches ----------

  // X's bookmark search takes the same codes as its main search. There's no working code for
  // GIFs, but "media that is neither a photo nor a video" finds exactly those.
  const TYPE_CODES = {
    gif: "filter:media -filter:images -filter:videos",
    video: "filter:native_video",
    photo: "filter:images",
    text: "-filter:media",
  };
  // X finds nothing for dates on their own. "Has media or doesn't" matches every post, which is
  // enough to make them work.
  const ANY_POST = "(filter:media OR -filter:media)";

  // `when` is a rolling range, so a saved search for the past week keeps moving. since and until
  // are fixed days. Dates are when the post was written; X doesn't say when it was bookmarked.
  const EMPTY_SEARCH = { words: "", type: "all", when: "", since: "", until: "", lang: "", follows: false, links: false, replies: false, hideSaved: false, tag: "", dupes: "", sort: "", length: "", shape: "", sharp: "", like: "" };
  const WHEN = { week: ["Past week", 7], month: ["Past month", 30], year: ["Past year", 365] };

  // What only works with what's remembered: X knows nothing about these. `like` is a picture to find
  // others like, as its post's id and its place in the post: "123:0".
  const MEMORY_ONLY = { tag: "", dupes: "", sort: "", length: "", shape: "", sharp: "", like: "" };
  const SORTS = { oldest: "Oldest bookmarks first", postedNew: "Newest posts first", postedOld: "Oldest posts first", account: "By account, most saved first", longest: "Longest videos first", shuffle: "Shuffled" };
  const VIDEO_FILTERS = {
    length: { short: ["Under 30 seconds", ({ seconds }) => seconds > 0 && seconds < 30], medium: ["30 seconds to 3 minutes", ({ seconds }) => seconds >= 30 && seconds <= 180], long: ["Over 3 minutes", ({ seconds }) => seconds > 180] },
    shape: { tall: ["Upright", ({ width, height }) => height > width * 1.05], square: ["Square", ({ width, height }) => width && Math.abs(width / height - 1) <= 0.05], wide: ["Wide", ({ width, height }) => width > height * 1.05] },
    sharp: { 720: ["720p or better", ({ width, height }) => Math.min(width, height) >= 720], 1080: ["1080p or better", ({ width, height }) => Math.min(width, height) >= 1080], 2160: ["4K", ({ width, height }) => Math.min(width, height) >= 2160] },
  };
  const bestVariant = (variants) => [...variants].sort((a, b) => b.bitrate - a.bitrate)[0];
  const wantsVideo = (search) => Object.keys(VIDEO_FILTERS).some((name) => VIDEO_FILTERS[name][search[name]]);
  /** Whether one of a post's videos fits the length, shape and quality asked for. */
  function videoFits(search, items) {
    const tests = Object.keys(VIDEO_FILTERS).map((name) => VIDEO_FILTERS[name][search[name]]?.[1]).filter(Boolean);
    return !tests.length || items.some(({ kind, seconds, variants }) => {
      if (kind !== "video") return false;
      const { width, height } = bestVariant(variants);
      return tests.every((test) => test({ seconds, width, height }));
    });
  }
  /**
   * The lightest version of a video that looks just as good in a space this big, in the screen's own
   * pixels. Never under 1080p where there is one: the smaller versions are also more compressed.
   */
  function variantFor(variants, width, height) {
    const best = bestVariant(variants);
    if (!variants.every((variant) => variant.width && variant.height)) return best;
    const enough = (variant) => shortSide(variant) >= Math.min(1080, shortSide(best))
      && variant.width >= Math.min(width, (height * variant.width) / variant.height) * 0.9; // a tenth larger than life can't be told apart
    return variants.filter(enough).sort((a, b) => a.width - b.width || a.bitrate - b.bitrate)[0] ?? best;
  }
  /** `posts` in another order. They come newest bookmark first. */
  function sorted(posts, sort) {
    const newer = (a, b) => b.id.length - a.id.length || (a.id < b.id ? 1 : -1); // ids count up over time
    const longest = ({ items }) => Math.max(0, ...items.map(({ kind, seconds }) => (kind === "video" ? seconds : 0)));
    if (sort === "oldest") return [...posts].reverse();
    if (sort === "postedNew") return [...posts].sort(newer);
    if (sort === "postedOld") return [...posts].sort((a, b) => newer(b, a));
    if (sort === "longest") return posts.map((post) => [longest(post), post]).sort(([a], [b]) => b - a).map(([, post]) => post);
    if (sort === "shuffle") {
      const mixed = [...posts];
      for (let i = mixed.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [mixed[i], mixed[j]] = [mixed[j], mixed[i]];
      }
      return mixed;
    }
    if (sort !== "account") return posts;
    const groups = new Map();
    for (const post of posts) {
      const name = post.username.toLowerCase();
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name).push(post);
    }
    return [...groups].sort(([a, x], [b, y]) => y.length - x.length || a.localeCompare(b)).flatMap(([, group]) => group);
  }

  // X's own codes, a few of which are older than the usual ones (in = Indonesian, iw = Hebrew).
  const LANGUAGES = {
    ar: "Arabic", zh: "Chinese", nl: "Dutch", en: "English", tl: "Filipino", fr: "French", de: "German",
    iw: "Hebrew", hi: "Hindi", in: "Indonesian", it: "Italian", ja: "Japanese", ko: "Korean", fa: "Persian",
    pl: "Polish", pt: "Portuguese", ru: "Russian", es: "Spanish", sv: "Swedish", th: "Thai", tr: "Turkish",
    uk: "Ukrainian", vi: "Vietnamese",
  };

  const isDay = (text) => /^20\d\d-\d\d-\d\d$/.test(text ?? "") && !Number.isNaN(Date.parse(text));
  // Reckoned in UTC throughout, so no time zone or change of the clocks can make it another day.
  const dayAfter = (day) => new Date(Date.parse(day) + 86_400_000).toISOString().slice(0, 10);
  function dayRange({ when, since, until }, now = new Date()) {
    if (WHEN[when]) {
      const from = new Date(now);
      from.setDate(from.getDate() - WHEN[when][1]);
      return { since: isoDay(from), until: "" };
    }
    const range = { since: isDay(since) ? since : "", until: isDay(until) ? until : "" };
    return range.since && range.until && range.since > range.until
      ? { since: range.until, until: range.since } : range;
  }

  // Words, "exact phrases", @accounts, and a minus sign in front of any of those to leave it out.
  function readWords(words) {
    return [...(words ?? "").matchAll(/(-?)"([^"]+)"|(\S+)/g)].map(([whole, minus, phrase, word]) => {
      if (phrase !== undefined) return { whole, not: minus === "-", text: phrase.trim().replace(/\s+/g, " ") };
      const [, not, rest] = word.match(/^(-?)(.+)$/);
      const account = rest.match(/^@(\w{1,15})$/)?.[1];
      return { whole, not: not === "-", ...(account ? { account } : { text: rest }), plain: true };
    });
  }

  function composeQuery({ words = "", type = "all", lang = "", ...more }, now) {
    const accounts = [];
    const rest = [];
    for (const { whole, not, account } of readWords(words)) {
      if (account && !not) accounts.push(`from:${account}`);
      else rest.push(account ? `-from:${account}` : whole);
    }
    const from = accounts.length > 1 ? `(${accounts.join(" OR ")})` : accounts[0];
    const { since, until } = dayRange(more, now);
    const parts = [from, ...rest, TYPE_CODES[type], more.follows && "filter:follows",
      more.links && "filter:links", more.replies && "filter:replies", LANGUAGES[lang] && `lang:${lang}`].filter(Boolean);
    if ((since || until) && !TYPE_CODES[type]) parts.push(ANY_POST);
    if (since) parts.push(`since:${since}`);
    if (until) parts.push(`until:${dayAfter(until)}`); // X stops before that day, and "To" includes it
    return parts.join(" ");
  }

  // X's bookmark search leaves out older bookmarks, so the grid checks those itself. That works for
  // the kind of post, words, accounts and dates, but not for X's own codes or for what a post
  // doesn't show, such as whether you follow its author.
  const canCheckHere = (search) => !search.lang && !search.follows && !search.links && !search.replies
    && readWords(search.words).every(({ plain, account, text }) => !plain || account || !(/^or$/i.test(text) || /[:"()]/.test(text)));
  const needsMemory = (search) => Object.keys(MEMORY_ONLY).some((name) => search[name]);
  function checkHere(search, { postId, username, text }, now) {
    const parts = readWords(search.words);
    const name = String(username).toLowerCase();
    const accounts = parts.filter(({ account, not }) => account && !not);
    if (accounts.length && !accounts.some(({ account }) => account.toLowerCase() === name)) return false;
    const inPost = `@${name} ${text}`.toLowerCase().replace(/\s+/g, " ");
    if (parts.some(({ account, not }) => account && not && account.toLowerCase() === name)) return false;
    if (parts.some((part) => part.text && inPost.includes(part.text.toLowerCase()) === part.not)) return false;
    const { since, until } = dayRange(search, now);
    if (!since && !until) return true;
    const day = isoDay(postDate(postId));
    return (!since || day >= since) && (!until || day <= until);
  }

  const sameSearch = (a, b) => composeQuery(a).toLowerCase() === composeQuery(b).toLowerCase()
    && Boolean(a.hideSaved) === Boolean(b.hideSaved) && Object.keys(MEMORY_ONLY).every((name) => (a[name] ?? "") === (b[name] ?? ""));

  function describeDates(search) {
    if (WHEN[search.when]) return WHEN[search.when][0];
    const { since, until } = dayRange(search);
    const show = (day) => new Date(`${day}T12:00`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
    if (since && until) return since === until ? show(since) : `${show(since)} \u2013 ${show(until)}`;
    return since ? `Since ${show(since)}` : until ? `Until ${show(until)}` : "";
  }

  /** `saved` is what leaving out saved posts is called, see leaveOut in filter.js. */
  function suggestName(search, saved = "") {
    const kind = { gif: "GIFs", video: "videos", photo: "photos", text: "text posts" }[search.type];
    const main = [(search.words ?? "").trim().replace(/\s+/g, " "), kind].filter(Boolean).join(" ");
    // Names are at most 40 characters; drop whole parts rather than cutting one short.
    const parts = [main, search.tag && `#${search.tag}`, search.dupes === "only" && "copies", search.dupes === "hide" && "no copies", ...Object.keys(VIDEO_FILTERS).map((name) => VIDEO_FILTERS[name][search[name]]?.[0].toLowerCase()), search.follows && "people I follow", search.links && "links", search.replies && "replies", search.hideSaved && saved,
      LANGUAGES[search.lang], describeDates(search), SORTS[search.sort]?.toLowerCase()].filter(Boolean);
    while (parts.length > 1 && parts.join(", ").length > 40) parts.pop();
    return parts.join(", ").slice(0, 40);
  }

  // ---------- pictures that look alike ----------

  // Someone else's upload of the same picture has another address and is compressed differently, but
  // it gets lighter and darker in the same places. A look is 128 such comparisons on a 9 by 9
  // version, followed by the average colour. Null for pictures too plain to tell apart.
  // After that come the average colours of a 4 by 4 grid. Looks from before 1.24 don't have those.
  const LOOK_SIZE = 5;
  const FULL_LOOK_SIZE = LOOK_SIZE + 16;
  function lookOf(pixels) {
    const grey = Array.from({ length: 81 }, (_, i) => pixels[i * 4] * 0.3 + pixels[i * 4 + 1] * 0.59 + pixels[i * 4 + 2] * 0.11);
    const mean = grey.reduce((sum, v) => sum + v, 0) / 81;
    if (Math.sqrt(grey.reduce((sum, v) => sum + (v - mean) ** 2, 0) / 81) < 8) return null;
    const look = [0, 0, 0, 0];
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const bit = y * 8 + x;
        const at = y * 9 + x;
        if (grey[at] > grey[at + 1]) look[bit >> 5] |= 1 << (bit & 31);
        if (grey[at] > grey[at + 9]) look[2 + (bit >> 5)] |= 1 << (bit & 31);
      }
    }
    const everywhere = Array.from({ length: 81 }, (_, i) => i);
    const averageOf = (places) => {
      const [r, g, b] = [0, 1, 2].map((c) => Math.round(places.reduce((sum, i) => sum + pixels[i * 4 + c], 0) / places.length));
      return (r << 16) | (g << 8) | b;
    };
    // Which of the four stretches of nine a row or column is in. The middle one is in two, evenly.
    const inPart = (at, part) => at >= part * 2.25 - 0.5 && at <= (part + 1) * 2.25 - 0.5;
    const cells = Array.from({ length: 16 }, (_, cell) => averageOf(everywhere.filter((i) => inPart(i % 9, cell % 4) && inPart(Math.floor(i / 9), cell >> 2))));
    return [...look, averageOf(everywhere), ...cells];
  }
  function bits(n) {
    n -= (n >>> 1) & 0x55555555;
    n = (n & 0x33333333) + ((n >>> 2) & 0x33333333);
    return (((n + (n >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
  }
  const FEW_BITS = 9;
  const NEAR_COLOUR = 22;
  /** Calls back with each two of these looks that are alike, by their places in the list. */
  function eachAlike(looks, callback) {
    // In order of how red they are, so each needs comparing with only the few beside it.
    const red = (look) => (look[4] >> 16) & 255;
    const order = looks.map((_, i) => i).sort((a, b) => red(looks[a]) - red(looks[b]));
    const rows = new Int32Array(order.length * LOOK_SIZE);
    order.forEach((place, i) => rows.set(looks[place].slice(0, LOOK_SIZE), i * LOOK_SIZE));
    for (let a = 0; a < rows.length; a += LOOK_SIZE) {
      const [a0, a1, a2, a3, colour] = rows.subarray(a, a + LOOK_SIZE);
      const [r, g, b] = [(colour >> 16) & 255, (colour >> 8) & 255, colour & 255];
      for (let at = a + LOOK_SIZE; at < rows.length; at += LOOK_SIZE) {
        const other = rows[at + 4];
        if (((other >> 16) & 255) - r >= NEAR_COLOUR) break;
        if (Math.abs(((other >> 8) & 255) - g) >= NEAR_COLOUR || Math.abs((other & 255) - b) >= NEAR_COLOUR) continue;
        let different = bits(rows[at] ^ a0);
        if (different > FEW_BITS) continue;
        different += bits(rows[at + 1] ^ a1);
        if (different > FEW_BITS) continue;
        different += bits(rows[at + 2] ^ a2) + bits(rows[at + 3] ^ a3);
        if (different <= FEW_BITS) callback(order[a / LOOK_SIZE], order[at / LOOK_SIZE]);
      }
    }
  }
  function alike(a, b) {
    let different = 0;
    for (let i = 0; i < 4; i++) {
      different += bits(a[i] ^ b[i]);
      if (different > FEW_BITS) return false;
    }
    return [16, 8, 0].every((shift) => Math.abs(((a[4] >> shift) & 255) - ((b[4] >> shift) & 255)) < NEAR_COLOUR);
  }

  const farApart = (a, b) => Math.hypot(((a >> 16) & 255) - ((b >> 16) & 255), ((a >> 8) & 255) - ((b >> 8) & 255), (a & 255) - (b & 255));
  /** What the picture looks like in a mirror. Uploads are often flipped. */
  function mirrored(look) {
    const other = [0, 0, 0, 0];
    for (let bit = 0; bit < 64; bit++) {
      const across = (look[bit >> 5] >>> (bit & 31)) & 1;
      const down = (look[2 + (bit >> 5)] >>> (bit & 31)) & 1;
      const to = bit ^ 7; // the same row, from the other side
      if (!across) other[to >> 5] |= 1 << (to & 31);
      if (down) other[2 + (to >> 5)] |= 1 << (to & 31);
    }
    const cells = look.slice(LOOK_SIZE);
    return [...other, look[4], ...cells.map((_, i) => cells[i ^ 3])];
  }
  /** How different two pictures look: 0 for the same, about 1 for ones with nothing in common. */
  function difference(a, b) {
    let shapes = 0;
    for (let i = 0; i < 4; i++) shapes += bits(a[i] ^ b[i]);
    let colours = farApart(a[4], b[4]) * 1.5;
    if (a.length === FULL_LOOK_SIZE && b.length === FULL_LOOK_SIZE) {
      colours = 0;
      for (let i = LOOK_SIZE; i < FULL_LOOK_SIZE; i++) colours += farApart(a[i], b[i]) / 16;
    }
    return (shapes / 64 + Math.min(1.5, colours / 120)) / 2;
  }

  // ---------- backup ----------

  const cleanTag = (tag) => String(tag ?? "").replace(/[\u0000-\u001f#,]+/g, " ").trim().replace(/\s+/g, " ").toLowerCase().slice(0, 30);

  // The remembered bookmarks in a backup, checked the same way.
  function readMemory(memory) {
    const isId = (id) => /^\d{1,20}$/.test(id);
    const isName = (name) => /^\w{1,15}$/.test(name);
    const number = (value) => (Number.isFinite(value) && value >= 0 ? value : 0);
    const kindsOf = ["gif", "video", "photo", "text"];
    const readItem = (item) => {
      if (!isObject(item) || !/^[\w-]{1,80}$/.test(item.key)) return null;
      const thumb = isAllowedMediaUrl(item.thumb) ? item.thumb : "";
      if (item.kind === "photo") return photoFromUrl(item.url);
      const variants = (Array.isArray(item.variants) ? item.variants : []).filter((variant) => isAllowedMediaUrl(variant?.url))
        .map(({ url, bitrate, width, height }) => ({ url, bitrate: number(bitrate), width: number(width), height: number(height) }));
      return ["gif", "video"].includes(item.kind) && variants.length ? { kind: item.kind, key: item.key, thumb, seconds: number(item.seconds), variants } : null;
    };
    const accounts = {};
    for (const [account, from] of Object.entries(isObject(memory?.accounts) ? memory.accounts : {})) {
      if (!isName(account) || !isObject(from)) continue;
      const posts = (Array.isArray(from.posts) ? from.posts : [])
        .filter((post) => isObject(post) && typeof post.id === "string" && isId(post.id) && Number.isFinite(post.pass) && Number.isFinite(post.order))
        .map((post) => ({
          id: post.id, pass: post.pass, order: post.order, last: Boolean(post.last),
          username: isName(post.username) ? post.username : "i", text: String(post.text ?? "").slice(0, 30_000),
          kinds: (Array.isArray(post.kinds) ? post.kinds : []).filter((kind) => kindsOf.includes(kind)),
          items: (Array.isArray(post.items) ? post.items : []).map(readItem).filter(Boolean),
        }));
      const tags = Object.fromEntries(Object.entries(isObject(from.tags) ? from.tags : {})
        .map(([id, list]) => [id, [...new Set((Array.isArray(list) ? list : []).map(cleanTag).filter(Boolean))]])
        .filter(([id, list]) => isId(id) && list.length));
      accounts[account] = { complete: Number.isFinite(from.complete) ? from.complete : null, posts, tags };
    }
    const looks = Object.fromEntries(Object.entries(isObject(memory?.looks) ? memory.looks : {})
      .filter(([key, look]) => /^[\w-]{1,80}$/.test(key) && Array.isArray(look) && [LOOK_SIZE, FULL_LOOK_SIZE].includes(look.length) && look.every((n) => Number.isInteger(n))));
    return { accounts, looks };
  }

  const readSearches = (searches) => (Array.isArray(searches) ? searches : [])
    .filter((search) => typeof search?.id === "string" && typeof search.name === "string" && search.name.trim())
    .map((search) => ({ words: "", type: "all", ...sameKind(EMPTY_SEARCH, search), id: search.id, name: search.name.trim().slice(0, 40) }))
    .filter((search) => (search.type === "all" || Object.hasOwn(TYPE_CODES, search.type)) && !sameSearch(search, EMPTY_SEARCH));

  // Takes only what this extension would have written itself, or the version with more features that it
  // comes from. So a damaged or edited file can't put anything odd into storage.
  function readBackup(text) {
    const file = openBackup(text);
    return {
      holds: isObject(file.memory) || Array.isArray(file.searches) ? ["bookmarks"] : [],
      searches: readSearches(file.searches),
      memory: readMemory(file.memory),
    };
  }

  Object.assign(globalThis.XKeep, {
    composeQuery, canCheckHere, checkHere, sameSearch, suggestName, describeDates, needsMemory, cleanTag, lookOf, alike, eachAlike, mirrored, difference,
    EMPTY_SEARCH, LANGUAGES, WHEN, MEMORY_ONLY, SORTS, VIDEO_FILTERS, wantsVideo, videoFits, variantFor, sorted, readBackup,
  });
})();
