// Selecting several posts, in the grid or in X's own lists, and what can be done with them. shared/picks.js
// has the selecting itself, and the box.
(() => {
  const { el, icons } = globalThis.XKeepUI;
  const beside = globalThis.XKeepBeside;
  let using = null; // where something is being selected
  // The other extension's part of the box, where there is one: an empty place, and whether what it does with the
  // selected posts is going on (`busy`), or has something to say about how that went (`stay`).
  let space = null;
  let busy = false;
  let stay = false;
  let number = 0; // of what was last said about the selection, so an older one can't undo it
  const tell = (posts, more = {}) => beside.ask("selection", { number: ++number, posts: posts.map(({ postId, items }) => [postId, items.length]), ...more });

  /**
   * `find`, `order`, `draw` and `area` are as in shared/picks.js, and `shown()` lists the ids on screen,
   * where that isn't all of them. `actions(ids, posts)` lists the buttons, which share a row:
   * { label, icon, run(button) }. With an icon, that's all it shows. `onChange(on)` hears of anything changing.
   */
  globalThis.XKeepPicks = ({ find, order, shown = order, draw, area, actions, onChange = () => {}, hint }) => {
    const picks = globalThis.XKeepPicked({ label: "Selected posts", find, order, draw, area });
    const { picked, button } = picks;
    let on = false; // selecting, even with nothing selected yet
    const active = () => on || picked.size > 0;
    const isElsewhere = () => busy && using !== api; // only one place can be selecting at a time

    function pick(postId, through) {
      if (busy) return;
      picks.pick(postId, through);
      change();
    }

    function toggle(wanted = !active()) {
      if (busy) return;
      on = wanted;
      if (!wanted) picks.clear();
      change();
    }

    /** Something was selected by hand, or let go of. */
    function change() {
      stay = false;
      redraw({ yours: true });
    }

    function buttonFor({ label, icon, run }) {
      const node = button(icon ? "" : label, run, icon ? "pk-bare" : "");
      if (!icon) return node;
      node.append(icons[icon]());
      node.title = label;
      node.setAttribute("aria-label", label);
      return node;
    }

    function redraw(more) {
      if (!area() || isElsewhere()) return;
      if (active() && using !== api) {
        using?.toggle(false);
        using = api;
      }
      onChange(active());
      if (using === api) tell([...picked.values()], more);
      if (!active() && !busy && !stay) {
        remove();
        return;
      }
      const parts = [];
      if (beside.on) parts.push(space ??= globalThis.XKeepSpace("box"));
      if (!busy) {
        if (picked.size) {
          const row = el("div", "pk-chosen-row");
          row.append(...actions([...picked.keys()], [...picked.values()]).map(buttonFor));
          parts.push(row);
        } else if (!stay) parts.push(el("p", "", hint));
        parts.push(...picks.selectRest(shown, change), button(picked.size ? "Clear" : "Done", () => toggle(false)));
      }
      picks.show(parts);
      if (beside.on) sizes.observe(space, { childList: true });
    }
    const sizes = new MutationObserver(() => picks.place());

    function remove() {
      sizes.disconnect();
      picks.hide();
      if (using === api) using = null;
    }

    const api = {
      pick, toggle, redraw, place: picks.place, has: picks.has, refresh: picks.refresh,
      posts: () => [...picked.values()],
      /** These needn't be selected any more, as something has been done with them. */
      drop: (ids) => ids.forEach((id) => picks.has(id) && picks.set(id, false)),
      /** The post is gone from the list. */
      forget(postId) {
        if (picked.delete(postId)) redraw();
      },
      get active() { return active(); },
      get selecting() { return on; },
      get busy() { return busy; },
      get isShown() { return picks.isShown; },
      clear: () => toggle(false),
      /** The posts are gone, so forget everything. */
      end() {
        const was = using === api;
        picks.clear();
        on = false;
        if (was) {
          busy = stay = false;
          tell([], { gone: true });
        }
        remove();
      },
    };
    return api;
  };

  Object.assign(globalThis.XKeepPicks, {
    /** Ends any selecting going on, unless the other extension is still busy with it. */
    leave: () => using?.toggle(false),
    stop: () => using?.end(),
    /** Something about a post that may be selected has changed. */
    redraw: () => using?.redraw(),
    /** The selected posts, for the other extension. */
    chosen: () => using?.posts() ?? [],
    /** What the other extension says about its part of the box. */
    hear({ busy: working, stay: more, drop }) {
      if (!using) return;
      busy = Boolean(working);
      stay = Boolean(more);
      using.drop(drop);
      using.redraw();
    },
    /** The other extension is there, or gone again. */
    besideChanged() {
      if (!beside.on) {
        busy = stay = false;
        space = null;
      }
      using?.redraw();
    },
  });
})();
