// What the grid has learned about your bookmarks, so it needn't go through the whole list every
// time. Kept in this extension's own storage on this computer, which X's page can't open. It only
// leaves it in a backup you make.
(() => {
  const open = () => new Promise((resolve, reject) => {
    const request = indexedDB.open("bookmark-memory", 2);
    request.onupgradeneeded = ({ oldVersion }) => {
      const db = request.result;
      if (oldVersion < 1) {
        db.createObjectStore("posts", { keyPath: ["account", "id"] }).createIndex("order", ["account", "order"]);
        db.createObjectStore("lists", { keyPath: "account" });
      }
      // Apart from the posts, which are written again every time they're seen.
      db.createObjectStore("tags", { keyPath: ["account", "id"] });
      db.createObjectStore("looks", { keyPath: "key" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  // Opened once, and again if that didn't work or Chrome closed it.
  let database = null;
  const connect = () => (database ??= open().then((db) => {
    db.onclose = () => (database = null);
    return db;
  }, (error) => {
    database = null;
    throw error;
  }));
  let removed = null; // the last bookmark that was forgotten: { post, above }
  let kept = null; // the whole list of one account, for as long as nothing changes it
  async function run(mode, action) {
    const db = await connect();
    if (mode === "readwrite") kept = null;
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(["posts", "lists"], mode);
      let result;
      transaction.oncomplete = () => resolve(result);
      transaction.onerror = transaction.onabort = () => reject(transaction.error);
      action(transaction.objectStore("posts"), transaction.objectStore("lists"), (value) => (result = value));
    });
  }
  const wait = (request) => new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  async function stores(names, mode) {
    const transaction = (await connect()).transaction(names, mode);
    const finished = new Promise((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = transaction.onabort = () => reject(transaction.error);
    });
    return { finished, ...Object.fromEntries(names.map((name) => [name, transaction.objectStore(name)])) };
  }
  const everyId = (account) => IDBKeyRange.bound([account], [account, []]);

  // ---------- looking through what's remembered ----------

  /** The account's bookmarks, newest first, up to where something may be missing. */
  async function listOf(account) {
    if (kept?.account === account) return kept;
    const { posts, lists, tags } = await stores(["posts", "lists", "tags"], "readonly");
    const [all, list, tagged] = await Promise.all([
      wait(posts.index("order").getAll(between(account, -Infinity, Infinity))), wait(lists.get(account)), wait(tags.getAll(everyId(account)))]);
    all.reverse();
    const end = all.findIndex(({ last }) => last);
    const gap = end >= 0 && end < all.length - 1;
    kept = {
      account, gap, total: all.length, posts: gap ? all.slice(0, end + 1) : all, byId: new Map(all.map((post) => [post.id, post])),
      complete: gap ? null : list?.complete ?? null, tags: new Map(tagged.map(({ id, tags: names }) => [id, names])),
    };
    return kept;
  }
  const forShow = ({ id, username, text, items }) => ({ id, username, text, items });

  /** Posts that share a picture, or have one that looks the same. Each group keeps the list's order. */
  function groupCopies(posts, looks) {
    const parent = posts.map((_, i) => i);
    const top = (i) => {
      while (parent[i] !== i) i = parent[i] = parent[parent[i]];
      return i;
    };
    const join = (a, b) => {
      [a, b] = [top(a), top(b)].sort((x, y) => x - y);
      parent[b] = a;
    };
    const byKey = new Map();
    const seen = [];
    posts.forEach(({ items }, i) => {
      for (const { key } of items) {
        if (byKey.has(key)) join(i, byKey.get(key));
        else byKey.set(key, i);
      }
      const look = looks.get(items[0]?.key);
      if (look) seen.push({ i, kind: items[0].kind, look });
    });
    for (const kind of new Set(seen.map((each) => each.kind))) {
      const same = seen.filter((each) => each.kind === kind);
      globalThis.XKeep.eachAlike(same.map(({ look }) => look), (a, b) => join(same[a].i, same[b].i));
    }
    const groups = new Map();
    posts.forEach((post, i) => {
      const first = top(i);
      if (!groups.has(first)) groups.set(first, []);
      groups.get(first).push(post);
    });
    return [...groups.values()];
  }

  const FAR = 0.55; // about one unrelated picture in a thousand gets closer than this
  const MOST_ALIKE = 60;
  /** The posts whose picture looks most like the one given, closest first. */
  function nearest(posts, looks, look) {
    const { difference, mirrored } = globalThis.XKeep;
    const flipped = mirrored(look);
    const near = [];
    for (const post of posts) {
      const other = looks.get(post.items[0]?.key);
      if (!other) continue;
      const away = Math.min(difference(look, other), difference(flipped, other));
      if (away < FAR) near.push([away, post]);
    }
    return near.sort(([a], [b]) => a - b).slice(0, MOST_ALIKE).map(([, post]) => post);
  }

  const between = (account, low, high) => IDBKeyRange.bound([account, low], [account, high], true, true);
  // More than this at once is likelier to be X leaving something out than you removing them. A pass
  // that gets to the end of the list settles it.
  const MOST_AT_ONCE = 40;
  function removeStale(posts, account, pass, low, high, most = Infinity) {
    if (!(low < high)) return;
    const stale = [];
    posts.index("order").openCursor(between(account, low, high)).onsuccess = ({ target: { result: cursor } }) => {
      if (cursor) {
        if (cursor.value.pass !== pass) stale.push(cursor.primaryKey);
        cursor.continue();
      } else if (stale.length <= most) stale.forEach((key) => posts.delete(key));
    };
  }

  // Marked on a post when nothing is known about what comes after it in the list.
  function setLast(posts, account, id, last) {
    posts.get([account, id]).onsuccess = ({ target: { result } }) => result && Boolean(result.last) !== last && posts.put({ ...result, last });
  }

  // A pass goes through the list from the top. Newer passes sort before older ones, and within a
  // pass posts keep the list's order, so what an unfinished pass didn't reach still comes after it.
  const orderOf = (pass, position) => pass - position / 1000;

  globalThis.XKeepMemory = {
    /**
     * found: [{ id, position, username, text, kinds, items }], in the list's order.
     * Returns which of them were known from an earlier pass.
     */
    add: (account, pass, found) => run("readwrite", (posts, lists, done) => {
      const known = [];
      done(known);
      found = [...found].sort((a, b) => a.position - b.position);
      lists.get(account).onsuccess = ({ target }) => {
        const list = target.result ?? { account, complete: null };
        if (list.pass !== pass) Object.assign(list, { pass, reached: Infinity, end: -1, endId: null, run: [] });
        const befores = [];
        let waiting = found.length;
        found.forEach(({ id }, i) => {
          posts.get([account, id]).onsuccess = ({ target: { result } }) => {
            befores[i] = result;
            waiting -= 1;
            if (!waiting) write(list, befores);
          };
        });
      };
      function write(list, befores) {
        found.forEach(({ position, ...post }, i) => {
          const before = befores[i];
          known[i] = Boolean(before && before.pass !== pass);
          if (before?.pass !== pass) list.run = known[i] ? [...(list.run ?? []), before.order].slice(-3) : [];
          // Where this pass has got to, by the previous one's reckoning. Going by three in a row: one
          // on its own may have been far down the list and just been bookmarked again.
          if (list.run?.length === 3) list.reached = Math.min(list.reached, Math.max(...list.run));
          posts.put({ account, pass, order: orderOf(pass, position), ...post, last: before?.pass === pass && Boolean(before.last) });
        });
        // Mark the last post, unless what follows it is known: it and the ones above it have been seen
        // before, next to each other, and it wasn't marked then. A new pass that has only just started
        // still has posts from the one before, and those stay remembered until this pass reaches them.
        const { position, id } = found.at(-1);
        const settled = () => {
          lists.put(list);
          // Posts from before that this pass went by without seeing are no longer bookmarked.
          if (list.reached !== Infinity) removeStale(posts, account, pass, list.reached, orderOf(pass, list.end), MOST_AT_ONCE);
        };
        if (position > list.end) {
          if (list.endId && list.endId !== id) setLast(posts, account, list.endId, false);
          Object.assign(list, { end: position, endId: id });
          let older = false;
          posts.openCursor(everyId(account)).onsuccess = ({ target: { result: cursor } }) => {
            if (cursor) {
              if (cursor.value.pass !== pass) older = true;
              else return cursor.continue();
            }
            if (older) setLast(posts, account, id, false);
            else {
              const [first, second, third] = list.run ?? [];
              if (third < second && second < first && !befores.at(-1)?.last) {
                posts.index("order").count(between(account, third, first)).onsuccess = ({ target }) => setLast(posts, account, id, target.result > 4);
              } else setLast(posts, account, id, true);
            }
            settled();
          };
        } else settled();
      }
    }),
    /** The pass reached the end of the list. */
    finish: (account, pass, position) => run("readwrite", (posts, lists) => {
      const all = between(account, -Infinity, Infinity);
      const beyond = between(account, -Infinity, orderOf(pass, position));
      posts.index("order").count(all).onsuccess = ({ target: { result: total } }) => {
        posts.index("order").count(beyond).onsuccess = ({ target: { result: left } }) => {
          // X sometimes ends a list early. Forgetting a great many at once would be a mistake, then.
          // A pass that only got through about one page, while others are still remembered, hasn't
          // reached the end: a refresh starts the list again from the top.
          const seen = total - left;
          const early = left > 0 && seen <= 20;
          if (!early && left <= Math.max(20, total * 0.05)) removeStale(posts, account, pass, -Infinity, Infinity);
          lists.get(account).onsuccess = ({ target }) => {
            if (!early) lists.put({ ...target.result, account, complete: pass });
          };
        };
      };
    }),
    /**
     * What's known to come after the posts in `near`, of one kind and in the list's order. Stops where
     * something may be missing. With nothing in `near`, from the top.
     */
    recall: (account, kind, near) => run("readonly", (posts, lists, done) => {
      const answer = { posts: [], total: 0, after: 0, complete: null, gap: false, joined: !near.length };
      done(answer);
      lists.get(account).onsuccess = ({ target }) => {
        const { complete = null } = target.result ?? {};
        let gap = false;
        let ended = false; // the post above was marked
        posts.index("order").openCursor(between(account, -Infinity, Infinity), "prev").onsuccess = ({ target: { result: cursor } }) => {
          if (!cursor) {
            answer.complete = gap ? null : complete;
            answer.gap = gap;
            return;
          }
          const { id, username, text, kinds, items, last } = cursor.value;
          if (ended) gap = true;
          ended = Boolean(last);
          answer.total += 1;
          if (near.includes(id)) {
            answer.joined = true;
            answer.posts.length = answer.after = 0;
            gap = false;
          } else if (!gap && answer.joined) {
            answer.after += 1;
            if (kind === "all" || kinds.includes(kind)) answer.posts.push({ id, username, text, items });
          }
          cursor.continue();
        };
      };
    }),
    remove: (account, id) => run("readwrite", (posts) => {
      posts.get([account, id]).onsuccess = ({ target: { result } }) => {
        if (!result) return;
        removed = { post: result, above: null };
        posts.delete([account, id]);
        if (!result.last) return;
        // Its mark moves to the post above it.
        posts.index("order").openCursor(between(account, result.order, Infinity)).onsuccess = ({ target: { result: cursor } }) => {
          if (!cursor) return;
          removed.above = cursor.value.id;
          cursor.update({ ...cursor.value, last: true });
        };
      };
    }),
    /** Undoes the last removal, if it was of this post. Says whether it could. */
    putBack: (account, id) => run("readwrite", (posts, lists, done) => {
      const { post, above } = removed ?? {};
      removed = null;
      done(post?.id === id && post.account === account);
      if (post?.id !== id || post.account !== account) return;
      posts.put(post);
      if (above) setLast(posts, account, above, false);
    }),
    /**
     * Everything that fits a search, straight from memory: all the ids in order, and the first posts.
     * With `dupes`, `copies` says how many posts each one's group has, and which group it's in.
     * With `like`, `from` is the post that's in, for when it isn't remembered: X's search finds those too.
     */
    async search(account, search, first = 180) {
      const { posts, total, gap, complete, tags, byId } = await listOf(account);
      const { checkHere, videoFits, sorted } = globalThis.XKeep;
      const media = ["gif", "video", "photo"].includes(search.type);
      let found = posts.filter(({ id, username, text, kinds, items }) => (search.type === "all" || kinds.includes(search.type))
        && (!media || items.length) && (!search.tag || tags.get(id)?.includes(search.tag)) && videoFits(search, items) && checkHere(search, { postId: id, username, text }));
      const answer = { total, size: posts.length, gap, complete, copies: null, compared: null };
      found = sorted(found, search.sort);
      if (search.dupes || search.like) {
        const { looks } = await stores(["looks"], "readonly");
        const known = new Map((await wait(looks.getAll())).map(({ key, look }) => [key, look]));
        const pictures = found.filter(({ items }) => items.length);
        answer.compared = [pictures.filter(({ items }) => known.has(items[0].key)).length, pictures.length];
        if (search.like) {
          const [id, place] = search.like.split(":");
          const from = byId.get(id) ?? (search.from?.id === id ? search.from : null);
          const look = known.get(from?.items[place]?.key);
          answer.plain = !look;
          // The one it started from comes first, even if it's another of its post's pictures.
          found = look ? [from, ...nearest(pictures.filter((post) => post.id !== id), known, look)] : [];
          return { ...answer, ids: found.map((post) => post.id), posts: found.map(forShow) };
        }
        const groups = groupCopies(pictures, known);
        if (search.dupes === "only") {
          const several = groups.filter(({ length }) => length > 1);
          answer.copies = Object.fromEntries(several.flatMap((group, i) => group.map(({ id }) => [id, [group.length, i]])));
          found = several.flat();
        } else {
          const extra = new Set(groups.flatMap((group) => group.slice(1)));
          found = found.filter((post) => !extra.has(post));
        }
      }
      return { ...answer, ids: found.map(({ id }) => id), posts: found.slice(0, first).map(forShow) };
    },
    async get(account, ids) {
      const { byId } = await listOf(account);
      return ids.map((id) => byId.get(id)).filter(Boolean).map(forShow);
    },
    /** What the filter bar needs to know: how much there is, and which tags. */
    async stats(account) {
      const { posts, total, complete, tags, byId } = await listOf(account);
      const counts = new Map();
      for (const [id, names] of tags) if (byId.has(id)) for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
      return { total, size: posts.length, complete, tags: [...counts].sort(([a, x], [b, y]) => y - x || a.localeCompare(b)) };
    },
    /** Who the bookmarks of one kind are from, most first. */
    async accounts(account, kind, most = 300) {
      const { byId } = await listOf(account);
      const counts = new Map();
      for (const { username, kinds } of byId.values()) {
        if (username !== "i" && (kind === "all" || kinds.includes(kind))) counts.set(username, (counts.get(username) ?? 0) + 1);
      }
      return [...counts].sort(([a, x], [b, y]) => y - x || a.localeCompare(b)).slice(0, most);
    },
    // ---------- tags ----------
    async tagsOf(account, ids) {
      const { tags } = await listOf(account);
      return ids.map((id) => tags.get(id) ?? []);
    },
    /** Every tag there is, most used first, also on posts that haven't been seen in the list yet. */
    async tagNames(account) {
      const counts = new Map();
      for (const names of (await listOf(account)).tags.values()) for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
      return [...counts].sort(([a, x], [b, y]) => y - x || a.localeCompare(b)).map(([name]) => name);
    },
    /** Adds a tag to posts, or takes it off. Says that it's done, as nothing comes back where it isn't. */
    async tag(account, ids, tag, on) {
      const { finished, tags } = await stores(["tags"], "readwrite");
      kept = null;
      for (const id of ids) {
        tags.get([account, id]).onsuccess = ({ target: { result } }) => {
          const names = new Set(result?.tags);
          names[on ? "add" : "delete"](tag);
          if (names.size) tags.put({ account, id, tags: [...names] });
          else tags.delete([account, id]);
        };
      }
      await finished;
      return true;
    },
    /**
     * Gives a tag another name, or takes it off everything. Returns the posts that had it, which of them
     * had the other one as well, and whether any post at all had that already.
     */
    async retag(account, from, to) {
      const { finished, tags } = await stores(["tags"], "readwrite");
      kept = null;
      const had = [];
      const both = [];
      let joined = false;
      tags.openCursor(everyId(account)).onsuccess = ({ target: { result: cursor } }) => {
        if (!cursor) return;
        const also = cursor.value.tags.includes(to);
        joined ||= also;
        if (cursor.value.tags.includes(from)) {
          had.push(cursor.value.id);
          if (also) both.push(cursor.value.id);
          const names = [...new Set(cursor.value.tags.map((name) => (name === from ? to : name)).filter(Boolean))];
          if (names.length) cursor.update({ ...cursor.value, tags: names });
          else cursor.delete();
        }
        cursor.continue();
      };
      await finished;
      return { had, both, joined };
    },
    /** What pictures look like: [[key, look]] */
    async look(entries) {
      const { finished, looks } = await stores(["looks"], "readwrite");
      for (const [key, look] of entries) looks.put({ key, look });
      await finished;
    },
    // ---------- backup ----------
    async dump() {
      const all = await stores(["posts", "lists", "tags", "looks"], "readonly");
      const [posts, lists, tags, looks] = await Promise.all(["posts", "lists", "tags", "looks"].map((name) => wait(all[name].getAll())));
      const accounts = {};
      const of = (account) => (accounts[account] ??= { complete: null, posts: [], tags: {} });
      for (const { account, complete } of lists) of(account).complete = complete ?? null;
      for (const { account, ...post } of posts) of(account).posts.push(post);
      for (const { account, id, tags: names } of tags) of(account).tags[id] = names;
      return { accounts, looks: Object.fromEntries(looks.filter(({ look }) => look).map(({ key, look }) => [key, look])) };
    },
    /** Adds what a backup has to what's here. Returns how many bookmarks that added. */
    async restore({ accounts, looks }) {
      const all = await stores(["posts", "lists", "tags", "looks"], "readwrite");
      kept = null;
      let added = 0;
      for (const [account, { complete, posts, tags }] of Object.entries(accounts)) {
        all.lists.get(account).onsuccess = ({ target: { result: list } }) => {
          // A list that has been gone through to its end since then knows better: whatever it doesn't
          // have is no longer bookmarked.
          if (!(list?.complete && list.complete >= (complete ?? 0))) {
            for (const post of posts) {
              all.posts.get([account, post.id]).onsuccess = ({ target: { result } }) => {
                if (result) return;
                added += 1;
                all.posts.put({ account, ...post });
              };
            }
            all.lists.put({ ...list, account, complete });
          }
        };
        for (const [id, names] of Object.entries(tags)) {
          all.tags.get([account, id]).onsuccess = ({ target: { result } }) => all.tags.put({ account, id, tags: [...new Set([...(result?.tags ?? []), ...names])] });
        }
      }
      for (const [key, look] of Object.entries(looks)) all.looks.put({ key, look });
      await all.finished;
      return added;
    },
    /** Something else wrote to the storage. */
    changed: async () => { kept = null; },
    /** Whether all of these posts are remembered. */
    async has(account, ids) {
      const { byId } = await listOf(account);
      return ids.every((id) => byId.has(id));
    },
    /** How many bookmarks there are, and how many pictures' fingerprints. */
    async count() {
      const { posts, looks } = await stores(["posts", "looks"], "readonly");
      return Promise.all([wait(posts.count()), wait(looks.count())]);
    },
    /** Everything but the tags, which are your own work. */
    async forget() {
      const { finished, ...all } = await stores(["posts", "lists", "looks"], "readwrite");
      kept = removed = null;
      for (const each of Object.values(all)) each.clear();
      await finished;
    },
  };
})();
