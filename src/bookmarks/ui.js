// The icons only the bookmarks side uses, and its menus.
(() => {
  const { el, svg, icons, floating, showMenu, closeMenu } = globalThis.XKeepUI;

  const HEART = "M12 20.3C6.2 16.2 3.2 12.8 3.2 9.2c0-2.8 2.1-4.9 4.7-4.9 1.7 0 3.2.9 4.1 2.3.9-1.4 2.4-2.3 4.1-2.3 2.6 0 4.7 2.1 4.7 4.9 0 3.6-3 7-8.8 11.1z";
  const RIBBON = "M5.5 3.7h13v16.6L12 15.6l-6.5 4.7z";
  Object.assign(icons, {
    search: () => svg([["circle", { cx: 10.5, cy: 10.5, r: 6.5 }], ["path", { d: "M15.3 15.3L21 21" }]]),
    edit: () => svg([["path", { d: "M4 20l1-4.5L16.5 4L20 7.5 8.5 19z" }]]),
    wide: () => svg([["path", { d: "M9 7l-5 5 5 5M15 7l5 5-5 5M4 12h16" }]]),
    narrow: () => svg([["path", { d: "M4 7l5 5-5 5M20 7l-5 5 5 5" }]]),
    grid: () => svg([[4, 4], [13.5, 4], [4, 13.5], [13.5, 13.5]].map(([x, y]) => ["rect", { x, y, width: 6.5, height: 6.5, rx: 1.4 }])),
    stepBack: () => svg([["path", { d: "M17 6l-8 6 8 6z", fill: "currentColor" }], ["path", { d: "M6.5 5.5v13" }]]),
    stepOn: () => svg([["path", { d: "M7 6l8 6-8 6z", fill: "currentColor" }], ["path", { d: "M17.5 5.5v13" }]]),
    loop: () => svg([["path", { d: "M4 11.5V10a3.5 3.5 0 0 1 3.5-3.5H20M17 3.5l3 3-3 3M20 12.5V14a3.5 3.5 0 0 1-3.5 3.5H4M7 20.5l-3-3 3-3" }]]),
    like: () => svg([["path", { d: HEART }]]),
    liked: () => svg([["path", { d: HEART, fill: "currentColor" }]]),
    bookmark: () => svg([["path", { d: RIBBON }]]),
    bookmarked: () => svg([["path", { d: RIBBON, fill: "currentColor" }]]),
    alike: () => svg([["rect", { x: 3, y: 3, width: 12.5, height: 12.5, rx: 2.5 }], ["path", { d: "M19 8.5h.1A1.9 1.9 0 0 1 21 10.4v8.2a2.4 2.4 0 0 1-2.4 2.4h-8.2a1.9 1.9 0 0 1-1.9-1.9V19" }]]),
    tag: () => svg([["path", { d: "M3.5 12.2V4.8c0-.7.6-1.3 1.3-1.3h7.4l8.3 8.3-8.7 8.7z" }], ["circle", { cx: 8.3, cy: 8.3, r: 1.3, fill: "currentColor", "stroke-width": 0 }]]),
    link: () => svg([["path", { d: "M10 14a4 4 0 0 0 5.7 0l3.6-3.6a4 4 0 0 0-5.7-5.7l-1.2 1.2M14 10a4 4 0 0 0-5.7 0l-3.6 3.6a4 4 0 0 0 5.7 5.7l1.2-1.2" }]]),
    up: () => svg([["path", { d: "M12 20V5M5.5 11.5L12 5l6.5 6.5" }]]),
    trash: () => svg([["path", { d: "M4 6.5h16M9 6V4h6v2M6 7l1 13h10l1-13" }]]),
  });

  /** entries: [{ icon, label, run }] */
  function openMenu(button, entries, label) {
    const menu = floating("pk-menu");
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", label);
    const rows = entries.map((entry) => {
      const row = el("button", "pk-row");
      row.type = "button";
      row.setAttribute("role", "menuitem");
      row.append(icons[entry.icon](), el("span", "pk-label", entry.label));
      row.addEventListener("click", ({ detail }) => {
        closeMenu();
        if (!detail) button.focus({ preventScroll: true }); // pressed with a key, which needs somewhere to go on from
        entry.run();
      });
      return row;
    });
    menu.append(...rows);
    showMenu(button, menu, rows);
  }

  Object.assign(globalThis.XKeepUI, { openMenu });
})();
