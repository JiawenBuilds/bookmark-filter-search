// Your bookmarks in order, for shared/page.js, which runs in the page itself. It gives this what it finds
// X's data with, and takes it off the page again.
(() => {
  globalThis.XKeepReader.more = ({ getStore }) => {
    // X keeps every page of the list it has loaded, each one naming the next. Reading them here means
    // posts you scroll past quickly aren't missed, and needs nothing from X.
    const FIRST_PAGE = /^urt:server:TimelineTimeline:BookmarkTimeline\{.*"cursor":null/;
    const SETTLED = 3000;
    // `whole` is how many of the ids are from pages that are complete, and `size` and `since` say how
    // many there were with the page after those, and for how long.
    let pages = null; // { from, first, next, ids, end, whole, size, since }
    function readList(from) {
      if (!from || from.older) return null;
      const source = from.getSource();
      const read = (key) => {
        const entries = (source.get(key)?.instructions?.__refs ?? []).flatMap((ref) => source.get(ref)?.entries?.__refs ?? []).map((ref) => source.get(ref));
        const bottom = entries.findLast((entry) => entry?.entry_id?.startsWith("cursor-bottom"));
        return {
          ids: entries.map((entry) => entry?.entry_id?.match(/^tweet-(\d+)$/)?.[1]).filter(Boolean),
          cursor: bottom ? source.get(bottom.content?.__ref)?.value : null,
        };
      };
      if (pages?.from !== from || read(pages.first).ids[0] !== pages.ids[0]) {
        const first = pages?.from === from ? pages.first : source.getRecordIDs().find((id) => FIRST_PAGE.test(id));
        if (!first) return null;
        pages = { from, first, next: first, ids: [], end: false, whole: 0 };
      }
      while (pages.next && source.get(pages.next)) {
        const { ids, cursor } = read(pages.next);
        pages.ids.splice(pages.whole, Infinity, ...ids);
        // Without a cursor it's either still being filled in, and read again next time, or the last one:
        // that's once it has stayed the same for a while.
        if (!cursor) {
          if (pages.size !== pages.ids.length) Object.assign(pages, { size: pages.ids.length, since: performance.now() });
          pages.end = performance.now() - pages.since >= SETTLED;
          break;
        }
        pages.end = !ids.length;
        Object.assign(pages, { whole: pages.ids.length, size: null });
        pages.next = pages.end ? null : pages.first.replace('"cursor":null', () => `"cursor":${JSON.stringify(cursor)}`);
      }
      return { source, ...pages };
    }
    function whoAndWhat(source, id) {
      const follow = (record, ...path) => path.reduce((at, key) => source.get(at?.[key]?.__ref), record);
      const post = follow(source.get(`TweetResults:${id}`), "result");
      const inner = post?.tweet?.__ref ? follow(post, "tweet") : post;
      return {
        id,
        username: follow(inner, "core", "user_results", "result", "core")?.screen_name ?? "i",
        text: follow(inner, "details")?.full_text ?? "",
      };
    }
    document.addEventListener("xkeep:list", (event) => {
      const [first, count, most] = String(event.detail).split(" ");
      let answer = null;
      try {
        const from = getStore();
        const list = readList(from);
        if (!list && from && !from.older) answer = { posts: [], total: 0 }; // it can be read, once X loads it
        if (list?.ids.length) {
          const start = list.ids[0] === first ? Number(count) : 0;
          answer = { first: list.ids[0], start, posts: list.ids.slice(start, start + Number(most)).map((id) => whoAndWhat(list.source, id)), total: list.ids.length, end: list.end };
        }
      } catch {
        pages = null;
      }
      document.dispatchEvent(new CustomEvent("xkeep:listed", { detail: JSON.stringify(answer) }));
    });
  };
})();
