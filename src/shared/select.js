// Selecting posts on any page of X, with a Select button under each one's profile picture. Everything is
// selected by hand: this never scrolls or loads anything.
(() => {
  const { identify, mediaFor } = globalThis.XKeepPosts;
  const { shareSlots, rowOf, build, setIcon, tidy } = globalThis.XKeepSlots;
  // X can load what's in a post after showing it, without changing the page again. So for a while,
  // posts there's no answer about yet are looked at again.
  const LOOK_FOR = 20_000;

  /**
   * `wants(target, scope, share)` says whether a post gets the button, or null while that isn't known.
   * `skip(share)` says which posts to leave as they are. `box(options)` makes the box for what's selected, see
   * the extension's own picks.js. `name(button, label)` says what the button is called now.
   */
  globalThis.XKeepSelect = ({ wants, skip, box, name }) => {
    const seen = new Map(); // postId -> { post, top }, for the posts that went by on this page
    let path = "";
    let fuller = false; // a selected post turned out to have more files

    // ---------- the buttons ----------

    const unsure = new WeakMap(); // article -> { postId, since }
    let again = null;
    /** Gives every post that should have one its button, and takes away the others. */
    function scan() {
      tidy();
      let loading = false;
      const alone = location.pathname.match(/\/status\/(\d+)/)?.[1]; // the post this page is about, if it's about one
      for (const { share, design } of shareSlots(skip)) {
        const row = rowOf(share, design);
        const scope = share.closest("article");
        const target = scope && identify(scope);
        // There's nothing to select a post along with on its own page, nor under a photo filling the window.
        const can = Boolean(target) && target.postId !== alone
          && !(alone && row.getBoundingClientRect().left - scope.getBoundingClientRect().left < 30); // no room beside it either
        const wanted = can ? wants(target, scope, share) : false;
        if (wanted === null) {
          if (unsure.get(scope)?.postId !== target.postId) unsure.set(scope, { postId: target.postId, since: Date.now() });
          loading ||= Date.now() - unsure.get(scope).since < LOOK_FOR;
        }
        let slot = row.querySelector(":scope > .pk-does-select");
        if (!wanted) {
          slot?.remove();
          continue;
        }
        if (slot?.ownPost === target.postId) continue; // dealt with last time, as most of them were
        slot ??= build(share, design, "select", (event) => press(event, scope));
        if (!slot) continue;
        slot.ownPost = target.postId;
        drawButton(slot);
        if (slot.parentElement !== row) row.prepend(slot);
      }
      if (loading) {
        again ??= setTimeout(() => {
          again = null;
          scan();
        }, 1000);
      }
    }
    function drawButton(slot) {
      const on = picks.has(slot.ownPost);
      setIcon(slot, on ? "tick" : "box");
      name(slot.ownButton, on ? "Selected" : "Select");
      slot.ownButton.classList.toggle("pk-active", on);
      slot.ownButton.setAttribute("aria-pressed", String(on));
    }

    // ---------- the posts ----------

    const slots = () => [...document.querySelectorAll(".pk-does-select")].filter((slot) => slot.ownPost && slot.checkVisibility());
    function read(slot) {
      const scope = slot.closest("article");
      const target = identify(scope);
      return target?.postId === slot.ownPost ? { ...target, items: mediaFor(target.postId, scope, { insist: true }) } : null;
    }

    // X takes posts out of the page as you scroll, so remember where they were. Their files can arrive
    // after the post does, so those are read again, but X letting go of a post doesn't lose them.
    function look() {
      if (path !== location.pathname) seen.clear();
      path = location.pathname;
      const now = slots();
      for (const slot of now) {
        const top = slot.getBoundingClientRect().top + scrollY;
        const old = seen.get(slot.ownPost)?.post;
        const fresh = read(slot);
        const post = old && !(fresh?.items.length >= old.items.length) ? old : fresh;
        if (!post) continue;
        seen.set(slot.ownPost, { post, top });
        if (old && picks.refresh(post) && post.items.length > old.items.length) fuller = true;
      }
      return now;
    }

    const picks = box({
      find: (postId) => seen.get(postId)?.post,
      order() {
        look();
        return [...seen].sort(([, a], [, b]) => a.top - b.top).map(([id]) => id);
      },
      shown: () => [...new Set(look().map(({ ownPost }) => ownPost))],
      draw(postId) {
        for (const slot of document.querySelectorAll(".pk-does-select")) if (slot.ownPost === postId) drawButton(slot);
      },
      area: () => (slots()[0]?.closest("article") ?? document.querySelector("main") ?? document.body).getBoundingClientRect(),
      onChange(on) {
        if (on === marking) return;
        marking = on;
        (on ? addEventListener : removeEventListener)("keydown", onKey, true);
        (on ? addEventListener : removeEventListener)("resize", picks.place);
        (on ? addEventListener : removeEventListener)("scroll", lookSoon, { passive: true });
        if (on) changes.observe(document.body, { childList: true, subtree: true });
        else changes.disconnect();
      },
    });
    let marking = false;

    /** Selects a post, or takes it out again. With Shift, everything since the last one too. */
    function press(event, scope) {
      const target = !picks.busy && identify(scope);
      if (!target) return;
      const post = { ...target, items: mediaFor(target.postId, scope, { insist: true }) };
      look();
      seen.set(post.postId, { top: seen.get(post.postId)?.top ?? scrollY, post });
      picks.pick(post.postId, event.shiftKey);
    }

    let waiting = null;
    function lookSoon() {
      waiting ??= setTimeout(() => {
        waiting = null;
        if (!marking) return;
        look();
        if (fuller) picks.redraw();
        fuller = false;
      }, 200);
    }
    const changes = new MutationObserver(lookSoon); // files arriving shows in the page

    function onKey(event) {
      if (event.key !== "Escape" || picks.busy || !picks.isShown) return;
      // It may be meant for something else that's open, or for what's being written.
      if (document.querySelector("[role='dialog'], [role='menu']") || event.target.closest?.("input, textarea, [contenteditable]:not([contenteditable='false'])")) return;
      picks.clear();
      event.preventDefault();
      event.stopPropagation();
    }

    return {
      scan,
      /** Takes the buttons away. What was selected has to be let go of first. */
      stop() {
        clearTimeout(again);
        for (const slot of document.querySelectorAll(".pk-does-select")) slot.remove();
      },
    };
  };
})();
