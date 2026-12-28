// What the viewer shows: a photo, video or GIF that can be zoomed into, and extra controls for
// anything that moves.
(() => {
  const { icons } = globalThis.XKeepUI;
  const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2];
  const MOST = 10; // times
  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

  function el(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  }

  // The part of the window a video gets, or the `box` given, in the screen's own pixels.
  const fit = ({ variants }, times = 1, box = { width: innerWidth - 144, height: innerHeight - 160 }) =>
    globalThis.XKeep.variantFor(variants, box.width * devicePixelRatio * times, box.height * devicePixelRatio * times);

  /**
   * item: as in a post, or undefined for text. `usual` is { loop, speed }, kept up to date here.
   * Gives { node, bar, key, at }: key(event) says whether it was one of the keys used here, and at() how many
   * seconds in what's on screen is.
   */
  globalThis.XKeepStage = (media, item, { usual, onUsual }) => {
    const node = el("div", { className: "pk-stage" }, media);
    if (!item) return { node, bar: null, key: () => false, at: () => 0 };
    const moves = item.kind !== "photo";
    const hasControls = Boolean(media.controls);

    // ---------- zooming ----------

    let scale = 1, x = 0, y = 0;
    let full = item.kind !== "photo" || item.url === item.large; // whether the full-size photo is here, or on its way

    // The size of the picture itself, without the empty space around a video.
    function shown() {
      const [w, h] = [media.offsetWidth, media.offsetHeight];
      const ratio = (media.naturalWidth || media.videoWidth) / (media.naturalHeight || media.videoHeight) || w / h;
      return { width: Math.min(w, h * ratio), height: Math.min(h, w / ratio) };
    }
    function draw() {
      const { width, height } = shown();
      const [mostX, mostY] = [Math.max(0, (width * scale - node.clientWidth) / 2), Math.max(0, (height * scale - node.clientHeight) / 2)];
      x = clamp(x, -mostX, mostX);
      y = clamp(y, -mostY, mostY);
      const zoomed = scale > 1;
      media.style.transform = zoomed ? `translate(${x}px, ${y}px) scale(${scale})` : "";
      node.toggleAttribute("data-zoomed", zoomed);
      if (hasControls && media.controls === zoomed) media.controls = !zoomed; // they'd be blown up too
    }
    // Keeps what's under the mouse where it is.
    function zoomTo(next, event) {
      const to = clamp(next, 1, MOST);
      if (to < 1.02) scale = 1;
      else {
        const box = node.getBoundingClientRect();
        const style = getComputedStyle(node);
        const pad = (side) => parseFloat(style[`padding${side}`]);
        const atX = event ? event.clientX - (box.left + pad("Left") + box.right - pad("Right")) / 2 : 0;
        const atY = event ? event.clientY - (box.top + pad("Top") + box.bottom - pad("Bottom")) / 2 : 0;
        x = atX - ((atX - x) * to) / scale;
        y = atY - ((atY - y) * to) / scale;
        scale = to;
        loadFull();
        if (moves) sharpen(scale);
      }
      if (scale === 1) x = y = 0;
      draw();
    }
    function loadFull() {
      if (full) return;
      full = true;
      const larger = new Image();
      larger.onload = () => {
        if (!media.isConnected) return;
        // On a very big screen the bigger file would otherwise take up more room, and jump.
        Object.assign(media.style, { maxWidth: `min(100%, ${media.offsetWidth}px)`, maxHeight: `min(100%, ${media.offsetHeight}px)` });
        media.src = item.url;
      };
      larger.src = item.url;
    }
    // Videos start with a version that suits the space they're in. A closer look, or the full screen,
    // may want a bigger one. It's fetched behind the scenes, then takes over at the same moment.
    let using = moves ? fit(item) : null;
    let fetching = null;
    function sharpen(times, box) {
      const better = fit(item, times, box);
      if (better.width <= using.width || better === fetching) return;
      fetching = better;
      const next = el("video", { muted: true, preload: "auto", src: better.url });
      next.currentTime = media.currentTime;
      next.addEventListener("canplay", () => {
        if (fetching !== better || !media.isConnected) return;
        const { paused, currentTime } = media;
        // The picture on screen now, held over the gap.
        const still = el("canvas", { className: "pk-still", width: media.videoWidth, height: media.videoHeight });
        still.getContext("2d").drawImage(media, 0, 0);
        const place = () => {
          Object.assign(still.style, { left: `${media.offsetLeft}px`, top: `${media.offsetTop}px`, width: `${media.offsetWidth}px`, height: `${media.offsetHeight}px`, transform: media.style.transform });
          if (still.isConnected) requestAnimationFrame(place); // zooming goes on meanwhile
        };
        node.append(still);
        place();
        const done = () => still.remove();
        media.addEventListener("seeked", () => (media.requestVideoFrameCallback(done), setTimeout(done, 400)), { once: true });
        media.addEventListener("error", done, { once: true });
        using = better;
        fetching = null;
        media.autoplay = false;
        media.src = better.url;
        // Only once it's known how long it is; asked for sooner, it may start from the beginning.
        media.addEventListener("loadedmetadata", () => (media.currentTime = currentTime), { once: true });
        if (!paused) media.play().catch(() => {});
      }, { once: true });
    }
    if (moves) media.addEventListener("fullscreenchange", () => document.fullscreenElement === media && sharpen(1, screen));

    node.addEventListener("wheel", (event) => {
      if (!event.target.closest(".pk-stage")) return;
      event.preventDefault();
      const pixels = event.deltaMode === 1 ? event.deltaY * 33 : event.deltaY;
      zoomTo(scale * Math.exp(-pixels * (event.ctrlKey ? 0.01 : 0.002)), event); // pinching counts as Ctrl
    }, { passive: false });

    let drag = null; // { x, y, moved }
    media.draggable = false;
    media.addEventListener("pointerdown", (event) => {
      if (scale === 1 || event.button !== 0) return;
      event.preventDefault();
      drag = { x: event.clientX, y: event.clientY, moved: false };
      media.setPointerCapture(event.pointerId);
    });
    media.addEventListener("pointermove", (event) => {
      if (!drag) return;
      const [dx, dy] = [event.clientX - drag.x, event.clientY - drag.y];
      if (!drag.moved && Math.hypot(dx, dy) < 4) return;
      Object.assign(drag, { x: event.clientX, y: event.clientY, moved: true });
      node.dataset.dragging = "";
      x += dx;
      y += dy;
      draw();
    });
    let justDragged = false;
    const drop = () => {
      justDragged = Boolean(drag?.moved);
      drag = null;
      delete node.dataset.dragging;
    };
    media.addEventListener("pointerup", drop);
    media.addEventListener("pointercancel", drop);
    media.addEventListener("click", () => {
      if (!justDragged && moves && !media.controls) toggle();
      justDragged = false;
    });
    media.addEventListener("dblclick", (event) => {
      if (scale === 1 && hasControls) return; // Chrome's own player goes full screen
      event.preventDefault();
      zoomTo(scale === 1 ? 2.5 : 1, event);
    });

    // ---------- playing ----------

    const toggle = () => (media.paused ? media.play().catch(() => {}) : media.pause());
    if (!moves) {
      return { node, bar: null, key: (event) => zoomKey(event.key), at: () => 0 };
    }

    // Which picture is on screen, and how long they last. Chrome says so as each one is drawn.
    let shownAt = null;
    let gap = null;
    let toStep = null; // where stepping got to, while Chrome is still finding it
    let queued = 0; // steps asked for meanwhile
    const watch = (now, { mediaTime }) => {
      const passed = shownAt === null ? 0 : mediaTime - shownAt;
      if (!media.paused && passed > 0.008 && passed < 0.25) {
        gap = Math.min(gap ?? 1, passed);
        globalThis.XKeepPosts.noteGap(item.key, gap);
      }
      shownAt = mediaTime;
      if (toStep !== null) {
        toStep = null;
        if (queued) step(0);
      }
      if (node.isConnected) media.requestVideoFrameCallback(watch);
    };
    media.requestVideoFrameCallback(watch);
    function step(by) {
      media.pause();
      queued += by;
      if ((media.seeking && toStep !== null) || !queued) return;
      const each = gap ?? 1 / 30;
      // The middle of the picture wanted, so rounding can't land on the one beside it.
      toStep = clamp((shownAt ?? media.currentTime) + (queued + 0.5) * each, 0, Math.max(0, media.duration - 0.001) || 0);
      queued = 0;
      media.currentTime = toStep;
    }

    const button = (icon, label, run) => {
      const made = el("button", { type: "button", title: label }, icons[icon]());
      made.setAttribute("aria-label", label);
      made.addEventListener("click", run);
      return made;
    };
    const play = button("play", "Play or pause (Space)", toggle);
    const drawPlay = () => play.replaceChildren(icons[media.paused ? "play" : "pause"]());
    media.addEventListener("play", drawPlay);
    media.addEventListener("pause", drawPlay);

    const speed = el("select", { title: "Speed" }, ...SPEEDS.map((value) => el("option", { value, textContent: `${value}x` })));
    speed.setAttribute("aria-label", "Speed");
    const setSpeed = (value) => {
      media.defaultPlaybackRate = media.playbackRate = value;
    };
    setSpeed(usual.speed);
    speed.value = usual.speed;
    speed.addEventListener("change", () => setSpeed(Number(speed.value)));
    media.addEventListener("ratechange", () => { // also from Chrome's own menu
      if (!SPEEDS.includes(media.playbackRate)) return;
      usual.speed = media.playbackRate;
      speed.value = media.playbackRate;
    });

    const loop = button("loop", "Loop", () => {
      media.loop = usual.loop = !media.loop;
      drawLoop();
      if (media.loop && media.ended) media.play().catch(() => {});
      onUsual();
    });
    const drawLoop = () => loop.setAttribute("aria-pressed", String(media.loop));
    if (item.kind === "video") media.loop = usual.loop;
    drawLoop();

    const bar = el("div", { className: "pk-bar" }, button("stepBack", "Back one frame ( , )", () => step(-1)), play,
      button("stepOn", "Forward one frame ( . )", () => step(1)), speed, ...(item.kind === "video" ? [loop] : []));
    bar.setAttribute("role", "toolbar");
    bar.setAttribute("aria-label", "Playback");

    function zoomKey(key) {
      if (key === "+" || key === "=") zoomTo(scale * 1.4);
      else if (key === "-") zoomTo(scale / 1.4);
      else if (key === "0") zoomTo(1);
      else return false;
      return true;
    }
    return {
      node, bar,
      at: () => shownAt ?? media.currentTime,
      key(event) {
        if (event.key === " ") {
          // A focused button or player answers to the space bar itself.
          if (event.target.closest?.("button, select, video[controls], a")) return false;
          toggle();
        } else if (event.key === "," || event.key === ".") step(event.key === "." ? 1 : -1);
        else return zoomKey(event.key);
        return true;
      },
    };
  };
  globalThis.XKeepStage.fit = fit;
})();
