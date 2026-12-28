// Selecting posts in X's own lists, with a Select button under each one's profile picture.
(() => {
  const { mediaFor, known } = globalThis.XKeepPosts;
  const beside = globalThis.XKeepBeside;
  const isList = () => !/\/status\/\d+/.test(location.pathname);

  // Every post of a list can be tagged or have its link copied. On a post's own page it's only the ones
  // with pictures or videos, so that a conversation doesn't get a box beside every reply.
  function wants({ postId }, scope) {
    if (!beside.settled || hasOthers) return null;
    if (isList() || mediaFor(postId, scope).length) return true;
    const post = known(postId);
    return post && !post.quoted ? false : null; // it may still be loading
  }

  // Boxes of an extension that this one can't work together with, such as another version. Two under each
  // profile picture would be a puzzle, so then it's up to that one.
  let hasOthers = false;
  const others = () => !beside.on && Boolean(document.querySelector('[class*="-does-select"]:not(.pk-does-select)'));

  /**
   * Adds the buttons, and keeps adding them. `actions(ids, posts)` lists what can be done with the posts, as
   * in picks.js. `alive()` says whether the extension still is, and `onGone()` hears when it isn't.
   */
  globalThis.XKeepLists = ({ actions, alive, onGone }) => {
    const lists = globalThis.XKeepSelect({
      wants,
      skip: (share) => Boolean(share.closest("[data-xkeep], .pk-floating")), // filtered out, or a copy in the grid
      box: (options) => globalThis.XKeepPicks({ ...options, actions, hint: "Click the box under each post you want. Shift-click picks a whole stretch." }),
      name(button, label) {
        button.title = label;
        button.setAttribute("aria-label", label);
      },
    });
    const posts = globalThis.XKeepSlots.watch(() => {
      if (!alive()) {
        onGone();
        return;
      }
      hasOthers = others();
      lists.scan();
    }, (error) => {
      globalThis.XKeepLook.note("select.failed", error);
      console.warn("[Bookmark Filter & Search]", error);
    }, { attributeFilter: ["data-xkeep"] });
    return {
      soon: posts.soon,
      stop() {
        posts.stop();
        globalThis.XKeepPicks.stop();
        lists.stop();
      },
    };
  };
})();
