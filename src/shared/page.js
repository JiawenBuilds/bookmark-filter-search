// Runs in the page itself. Looks posts up in the data X already keeps there, and hands the media
// links (nothing else) to the content script. It only looks when asked, sends no requests, and
// leaves X's own functions alone. The names used in the page differ for each extension, so that two of
// them can run side by side.
(() => {
  const { collectPosts, expand, more } = globalThis.XKeepReader;
  delete globalThis.XKeepReader;

  function publish(posts) {
    document.dispatchEvent(new CustomEvent("xkeep:posts", { detail: JSON.stringify(posts) }));
  }

  // ---------- X's in-page store ----------

  let store = null;
  let searched = -Infinity;
  // Finding the store means walking X's component tree, so a failed search isn't repeated at once.
  function getStore(fresh) {
    if ((store && !fresh) || performance.now() - searched < 1000) return store;
    searched = performance.now();
    const found = findStore();
    if (found) store = found;
    return store;
  }

  function olderStore({ getState }) {
    const toPost = (id, depth = 0) => {
      const post = getState().entities.tweets.entities[id];
      if (!post) return null;
      return {
        __typename: "Tweet",
        rest_id: id,
        legacy: { full_text: "", extended_entities: post.extended_entities ?? { media: [] } },
        quoted_status_result: post.quoted_status && depth === 0 ? toPost(String(post.quoted_status), 1) : null,
      };
    };
    return { older: true, toPost };
  }

  function findStore() {
    // A profile's photo tab has pictures that link to posts, and no posts.
    const from = [...document.querySelectorAll("article"), document.querySelector('main a[href*="/status/"][href*="/photo/"], main a[href*="/status/"][href*="/video/"]')];
    for (const article of from) {
      for (let node = article; node; node = node.parentElement) {
        const key = Object.keys(node).find((name) => name.startsWith("__reactFiber$"));
        if (!key) continue;
        for (let fiber = node[key]; fiber; fiber = fiber.return) {
          const props = fiber.memoizedProps;
          for (const candidate of [props?.value, props?.value?.environment, props?.environment]) {
            if (typeof candidate?.getStore === "function") return candidate.getStore();
          }
          // X's older design keeps everything in one state object instead.
          for (const candidate of [props?.value, props?.store, props?.value?.store]) {
            if (typeof candidate?.getState === "function" && candidate.getState()?.entities?.tweets) return olderStore(candidate);
          }
        }
        break;
      }
    }
    return null;
  }

  const listsMedia = (post) => Boolean(
    post && (post.media_entities2 || post.legacy?.extended_entities || listsMedia(post.result) || listsMedia(post.tweet)),
  );

  function readFromStore(postId, thorough) {
    if (lookUp(getStore(), postId, thorough)) return;
    // X builds a new store when you switch accounts.
    const before = store;
    if (before && getStore(true) !== before) lookUp(store, postId, thorough);
  }

  function lookUp(from, postId, thorough) {
    if (!from) return false;
    if (from.older) {
      const post = from.toPost(postId);
      if (post) share(postId, post);
      return Boolean(post);
    }
    const source = from.getSource();
    let recordId = [`TweetResults:${postId}`, btoa(`Tweet:${postId}`)].find((id) => source.get(id));
    if (!recordId && thorough) {
      recordId = source.getRecordIDs().find((id) => {
        const record = source.get(id);
        return record?.rest_id === postId && /^Tweet/.test(record.__typename ?? "");
      });
    }
    const post = recordId && expand(source, recordId);
    if (post) share(postId, post);
    return Boolean(post);
  }

  function share(postId, post) {
    const posts = collectPosts(post);
    // Say so when a post is known to have no media, so nobody keeps asking.
    if (listsMedia(post)) posts[postId] ??= { items: [], quoted: null, kinds: [] };
    if (Object.keys(posts).length) publish(posts);
  }

  // What an extension's own script put there for the page, if it has one, reads the same store.
  more?.({ getStore });

  document.addEventListener("xkeep:need", (event) => {
    const [postId, thorough] = String(event.detail).split(" ");
    if (!/^\d+$/.test(postId)) return;
    try {
      readFromStore(postId, Boolean(thorough));
    } catch {
      store = null; // X changed something; the content script has other fallbacks.
    }
  });
})();
