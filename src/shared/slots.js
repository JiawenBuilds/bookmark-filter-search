// Our buttons in the row under a post. Each is a live copy of X's own Share button with a different icon,
// so size, spacing, hover, theme and accent colour all come from X itself.
(() => {
  const { el, icons } = globalThis.XKeepUI;

  /**
   * Where X's Share buttons are: { share, design }. New design: X marks them. Older design: Share is the
   * last thing in the reply bar. `skip(share)` says which ones to leave alone.
   */
  function shareSlots(skip = () => false) {
    const slots = [];
    for (const share of document.querySelectorAll('[data-engagement-action="share"]')) {
      if (!skip(share)) slots.push({ share, design: "new" });
    }
    if (!slots.length) {
      for (const reply of document.querySelectorAll('[role="group"] [data-testid="reply"]')) {
        const share = reply.closest('[role="group"]').lastElementChild;
        const real = share?.classList.contains("pk-slot") ? null : share;
        if (real?.querySelector("svg") && !real.contains(reply) && !skip(real)) slots.push({ share: real, design: "old" });
      }
    }
    return slots;
  }

  /** The whole row of buttons that a Share button is in, from Reply onwards. */
  function rowOf(share, design) {
    if (design === "old") return share.parentElement;
    let row = share.parentElement;
    while (row && row.tagName !== "ARTICLE" && !row.querySelector('[data-engagement-action="reply"]')) row = row.parentElement;
    return row && row.tagName !== "ARTICLE" ? row : share.parentElement;
  }

  const STRIP = ["id", "aria-haspopup", "aria-expanded", "aria-describedby", "aria-pressed", "data-slot",
    "data-testid", "data-engagement-action", "data-base-ui-tooltip-trigger", "data-popup-open", "data-pressed"];

  /**
   * A button that does `press(event)`, in the slot that goes into the row. What's kept on the slot, only our
   * own scripts can see: ownButton, ownIcon, ownState, and ownPost, the id of the post it's for.
   */
  function build(share, design, kind, press) {
    const copy = share.cloneNode(true);
    for (const node of [copy, ...copy.querySelectorAll("*")]) {
      for (const name of STRIP) node.removeAttribute(name);
    }
    const button = copy.matches("button") ? copy : copy.querySelector("button");
    const icon = button?.querySelector("svg");
    if (!icon) return null;

    // Match how the Bookmark button next door is wrapped, so narrow layouts treat both alike.
    let neighbour = share.previousElementSibling;
    while (neighbour?.classList.contains("pk-slot")) neighbour = neighbour.previousElementSibling;
    const isBookmark = neighbour?.matches(':has([data-engagement-action="bookmark"], [data-testid="bookmark"], [data-testid="removeBookmark"])');
    const slot = el("div", design === "new" && isBookmark && kind !== "select" ? neighbour.className : "");
    slot.classList.add("pk-slot", `pk-does-${kind}`);
    if (design === "old") slot.classList.add("pk-old");
    // In a conversation X draws a line down there, which shouldn't show through the box.
    if (kind === "select") slot.style.setProperty("--pk-page", getComputedStyle(document.body).backgroundColor);
    slot.append(copy);

    button.type = "button";
    button.classList.add("pk-button");
    button.tabIndex = 0;
    slot.ownIcon = icon;
    slot.ownButton = button;

    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.isTrusted) press(event); // only for you, not for a script on the page
    });
    // Clicking anywhere on a post opens it; don't let X see these.
    for (const type of ["pointerdown", "mousedown", "mouseup", "pointerup", "touchstart", "dblclick"]) {
      button.addEventListener(type, (event) => event.stopPropagation(), { passive: true });
    }
    button.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") event.stopPropagation();
    });
    return slot;
  }

  /** Puts another icon in. With `drawn`, that one, even where it's the same by name. */
  function setIcon(slot, name, drawn = null) {
    if (slot.ownState === name && !drawn) return;
    const next = drawn ?? icons[name]();
    const kept = slot.ownClass ??= slot.ownIcon.getAttribute("class") ?? "";
    next.setAttribute("class", `${kept} ${next.getAttribute("class") ?? ""}`.trim());
    slot.ownIcon.replaceWith(next);
    slot.ownIcon = next;
    slot.ownState = name;
  }

  /** Another extension can copy a post along with our buttons. Those do nothing, so they'd only be in the way. */
  function tidy() {
    for (const slot of document.querySelectorAll(".pk-slot")) if (!slot.ownButton) slot.remove();
  }

  /**
   * Runs `scan` soon after posts come or go, and once at the start. `failed(error)` hears when that went
   * wrong. `more` is what else a MutationObserver should look at.
   */
  function watch(scan, failed, more = {}) {
    let scheduled = false;
    function soon() {
      if (scheduled) return;
      scheduled = true;
      setTimeout(() => {
        scheduled = false;
        if (!document.body || document.hidden) return; // caught up on when the tab is shown
        try {
          scan();
        } catch (error) {
          failed(error); // one odd post mustn't stop the rest
        }
      }, 80);
    }
    document.addEventListener("visibilitychange", () => document.hidden || soon());

    const observer = new MutationObserver((records) => {
      if (scheduled) return;
      const ours = (node) => node.nodeType !== 1 || node.matches(".pk-slot, .pk-floating") || node.closest?.(".pk-slot, .pk-floating");
      if (records.some((r) => r.type === "attributes" || (!ours(r.target) && [...r.addedNodes, ...r.removedNodes].some((n) => !ours(n))))) soon();
    });
    const start = () => {
      observer.observe(document.documentElement, { childList: true, subtree: true, ...more });
      soon();
    };
    if (document.documentElement) start();
    else document.addEventListener("DOMContentLoaded", start);
    return { soon, stop: () => observer.disconnect() };
  }

  globalThis.XKeepSlots = { shareSlots, rowOf, build, setIcon, tidy, watch };
})();
