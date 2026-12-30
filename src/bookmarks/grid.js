// The grid: a wall of tiles laid over X's list. It only draws what filter.js hands it, and says
// when it is running low so more can be loaded behind it.
(() => {
  const ui = globalThis.XKeepUI;
  const { icons } = ui;
  const NAMES = { photo: "Photo", video: "Video", gif: "GIF" };

  function el(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  }
  const smallest = (item) => item.variants.at(-1).url;
  const linkTo = ({ username, postId }) => `https://x.com/${username}/status/${postId}`;
  const length = (seconds) => {
    const s = Math.round(seconds);
    return s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : "";
  };

  // Over X's list, but under X's own menus and messages, which can reach across it. X's older design
  // keeps those in one place inside the page; in the newer one, grid.css's numbers are enough.
  function putUnderMenus(node) {
    const layers = document.getElementById("layers");
    node.toggleAttribute("data-inside", Boolean(layers));
    if (layers) layers.before(node);
    else document.body.append(node);
  }

  // An empty place for what the other extension adds, where there is one. All it says to the page is which
  // post and file it's for. See beside.js.
  function space(kind, postId = "", index = 0) {
    const node = el("span", { className: "pk-space" });
    Object.assign(node.dataset, { postSpace: kind, post: postId, file: String(index) });
    return node;
  }
  globalThis.XKeepSpace = space;

  // ---------- scrolling with the middle button ----------

  // What Chrome does with the middle button on Windows: press and let go to keep scrolling, or hold it and
  // drag. On a post, that button opens it in another tab, so this starts in the empty spaces around them.
  // It's done here because Chrome's own won't start from beside or above the grid, or before there's
  // anything to scroll. It also waits at the end once it's reached, and none of it counts as you scrolling,
  // so nothing more would be loaded. Having it here, it works on every system.
  const STILL = 15; // this close to where it started, nothing moves
  const FASTEST = 10000; // pixels a second
  const ASK_EVERY = 250;
  /** Pixels a second for the mouse being `far` below where it started. Close to Chrome's own. */
  const speedFor = (far) => (Math.abs(far) <= STILL ? 0 : Math.sign(far) * Math.min(FASTEST, 0.04 * Math.abs(far) ** 2.2));
  const KEEPS_MIDDLE = ".pk-tile, .pk-card, a[href], input, textarea, select, [contenteditable='true']";
  const CONTROLS = `${KEEPS_MIDDLE}, button, label, .pk-search, .pk-pair, .pk-ask`;
  // Besides those, what on X's page does something when pressed, or lies over the page.
  const TAKEN = `${CONTROLS}, .pk-floating, [contenteditable]:not([contenteditable='false']), article, [role='article'], form, video, img, svg, iframe, ` +
    "[tabindex='0'], [aria-haspopup], [role='button'], [role='link'], [role='tab'], [role='checkbox'], [role='switch'], [role='slider'], " +
    "[role='textbox'], [role='combobox'], [role='search'], [role='searchbox'], [role='option'], [role='menuitem'], " +
    "[role='menu'], [role='listbox'], [role='dialog'], [role='alertdialog'], [role='alert'], [role='tooltip'], dialog, [popover], " +
    "#layers, [data-testid*='Drawer']";

  /**
   * area(): what scrolls, or null. startable(event): whether it may start from there. coming(): whether scrolling would load more. onAsk(): you're scrolling down.
   * drawn(at): shows { x, y, way } while it's on, and null once it isn't.
   */
  function autoscroll({ area, startable, coming, onAsk, drawn }) {
    let run = null; // { x, y, far, way, holding, dragged, rest, last, askedAt, frame, pointer }
    let eaten = null; // a press whose other events are for nobody: { down: the pointers still pressed, held, timer }
    let escaped = false; // the last press of Escape ended it, so holding that key does nothing more
    let pointer = null; // the one whose middle button has just been pressed, which the mousedown after it doesn't say
    const eat = (event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    const forget = () => {
      clearTimeout(eaten?.timer);
      eaten = null;
    };
    // `held` is the one whose middle button is still down, if any is.
    const claim = (id, held = null) => {
      forget();
      eaten = { down: new Set(held === null ? [id] : [id, held]), held, timer: 0 };
    };
    // The click comes straight after letting go.
    const letGo = (id) => {
      if (!eaten?.down.delete(id) || eaten.down.size) return;
      eaten.timer = setTimeout(forget, 100);
    };
    const show = () => drawn({ x: run.x, y: run.y, way: run.way });

    function stop() {
      if (!run) return;
      cancelAnimationFrame(run.frame);
      run = null;
      drawn(null);
    }
    function frame(now) {
      const node = area();
      if (!node?.isConnected || document.hidden) {
        stop();
        return;
      }
      const speed = speedFor(run.far);
      run.rest += (speed * Math.min(100, Math.max(0, now - run.last))) / 1000;
      run.last = now;
      const whole = Math.trunc(run.rest); // Chrome rounds what it's given
      if (whole) {
        node.scrollTop += whole;
        run.rest -= whole;
      }
      // Also while waiting at the end, so it goes on once more has arrived.
      if (speed > 0 && now - run.askedAt >= ASK_EVERY) {
        run.askedAt = now;
        onAsk();
      }
      if (run) run.frame = requestAnimationFrame(frame);
    }
    function follow(event) {
      run.far = event.clientY - run.y;
      if (run.holding && Math.hypot(event.clientX - run.x, run.far) > STILL) run.dragged = true;
      const way = Math.sign(speedFor(run.far));
      if (way === run.way) return;
      Object.assign(run, { way, rest: 0 });
      show();
    }
    function letGoForGood() {
      run.holding = false;
      if (run.dragged) stop();
    }
    function released({ buttons }, id) {
      if (buttons) return;
      letGo(id);
      if (run?.holding && run.pointer === id) letGoForGood();
    }
    function leave(event, id) {
      claim(id, run.holding ? run.pointer : null);
      stop();
      eat(event);
    }

    const listeners = {
      pointerdown(event) {
        pointer = event.button === 1 ? event.pointerId : null;
        // The same pointer pressing again means its letting go was missed.
        if (run?.holding && run.pointer === event.pointerId) stop();
        if (run) leave(event, event.pointerId);
        // While the middle button is still held, a finger elsewhere leaves the press alone. Otherwise it's over,
        // even if letting go was missed.
        else if (!eaten?.down.has(eaten.held) || eaten.down.has(event.pointerId)) forget();
      },
      mousedown(event) {
        const id = pointer;
        pointer = null;
        // Another button while the middle one is held comes without a pointerdown.
        if (run?.holding) return leave(event, run.pointer);
        if (run) stop();
        if (eaten?.down.size) return eat(event);
        forget();
        const node = area();
        // Nothing starts from a middle press made while another button is down.
        if (id === null || event.button !== 1 || !event.isTrusted || !node) return;
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || !startable(event)) return;
        // Or Chrome would start its own, even with nothing to scroll.
        eat(event);
        claim(id, id);
        // Keeps the mouse's events coming here until it's let go, also over an embedded frame or outside the window.
        try {
          node.setPointerCapture(id);
        } catch { /* already let go */ }
        if (node.scrollHeight <= node.clientHeight && !coming()) return;
        if (!node.contains(document.activeElement)) node.focus({ preventScroll: true });
        const [x, y] = [event.clientX, event.clientY];
        run = { pointer: id, x, y, far: 0, way: 0, holding: true, dragged: false, rest: 0, last: performance.now(), askedAt: -Infinity };
        run.frame = requestAnimationFrame(frame);
        show();
      },
      pointermove(event) {
        if (!run || !event.isTrusted || event.pointerId !== run.pointer) return; // fingers and pens leave it be
        follow(event);
        if (run.holding && !(event.buttons & 4)) released(event, run.pointer); // in case letting go went unseen
      },
      // Passed on, as filter.js keeps track of the button being down with this.
      pointerup(event) {
        if (pointer === event.pointerId) pointer = null;
        released(event, event.pointerId);
      },
      mouseup(event) {
        if (eaten) eat(event);
      },
      pointercancel({ pointerId }) {
        letGo(pointerId);
        if (run?.holding && run.pointer === pointerId) stop();
      },
      click(event) {
        if (eaten && event.detail) eat(event); // one from the keyboard has none
      },
      auxclick(event) {
        if (eaten || run) eat(event);
      },
      contextmenu(event) {
        if (eaten) eat(event);
      },
      keydown(event) {
        if (escaped && event.key === "Escape") {
          if (event.repeat) return eat(event);
          escaped = false; // pressed again
        }
        if (run) {
          if (event.repeat) return;
          stop();
          // Any key ends it, as in Chrome. Escape does only that.
          if (event.key === "Escape") {
            escaped = true;
            eat(event);
          }
        } else if (eaten && !eaten.down.size) forget();
      },
      blur: (event) => event.target === window && stop(), // it only goes on while you're there
    };
    const hidden = () => document.hidden && stop();
    return {
      start() {
        for (const [type, listener] of Object.entries(listeners)) addEventListener(type, listener, { capture: true, passive: type === "pointermove" });
        document.addEventListener("visibilitychange", hidden);
      },
      end() {
        stop();
        forget();
        escaped = false;
        for (const [type, listener] of Object.entries(listeners)) removeEventListener(type, listener, true);
        document.removeEventListener("visibilitychange", hidden);
      },
      stop,
    };
  }

  globalThis.XKeepGrid = ({ onHungry, onAsk, onPick, onTag, onLook, onReact, onMenu, reaction, actions, onPlace, similar, removing, isText, looks }) => {
    let root = null;
    let list = null;
    let foot = null;
    let status = null; // why loading stopped, if it did: { text, button, run }
    let quiet; // nothing new has arrived for a while
    let wide = false; // X's column stretched, with its sidebars moved outward
    let chosen = null; // how wide it was dragged to; null for as wide as the window allows
    let edge = null; // the handle for dragging it
    let cards = false; // showing text posts as posts, side by side, instead of square tiles
    let widthButton = null;
    let head = null; // how many there are
    let topper = null; // the way back to the top
    let anchor = null; // the filter bar
    chrome.storage.local.get({ gridWide: false, gridWidth: null }).then(({ gridWide, gridWidth }) => {
      wide = gridWide;
      chosen = gridWidth;
      place();
    }).catch(() => {});
    const tiles = new Map(); // postId -> { post, node, stop, filled }
    const order = () => [...tiles.values()];

    // ---------- tiles ----------

    // A tile is an empty square until it's near the screen, and becomes one again once it's well
    // away. Thousands of tiles with their pictures would take over a gigabyte.
    const FEW = 400; // with no more than this, they all stay
    let nearby = null; // watches which ones are near
    function build(post) {
      const node = el("div", { className: "pk-tile" });
      node.setAttribute("role", "listitem");
      node.dataset.post = post.postId;
      return { post, node, stop: null, filled: false };
    }
    function watchTile(tile) {
      if (tiles.size <= FEW) {
        fill(tile);
        return;
      }
      if (!nearby) {
        nearby = new IntersectionObserver((entries) => {
          for (const { target, isIntersecting } of entries) {
            const each = tiles.get(target.dataset.post);
            if (each?.node === target) (isIntersecting ? fill : drain)(each);
          }
        }, { root, rootMargin: "150% 0px" });
        for (const each of tiles.values()) nearby.observe(each.node);
      }
      nearby.observe(tile.node);
    }
    function drain(tile) {
      if (!tile.filled || tile.node.contains(document.activeElement)) return;
      tile.stop?.();
      Object.assign(tile, { stop: null, filled: false });
      tile.node.replaceChildren();
    }
    function fill(tile) {
      if (tile.filled) return;
      tile.filled = true;
      const { post, node } = tile;
      const [item] = post.items;
      const open = el("a", { href: linkTo(post), target: "_blank", rel: "noopener", className: "pk-tile-open" });
      open.setAttribute("aria-label", `${item ? NAMES[item.kind] : "Post"} from @${post.username}${post.text ? `: ${post.text.slice(0, 80)}` : ""}`);
      // A plain click opens the large view; Ctrl-click and middle-click open the post, as on any link.
      // A video or GIF stays with X's own player unless the other extension is installed.
      open.addEventListener("click", (event) => {
        if (event.shiftKey && picks.active) {
          event.preventDefault();
          picks.pick(post.postId, true);
          return;
        }
        if (event.ctrlKey || event.metaKey || event.shiftKey) return;
        if (isMoving(post.items[0]) && !customPlayer() && !picks.selecting) return;
        event.preventDefault();
        if (picks.selecting) picks.pick(post.postId);
        else view(post.postId, 0);
      });
      node.append(open);
      if (item?.thumb) {
        // Asked for in the way that lets the picture be compared with others.
        const picture = el("img", { alt: "", loading: "lazy", decoding: "async", crossOrigin: "anonymous", src: item.thumb });
        picture.addEventListener("load", () => picture.crossOrigin && lookAt(item.key, picture), { once: true });
        picture.addEventListener("error", () => {
          if (!picture.crossOrigin) {
            node.classList.add("pk-broken");
            return;
          }
          picture.crossOrigin = null;
          picture.src = item.thumb;
        });
        open.append(picture);
      }
      if (!item) {
        node.classList.add("pk-words");
        open.append(el("p", { textContent: post.text || "Post without text or media" }));
      }
      node.append(el("span", { className: "pk-by", textContent: `@${post.username}` }));

      const kind = item?.kind === "gif" ? "GIF" : item?.kind === "video" ? length(item.seconds) || "Video" : "";
      const badge = [post.copies ? `${post.copies[0]} copies` : "", kind, post.items.length > 1 ? `${post.items.length} files` : ""].filter(Boolean).join(" · ");
      if (post.copies) node.dataset.copies = post.copies[1] % 2 ? "odd" : "even";
      if (badge) node.append(el("span", { className: "pk-badge", textContent: badge }));

      node.append(pickBox(post), ...reactButtons(post, "pk-tile-react"));
      addSpace(tile);

      if (item?.variants) {
        let preview = null;
        let timer;
        const stop = () => {
          clearTimeout(timer);
          preview?.pause();
          preview?.removeAttribute("src");
          preview?.remove();
          preview = null;
        };
        // A short wait, so sweeping the mouse across doesn't start every video on the way.
        tile.stop = stop;
        node.onpointerenter = () => {
          if (marker) return;
          timer = setTimeout(() => {
            preview = el("video", { muted: true, loop: true, playsInline: true, src: smallest(item) });
            preview.addEventListener("playing", () => preview?.classList.add("pk-on"), { once: true });
            open.append(preview);
            preview.play().catch(stop);
          }, 150);
        };
        node.onpointerleave = stop;
      }
    }

    // ---------- places for the other extension ----------

    const isMoving = (item) => item && item.kind !== "photo";
    // The large view's player is for a video or GIF opened from the grid, and only beside the other extension.
    const customPlayer = () => Boolean(globalThis.XKeepBeside?.here);
    function addSpace({ post, node, filled }) {
      if (filled && post.items.length && globalThis.XKeepBeside.on) node.append(space("tile", post.postId));
    }
    function addViewerSpaces() {
      if (!viewer || !globalThis.XKeepBeside.on) return;
      const { postId, index, node, stage } = viewer;
      const { items } = tiles.get(postId).post;
      if (items.length) node.querySelector(".pk-info").append(space("view", postId, index));
      if (isMoving(items[index])) stage.bar.append(space("frame", postId, index));
    }

    // ---------- liking or bookmarking ----------

    // Likes on the Bookmarks page, bookmarks on the Likes page, both on a profile. Every press goes to X's own button.
    const REACTIONS = { like: ["Like", "Liked", "like", "liked"], bookmark: ["Bookmark", "Bookmarked", "bookmark", "bookmarked"] };
    const reactButtons = (post, className) => reaction(post.postId).map(({ kind }) => reactButton(post, className, kind));
    function reactButton(post, className, kind) {
      const button = el("button", { type: "button", className });
      button.dataset.kind = kind;
      drawReaction(button, post.postId);
      button.addEventListener("click", async (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (button.dataset.busy) return;
        button.dataset.busy = "true";
        await onReact(post, kind);
        delete button.dataset.busy;
        reacted(post.postId);
      });
      button.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        event.stopPropagation();
        onMenu(button, post, viewer?.postId === post.postId ? viewer.index : 0);
      });
      return button;
    }
    function drawReaction(button, postId) {
      const { kind } = button.dataset;
      const on = reaction(postId).some((each) => each.kind === kind && each.on);
      const [off, done, icon, iconDone] = REACTIONS[kind];
      button.setAttribute("aria-label", off);
      button.setAttribute("aria-pressed", String(on));
      button.title = `${on ? done : off}. Right-click for more`;
      button.replaceChildren(icons[on ? iconDone : icon](), ...(button.matches(".pk-viewer-tag") ? [el("span", { textContent: on ? done : off })] : []));
    }
    /** Something is now known about whether this post is liked or bookmarked. */
    function reacted(postId) {
      for (const button of tiles.get(postId)?.node.querySelectorAll(".pk-tile-react") ?? []) drawReaction(button, postId);
      if (viewer?.postId === postId) for (const button of viewer.reacts) drawReaction(button, postId);
    }

    // What pictures look like, worked out while the page has nothing better to do.
    const looked = new Set();
    let canvas = null;
    function describe(key, picture) {
      canvas ??= new OffscreenCanvas(9, 9).getContext("2d", { willReadFrequently: true });
      canvas.imageSmoothingQuality = "high";
      canvas.drawImage(picture, 0, 0, 9, 9);
      onLook(key, globalThis.XKeep.lookOf(canvas.getImageData(0, 0, 9, 9).data));
    }
    function lookAt(key, picture) {
      if (looked.has(key) || !looks()) return;
      looked.add(key);
      requestIdleCallback(() => {
        if (!picture.naturalWidth) {
          looked.delete(key);
          return;
        }
        try {
          describe(key, picture);
        } catch { /* it just won't be compared */ }
      }, { timeout: 5000 });
    }

    // The same at once, for a picture that may not have been on screen.
    async function lookNow(item) {
      if (looked.has(item.key)) await new Promise((done) => requestIdleCallback(done, { timeout: 1000 }));
      const picture = el("img", { alt: "", crossOrigin: "anonymous", src: item.thumb });
      try {
        await picture.decode();
        describe(item.key, picture);
      } catch { /* it's as good as plain, then */ }
    }

    // ---------- picking several ----------

    const picks = globalThis.XKeepPicks({
      find: (postId) => tiles.get(postId)?.post,
      order: () => [...tiles.keys()],
      draw(postId, on) {
        const box = tiles.get(postId)?.node.querySelector(".pk-pick");
        if (box) drawPick(box, on);
      },
      area: () => root?.getBoundingClientRect() ?? null,
      actions,
      onChange(on) {
        root.toggleAttribute("data-picking", on);
        onPick(on);
      },
      hint: "Click the ones you want. Shift-click picks a whole stretch.",
    });
    function pickBox(post) {
      const box = el("button", { type: "button", className: "pk-pick" });
      box.setAttribute("role", "checkbox");
      box.setAttribute("aria-label", `Select post from @${post.username}`);
      box.title = "Select";
      drawPick(box, picks.has(post.postId));
      box.addEventListener("click", (event) => event.isTrusted && picks.pick(post.postId, event.shiftKey));
      return box;
    }
    function drawPick(box, on) {
      box.setAttribute("aria-checked", String(on));
      box.replaceChildren(icons[on ? "tick" : "box"]());
    }

    // ---------- text posts ----------

    // A copy of X's own post, so it looks exactly as it does in the feed. Its buttons don't work
    // in a copy; clicking anywhere that isn't a link opens the post itself.
    function copyOf(article) {
      const copy = article.cloneNode(true);
      copy.querySelectorAll("video, .pk-slot").forEach((node) => node.remove());
      for (const node of copy.querySelectorAll("[id], [data-testid], [data-engagement-action]")) {
        for (const name of ["id", "data-testid", "data-engagement-action"]) node.removeAttribute(name);
      }
      for (const node of copy.querySelectorAll("button, [tabindex]")) node.tabIndex = -1;
      for (const link of copy.querySelectorAll("a[href]")) Object.assign(link, { target: "_blank", rel: "noopener" });
      const body = el("div", { className: copy.className });
      body.append(...copy.childNodes);
      return body;
    }

    // For a post that isn't on X's page now, only remembered.
    function plainCard({ username, postId, text }) {
      const day = globalThis.XKeep.postDate(postId).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
      return el("div", { className: "pk-plain" }, el("p", {}, el("strong", { textContent: `@${username}` }), ` · ${day}`), el("p", { textContent: text }));
    }

    const picturesIn = (node) => [...node.querySelectorAll("img")].map(({ src }) => src).join(" ");

    // Kept apart from buildCard, whose click handlers live as long as the card: anything they could
    // reach, X's post included, would stay in memory with them.
    function fillFrom(article, node, postId) {
      node.prepend(copyOf(article));
      // Profile pictures can arrive a moment after the post. X reuses rows, so check it's still this one.
      setTimeout(() => {
        if (node.isConnected && article.isConnected && article.querySelector(`a[href*="/status/${postId}"]`)
          && picturesIn(article) !== picturesIn(node)) node.firstChild.replaceWith(copyOf(article));
      }, 1200);
    }

    function buildCard(post) {
      const node = el("div", { className: "pk-card", tabIndex: 0 });
      node.setAttribute("role", "listitem");
      node.setAttribute("aria-label", `Post from @${post.username}: ${post.text.slice(0, 80)}`);
      const box = pickBox(post);
      const open = () => window.open(linkTo(post), "_blank", "noopener");
      node.addEventListener("click", (event) => {
        if (event.composedPath().includes(box)) return; // its icon has just been replaced, so the target can't tell
        if (picks.selecting || (event.shiftKey && picks.active)) {
          event.preventDefault();
          picks.pick(post.postId, event.shiftKey);
        } else if (!event.target.closest("a") && !String(getSelection())) open();
      });
      // Shift-click would select the text in between as well.
      node.addEventListener("mousedown", (event) => event.shiftKey && picks.active && event.preventDefault());
      // The middle button opens it too, wherever on the post it isn't a link already.
      const middle = (event) => event.button === 1 && event.isTrusted && !event.target.closest?.("a[href]");
      node.addEventListener("mousedown", (event) => middle(event) && event.preventDefault());
      node.addEventListener("auxclick", (event) => {
        if (!middle(event)) return;
        event.preventDefault();
        open();
      });
      node.addEventListener("keydown", (event) => event.key === "Enter" && event.target === node && open());
      node.append(box);
      return { post, node };
    }

    const columnsFor = (width) => (width < 480 ? 1 : Math.max(2, Math.floor(width / 440)));
    function shelve(node) {
      const columns = [...list.children];
      columns.reduce((low, column) => (column.offsetHeight < low.offsetHeight ? column : low)).append(node);
    }
    function arrangeCards() {
      if (!root || !cards) return;
      const count = columnsFor(root.clientWidth);
      if (list.childElementCount === count) return;
      // Going by the heights they have now, so hundreds of posts take one measurement, not one each.
      const nodes = [...tiles.values()].map(({ node }) => ({ node, height: node.offsetHeight }));
      const columns = Array.from({ length: count }, () => ({ node: el("div", { className: "pk-column" }), height: 0, posts: [] }));
      for (const { node, height } of nodes) {
        const column = columns.reduce((low, next) => (next.height < low.height ? next : low));
        column.height += height || 1;
        column.posts.push(node);
      }
      for (const { node, posts } of columns) node.append(...posts);
      list.replaceChildren(...columns.map(({ node }) => node));
    }

    // ---------- viewer ----------

    // X remembers the volume of its own players. Follow that until it's changed here, and again once
    // it's changed there. `x` is what X had when it was changed here.
    let sound = { volume: null, muted: false, x: null, loop: false };
    const playing = { speed: 1, get loop() { return Boolean(sound.loop); }, set loop(on) { sound.loop = on; } };
    chrome.storage.local.get({ sound }).then((stored) => (sound = stored.sound)).catch(() => {});
    const volumeOnX = () => {
      const volume = parseFloat(localStorage.getItem("x-video:volume") ?? localStorage.getItem("volume")); // new layout, old one
      return volume >= 0 && volume <= 1 ? volume : null;
    };
    function useSound(video) {
      const x = volumeOnX();
      const own = sound.volume !== null && sound.x === x;
      video.volume = (own ? sound.volume : x) ?? 1;
      video.muted = sound.muted;
      const start = { volume: video.volume, muted: video.muted };
      video.addEventListener("volumechange", () => {
        if (video.volume === start.volume && video.muted === start.muted && !soundTimer) return; // only what was set above
        Object.assign(sound, { volume: video.volume, muted: video.muted, x: volumeOnX() });
        keepSound();
      });
    }
    let soundTimer;
    function keepSound() {
      clearTimeout(soundTimer); // dragging the slider says so many times a second
      soundTimer = setTimeout(() => ui.connected() && chrome.storage.local.set({ sound }).catch(() => {}), 300);
    }

    let viewer = null; // { node, postId, index }
    let returnTo = null;

    function closeViewer() {
      if (!viewer) return;
      removeEventListener("keydown", onViewerKey, true);
      removeEventListener("focusin", keepInside);
      viewer.node.remove();
      viewer = null;
      if (!returnTo?.node.isConnected) return;
      fill(returnTo); // it may be far from where the grid was
      returnTo.node.scrollIntoView({ block: "nearest" });
      returnTo.node.querySelector(".pk-tile-open").focus({ preventScroll: true });
    }

    // A video or GIF stays in the large view only beside the other extension. Otherwise the grid click opens the post.
    const canShow = (item) => !isMoving(item) || customPlayer();
    function firstShow(post) {
      if (!post.items.length) return 0;
      const index = post.items.findIndex(canShow);
      return index < 0 ? null : index;
    }
    // The next item the large view can show. Without the other extension, videos and GIFs are passed over.
    function toward(postId, index, by) {
      const all = order();
      let at = all.findIndex((entry) => entry.post.postId === postId);
      if (at < 0) return null;
      let nextIndex = index;
      for (;;) {
        const post = all[at].post;
        nextIndex += by;
        if (post.items.length ? nextIndex >= 0 && nextIndex < post.items.length : nextIndex === 0) {
          if (!post.items.length || canShow(post.items[nextIndex])) return { postId: post.postId, index: nextIndex };
          continue;
        }
        at += by;
        if (at < 0 || at >= all.length) return null;
        nextIndex = by > 0 ? -1 : all[at].post.items.length || 1;
      }
    }

    // More posts can still arrive, including after a load failure that can be retried.
    const moreAhead = () => !status || status.more === true || status.retry === true;
    function markArrows() {
      if (!viewer) return;
      const back = viewer.node.querySelector(".pk-arrow-back");
      const next = viewer.node.querySelector(".pk-arrow-next");
      if (back) back.hidden = !toward(viewer.postId, viewer.index, -1);
      if (next) next.hidden = !toward(viewer.postId, viewer.index, 1) && !moreAhead();
    }

    function step(by) {
      const next = toward(viewer.postId, viewer.index, by);
      if (next) view(next.postId, next.index);
      // The retry control is outside the large view, so Next asks for the failed load again.
      else if (by > 0 && status?.retry) status.run?.();
      if (by > 0) onAsk();
      look();
    }
    // The photo after this one, so it's there when it's asked for. Just the one, and no videos.
    function loadNext(post, index) {
      const all = order();
      const next = post.items[index + 1] ?? all[all.findIndex((each) => each.post.postId === post.postId) + 1]?.post.items[0];
      if (next?.kind === "photo") new Image().src = next.large;
    }

    // The page behind it is out of sight, so Tab goes round and round in here. A video's own controls
    // can't be counted, so go by where it ends up.
    let backwards = false;
    function keepInside({ target }) {
      if (viewer.node.contains(target) || target.closest?.("[role='menu'], [role='dialog'], .pk-toast, body > [role='status']")) return;
      const stops = [...viewer.node.querySelectorAll("a, button, select, input, video[controls]")].filter((node) => node.checkVisibility());
      stops.at(backwards ? -1 : 0).focus({ preventScroll: true });
    }

    function onViewerKey(event) {
      if (event.key === "Tab") backwards = event.shiftKey;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (document.querySelector("body > [role='menu'], .pk-panel, body > [role='dialog']:not(.pk-viewer)")) return; // these have their own keys
      const move = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (move) step(move);
      else if (event.key === "Escape") closeViewer();
      else if (!viewer.stage.key(event)) {
        // The letters say what they do: Tag, Find similar, Like, Bookmark.
        const quick = event.repeat ? null : { t: viewer.tag, f: viewer.alike, ...Object.fromEntries(viewer.reacts.map((button) => [button.dataset.kind[0], button])) }[event.key.toLowerCase()];
        event.stopPropagation();
        if (!quick) return;
        quick.click();
      }
      event.preventDefault();
      event.stopPropagation();
    }

    function view(postId, index) {
      const tile = tiles.get(postId);
      const { post } = tile;
      const item = post.items[index];
      // Opening a video from a grid click is the tile's job. Moving in an open view must not close it or open a tab.
      if (item && !canShow(item)) return;
      if (!viewer) {
        rolling.stop();
        viewer = { node: ui.floating("pk-viewer") };
        viewer.node.setAttribute("role", "dialog");
        viewer.node.setAttribute("aria-modal", "true");
        viewer.node.tabIndex = -1;
        viewer.node.addEventListener("click", (event) => {
          if (event.target.matches(".pk-viewer, .pk-stage")) closeViewer();
        });
        document.body.append(viewer.node);
        addEventListener("keydown", onViewerKey, true);
        addEventListener("focusin", keepInside);
      }
      const name = `${item ? NAMES[item.kind] : "Post"}${post.items.length > 1 ? ` ${index + 1} of ${post.items.length}` : ""} from @${post.username}${item && post.text ? `: ${post.text}` : ""}`;
      viewer.node.setAttribute("aria-label", name);
      Object.assign(viewer, { postId, index });
      returnTo = tile;

      let media;
      if (!item) media = el("p", { className: "pk-quote", textContent: post.text });
      else if (item.kind === "photo") media = el("img", { alt: name, src: item.large });
      else {
        media = el("video", {
          src: globalThis.XKeepStage.fit(item).url, poster: item.thumb, playsInline: true, autoplay: true,
          loop: item.kind === "gif", muted: item.kind === "gif", controls: item.kind === "video",
        });
        media.controlsList.add("nodownload"); // Chrome's own player would offer it, and this extension doesn't save files
        if (item.kind === "video") useSound(media);
      }
      if (item) media.addEventListener(item.kind === "photo" ? "load" : "loadeddata", () => viewer?.postId === postId && viewer.index === index && loadNext(post, index), { once: true });
      const stage = globalThis.XKeepStage(media, item, { usual: playing, onUsual: keepSound });
      if (item) media.addEventListener("error", () => {
        globalThis.XKeepLook.note(`view.${item.kind === "photo" ? "photo" : "video"}-not-loaded`);
        const again = el("button", { type: "button", className: "pk-viewer-tag", textContent: "Try again" });
        again.addEventListener("click", () => view(postId, index));
        media.hidden = true;
        stage.node.append(el("div", { className: "pk-dead" },
          el("p", { textContent: `This ${{ photo: "photo", video: "video", gif: "GIF" }[item.kind]} didn't load. X may have removed it, or the connection dropped.` }), again));
        stage.node.lastChild.setAttribute("role", "alert");
      }, { once: true });
      const all = order();
      const at = all.findIndex((entry) => entry.post.postId === postId);
      const arrow = (by, icon, label) => {
        const button = el("button", { type: "button", className: `pk-arrow pk-arrow-${icon}`, title: label }, icons[icon]());
        button.setAttribute("aria-label", label);
        button.hidden = !toward(postId, index, by) && !(by > 0 && moreAhead());
        button.addEventListener("click", () => step(by));
        return button;
      };
      const shut = el("button", { type: "button", className: "pk-shut", title: "Close" }, icons.close());
      shut.setAttribute("aria-label", "Close");
      shut.addEventListener("click", closeViewer);
      const info = el("div", { className: "pk-info" },
        el("a", { href: `https://x.com/${post.username}`, target: "_blank", rel: "noopener", textContent: `@${post.username}` }),
        el("span", { className: "pk-caption", textContent: item ? post.text : "" }),
        ...(post.items.length > 1 ? [el("span", { textContent: `${index + 1} of ${post.items.length}` })] : []),
        el("a", { href: linkTo(post), target: "_blank", rel: "noopener", textContent: "Open post" }));
      const tag = el("button", { type: "button", className: "pk-viewer-tag" }, icons.tag(), el("span"));
      tag.title = "Tags (T)";
      tag.addEventListener("click", () => onTag(tag, [postId]));
      const drawTags = (names) => (tag.lastChild.textContent = names.length ? names.map((name) => `#${name}`).join(" ") : "Tag");
      drawTags([]);
      onTag(null, [postId]).then(([names = []]) => drawTags(names));
      const reacts = reactButtons(post, "pk-viewer-tag pk-viewer-react");
      for (const button of [tag, ...reacts]) button.addEventListener("pk-tagged", ({ detail }) => drawTags(detail));
      info.append(...reacts, tag);
      const find = similar(post, index);
      const alike = find && el("button", { type: "button", className: "pk-viewer-tag pk-viewer-alike", title: "Find similar bookmarks (F)" }, icons.alike(), el("span", { textContent: "Similar" }));
      alike?.addEventListener("click", find);
      if (alike) info.append(alike);
      const remove = removing(post);
      if (remove) {
        const button = el("button", { type: "button", className: "pk-viewer-tag pk-viewer-remove", title: "Remove this bookmark" }, icons.bookmarked(), el("span", { textContent: "Remove" }));
        button.addEventListener("click", remove);
        info.append(button);
      }
      Object.assign(viewer, { stage, reacts, tag, alike });
      const held = document.activeElement?.matches(".pk-arrow") && viewer.node.contains(document.activeElement) ? document.activeElement.className : null;
      viewer.node.replaceChildren(stage.node, ...(stage.bar ? [stage.bar] : []), arrow(-1, "back", "Previous"), arrow(1, "next", "Next"), shut, info);
      addViewerSpaces();
      // An arrow that was pressed with the keyboard can be pressed again.
      const again = held && [...viewer.node.querySelectorAll(".pk-arrow:not([hidden])")].find(({ className }) => className === held);
      (again || viewer.node).focus({ preventScroll: true });
    }

    // ---------- the wall ----------

    const hungry = () => {
      if (!root) return false;
      if (root.scrollHeight - root.scrollTop - root.clientHeight < root.clientHeight * 1.5) return true;
      if (!viewer) return false;
      // Skipping videos can leave the view far from the loaded end, with no photo left ahead of it.
      if (!toward(viewer.postId, viewer.index, 1)) return true;
      return tiles.size - order().findIndex(({ post }) => post.postId === viewer.postId) < 12;
    };

    // What's under the tiles. filter.js says when loading is stuck or finished; until then, it isn't.
    function drawFoot() {
      if (!foot) return;
      const text = status?.text ?? (quiet === true && !tiles.size ? "No posts to show." : "Loading…");
      const bar = foot.querySelector(".pk-far");
      if (bar && status?.progress !== undefined) bar.firstChild.style.width = `${Math.round(status.progress * 1000) / 10}%`;
      else if (bar) bar.remove();
      else if (status?.progress !== undefined) {
        foot.dataset.button = "-"; // draw it all again, with the bar
      }
      // Only the wording changes as posts are counted; the button stays, so it can be clicked.
      if (foot.dataset.button === (status?.button ?? "") && foot.firstChild) {
        if (foot.firstChild.textContent !== text) foot.firstChild.textContent = text;
        return;
      }
      foot.dataset.button = status?.button ?? "";
      foot.replaceChildren(el("p", { textContent: text }));
      if (status?.button) {
        const more = el("button", { type: "button", className: "pk-chip", textContent: status.button });
        if (status.hold) holdable(more);
        else more.addEventListener("click", () => status?.run());
        foot.append(more);
      }
      if (status?.progress !== undefined) {
        const fill = el("i");
        fill.style.width = `${Math.round(status.progress * 1000) / 10}%`;
        foot.firstChild.after(el("div", { className: "pk-far" }, fill));
      }
    }
    // Goes on for as long as the button is held down, by mouse, finger or keyboard.
    let held = false;
    function holdable(button) {
      let started = false; // letting go ends in a click, which isn't another press
      const stop = () => (held = false);
      const start = () => {
        held = started = true;
        status?.run();
      };
      button.addEventListener("click", () => {
        if (!started) status?.run();
        started = false;
      });
      button.addEventListener("pointerdown", (event) => {
        if (event.button !== 0 || !event.isTrusted) return;
        button.setPointerCapture(event.pointerId);
        start();
      });
      for (const type of ["pointerup", "pointercancel", "lostpointercapture", "blur", "keyup"]) button.addEventListener(type, stop);
      button.addEventListener("keydown", (event) => {
        if ((event.key === "Enter" || event.key === " ") && !event.repeat && event.isTrusted) start();
      });
      button.addEventListener("contextmenu", (event) => event.preventDefault()); // a long press on a touch screen
    }
    function heard() {
      clearTimeout(quiet);
      quiet = setTimeout(() => {
        quiet = true;
        drawFoot();
      }, 6000);
      drawFoot();
    }

    // ---------- stretching X's column ----------

    // X's page is a row of columns with a maximum width, centred. Lifting that limit and letting the
    // middle one grow moves the sidebars out to the edges. Everything is done with attributes that
    // grid.css styles, so taking them off puts X's page back exactly as it was.
    const MARK = "data-xkeep-wide";
    const SPARE = "--xkeep-spare"; // room left over on each side
    const STILL = "data-xkeep-still"; // X animates every change, so sizes read straight after one would be the old ones
    // Kept from being inherited, or every change while dragging would restyle the whole page.
    try {
      CSS.registerProperty({ name: SPARE, syntax: "<length>", inherits: false, initialValue: "0px" });
    } catch {
      // Already done, by an earlier copy of this extension on the same page.
    }
    let limits = null; // { normal, full }: the filter bar's width, untouched and at its widest
    let stretched = null; // the column that was stretched; X can put a new one in its place
    let cannotStretch = false;
    let uncappedFor = null; // where the filter bar was when the limits around it were lifted

    // Parts inside the column can have a maximum width of their own, and X swaps some of them.
    function uncap() {
      if (uncappedFor === anchor.parentElement) return;
      uncappedFor = anchor.parentElement;
      for (let node = uncappedFor; node && !node.hasAttribute(MARK); node = node.parentElement) {
        if (getComputedStyle(node).maxWidth !== "none") mark(node, "uncapped");
      }
    }
    function unstretch() {
      stretched = null;
      uncappedFor = null;
      const nodes = [...document.querySelectorAll(`[${MARK}]`)];
      for (const node of nodes) {
        node.removeAttribute(MARK);
        node.style.removeProperty("--xkeep-side");
        node.style.removeProperty(SPARE);
      }
      // Back in place before X's animations may act on them again.
      for (const node of nodes) node.getBoundingClientRect();
      for (const node of nodes) node.removeAttribute(STILL);
    }
    function mark(node, part, side) {
      node.setAttribute(STILL, "");
      node.setAttribute(MARK, part);
      if (side !== undefined) node.style.setProperty("--xkeep-side", `${side}px`);
    }
    function stretch() {
      const main = anchor.closest("main");
      const inner = main?.parentElement;
      const outer = inner?.parentElement;
      const before = anchor.getBoundingClientRect().width;
      const widthOf = (node) => Math.ceil(node?.getBoundingClientRect().width ?? 0);
      const isGrid = (node) => node && getComputedStyle(node).display === "grid";
      const column = anchor.closest('[data-testid="primaryColumn"]');
      if (isGrid(inner) && isGrid(outer) && outer.firstElementChild !== inner) {
        const [nav, aside] = [widthOf(outer.firstElementChild), widthOf(main.nextElementSibling)];
        mark(outer.parentElement, "shell");
        mark(outer, "outer", nav);
        mark(inner, "inner", aside);
        mark(main, "main");
      } else if (column && main) {
        // The older design: a flexible row holding the menu and <main>.
        const menu = document.querySelector('header[role="banner"]');
        if (menu) mark(menu, "menu", widthOf(menu.firstElementChild));
        mark(main, "old-main");
        for (let node = column.parentElement; node && node !== main; node = node.parentElement) mark(node, "wrap");
        mark(column, "column");
        const side = column.parentElement.querySelector(':scope > [data-testid="sidebarColumn"]');
        if (side) mark(side, "side");
      } else return false;
      uncap();
      // If X has changed its page and this didn't fit, leave it as it was.
      const page = document.documentElement;
      if (anchor.getBoundingClientRect().width < before || page.scrollWidth > page.clientWidth + 1) return false;
      limits = { normal: before, full: anchor.getBoundingClientRect().width };
      stretched = column ?? main;
      return true;
    }
    // The page stays centred, so what the column doesn't use is shared between both sides.
    function setSpare() {
      const width = Math.min(limits.full, Math.max(limits.normal, chosen ?? limits.full));
      const spare = `${Math.round((limits.full - width) / 2)}px`;
      for (const node of document.querySelectorAll(`[${MARK}="shell"], [${MARK}="menu"], [${MARK}="old-main"]`)) {
        if (node.style.getPropertyValue(SPARE) !== spare) node.style.setProperty(SPARE, spare);
      }
    }
    const canWiden = () => Boolean(limits) && limits.full - limits.normal >= 60;

    const watcher = new ResizeObserver(() => place());
    let watched = null;
    function onResize() {
      // X changes its own columns with the window, so measure them afresh.
      if (stretched) unstretch();
      cannotStretch = false;
      limits = null;
      place();
    }

    // The grid sits under the filter bar and is exactly as wide, so nothing else is covered.
    function place() {
      if (!root || !anchor?.isConnected) return;
      // Stretched for a moment even when it's not wanted, to learn how much room there is.
      if ((wide || !limits) && !cannotStretch && !(stretched?.isConnected && stretched.contains(anchor))) {
        unstretch();
        if (!stretch()) {
          unstretch();
          cannotStretch = true;
        }
      }
      if (!wide && stretched) unstretch();
      if (stretched) {
        uncap();
        setSpare();
      }
      onPlace(); // the page above the grid may have changed its height
      if (watched !== anchor) {
        watcher.disconnect();
        watcher.observe(anchor);
        watched = anchor;
      }
      const { left, bottom, width } = anchor.getBoundingClientRect();
      for (const [side, value] of Object.entries({ left, top: bottom, width })) {
        const size = `${Math.round(value)}px`;
        if (root.style[side] !== size) root.style[side] = size;
      }
      arrangeCards();
      picks.place();
      placeEdge(left + width, bottom);
      if (widthButton.dataset.wide === String(wide)) return;
      widthButton.dataset.wide = String(wide);
      widthButton.replaceChildren(icons[wide ? "narrow" : "wide"]());
      widthButton.title = wide ? "Back to the normal width" : "Make it wider";
      widthButton.setAttribute("aria-label", widthButton.title);
    }
    // Changing the width moves every tile, so keep the one at the top where it is.
    function topTile() {
      if (root.scrollTop <= 0) return null;
      const { top } = root.getBoundingClientRect();
      for (const { node } of tiles.values()) {
        const at = node.getBoundingClientRect();
        if (at.bottom > top) return { node, top: at.top };
      }
      return null;
    }
    function keepingPlace(change, kept = topTile()) {
      change();
      if (kept?.node.isConnected) root.scrollTop += kept.node.getBoundingClientRect().top - kept.top;
    }
    function setWide(next, width = chosen, kept = topTile()) {
      wide = next;
      chosen = width;
      cannotStretch = false;
      keepingPlace(place, kept);
      look(); // more may be needed to fill it
      if (ui.connected()) chrome.storage.local.set({ gridWide: wide, gridWidth: chosen }).catch(() => {});
    }

    // ---------- dragging the column's edge ----------

    const SNAP = 14; // this close to normal or full counts as that
    const widthNow = () => anchor.getBoundingClientRect().width;
    function settle(width, kept) {
      if (width <= limits.normal + SNAP) setWide(false, chosen, kept);
      else setWide(true, width >= limits.full - SNAP ? null : Math.round(width), kept);
    }

    function buildEdge() {
      edge = ui.floating("pk-edge");
      edge.tabIndex = 0;
      edge.title = "Drag to change the width. Double-click for full or normal width.";
      edge.setAttribute("role", "separator");
      edge.setAttribute("aria-orientation", "vertical");
      edge.setAttribute("aria-label", "Grid width");
      edge.addEventListener("pointerdown", (event) => {
        if (event.button !== 0 || !canWiden()) return;
        event.preventDefault();
        edge.focus({ preventScroll: true });
        edge.setPointerCapture(event.pointerId);
        const startX = event.clientX;
        const startWidth = widthNow();
        const before = { wide, chosen };
        const kept = topTile();
        let width = null; // until it has really moved
        let drawing = 0;
        const draw = () => {
          drawing = 0;
          wide = true;
          chosen = width;
          keepingPlace(place, kept);
        };
        const move = ({ clientX }) => {
          if (width === null && Math.abs(clientX - startX) < 3) return;
          edge.dataset.dragging = root.dataset.dragging = "";
          // The far side moves out as much as this one does.
          width = Math.min(limits.full, Math.max(limits.normal, startWidth + (clientX - startX) * 2));
          drawing ||= requestAnimationFrame(draw);
        };
        const done = ({ type }) => {
          cancelAnimationFrame(drawing);
          edge.removeEventListener("pointermove", move);
          edge.removeEventListener("pointerup", done);
          edge.removeEventListener("pointercancel", done);
          delete edge.dataset.dragging;
          if (width === null) return;
          delete root.dataset.dragging;
          // Back at normal, the ↔ button should still bring back the last width that was wide.
          chosen = before.chosen;
          if (type === "pointerup") settle(width, kept);
          else setWide(before.wide, before.chosen, kept);
        };
        edge.addEventListener("pointermove", move);
        edge.addEventListener("pointerup", done);
        edge.addEventListener("pointercancel", done);
      });
      edge.addEventListener("dblclick", () => {
        if (wide && widthNow() >= limits.full - SNAP) setWide(false);
        else setWide(true, null);
      });
      edge.addEventListener("keydown", (event) => {
        event.stopPropagation(); // X's single-key shortcuts again
        const step = { ArrowRight: 40, ArrowLeft: -40 }[event.key];
        if (!step) return;
        event.preventDefault();
        settle(widthNow() + step);
      });
      putUnderMenus(edge);
    }
    function placeEdge(right, top) {
      edge.hidden = widthButton.hidden = !canWiden();
      if (edge.hidden) return;
      edge.style.left = `${Math.round(right)}px`;
      edge.style.top = `${Math.round(top)}px`;
      edge.setAttribute("aria-valuemin", String(Math.round(limits.normal)));
      edge.setAttribute("aria-valuemax", String(Math.round(limits.full)));
      edge.setAttribute("aria-valuenow", String(Math.round(widthNow())));
    }

    function onWheel(event) {
      if (event.ctrlKey || viewer || root.contains(event.target) || (event.target !== edge && event.target.closest?.(".pk-floating, [role='dialog']"))) return;
      root.scrollBy(0, event.deltaY * (event.deltaMode === 1 ? 16 : 1));
    }

    // Square tiles, or text posts side by side. Empties the grid.
    function setKind() {
      cards = isText();
      nearby?.disconnect();
      nearby = null;
      list.className = cards ? "pk-cards" : "pk-tiles";
      list.replaceChildren();
      arrangeCards();
    }

    let looking = false;
    function look() {
      if (looking) return;
      looking = true;
      requestAnimationFrame(() => {
        looking = false;
        if (hungry()) onHungry();
      });
    }

    // Between and around the posts, in the filter bar's empty spaces, and in those of X's sidebars and the
    // rest of the page on either side.
    function startable({ target, clientX }) {
      if (root.contains(target)) return !target.closest?.(KEEPS_MIDDLE);
      if (target === edge) return true;
      if (!anchor?.isConnected || !target.closest) return false;
      if (anchor.contains(target)) return !target.closest(CONTROLS);
      const { left, right } = root.getBoundingClientRect();
      if (clientX >= left && clientX < right) return false;
      // What holds both this and the filter bar is just the page, whatever it's marked as.
      const taken = target.closest(TAKEN);
      if ((taken && !taken.contains(anchor)) || ["pointer", "text"].includes(getComputedStyle(target).cursor)) return false;
      // Only X's page itself, and nothing else laid over it.
      let page = anchor;
      while (page.parentElement && page.parentElement !== document.body) page = page.parentElement;
      return page.contains(target) || target.contains(page);
    }
    let marker = null; // where scrolling with the middle button began
    const rolling = autoscroll({
      area: () => (viewer ? null : root),
      startable,
      coming: () => !status || status.more === true,
      onAsk: () => hungry() && onAsk(),
      drawn(at) {
        if (!at) {
          marker.remove();
          marker = null;
          document.documentElement.removeAttribute("data-xkeep-rolling");
          return;
        }
        if (!marker) {
          for (const tile of tiles.values()) tile.stop?.();
          marker = ui.floating("pk-autoscroll");
          marker.setAttribute("aria-hidden", "true");
          marker.append(ui.svg([["path", { d: "M8.5 8L12 4.5 15.5 8zM8.5 16l3.5 3.5 3.5-3.5z", fill: "currentColor" }], ["circle", { cx: 12, cy: 12, r: 1.2, fill: "currentColor" }]]));
          Object.assign(marker.style, { left: `${at.x}px`, top: `${at.y}px` });
          document.body.append(marker);
        }
        document.documentElement.setAttribute("data-xkeep-rolling", at.way > 0 ? "down" : at.way < 0 ? "up" : "");
      },
    });

    return {
      get isOpen() { return root !== null; },
      get isHungry() { return hungry(); },
      get size() { return tiles.size; },
      get isHeld() { return held && Boolean(foot?.querySelector("button")); },
      // Keeps the button under the mouse while it's held.
      toEnd: () => root && (root.scrollTop = root.scrollHeight),
      focus: () => root?.focus({ preventScroll: true }), // so the End key scrolls the grid
      has: (postId) => tiles.has(postId),
      postOf: (postId) => tiles.get(postId)?.post,
      reacted,
      lookNow,
      /** The other extension is there, or gone again. */
      besideChanged() {
        document.querySelectorAll('.pk-space:not([data-post-space="box"])').forEach((node) => node.remove());
        for (const tile of tiles.values()) addSpace(tile);
        addViewerSpaces();
      },
      /** What the large view shows: { post, index, seconds }, or null. */
      showing: () => viewer && { post: tiles.get(viewer.postId).post, index: viewer.index, seconds: viewer.stage.at() },
      ids: () => tiles.keys(),
      contains: (node) => Boolean(root?.contains(node) || viewer?.node.contains(node) || marker?.contains(node)),
      open(bar) {
        globalThis.XKeepPicks.leave(); // what's selected in the list is out of sight now
        root = ui.floating("pk-wall");
        root.tabIndex = -1;
        root.setAttribute("aria-label", "Posts as a grid");
        list = el("div");
        list.setAttribute("role", "list");
        foot = el("div", { className: "pk-foot" });
        widthButton = el("button", { type: "button", className: "pk-width" });
        widthButton.addEventListener("click", () => setWide(!wide));
        head = el("p", { className: "pk-head", hidden: true });
        head.setAttribute("role", "status");
        topper = el("div", { className: "pk-topper", hidden: true }, el("button", { type: "button", title: "Back to the top (Home)" }, icons.up()));
        topper.firstChild.setAttribute("aria-label", "Back to the top");
        topper.firstChild.addEventListener("click", () => {
          root.scrollTop = 0;
          root.focus({ preventScroll: true });
        });
        root.append(widthButton, head, list, foot, topper);
        root.addEventListener("scroll", () => {
          topper.hidden = root.scrollTop < root.clientHeight * 2;
          look();
        }, { passive: true });
        // X has single-key shortcuts; leave scrolling keys to the browser.
        root.addEventListener("keydown", (event) => {
          if (event.key === "Escape" && picks.active) picks.toggle(false);
          event.stopPropagation();
        });
        // As with X's own feed, the wheel works wherever the mouse is on the page.
        addEventListener("wheel", onWheel, { passive: true });
        addEventListener("resize", onResize);
        rolling.start();
        document.documentElement.setAttribute("data-xkeep-grid", "");
        putUnderMenus(root);
        buildEdge();
        anchor = bar;
        limits = null;
        cannotStretch = false;
        setKind();
        place();
        root.focus({ preventScroll: true });
        heard();
      },
      get isPicking() { return picks.active; },
      togglePicking: () => picks.toggle(),
      close() {
        if (!root) return;
        rolling.end();
        closeViewer();
        picks.end();
        clearTimeout(quiet);
        removeEventListener("wheel", onWheel);
        removeEventListener("resize", onResize);
        watcher.disconnect();
        nearby?.disconnect();
        nearby = returnTo = null;
        watched = null;
        unstretch();
        root.remove();
        edge.remove();
        root = list = foot = edge = head = topper = null;
        status = null;
        tiles.clear();
        document.documentElement.removeAttribute("data-xkeep-grid");
      },
      place(bar) {
        anchor = bar;
        place();
      },
      clear() {
        if (!root) return;
        rolling.stop();
        closeViewer();
        tiles.clear();
        setKind();
        root.scrollTop = 0;
        status = null;
        held = false;
        head.hidden = true;
        heard();
      },
      /** Says how many there are, above the first ones. */
      setCount(text) {
        if (!head) return;
        head.textContent = text;
        head.hidden = !text;
      },
      /** Takes a post out of the grid. Says what came before it, for `add`. */
      drop(postId) {
        const tile = tiles.get(postId);
        if (!tile) return null;
        const ids = [...tiles.keys()];
        const at = ids.indexOf(postId);
        // The large view goes on to the next one it can show.
        if (viewer?.postId === postId) {
          let found = null;
          for (let i = at + 1; i < ids.length && !found; i += 1) {
            const index = firstShow(tiles.get(ids[i]).post);
            if (index !== null) found = { postId: ids[i], index };
          }
          for (let i = at - 1; i >= 0 && !found; i -= 1) {
            const index = firstShow(tiles.get(ids[i]).post);
            if (index !== null) found = { postId: ids[i], index };
          }
          if (found) view(found.postId, found.index);
          else closeViewer();
        }
        picks.forget(postId);
        nearby?.unobserve(tile.node);
        tile.stop?.();
        const held = tile.node.contains(document.activeElement);
        tile.node.remove();
        tiles.delete(postId);
        // Whoever is going through the grid with the keyboard goes on from the next one.
        if (held) tiles.get(ids[at + 1] ?? ids[at - 1])?.node.querySelector(".pk-tile-open, a")?.focus();
        look();
        return at ? ids[at - 1] : "";
      },
      // X's own copy of a post isn't kept: X removes posts as you scroll, and holding on to them
      // would keep them all in memory.
      // `after` puts it right behind that post, instead of at the end.
      add({ article, ...post }, after = null) {
        const tile = cards ? buildCard(post) : build(post);
        if (cards && article) fillFrom(article, tile.node, post.postId);
        else if (cards) tile.node.prepend(plainCard(post));
        const next = !cards && (after === "" ? list.firstChild : after && tiles.get(after)?.node.nextSibling);
        tiles.set(post.postId, tile);
        if (next) {
          next.before(tile.node);
          // The arrow keys go by this order too.
          const all = [...tiles];
          all.splice(all.findIndex(([id]) => id === after) + 1, 0, all.pop()); // at the front after nothing
          tiles.clear();
          for (const [id, each] of all) tiles.set(id, each);
        } else if (cards) shelve(tile.node);
        else list.append(tile.node);
        if (!cards) watchTile(tile);
        picks.refresh(post);
        heard();
        markArrows();
      },
      setStatus(next) {
        status = next;
        drawFoot();
        markArrows();
      },
    };
  };
})();
