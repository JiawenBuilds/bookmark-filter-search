// The pieces everything here is drawn with: icons, menus and messages.
(() => {
  const SVG = "http://www.w3.org/2000/svg";
  const connected = () => Boolean(globalThis.chrome?.runtime?.id);

  // ---------- small DOM helpers ----------

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function svg(shapes, className) {
    const root = document.createElementNS(SVG, "svg");
    root.setAttribute("viewBox", "0 0 24 24");
    root.setAttribute("width", "1em");
    root.setAttribute("height", "1em");
    root.setAttribute("fill", "none");
    root.setAttribute("stroke", "currentColor");
    root.setAttribute("stroke-width", "2");
    root.setAttribute("aria-hidden", "true");
    if (className) root.setAttribute("class", className);
    for (const [tag, attributes] of shapes) {
      const shape = document.createElementNS(SVG, tag);
      for (const [name, value] of Object.entries(attributes)) shape.setAttribute(name, value);
      root.append(shape);
    }
    return root;
  }

  // Drawn on X's 24-unit grid with its 2-unit line weight. The extension's own ui.js adds the rest.
  const icons = {
    box: () => svg([["rect", { x: 3.5, y: 3.5, width: 17, height: 17, rx: 4.5 }]]),
    tick: () => svg([["rect", { x: 3.5, y: 3.5, width: 17, height: 17, rx: 4.5 }], ["path", { d: "M7.5 12.4l3.1 3.1 6-6.6", class: "pk-mark" }]]),
    close: () => svg([["path", { d: "M5 5l14 14M19 5L5 19" }]]),
    back: () => svg([["path", { d: "M15 5l-7 7 7 7" }]]),
    next: () => svg([["path", { d: "M9 5l7 7-7 7" }]]),
    pause: () => svg([["path", { d: "M8 5v14M16 5v14", "stroke-width": 3 }]]),
    play: () => svg([["path", { d: "M8 5.5l11 6.5-11 6.5z", fill: "currentColor" }]]),
    sliders: () => svg([["path", { d: "M3 7h9M18 7h3M3 17h3M12 17h9" }], ["circle", { cx: 15, cy: 7, r: 2.6 }], ["circle", { cx: 9, cy: 17, r: 2.6 }]]),
  };

  // Used for floating pieces on pages that don't define X's own colour variables.
  function theme() {
    const [r, g, b] = getComputedStyle(document.body).backgroundColor.match(/\d+/g)?.map(Number) ?? [255, 255, 255];
    return r + g + b < 384 ? "dark" : "light";
  }

  function floating(className) {
    const node = el("div", `pk-floating ${className}`);
    node.dataset.theme = theme();
    return node;
  }

  // ---------- toast ----------

  let toastTimer;
  /** `action`, if any, is a button beside the words: { label, run } */
  function toast(text, action = null) {
    document.querySelector(".pk-toast")?.remove();
    clearTimeout(toastTimer);
    const node = floating("pk-toast");
    node.setAttribute("role", "status");
    node.append(el("span", "", text));
    if (action) {
      const button = el("button", "", action.label);
      button.type = "button";
      button.addEventListener("click", () => {
        node.remove();
        action.run();
      });
      node.classList.add("pk-acts");
      node.append(button);
    }
    document.body.append(node);
    const leaveSoon = () => {
      if (!node.isConnected) return; // another one has taken its place
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => node.remove(), action ? 8000 : 4000);
    };
    // It stays while the mouse or the keyboard is on it.
    for (const type of ["pointerenter", "focusin"]) node.addEventListener(type, () => clearTimeout(toastTimer));
    for (const type of ["pointerleave", "focusout"]) node.addEventListener(type, leaveSoon);
    leaveSoon();
  }

  // ---------- menu ----------

  let closeMenu = () => {};
  /**
   * Shows `menu`, which has everything in it already, beside `button` until something else is clicked or
   * the button moves. The arrow keys go through `rows`, starting at `first`. `onKey(event)` gets each key
   * before that, and says whether it has dealt with it. `leaves(target)` says whether a click somewhere
   * else can leave the menu open, and `onClose()` hears once it's gone. Returns a function that puts it
   * where it belongs again, for when its width has changed.
   */
  function showMenu(button, menu, rows, { first = rows[0], onKey: before = () => false, leaves = () => false, onClose = () => {} } = {}) {
    closeMenu();
    document.body.append(menu);
    const at = button.getBoundingClientRect();
    const placeAcross = () => {
      const { width } = menu.getBoundingClientRect();
      menu.style.left = `${Math.min(Math.max(8, button.getBoundingClientRect().right - width), innerWidth - width - 8)}px`;
    };
    const { height } = menu.getBoundingClientRect();
    placeAcross();
    const fitsBelow = at.bottom + 4 + height <= innerHeight - 8;
    menu.style.top = `${fitsBelow ? at.bottom + 4 : Math.max(8, at.top - height - 4)}px`;
    button.setAttribute("aria-expanded", "true");
    first.focus({ preventScroll: true });

    const onPointer = ({ target }) => menu.contains(target) || leaves(target) || closeMenu();
    const onKey = (event) => {
      const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
      const press = event.key === "Enter" || event.key === " ";
      if (before(event)) event.preventDefault();
      else if (step) rows.at((rows.indexOf(document.activeElement) + step) % rows.length).focus();
      else if (event.key === "Escape" || event.key === "Tab") {
        closeMenu();
        button.focus({ preventScroll: true });
      } else if (!press) return;
      if (!press) event.preventDefault();
      event.stopPropagation(); // keep X's single-key shortcuts out of it
    };
    // It belongs to a button, so it closes once that has moved. Something else can scroll as well, such as
    // X's list behind something that covers it, which moves nothing that's in view.
    const onScroll = () => {
      const now = button.getBoundingClientRect();
      if (!button.isConnected || Math.abs(now.top - at.top) > 1 || Math.abs(now.left - at.left) > 1) closeMenu();
    };
    const onResize = () => closeMenu();
    closeMenu = () => {
      closeMenu = () => {};
      menu.remove();
      button.removeAttribute("aria-expanded");
      removeEventListener("pointerdown", onPointer, true);
      removeEventListener("keydown", onKey, true);
      removeEventListener("scroll", onScroll, true);
      removeEventListener("resize", onResize);
      onClose();
    };
    addEventListener("pointerdown", onPointer, true);
    addEventListener("keydown", onKey, true);
    addEventListener("scroll", onScroll, true);
    addEventListener("resize", onResize);
    return placeAcross;
  }

  globalThis.XKeepUI = { el, svg, icons, floating, theme, toast, connected, showMenu, closeMenu: () => closeMenu() };
})();
