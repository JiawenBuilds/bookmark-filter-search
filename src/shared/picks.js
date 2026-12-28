// Which posts are selected, and the box that says so. The extension's own picks.js fills the box.
(() => {
  const { el, floating } = globalThis.XKeepUI;

  /**
   * `find(id)` gives a post that can be selected: { postId, ... }. `order()` lists the ids from top to
   * bottom, for selecting a stretch. `draw(id, on)` shows one as selected or not. `area()` is where the
   * posts are, or null when they're gone. `label` is what the box is called.
   */
  globalThis.XKeepPicked = ({ label, find, order, draw, area }) => {
    const picked = new Map(); // postId -> post, in the order they were picked
    let last = null;
    let panel = null;

    function set(postId, wanted) {
      const post = wanted ? find(postId) : null;
      if (post) picked.set(postId, post);
      else if (!wanted) picked.delete(postId);
      draw(postId, picked.has(postId));
    }

    /** With `through`, everything between this one and the last one picked too. */
    function pick(postId, through = false) {
      const wanted = !picked.has(postId);
      const ids = order();
      const [a, b] = [ids.indexOf(last), ids.indexOf(postId)].sort((x, y) => x - y);
      if (through && a >= 0) for (const id of ids.slice(a, b + 1)) set(id, true);
      else set(postId, wanted);
      last = postId;
    }

    function clear() {
      for (const id of [...picked.keys()]) set(id, false);
      last = null;
    }

    // ---------- the box ----------

    function button(text, run, className = "") {
      const node = el("button", `pk-chip ${className}`, text);
      node.type = "button";
      node.addEventListener("click", () => run(node));
      return node;
    }
    /** A button that selects whatever `ids()` has that isn't selected yet, if there is any. */
    const selectRest = (ids, then) => (ids().some((id) => !picked.has(id) && find(id)) ? [button("Select all shown", () => {
      for (const id of ids()) set(id, true);
      then();
    })] : []);

    /** Shows the box with `parts` in it, under how many are selected. */
    function show(parts) {
      if (!panel) {
        panel = floating("pk-chosen");
        panel.setAttribute("role", "region");
        panel.setAttribute("aria-label", label);
        document.body.append(panel);
      }
      // Redrawing would drop the keyboard's place, so give it back.
      const at = [...panel.querySelectorAll("button")].indexOf(document.activeElement);
      panel.replaceChildren(el("strong", "", picked.size ? `${picked.size.toLocaleString()} selected` : "Select posts"), ...parts);
      if (at >= 0) [...panel.querySelectorAll("button")].at(Math.min(at, panel.querySelectorAll("button").length - 1))?.focus({ preventScroll: true });
      place();
    }
    function hide() {
      panel?.remove();
      panel = null;
    }

    // In the empty part of X's menu on the left, between its last button and your account. Where the
    // window is too small to have one, along the bottom of the posts.
    function place() {
      const wall = panel && area();
      if (!wall) return;
      const boxes = [...document.querySelectorAll("a[href], button")]
        .filter((node) => !node.closest("main, .pk-floating, [role='dialog']"))
        .map((node) => node.getBoundingClientRect())
        .filter(({ width, height, right, bottom, top }) => width && height && right <= wall.left + 2 && bottom > 0 && top < innerHeight)
        .sort((a, b) => a.top - b.top);
      let space = null;
      let reached = 0;
      for (const box of [...boxes, { top: innerHeight, bottom: innerHeight }]) {
        if (reached && box.top - reached > (space ? space.height : 0)) space = { top: reached, height: box.top - reached };
        reached = Math.max(reached, box.bottom);
      }
      const widest = boxes.reduce((a, b) => (b.width > a.width ? b : a), { width: 0 });
      delete panel.dataset.low;
      panel.style.cssText = `left: ${Math.round(widest.left ?? 0)}px; width: ${Math.round(widest.width)}px; top: ${Math.round((space?.top ?? 0) + 16)}px;`;
      if (widest.width >= 170 && space && panel.offsetHeight + 32 <= space.height) return;
      panel.dataset.low = "";
      panel.style.cssText = `left: ${Math.round(wall.left + 8)}px; width: ${Math.round(wall.width - 32)}px; bottom: 8px;`;
    }

    return {
      picked, set, pick, clear, button, selectRest, show, hide, place,
      has: (postId) => picked.has(postId),
      /** Newer details of a post that may be selected. */
      refresh: (post) => picked.has(post.postId) && picked.set(post.postId, post),
      /** Whether the box is on screen. Another extension's view over the posts can hide it. */
      get isShown() { return Boolean(panel?.checkVisibility()); },
    };
  };
})();
