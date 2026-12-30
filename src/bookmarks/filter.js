// Search and media filters for the Bookmarks and Likes pages.
//
// Bookmarks: drives X's own bookmark search, which understands more than its box lets on. X does
// the finding, so results come straight from the whole collection.
// Likes, folders, profiles, or anywhere X's search can't be used: filters the list on the page as it loads.
(() => {
  const { composeQuery, needsMemory, canCheckHere, cleanTag, describeDates, suggestName, sameSearch, LANGUAGES, WHEN, MEMORY_ONLY, SORTS, VIDEO_FILTERS, wantsVideo, EMPTY_SEARCH: EMPTY } = globalThis.XKeep;
  const ui = globalThis.XKeepUI;
  const beside = globalThis.XKeepBeside;
  const look = globalThis.XKeepLook;
  const { kindsOf, listed, identify } = globalThis.XKeepPosts;
  const BOOKMARKS = /^\/i\/(history|bookmarks)\/?$/;
  const LIKES = /^\/i\/history\/likes\/?$/;
  const FOLDER = /^\/i\/(?:history\/)?bookmarks\/\d+\/?$/; // one of X's own bookmark folders
  // Somebody's profile, on any of its tabs that hold posts.
  const PROFILE = /^\/(\w{1,15})(?:\/(with_replies|reposts|media|highlights|likes|photos|videos))?\/?$/;
  const NOT_PEOPLE = /^(home|explore|notifications|messages|i|settings|search|compose|jobs|login|logout|signup|tos|privacy|about|communities|hashtag|intent|share|download)$/i;
  const TYPES = [["all", "All"], ["gif", "GIFs"], ["video", "Videos"], ["photo", "Photos"], ["text", "Text"]];

  const alive = () => Boolean(globalThis.chrome?.runtime?.id);
  const visible = (node) => Boolean(node?.checkVisibility());
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));

  let page = null; // "bookmarks" | "likes" | "folder" | "profile" | null
  let spot = ""; // which folder, or which profile and which of its tabs
  let current = { ...EMPTY };
  let searches = []; // saved: { id, name, words, type, and when/since/until/lang if used }
  let bar = null;
  let useScroll = false; // X's search couldn't be used here
  let browsing = null; // the grid is showing what's remembered, without X's search: see startBrowsing
  let library = null; // how much is remembered: { total, size, complete, tags: [[name, count]] }
  let remembering; // whether you agreed to that: true, false, or null if you haven't said. Undefined until it's known
  let restore = null; // the search to go back to after a reload
  let digging = null; // going further back behind the grid: { total, count, found }
  const wall = globalThis.XKeepGrid({ onHungry: () => scroller.low(), onAsk: () => scroller.gesture(), onPick: () => drawSelect(), onTag: (button, ids) => tagPosts(button, ids, button && keeperOf(wall.postOf(ids[0]))), onMenu: (button, post, index) => ui.openMenu(button, optionsFor(button, post, index, keeperOf(post)), "Bookmark options"), actions: (ids, posts) => selectedActions(ids, posts), onPlace: () => scroller.keepTop(), onLook: (key, look) => keepLook(key, look), onReact: (post, kind) => react(post, kind), reaction: (id) => reactionOf(id), similar: (post, index) => similarTo(post, index), removing: (post) => removerOf(post), isText: () => current.type === "text", looks: () => remembering === true });

  function el(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  }

  // ---------- profiles ----------

  const personHere = () => {
    const name = location.pathname.match(PROFILE)?.[1];
    return name && !NOT_PEOPLE.test(name) ? name.toLowerCase() : null;
  };
  // X's photo and video tab: bare pictures in rows, or a list of videos.
  const onMedia = () => page === "profile" && /\/(media|photos|videos)\/?$/.test(location.pathname);
  function whereNow() {
    if (BOOKMARKS.test(location.pathname)) return ["bookmarks", ""];
    if (LIKES.test(location.pathname)) return ["likes", ""];
    if (FOLDER.test(location.pathname)) return ["folder", location.pathname.replace(/\/$/, "")];
    const name = personHere();
    if (name && pageTabs()?.querySelector(`a[href^="/${name}/" i]`)) return ["profile", location.pathname.toLowerCase().replace(/\/$/, "") + location.search];
    return [null, ""];
  }
  // The part of the page that holds a profile's tabs and nothing of its list.
  function tabRow() {
    const list = scroller.findList();
    let node = pageTabs();
    if (!node || !list) return null;
    while (node.parentElement && !node.parentElement.contains(list)) node = node.parentElement;
    return node.parentElement ? node : null;
  }

  // X's older design lets a profile's tabs scroll away. With the grid open they stay, right under the
  // name at the top, as they do in the newer one.
  function stickTabs(on) {
    const held = document.querySelector("[data-xkeep-stick]");
    const row = on && page === "profile" && bar?.isConnected ? bar.parentElement : null;
    if (held === row) return;
    held?.removeAttribute("data-xkeep-stick");
    for (const name of ["--xkeep-stick", "--xkeep-back"]) held?.style.removeProperty(name);
    if (!row || getComputedStyle(row).position === "sticky") return;
    const title = topSection(document.querySelector('main [data-testid="app-bar-back"]'));
    row.setAttribute("data-xkeep-stick", "");
    row.style.setProperty("--xkeep-stick", `${title?.offsetHeight ?? 0}px`);
    row.style.setProperty("--xkeep-back", getComputedStyle(document.body).backgroundColor);
  }

  // ---------- X's search box ----------

  const searchInput = () =>
    [...document.querySelectorAll('main input[type="text"], main input[role="combobox"]')].find(
      (input) => !bar?.contains(input) && !input.closest("[role='dialog'], form[aria-label='Post']") &&
        /bookmark/i.test(`${input.placeholder} ${input.getAttribute("aria-label") ?? ""}`),
    ) ?? document.querySelector('main [data-testid="primaryColumn"] [data-testid="SearchBox_Search_Input"]');

  const headerButtons = () => [...(headerOf()?.querySelectorAll('button, a[href]') ?? [])]
    .filter((node) => !bar?.contains(node) && !tabsCopy?.contains(node) && node.getAttribute("role") !== "tab" && !node.closest('[role="tab"]') && visible(node));
  const searchButton = () => {
    const buttons = headerButtons();
    return buttons.find((b) => /search/i.test(`${b.getAttribute("aria-label")} ${b.dataset.testid ?? ""}`))
      // In other languages: the last icon in the title row.
      ?? (buttons.length > 1 && !buttons.at(-1).hasAttribute("aria-haspopup") ? buttons.at(-1) : null);
  };

  // A post with several GIFs or photos has a tab list of its own, for swiping between them.
  const pageTabs = () => [...document.querySelectorAll('main [role="tablist"]')]
    .find((tabs) => !tabs.closest('article, li, [data-testid="cellInnerDiv"]'));

  function headerOf() {
    if (page === "profile") return tabRow();
    const tabs = pageTabs();
    return tabs?.closest("header")
      ?? tabs?.closest("nav")?.parentElement?.parentElement
      ?? (bar?.isConnected ? bar.parentElement : null)
      ?? document.querySelector("main header")
      ?? topSection(searchInput())?.firstElementChild ?? null;
  }

  // X takes its Bookmarks and Likes tabs away during a search, which would move our bar up into their
  // place and back again. A copy of them holds the space meanwhile, and does what they do.
  let tabsLook = null; // what the tabs looked like when last seen
  let tabsCopy = null;
  let tabsKept = null;
  function recallTabs() {
    tabsKept ??= "";
    try {
      const row = new DOMParser().parseFromString(sessionStorage.getItem("xkeep:tabs") ?? "", "text/html").body.firstElementChild;
      if (!row || row.querySelector("script, iframe, article") || !(row.matches('[role="tablist"]') || row.querySelector('[role="tablist"]'))) return;
      for (const node of [row, ...row.querySelectorAll("*")]) for (const { name } of [...node.attributes]) if (/^on/i.test(name)) node.removeAttribute(name);
      tabsLook = document.importNode(row, true);
    } catch { /* storage blocked */ }
  }
  function rememberTabs() {
    const tabs = pageTabs();
    const header = tabs && headerOf();
    if (!header?.contains(tabs)) return;
    // The whole row they're in, as long as nothing else is.
    const alone = (node) => [...node.querySelectorAll("button, a[href], h1, h2")].every((each) => tabs.contains(each)) && !node.contains(bar);
    let row = tabs;
    while (row.parentElement !== header && alone(row.parentElement)) row = row.parentElement;
    tabsLook = row.cloneNode(true);
    // For a reload in the middle of a search, where the older design never shows them.
    const html = tabsLook.outerHTML;
    if (html === tabsKept || html.length > 50_000) return;
    tabsKept = html;
    try {
      sessionStorage.setItem("xkeep:tabs", html);
    } catch { /* storage blocked */ }
  }
  function copyTabs() {
    const copy = tabsLook.cloneNode(true);
    copy.style.removeProperty("display"); // the newer design only hides them
    copy.classList.add("pk-tabs");
    const tabs = [...copy.querySelectorAll('[role="tab"]')];
    for (const node of [copy, ...copy.querySelectorAll("*")]) for (const name of ["id", "aria-haspopup", "aria-expanded", "aria-controls"]) node.removeAttribute(name);
    (copy.matches('[role="tablist"]') ? copy : copy.querySelector('[role="tablist"]')).setAttribute("role", "group");
    tabs.forEach((tab, i) => {
      tab.setAttribute("role", tab.tagName === "A" ? "link" : "button");
      tab.removeAttribute("aria-selected");
      tab.tabIndex = 0;
      tab.addEventListener("click", (event) => {
        if (event.ctrlKey || event.metaKey || event.shiftKey) return; // a link opens in its own tab, as ever
        event.preventDefault();
        event.stopPropagation();
        pressTab(i);
      });
      tab.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        event.stopPropagation();
        pressTab(i);
      });
    });
    return copy;
  }
  // The first tab is Bookmarks: back to the whole list. The others are X's own to open.
  async function pressTab(i) {
    if (!pageTabs() || i === 0) change({ ...EMPTY });
    if (i === 0) return;
    for (let n = 0; n < 40 && !pageTabs(); n++) await wait(50);
    pageTabs()?.querySelectorAll('[role="tab"]')[i]?.click();
  }
  /** Called on every change to the page, before it's drawn, so the bar never moves. */
  function holdTabs() {
    if (!tabsCopy && (page !== "bookmarks" || !bar)) return;
    const searching = page === "bookmarks" && Boolean(searchInput()) && !pageTabs()?.checkVisibility();
    // The older design throws the bar out along with its tabs, both ways.
    if (!bar.isConnected && (searching || (page === "bookmarks" && pageTabs()))) {
      headerOf()?.append(bar);
    }
    if (!searching || !bar.isConnected) {
      tabsCopy?.remove();
      tabsCopy = null;
      return;
    }
    if (!tabsCopy && pageTabs()) rememberTabs();
    if (!tabsLook && tabsKept === null) recallTabs();
    if (!tabsCopy && tabsLook) tabsCopy = copyTabs();
    if (tabsCopy && tabsCopy.nextSibling !== bar) bar.before(tabsCopy);
  }

  // X's older design swaps everything above the list, our bar included, for its search box.
  function topSection(node) {
    while (node && node.tagName !== "MAIN" && getComputedStyle(node).position !== "sticky") node = node.parentElement;
    return node?.tagName === "MAIN" ? null : node;
  }

  // X's own box would show the raw search codes, so ours stands in for it.
  let covered = null;
  function coverSearchBox() {
    const input = searchInput();
    if (!input || !bar?.isConnected || useScroll || digging || browsing) return;
    if (covered?.isConnected && covered.contains(input) && covered.hasAttribute("data-xkeep-covered")
      && !covered.querySelector("article, h2")) return;
    // Take the wrappers around the box, but never one that also holds the results. X adds the
    // results a moment after the box, so this is worked out afresh each time.
    let row = input.closest("form") ?? input.parentElement;
    while (row.parentElement?.children.length === 1 && row.parentElement.tagName !== "MAIN"
      && !row.parentElement.contains(bar)) row = row.parentElement;
    // Older design: the box shares its row with the Back button, which has to stay.
    const back = document.querySelector('main [data-testid="app-bar-back"]');
    if (back && topSection(input)?.contains(back)) while (!row.parentElement.contains(back)) row = row.parentElement;
    for (const old of document.querySelectorAll("[data-xkeep-covered]")) if (old !== row) old.removeAttribute("data-xkeep-covered");
    if (!row.hasAttribute("data-xkeep-covered")) row.setAttribute("data-xkeep-covered", "");
    covered = row;
  }

  // X's "No results for ..." repeats the raw codes; show what was asked for instead.
  function tidyMessage() {
    const query = composeQuery(current);
    for (const heading of document.querySelectorAll("main h2, main [role='heading'], main [data-testid='empty_state_header_text'] span")) {
      if (heading.childElementCount || bar?.contains(heading)) continue;
      const text = query && heading.textContent.includes(query) && query !== current.words.trim()
        ? heading.textContent.replace(query, suggestName(current)) : null;
      if (text === null) heading.removeAttribute("data-xkeep-text");
      else if (heading.getAttribute("data-xkeep-text") !== text) heading.setAttribute("data-xkeep-text", text);
    }
  }

  function setNative(input, text) {
    if (input.value === text) return;
    input.value = text;
    input.dispatchEvent(new InputEvent("input", { bubbles: true }));
  }

  let opening = null;
  let searchOpen = false;
  function openSearch() {
    if (searchInput()) return Promise.resolve(true);
    opening ??= (async () => {
      const field = bar?.querySelector(".pk-search input");
      const typing = document.activeElement === field;
      searchButton()?.click();
      for (let i = 0; i < 40 && !searchInput(); i++) await wait(50);
      holdTabs();
      coverSearchBox();
      if (typing) field.focus({ preventScroll: true });
      return Boolean(searchInput());
    })().finally(() => (opening = null));
    return opening;
  }

  function closeSearch() {
    const input = searchInput();
    if (!input) return;
    const field = bar?.querySelector(".pk-search input");
    if (field && document.activeElement === field) keepTyping(field);
    setNative(input, "");
    settle();
    const back = document.querySelector('main [data-testid="app-bar-back"]') ?? headerButtons()[0];
    if (back) back.click();
    // Only where the search is a step of its own; otherwise this would leave the page.
    else if (new URLSearchParams(location.search).has("search")) history.back();
  }

  // The older design takes the bar out of the page for a moment, and the cursor with it.
  async function keepTyping(field) {
    for (let i = 0; i < 20 && searchInput(); i++) await wait(50);
    await wait(20);
    if (field.isConnected && document.activeElement === document.body) field.focus({ preventScroll: true });
  }

  // Leaving a search slides X's tabs in under the pointer. Ignore clicks on them for a moment, so a
  // double-click on All can't open the Bookmarks menu, which holds "Clear all Bookmarks".
  let settling;
  function settle() {
    const root = document.documentElement;
    root.setAttribute("data-xkeep-settling", "");
    clearTimeout(settling);
    settling = setTimeout(() => root.removeAttribute("data-xkeep-settling"), 900);
  }

  // From a picture in the grid or the list. The search before it comes back afterwards.
  let beforeSimilar = null;
  let similarLabel = "";
  let similarPost = null; // the post it's in, which may not be remembered yet
  /** Shows which bookmarks look like this picture. Null where that can't be found out. */
  function similarTo(post, index) {
    if (page !== "bookmarks" || useScroll || remembering !== true || !library?.total || !post.items[index]) return null;
    return async () => {
      await wall.lookNow(post.items[index]);
      if (!current.like) beforeSimilar = { ...current };
      similarLabel = `Similar to @${post.username}'s ${{ gif: "GIF", video: "video", photo: "photo" }[post.items[index].kind]}`;
      similarPost = { id: post.postId, username: post.username, text: post.text, items: post.items };
      change({ ...EMPTY, like: `${post.postId}:${index}` });
    };
  }

  // X's search knows nothing of tags, sorting and the like. Where what's remembered can't answer a search
  // either, let go of those, so the bar only shows what the results go by.
  function letGo() {
    const together = page === "bookmarks" && !useScroll && !canCheckHere(current);
    Object.assign(current, MEMORY_ONLY);
    remember();
    drawBar();
    ui.toast(`Tags, sorting, copies and video filters ${together ? "don't work together with the rest of this search" : "can't be used right now"}, so they're off.`);
  }

  let turn = 0;
  let starting = false; // a search is waiting to hear what's remembered
  async function run() {
    const mine = ++turn;
    digging = browsing = restore = null;
    remember();
    drawBar();
    if (needsMemory(current) && (useScroll || !canCheckHere(current))) letGo();
    if (page !== "bookmarks" || useScroll) {
      scroller.choose(current.type);
      return;
    }
    if (needsMemory(current) && !wall.isOpen) {
      setGrid(true); // comes back here
      return;
    }
    if (wall.isOpen && !library) {
      starting = true;
      await loadLibrary();
      starting = false;
      if (mine !== turn) return;
    }
    if (usesLibrary()) {
      scroller.browse();
      return;
    }
    if (needsMemory(current)) letGo();
    const query = composeQuery(current);
    if (!query) {
      if (searchInput()) scroller.restart("all", true, 500);
      else scroller.choose("all");
      closeSearch();
      return;
    }
    const ready = await openSearch();
    if (mine !== turn) return;
    if (!ready) {
      useScroll = true;
      drawBar();
      if (current.words) look.failed("X's bookmark search didn't open, so only the media filters work here.", "search.not-opened");
      scroller.choose(current.type);
      return;
    }
    const newResults = searchInput().value !== query;
    setNative(searchInput(), query);
    // X leaves out posts with media of their own, but not ones that quote a post with media.
    scroller.restart(current.type === "text" ? "text" : "all", newResults);
    scrollTo(0, 0);
  }

  let typing = null; // the wait before searching for what's being typed
  const stopTyping = () => {
    clearTimeout(typing);
    typing = null;
  };
  /** Searches for what's been typed so far, rather than after the pause. */
  const searchNow = () => typing !== null && change({});

  function change(next) {
    // Words still being typed belong to it too, or they'd be lost.
    if (typing !== null && !("words" in next)) next = { ...next, words: bar.querySelector(".pk-search input").value };
    stopTyping();
    scroller.older.stop();
    // Only the search itself: a saved one also carries its name and id.
    for (const key of Object.keys(EMPTY)) if (key in next) current[key] = next[key];
    // Length, shape and quality are about videos. Picking another kind lets go of them.
    if (!["all", "video"].includes(current.type) && wantsVideo(current)) Object.assign(current, "type" in next && !wantsVideo(next) ? { length: "", shape: "", sharp: "" } : { type: "video" });
    run();
  }

  // Once your list has been gone through, or a good part of it, what's remembered knows more than
  // X's search does. It answers at once, and X isn't asked for anything.
  let loading = null;
  const loadLibrary = () => (loading ??= scroller.stats().then((stats) => {
    if (!stats) return; // X's menu, which says whose bookmarks these are, isn't there yet
    library = stats;
    drawBar();
  }).finally(() => (loading = null)));
  const refreshLibrary = async () => {
    await loading;
    return loadLibrary();
  };
  const usesLibrary = () => page === "bookmarks" && wall.isOpen && !useScroll && Boolean(library?.total) && canCheckHere(current)
    // Without new ones being remembered, what's there doesn't have your latest bookmarks.
    && (needsMemory(current) || (remembering === true && (library.complete || library.size >= 1500) && scroller.canList()));

  /** Goes back to the search from before a reload. Says whether it did. */
  function comeBack() {
    // Where only what's remembered can answer it, that has to be known first. X's search does the others.
    if (!restore || !wall.isOpen || (!library && needsMemory(restore))) return false;
    current = restore;
    run();
    return true;
  }

  // Opening a post and coming back should not lose the search.
  const remember = () => {
    if (page === "profile" || page === "folder") return; // the search it would replace is the one for your bookmarks
    try {
      sessionStorage.setItem("xkeep:search", JSON.stringify(current.like ? { ...current, from: similarPost } : current));
    } catch { /* storage blocked */ }
  };
  const recall = () => {
    try {
      const { from = null, ...search } = JSON.parse(sessionStorage.getItem("xkeep:search")) ?? {};
      similarPost ??= from;
      return { ...EMPTY, ...search };
    } catch {
      return { ...EMPTY };
    }
  };

  // Set just before reloading from the grid, so the same search comes back even where X's own
  // search box wasn't open.
  let resume = false;
  try {
    resume = sessionStorage.getItem("xkeep:resume") === "1";
    sessionStorage.removeItem("xkeep:resume");
  } catch { /* storage blocked */ }

  // ---------- grid ----------

  // Kept for the tab, so opening a post and coming back returns to the grid. On profiles only for that
  // person: the next one starts out as X shows it.
  const gridMark = () => (page === "profile" ? ["xkeep:grid:profile", personHere() ?? ""] : ["xkeep:grid", "1"]);
  const wantsGrid = () => {
    try {
      const [key, mark] = gridMark();
      return Boolean(mark) && sessionStorage.getItem(key) === mark;
    } catch {
      return false;
    }
  };
  function setGrid(on) {
    scroller.older.stop();
    try {
      const [key, mark] = gridMark();
      sessionStorage.setItem(key, on ? mark : "");
    } catch { /* storage blocked */ }
    if (on === wall.isOpen) return;
    if (on) {
      stickTabs(true);
      wall.open(bar);
      if (page === "bookmarks" && !useScroll) {
        const mine = turn;
        const goOn = () => {
          if (!wall.isOpen || mine !== turn) return false;
          if (!comeBack() && (needsMemory(current) || usesLibrary())) run();
          return browsing !== null;
        };
        if (library && goOn()) return;
        if (!library) loadLibrary().then(goOn);
      }
      scroller.regrid();
    } else {
      const wasBrowsing = browsing !== null;
      browsing = null;
      wall.close();
      scroller.regrid();
      stickTabs(false);
      if (onMedia() && current.type !== "all") change({ type: "all" }); // the choice is only there in the grid
      if (wasBrowsing) { // X's own search takes over in the list
        Object.assign(current, MEMORY_ONLY); // these only work in the grid
        run();
      }
    }
    drawBar();
  }

  // ---------- liking and bookmarking from the grid ----------

  // Each press here is one press of X's own button, on X's own copy of the post, so X does the rest.
  // Nothing is ever pressed for more than one post, and nothing is sent from here.
  const OWN_BUTTONS = {
    like: '[data-engagement-action="like"] button, button[data-engagement-action="like"], [data-testid="like"], [data-testid="unlike"]',
    bookmark: '[data-engagement-action="bookmark"] button, button[data-engagement-action="bookmark"], [data-testid="bookmark"], [data-testid="removeBookmark"]',
  };
  const isOn = (button) => button.getAttribute("aria-pressed") === "true" || button.matches('[data-testid="unlike"], [data-testid="removeBookmark"]');
  const reactions = { like: new Map(), bookmark: new Map() }; // post -> on or not, as last seen on X's page
  // What a tile offers: the one thing its page isn't already about, or both on a profile.
  const kindsHere = () => ({ likes: ["bookmark"], profile: ["like", "bookmark"] })[page] ?? ["like"];
  const reactionOf = (id) => kindsHere().map((kind) => ({ kind, on: reactions[kind].get(id) === true }));
  function noteReaction(id, row) {
    for (const kind of kindsHere()) {
      const button = row.querySelector(OWN_BUTTONS[kind]);
      if (!button || reactions[kind].get(id) === isOn(button)) continue;
      reactions[kind].set(id, isOn(button));
      wall.reacted(id);
    }
  }

  // X only has the posts near where its own list is, and the rest are just remembered here. For one of
  // those, X's page for it opens in a small window, where you press X's button yourself. It closes once
  // that's done. Says whether it was.
  function askInWindow(post, kind, wanted) {
    const { postId, username } = post;
    // X has a page made for liking one post.
    const address = kind === "like" && wanted ? `https://x.com/intent/like?tweet_id=${postId}` : `https://x.com/${username}/status/${postId}`;
    const [width, height] = kind === "like" && wanted ? [620, 620] : [680, 860];
    const own = window.open(address, "bookmark-filter-press",
      `popup,width=${width},height=${height},left=${Math.round(screenX + (outerWidth - width) / 2)},top=${Math.round(Math.max(0, screenY + (outerHeight - height) / 2))}`);
    if (!own) {
      ui.toast("Chrome blocked the small window for this post. Allow pop-ups for x.com, or open the post.");
      return Promise.resolve(false);
    }
    return watchWindow(own, postId, kind, wanted);
  }
  async function watchWindow(own, postId, kind, wanted) {
    for (let i = 0; i < 240 && !own.closed && alive(); i++) {
      await wait(500);
      try {
        const post = [...own.document.querySelectorAll("article")].find((node) => node.querySelector(`a[href*="/status/${postId}"]`));
        const button = post?.querySelector(OWN_BUTTONS[kind]);
        if (!button || isOn(button) !== wanted) continue;
        await wait(700);
        own.close();
        return true;
      } catch {
        return false; // it went to another site
      }
    }
    return false;
  }

  // One bookmark at a time, by one press of X's own Bookmark button. X then does the rest.
  function removerOf(post) {
    if (page !== "bookmarks") return null;
    return async () => {
      const { postId } = post;
      if (await keep(post, false)) return; // X said no, and shows its own message, or the window was closed without it
      const after = wall.isOpen ? wall.drop(postId) : null;
      scroller.recount(postId, false);
      ui.toast("Bookmark removed.", { label: "Undo", run: () => putBack(post, after) });
      refreshLibrary();
    };
  }
  async function putBack(post, after) {
    const { postId } = post;
    if (!(await keep(post, true))) return;
    await scroller.memory("putBack", postId);
    if (wall.isOpen && !wall.has(postId)) wall.add(post, after);
    scroller.recount(postId, true);
    refreshLibrary();
  }

  async function react(post, kind) {
    const { postId } = post;
    let on = await scroller.press(postId, OWN_BUTTONS[kind], isOn);
    if (on === null) {
      const wanted = reactions[kind].get(postId) !== true;
      if (!(await askInWindow(post, kind, wanted))) return;
      on = wanted;
    }
    reactions[kind].set(postId, on);
    wall.reacted(postId);
    globalThis.XKeepPicks.redraw();
  }

  // ---------- bookmarking a post from anywhere ----------

  const buttonOf = (id) => [...document.querySelectorAll("article")].find((node) => identify(node)?.postId === id)?.querySelector(OWN_BUTTONS.bookmark);
  /** Takes in which of the posts on X's page are bookmarked. */
  function seeBookmarks() {
    for (const article of document.querySelectorAll("article")) {
      const button = article.querySelector(OWN_BUTTONS.bookmark);
      const id = button && identify(article)?.postId;
      if (!id || reactions.bookmark.get(id) === isOn(button)) continue;
      reactions.bookmark.set(id, isOn(button));
      wall.reacted(id);
    }
  }
  const isKept = (id) => (page === "bookmarks" && wall.isOpen) || (reactions.bookmark.get(id) ?? (page === "bookmarks" || page === "folder"));

  /** One press of X's own button, unless it's as wanted already. Says whether the post is bookmarked then. */
  async function pressOwn(button, wanted) {
    const scope = button.closest("article") ?? button.parentElement?.parentElement;
    const id = identify(scope)?.postId;
    const find = () => (button.isConnected && button.matches(OWN_BUTTONS.bookmark) ? button : scope?.querySelector(OWN_BUTTONS.bookmark));
    const now = find();
    if (!now) return !wanted;
    if (isOn(now) === wanted) return wanted;
    now.click();
    for (let i = 0; i < 40; i++) {
      await wait(75);
      if (!wanted && (!scope?.isConnected || identify(scope)?.postId !== id)) return false; // X took it out of its list
      const then = find();
      if (then && isOn(then) === wanted) return wanted;
    }
    return !wanted;
  }

  /** Bookmarks a post, or takes that back, wherever X has its button. Says whether it's bookmarked in the end. */
  async function keep(post, wanted) {
    const { postId } = post;
    const button = wall.isOpen ? null : buttonOf(postId); // behind the grid, X's list may have to be moved first
    const on = button ? await pressOwn(button, wanted)
      : await scroller.press(postId, OWN_BUTTONS.bookmark, isOn, !wanted) ?? ((await askInWindow(post, "bookmark", wanted)) === wanted);
    reactions.bookmark.set(postId, on);
    if (on) scroller.keepPost(postId);
    else scroller.forgetPost(postId);
    wall.reacted(postId);
    globalThis.XKeepPicks.redraw();
    return on;
  }

  function copyLinks(posts) {
    const links = posts.map(({ username, postId }) => `https://x.com/${username}/status/${postId}`);
    navigator.clipboard.writeText(links.join("\n")).then(() => ui.toast(links.length === 1 ? "Link copied." : `${links.length.toLocaleString()} links copied, one on each line.`),
      () => ui.toast("Chrome wouldn't let that be copied."));
  }

  /** What a right-click on a post's Bookmark or Like button offers. `keeper` bookmarks it, if it isn't yet. */
  function optionsFor(button, post, index, keeper) {
    const [others, similar, remove] = [savedFrom(post.username), similarTo(post, index), wall.isOpen ? removerOf(post) : null];
    return [
      ...(others ? [{ icon: "search", label: `Saved from @${post.username}`, run: others }] : []),
      ...(similar ? [{ icon: "alike", label: "Find similar", run: similar }] : []),
      { icon: "tag", label: "Tag…", run: () => tagPosts(button, [post.postId], keeper) },
      { icon: "link", label: "Copy link", run: () => copyLinks([post]) },
      ...(remove ? [{ icon: "trash", label: "Remove bookmark", run: remove }] : []),
    ];
  }

  /** What can be done with selected posts. Pressing X's button is only ever for one. */
  function selectedActions(ids, posts) {
    seeBookmarks();
    const one = posts.length === 1 ? posts[0] : null;
    const loose = posts.some(({ postId }) => !isKept(postId));
    const tag = { label: "Tag…", run: (button) => tagPosts(button, ids, one && keeperOf(one)) };
    const link = { icon: "link", label: one ? "Copy link" : `Copy ${posts.length.toLocaleString()} links`, run: () => copyLinks(posts) };
    if (!one) return loose ? [link] : [tag, link]; // tags on posts that aren't bookmarked show up nowhere
    const similar = similarTo(one, 0);
    return [tag,
      loose ? { icon: "bookmark", label: "Bookmark", run: () => keep(one, true) } : { icon: "bookmarked", label: "Remove bookmark", run: removerOf(one) ?? (() => keep(one, false)) },
      ...(similar ? [{ icon: "alike", label: "Find similar", run: similar }] : []), link];
  }

  // ---------- asking before anything is remembered ----------

  const ASK_TITLE = "Remember your bookmarks?";
  /** The question, with what would be kept. `answered` hears what was picked. */
  function question(answered = () => {}) {
    const yes = el("button", { type: "button", className: "pk-chip pk-yes", textContent: "OK, remember them" });
    const no = el("button", { type: "button", className: "pk-chip", textContent: "Not now" });
    for (const button of [yes, no]) {
      button.addEventListener("click", async (event) => {
        if (!event.isTrusted) return; // only you can answer this, not a script on the page
        const on = button === yes;
        try {
          await chrome.storage.local.set({ remember: on });
        } catch {
          ui.toast("Couldn't save that. Try again.");
          return;
        }
        heard(on);
        answered(on);
        if (!on) ui.toast("Nothing will be remembered. You can change this in the extension's settings.");
      });
    }
    const already = library?.total ? ` The ${library.total.toLocaleString()} already here stay either way.` : "";
    return el("div", { className: "pk-ask" }, el("p", { className: "pk-title", textContent: ASK_TITLE }),
      el("p", { textContent: "To search your bookmarks quickly, this extension remembers the ones you scroll past: who wrote them, their text and links to their pictures and videos, along with your X username. It also keeps small fingerprints of pictures, to find similar ones, and any tags you add. They stay on this computer." }),
      el("p", { textContent: `Without it, you can still filter and search, but not tag, sort or find similar pictures. You can change this in the extension's settings.${already}` }),
      el("div", { className: "pk-types" }, yes, no));
  }
  /** The answer, given here, in another tab or in the settings. */
  function heard(answer) {
    if (remembering === answer) return;
    remembering = answer;
    if (answer !== true) {
      clearTimeout(looksTimer);
      looks = [];
    }
    scroller.remembers(answer === true);
    drawBar();
  }

  // ---------- tags, and pictures that look alike ----------

  // Tags belong to bookmarks. So a post that isn't one yet is bookmarked along with its first tag, by
  // one press of X's own button. These say whether it's bookmarked in the end.
  const keeperOf = (post) => (isKept(post.postId) ? null : () => keep(post, true));
  const keeperBy = (button) => (isOn(button) ? null : () => pressOwn(button, true));

  // A panel under a button, or above it where there's more room. `keep` bookmarks the post first.
  let closeTags = () => {};
  function tagPosts(button, ids, keep = null) {
    const ask = () => scroller.memory("tagsOf", ids).then((answer) => answer ?? ids.map(() => []));
    if (!button) return ask();
    closeTags();
    if (!scroller.account()) {
      ui.toast("Tags are kept for each account, and X's menu isn't here to tell which one this is. Try a wider window.");
      return Promise.resolve();
    }
    // A tag is something to remember too. Posts that are remembered already can have more of them.
    return Promise.all([ask(), scroller.memory("tagNames"), remembering === true || scroller.memory("has", ids)]).then(([tags, used, may]) => {
      if (!may) {
        const node = ui.floating("pk-panel pk-tagging");
        node.setAttribute("role", "dialog");
        node.setAttribute("aria-label", ASK_TITLE);
        node.append(question((yes) => {
          closeTags();
          if (yes) tagPosts(button, ids, keep);
        }));
        openUnder(button, node);
        return;
      }
      const node = ui.floating("pk-panel pk-tagging");
      node.setAttribute("role", "dialog");
      node.setAttribute("aria-label", "Tags");
      const chips = el("div", { className: "pk-types" });
      const field = el("input", { type: "text", placeholder: "New tag", maxLength: 30, spellcheck: false });
      field.setAttribute("aria-label", "New tag");
      const add = el("button", { type: "button", className: "pk-chip pk-save", textContent: "Add" });
      const row = el("form", { className: "pk-newtag" }, field, add);
      const tip = el("p", { className: "pk-tip-line", textContent: "Adding a tag bookmarks this post too.", hidden: !keep });
      node.append(el("p", { className: "pk-title", textContent: ids.length === 1 ? "Tags" : `Tags for ${ids.length.toLocaleString()} posts` }), chips, row, tip);
      const names = () => [...new Set([...(used ?? []), ...(library?.tags ?? []).map(([name]) => name), ...tags.flat()])];
      let keeping = false;
      async function set(name, on) {
        if (keeping) return;
        if (on && keep) {
          keeping = true;
          node.toggleAttribute("data-busy", true);
          const kept = await keep().catch(() => false);
          keeping = false;
          node.toggleAttribute("data-busy", false);
          if (!kept) {
            look.failed("X didn't bookmark that post, so it wasn't tagged.", "bookmark.not-pressed");
            return;
          }
          keep = null;
          tip.hidden = true;
        }
        const before = tags;
        tags = tags.map((each) => (on ? [...new Set([...each, name])] : each.filter((other) => other !== name)));
        draw();
        if (!(await scroller.memory("tag", ids, name, on))) {
          tags = before;
          draw();
          look.failed("Couldn't save that tag. Try again.", "tag.not-saved");
          return;
        }
        if (ids.length === 1) button.dispatchEvent(new CustomEvent("pk-tagged", { detail: tags[0] }));
        await refreshLibrary();
      }
      function draw() {
        chips.replaceChildren(...names().map((name) => {
          const having = tags.filter((each) => each.includes(name)).length;
          const chip = el("button", { type: "button", className: "pk-chip", textContent: `#${name}` });
          chip.setAttribute("aria-pressed", having === ids.length ? "true" : having ? "mixed" : "false");
          chip.addEventListener("click", () => set(name, having < ids.length));
          return chip;
        }));
        chips.hidden = !chips.childElementCount;
      }
      const submit = (event) => {
        event.preventDefault();
        const name = cleanTag(field.value);
        field.value = "";
        field.focus({ preventScroll: true });
        if (name) set(name, true);
      };
      row.addEventListener("submit", submit);
      add.addEventListener("click", submit);
      draw();
      openUnder(button, node);
      field.focus({ preventScroll: true });
    });
  }

  function openUnder(button, node) {
    document.body.append(node);
    button.setAttribute("aria-expanded", "true");
    const at = button.getBoundingClientRect();
    node.style.left = `${Math.min(Math.max(8, at.left), innerWidth - node.offsetWidth - 8)}px`;
    const below = innerHeight - at.bottom - 14;
    if (node.offsetHeight <= below) node.style.top = `${at.bottom + 6}px`;
    else node.style.bottom = `${innerHeight - at.top + 6}px`;
    node.style.maxHeight = `${Math.max(160, node.offsetHeight <= below ? below : at.top - 14)}px`;
    const onPointer = (event) => node.contains(event.target) || button.contains(event.target) || closeTags();
    const onKey = (event) => {
      if (event.key === "Escape") {
        closeTags();
        button.focus({ preventScroll: true });
        event.preventDefault();
      } else if (!node.contains(event.target)) return;
      event.stopPropagation(); // X has single-key shortcuts
    };
    closeTags = () => {
      closeTags = () => {};
      node.remove();
      button.removeAttribute("aria-expanded");
      removeEventListener("pointerdown", onPointer, true);
      removeEventListener("keydown", onKey, true);
    };
    addEventListener("pointerdown", onPointer, true);
    addEventListener("keydown", onKey, true);
  }

  function askTagName(tag) {
    askName(tag, (name) => {
      const next = cleanTag(name);
      if (next && next !== tag) retag(tag, next);
    }, "New name for this tag");
  }
  async function retag(tag, next) {
    const answer = await scroller.memory("retag", tag, next);
    if (!answer) {
      look.failed("Couldn't change that tag. Try again.", "tag.not-changed");
      return;
    }
    await refreshLibrary();
    if (current.tag === tag) change({ tag: next ?? "" });
    const { had, both, joined } = answer;
    if (!had.length || (next && !joined)) return;
    if (next) { // it's one tag from here on, which may not have been the idea
      const added = had.filter((id) => !both.includes(id));
      ui.toast(`#${tag} is now part of #${next}, which you already had.`, {
        label: "Undo",
        run: () => scroller.memory("tag", had, tag, true).then(() => scroller.memory("tag", added, next, false)).then(refreshLibrary),
      });
      return;
    }
    ui.toast(`#${tag} was taken off ${had.length.toLocaleString()} ${had.length === 1 ? "post" : "posts"}.`, {
      label: "Undo",
      run: () => scroller.memory("tag", had, tag, true).then(refreshLibrary),
    });
  }

  let looks = [];
  let looksTimer;
  function keepLook(key, look) {
    looks.push([key, look]);
    clearTimeout(looksTimer);
    looksTimer = setTimeout(sendLooks, looks.length >= 200 ? 0 : 1500);
  }
  function sendLooks() {
    clearTimeout(looksTimer);
    const entries = looks;
    looks = [];
    return entries.length ? scroller.memory("look", entries, true) : Promise.resolve();
  }

  // ---------- X's search limit ----------

  let limitTimer;
  let limitText = "";
  const SEARCH_LIMIT_TIME = 15 * 60_000;
  function showLimit(limited) {
    clearTimeout(limitTimer);
    // X counts searches over 15 minutes, so that's the longest it can take.
    const by = new Date(Date.now() + SEARCH_LIMIT_TIME).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
    limitText = limited ? `You've reached X's limit on bookmark searches. It clears by ${by} at the latest.` : "";
    if (limited) limitTimer = setTimeout(() => showLimit(false), SEARCH_LIMIT_TIME);
    drawBar();
  }
  // Chrome keeps a list of finished requests with their status, so X's own code needn't be touched.
  const BOOKMARK_SEARCH = /\/graphql\/[^/]+\/\w*(bookmark\w*search|search\w*bookmark)/i;
  const POST_PAGE = /\/graphql\/[^/]+\/\w*(bookmark|like|history)/i;
  const PROFILE_PAGE = /\/graphql\/[^/]+\/(User|Profile)\w*(Timeline|Tweets|Posts|Repl|Media|Photo|Video|Highlight|Like)/i;
  const readRequests = (entries) => {
    if (!page || !entries.length) return;
    const latest = entries.filter(({ name }) => (page === "profile" ? PROFILE_PAGE : POST_PAGE).test(name)).at(-1);
    if (latest) {
      scroller.gotPage();
      const code = latest.responseStatus;
      if (code >= 200 && code < 400) scroller.trouble.clear();
      else scroller.trouble.failed(code, BOOKMARK_SEARCH.test(latest.name));
    }
    const search = entries.filter(({ name }) => BOOKMARK_SEARCH.test(name)).at(-1);
    if (!search || page !== "bookmarks") return;
    const limited = search.responseStatus === 429;
    if (limited || (limitText && search.responseStatus >= 200)) showLimit(limited);
    scroller.arrived();
  };
  const requests = new PerformanceObserver((list) => readRequests(list.getEntries()));
  requests.observe({ type: "resource" });

  // ---------- saved searches ----------

  const active = () => searches.find((search) => sameSearch(search, current));

  async function store(next) {
    const before = searches;
    searches = next;
    drawBar();
    try {
      await chrome.storage.sync.set({ searches: next });
    } catch {
      searches = before;
      drawBar();
      look.note("search.not-saved");
      ui.toast("Couldn't save that search. You may have reached Chrome's limit for synced settings.");
    }
  }

  // Shows a name box in place of the saved searches.
  function askName(value, done, label = "Name for this search") {
    const row = bar.querySelector(".pk-saved");
    const input = el("input", { type: "text", value, maxLength: 40, className: "pk-name" });
    input.setAttribute("aria-label", label);
    let finished = false;
    const finish = (keep) => {
      if (finished) return;
      finished = true;
      naming = false;
      const name = input.value.trim();
      if (keep && name) done(name);
      drawBar();
    };
    input.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key === "Enter") finish(true);
      if (event.key === "Escape") finish(false);
    });
    input.addEventListener("blur", () => finish(true));
    naming = true;
    row.hidden = false;
    row.replaceChildren(input);
    input.focus({ preventScroll: true });
    input.select();
  }
  let naming = false;

  const saveCurrent = () => {
    searchNow();
    const used = Object.fromEntries(Object.entries({ ...current, hideSaved: isLeaving() }).filter(([, value]) => value));
    const search = { id: crypto.randomUUID(), words: "", ...used, type: current.type };
    search.words = search.words.trim();
    askName(suggestName(search, saved?.words.name), (name) => store([...searches, { ...search, name }]));
  };

  // The search itself stays on, so Save is right there again if this was a slip.
  const drop = (search) => {
    const at = searches.indexOf(search);
    store(searches.filter((s) => s.id !== search.id));
    ui.toast(`"${search.name}" removed.`, { label: "Undo", run: () => searches.some(({ id }) => id === search.id) || store(searches.toSpliced(at, 0, search)) });
  };

  const manage = (button, search) => ui.openMenu(button, [
    { icon: "edit", label: "Rename", run: () => askName(search.name, (name) =>
      store(searches.map((s) => (s.id === search.id ? { ...s, name } : s)))) },
    { icon: "trash", label: "Remove", run: () => drop(search) },
  ], "Saved search options");

  // ---------- leaving out posts that were saved ----------

  // Only the other extension knows which those are, so this is only there beside it: which posts, as
  // { ids, words }, with what it calls them.
  let saved = null;
  const isLeaving = () => Boolean(saved && current.hideSaved);
  // A copy, so a post you save now stays put until the next search.
  const leaveOut = () => (isLeaving() ? new Set(saved.ids) : null);
  function setSaved(answer) {
    const { ids, words } = answer ?? {};
    const was = isLeaving();
    saved = Array.isArray(ids) && ["check", "chip", "name", "left"].every((key) => typeof words?.[key] === "string") ? { ids: new Set(ids), words } : null;
    closePanel();
    if (!page) return;
    if (was !== isLeaving() && browsing) run();
    else if (was !== isLeaving()) scroller.choose(scroller.choice);
    drawBar();
  }

  // ---------- more filters ----------

  let panel = null;
  let closePanel = () => {};
  let listAccounts = () => {};

  function openPanel(button) {
    const node = (panel = ui.floating("pk-panel"));
    node.setAttribute("role", "dialog");
    node.setAttribute("aria-label", "More filters");

    const presets = el("div", { className: "pk-types" });
    for (const [id, label] of [["", "Any time"], ...Object.entries(WHEN).map(([key, [name]]) => [key, name])]) {
      const chip = el("button", { type: "button", className: "pk-chip", textContent: label });
      chip.addEventListener("click", () => update({ when: id, since: "", until: "" }));
      chip.dataset.when = id;
      presets.append(chip);
    }
    const dates = el("div", { className: "pk-dates" });
    const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
    for (const [key, label] of [["since", "From"], ["until", "To"]]) {
      const input = el("input", { type: "date", min: "2006-03-21", max: today });
      input.dataset.day = key;
      let timer;
      // Typing a year passes through ones like 0002, so wait for a complete date.
      input.addEventListener("input", () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          if (input.value ? input.checkValidity() : !input.validity.badInput) update({ when: "", [key]: input.value });
        }, 700);
      });
      dates.append(el("label", {}, label, input));
    }
    const language = el("select", {}, new Option("Any language", ""),
      ...Object.entries(LANGUAGES).map(([code, name]) => new Option(name, code)));
    language.addEventListener("change", () => update({ lang: language.value }));

    // Only X's search knows about dates, languages and who you follow.
    const searching = page === "bookmarks" && !useScroll;
    const checks = [...(searching ? [["follows", "People I follow"], ["links", "Posts with links"], ["replies", "Replies"]] : []), ...(saved ? [["hideSaved", saved.words.check]] : [])].map(([key, label]) => {
      const input = el("input", { type: "checkbox" });
      input.dataset.only = key;
      input.addEventListener("change", () => update({ [key]: input.checked }));
      return el("label", { className: "pk-check" }, input, label);
    });
    node.append(el("p", { className: "pk-title", textContent: "Show only" }), el("div", { className: "pk-checks" }, ...checks));
    if (searching) {
      node.append(
        el("p", { className: "pk-title", textContent: "Date posted" }), presets, dates,
        el("label", { className: "pk-title" }, "Language", language),
        el("p", { className: "pk-tip-line" }, "Posts missing? X's search skips ones marked sensitive unless you untick that in its ",
          el("a", { href: "/settings/search", target: "_blank", textContent: "search settings" }), "."),
      );
    }

    // ---- from what's remembered ----
    const picks = []; // the lists to choose from
    if (page === "bookmarks" && library?.total) {
      const choice = (key, any, names) => {
        const list = el("select", {}, new Option(any, ""), ...Object.entries(names).map(([id, name]) => new Option(name, id)));
        list.dataset.pick = key;
        list.addEventListener("change", () => update({ [key]: list.value }));
        picks.push(list);
        return list;
      };
      const videos = Object.entries(VIDEO_FILTERS).map(([key, options]) => {
        const list = choice(key, { length: "Any length", shape: "Any shape", sharp: "Any quality" }[key], Object.fromEntries(Object.entries(options).map(([id, [name]]) => [id, name])));
        list.setAttribute("aria-label", `Video ${{ length: "length", shape: "shape", sharp: "quality" }[key]}`);
        return list;
      });
      node.prepend(el("label", { className: "pk-title" }, "Sort by", choice("sort", "Newest bookmarks first", SORTS)),
        el("p", { className: "pk-title", textContent: "Videos" }), el("div", { className: "pk-videos" }, ...videos));
    }
    let copies = null;
    let accountChips = null;
    if (page === "bookmarks" && library?.total) {
      copies = el("div", { className: "pk-types" });
      for (const [id, label] of [["", "Show all"], ["hide", "Hide copies"], ["only", "Only copies"]]) {
        const chip = el("button", { type: "button", className: "pk-chip", textContent: label });
        chip.dataset.copies = id;
        chip.addEventListener("click", () => update({ dupes: id }));
        copies.append(chip);
      }
      accountChips = el("div", { className: "pk-types pk-accounts" });
      const title = el("p", { className: "pk-title", textContent: "Accounts you save from most" });
      node.append(title, accountChips, el("p", { className: "pk-title", textContent: "The same picture more than once" }), copies);
      const showAccounts = (all, most) => {
        accountChips.replaceChildren(...all.slice(0, most).map(([name, count]) => {
          const chip = el("button", { type: "button", className: "pk-chip" }, el("span", { textContent: `@${name}` }), el("small", { textContent: count.toLocaleString() }));
          chip.dataset.account = `@${name}`;
          chip.addEventListener("click", () => update({ words: current.words.toLowerCase() === `@${name}`.toLowerCase() ? "" : `@${name}` }));
          return chip;
        }));
        if (all.length > most) {
          const more = el("button", { type: "button", className: "pk-chip pk-save", textContent: "Show more" });
          more.addEventListener("click", () => showAccounts(all, 100));
          accountChips.append(more);
        }
        draw();
      };
      listAccounts = () => scroller.memory("accounts", current.type).then((all) => {
        title.hidden = !all?.length;
        if (node.isConnected) showAccounts(all ?? [], 8);
      });
      listAccounts();
    }

    function draw() {
      for (const chip of copies?.children ?? []) chip.setAttribute("aria-pressed", String(chip.dataset.copies === (current.dupes ?? "")));
      for (const chip of accountChips?.querySelectorAll("[data-account]") ?? []) chip.setAttribute("aria-pressed", String(chip.dataset.account.toLowerCase() === current.words.trim().toLowerCase()));
      const custom = current.since || current.until;
      for (const chip of presets.children) chip.setAttribute("aria-pressed", String(!custom && chip.dataset.when === current.when));
      for (const input of dates.querySelectorAll("input")) if (input !== document.activeElement) input.value = current[input.dataset.day];
      language.value = current.lang;
      for (const list of picks) list.value = current[list.dataset.pick];
      for (const input of node.querySelectorAll("[data-only]")) input.checked = current[input.dataset.only];
    }
    function update(next) {
      change(next);
      draw();
    }
    draw();
    document.body.append(node);
    const at = button.getBoundingClientRect();
    node.style.left = `${Math.min(Math.max(8, at.right - node.offsetWidth), innerWidth - node.offsetWidth - 8)}px`;
    node.style.top = `${at.bottom + 6}px`;
    node.style.maxHeight = `${Math.max(160, innerHeight - at.bottom - 14)}px`;
    button.setAttribute("aria-expanded", "true");

    const onPointer = (event) => {
      if (!node.contains(event.target) && !button.contains(event.target)) closePanel();
    };
    const onKey = (event) => {
      if (event.key === "Escape") {
        closePanel();
        button.focus({ preventScroll: true });
      } else if (!node.contains(event.target)) return;
      event.stopPropagation(); // X has single-key shortcuts
    };
    const onResize = () => closePanel();
    closePanel = () => {
      closePanel = listAccounts = () => {};
      panel = null;
      node.remove();
      button.removeAttribute("aria-expanded");
      removeEventListener("pointerdown", onPointer, true);
      removeEventListener("keydown", onKey, true);
      removeEventListener("resize", onResize);
    };
    addEventListener("pointerdown", onPointer, true);
    addEventListener("keydown", onKey, true);
    addEventListener("resize", onResize);
    node.querySelector("input, select").focus({ preventScroll: true });
  }

  // What's set in the panel, shown under the bar so it can't be forgotten. Click one to drop it.
  const extras = () => [
    [current.like && (similarLabel || "Similar pictures"), { like: "", ...beforeSimilar }],
    [SORTS[current.sort], { sort: "" }],
    ...Object.entries(VIDEO_FILTERS).map(([key, options]) => [options[current[key]]?.[0], { [key]: "" }]),
    [describeDates(current), { when: "", since: "", until: "" }],
    [LANGUAGES[current.lang], { lang: "" }],
    [current.follows && "People I follow", { follows: false }],
    [current.links && "With links", { links: false }],
    [current.replies && "Replies", { replies: false }],
    [isLeaving() && saved.words.chip, { hideSaved: false }],
    [{ hide: "Copies hidden", only: "Only copies" }[current.dupes], { dupes: "" }],
  ].filter(([label]) => label).map(([label, without]) => {
    const chip = el("button", { type: "button", className: "pk-chip pk-extra" }, el("span", { textContent: label }), "\u00d7");
    if (without.hideSaved === false) chip.firstChild.after(el("span", { className: "pk-hidden", textContent: hiddenText() }));
    chip.setAttribute("aria-label", `Remove ${label}`);
    chip.addEventListener("click", () => {
      if ("like" in without) beforeSimilar = null;
      change(without);
    });
    return chip;
  });

  const hiddenText = () => (scroller.skipped ? `${scroller.skipped.toLocaleString()} hidden` : "");
  function drawHidden() {
    const node = bar?.querySelector(".pk-hidden");
    if (node && node.textContent !== hiddenText()) node.textContent = hiddenText();
  }

  let saveChip = null;

  // ---------- the bar ----------

  function buildBar() {
    const field = el("input", { type: "text", placeholder: "Search", title: "Words, \"an exact phrase\", an @account, or -word to leave something out", spellcheck: false });
    field.setAttribute("aria-label", "Search your bookmarks");
    field.addEventListener("input", () => {
      stopTyping();
      // Every search counts toward X's limit, so wait for a real pause. Enter searches at once.
      // Unless it's only what's remembered that is searched, which costs nothing.
      typing = setTimeout(() => change({ words: field.value }), browsing || usesLibrary() ? 250 : 900);
      node.querySelector(".pk-clear").hidden = !field.value;
    });
    field.addEventListener("keydown", (event) => {
      event.stopPropagation(); // X has single-key shortcuts
      if (event.key === "Enter") change({ words: field.value });
      else if (event.key === "Escape" && field.value) change({ words: "" });
    });
    const clear = el("button", { type: "button", className: "pk-clear", hidden: true }, "×");
    clear.setAttribute("aria-label", "Clear search");
    clear.addEventListener("click", () => {
      field.focus();
      change({ words: "" });
    });

    const types = el("div", { className: "pk-types" });
    types.setAttribute("role", "group");
    types.setAttribute("aria-label", "Show only");
    for (const [id, label] of TYPES) {
      const button = el("button", { type: "button", textContent: label, className: "pk-chip" });
      button.dataset.type = id;
      button.addEventListener("click", () => {
        change({ type: id, words: field.value });
        listAccounts();
      });
      types.append(button);
    }

    const more = el("button", { type: "button", className: "pk-chip pk-more pk-sliders" }, ui.icons.sliders());
    more.title = "More filters";
    more.setAttribute("aria-label", "More filters");
    more.setAttribute("aria-haspopup", "dialog");
    more.addEventListener("click", () => {
      searchNow();
      if (panel) closePanel();
      else openPanel(more);
    });

    const save = el("button", { type: "button", textContent: "Save", className: "pk-chip pk-save" });
    save.title = "Save this search";
    save.addEventListener("click", saveCurrent);

    const grid = el("button", { type: "button", className: "pk-chip pk-more pk-grid-toggle" }, ui.icons.grid());
    grid.addEventListener("click", () => setGrid(!wall.isOpen));

    const select = el("button", { type: "button", className: "pk-chip pk-more pk-select", hidden: true }, ui.icons.tick());
    select.addEventListener("click", () => wall.togglePicking());

    const count = el("span", { className: "pk-count" });
    const saved = el("div", { className: "pk-saved" });
    saved.setAttribute("role", "group");
    saved.setAttribute("aria-label", "Saved searches");
    const note = el("p", { className: "pk-limit pk-note", hidden: true });
    note.setAttribute("role", "status");
    const limit = el("p", { className: "pk-limit", hidden: true });
    limit.setAttribute("role", "status");
    saveChip = save;
    const node = el("div", { className: "pk-filter" },
      el("div", { className: "pk-main" }, types,
        el("div", { className: "pk-search" }, ui.icons.search(), field, clear), count,
        // Select comes and goes on the inner side, so the other two never move.
        el("div", { className: "pk-buttons" }, select, more, grid)),
      saved, limit, note);
    // In a narrow window the chips sit closer together, and past that they scroll sideways.
    new ResizeObserver(() => node.toggleAttribute("data-tight", node.clientWidth < 590)).observe(node);
    types.addEventListener("wheel", (event) => {
      if (types.scrollWidth <= types.clientWidth || !event.deltaY) return;
      types.scrollLeft += event.deltaY;
      event.preventDefault();
    }, { passive: false });
    return node;
  }

  function drawSelect() {
    const button = bar?.querySelector(".pk-select");
    if (!button) return;
    button.hidden = !wall.isOpen;
    button.setAttribute("aria-pressed", String(wall.isPicking));
    button.title = wall.isPicking ? "Stop selecting" : "Select several";
    button.setAttribute("aria-label", "Select several");
  }

  function drawBar() {
    if (!bar) return;
    bar.dataset.theme = ui.theme();
    const searching = page === "bookmarks" && !useScroll;
    const field = bar.querySelector(".pk-search input");
    // Never over words still being typed.
    if (typing === null && (document.activeElement !== field || !current.words) && field.value !== current.words) field.value = current.words;
    bar.querySelector(".pk-clear").hidden = !field.value;
    bar.querySelector(".pk-search").hidden = !searching;
    // X's own tab already chose between photos and videos there, until they're mixed in the grid.
    bar.querySelector(".pk-types").hidden = onMedia() && !wall.isOpen;
    bar.querySelector('[data-type="text"]').hidden = onMedia();
    bar.querySelector(".pk-sliders").hidden = !searching && !saved; // there'd be nothing in it
    const note = bar.querySelector(".pk-note");
    note.hidden = !noteText;
    if (note.textContent !== noteText) note.textContent = noteText;
    const limit = bar.querySelector(".pk-limit:not(.pk-note)");
    limit.hidden = !searching || !limitText;
    if (limit.textContent !== limitText) limit.textContent = limitText;
    for (const button of bar.querySelectorAll("[data-type]")) {
      button.setAttribute("aria-pressed", String(button.dataset.type === current.type));
    }
    const mine = active();
    const toggle = bar.querySelector(".pk-grid-toggle");
    toggle.setAttribute("aria-pressed", String(wall.isOpen));
    toggle.setAttribute("aria-label", "Grid view");
    toggle.title = wall.isOpen ? "Back to the list" : "Grid view";
    drawSelect();
    const asking = page === "bookmarks" && remembering === null;
    // Drawn again once it's known how much is here already.
    const asked = bar.querySelector(".pk-ask");
    if (!asking) asked?.remove();
    else if (asked?.dataset.already !== String(library?.total ?? 0)) {
      const card = question();
      card.dataset.already = library?.total ?? 0;
      card.setAttribute("role", "group");
      card.setAttribute("aria-label", ASK_TITLE);
      asked?.remove();
      bar.querySelector(".pk-main").after(card);
    }
    const canSave = searching && !naming && !mine && Boolean(current.words.trim() || describeDates(current)
      || current.lang || current.follows || current.links || current.replies || isLeaving() || needsMemory({ ...current, like: "" })) && !current.like;
    if (searching) bar.querySelector(".pk-count").textContent = "";

    if (naming) return;
    const row = bar.querySelector(".pk-saved");
    const set = extras();
    // One that's only about leaving out saved posts would show everything where that can't be done.
    const kept = searching ? searches.filter((search) => saved || !search.hideSaved || !sameSearch({ ...search, hideSaved: false }, EMPTY)) : [];
    const tags = page === "bookmarks" && !useScroll ? (library?.tags ?? []).map(([name, count]) => {
      const chip = el("button", { type: "button", className: "pk-chip pk-tagged" }, el("span", { textContent: `#${name}` }), el("small", { textContent: count.toLocaleString() }));
      chip.setAttribute("aria-pressed", String(current.tag === name));
      chip.title = "Right-click to rename or remove";
      chip.addEventListener("click", () => change({ tag: current.tag === name ? "" : name }));
      chip.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        event.stopPropagation();
        ui.openMenu(chip, [
          { icon: "edit", label: "Rename", run: () => askTagName(name) },
          { icon: "trash", label: "Remove from all posts", run: () => retag(name, null) },
        ], "Tag options");
      });
      return chip;
    }) : [];
    row.hidden = !kept.length && !set.length && !canSave && !tags.length;
    row.replaceChildren(...set, ...(canSave ? [saveChip] : []), ...tags, ...kept.map((search) => {
      const chip = el("button", { type: "button", className: "pk-chip" }, ui.icons.search(), el("span", { textContent: search.name }));
      chip.setAttribute("aria-pressed", String(search === mine));
      chip.title = "Right-click to rename or remove";
      chip.addEventListener("click", () =>
        change(search === active() ? EMPTY : { ...EMPTY, ...search }));
      chip.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        event.stopPropagation();
        manage(chip, search);
      });
      if (search !== mine) return chip;
      const remove = el("button", { type: "button", className: "pk-remove", title: "Remove this saved search" }, "\u00d7");
      remove.setAttribute("aria-label", `Remove saved search ${search.name}`);
      remove.addEventListener("click", () => drop(search));
      return el("div", { className: "pk-pair" }, chip, remove);
    }));
    wall.place(bar);
  }

  // ---------- filtering a list as it loads ----------

  let noteText = "";
  function setNote(text) {
    if (text === noteText) return;
    noteText = text;
    drawBar();
  }

  const scroller = (() => {
    let choice = "all";
    let skip = null; // posts to leave out, see leaveOut
    const skipped = new Set();
    let stale = false; // the list still holds the previous results
    let swapping;
    // X is only ever asked for more posts because you did something: opening a filter, scrolling or
    // pressing a button each allow one more page. Nothing here goes on by itself, except while you've
    // left the grid scrolling with the middle mouse button, which counts as you scrolling.
    let allowed = false;
    let scrolledAt = 0; // you scrolled, and no page has arrived since
    // A gap between pages even so, and nothing at all while the tab is in the background.
    const PAGE_GAP = 900;
    const HELD_GAP = 600; // while a button or key is held down to go further back
    // Past this many pages in 15 minutes, each waits longer, so a long session can't add up to more
    // than X is happy with. X doesn't say how much that is; this is well under what it's known to allow.
    const MANY = 200;
    const SLOW_GAP = 4500;
    let lately = []; // when pages arrived
    const isMany = () => {
      const since = Date.now() - SEARCH_LIMIT_TIME;
      lately = lately.filter((at) => at > since);
      return lately.length >= MANY;
    };
    let nextPageAt = 0;
    let gapTimer;
    const resting = () => document.hidden || Date.now() < nextPageAt;
    let readyAt = 0; // before this, the page may still be swapping one set of results for another
    const busy = () => choice !== "all" || skip !== null || wall.isOpen;
    let list = null;
    let lastMatch = -1;
    const kinds = new Map(); // postId -> kinds
    const lookedAt = new Map(); // postId -> when it was first checked
    let mediaTimer;
    const order = new Map(); // postId -> position in the list

    const findList = () => {
      const lists = [...document.querySelectorAll("ul[data-virtualized]")];
      return lists.find(visible) ?? document.querySelector('main [data-testid="cellInnerDiv"]')?.parentElement ?? null;
    };

    // ---- what's in a row ----

    const MEDIA_LINK = /^\/(\w+)\/status\/(\d+)(?:\/(?:photo|video)\/\d+)?\/?$/;
    // The address of a post itself. In X's older design adverts have no date, and so none of these.
    function ownLink(article) {
      if (article.matches('[data-testid="tweet"]')) return article.querySelector('a[href*="/status/"]:has(time)');
      return [...article.querySelectorAll('a[href*="/status/"]')].find(({ pathname }) => /^\/\w+\/status\/\d+\/?$/.test(pathname));
    }
    const readRows = new WeakMap(); // row -> { mark, posts }, for rows full of pictures
    /**
     * The posts in a row: [{ id, node }]. That's one, except on profiles. There a row can be a
     * conversation, of which only that person's own posts count, or a lot of bare pictures (`tile`).
     */
    function postsIn(row) {
      if (page !== "profile") {
        const id = idOf(row);
        return id ? [{ id, node: row }] : [];
      }
      if (/^promoted/.test(row.dataset.key ?? "")) return [];
      const articles = [...row.querySelectorAll("article")].filter((node) => !node.parentElement.closest("article"));
      if (articles.length) {
        const all = articles.map((node) => [node, ownLink(node)?.pathname.match(MEDIA_LINK)]).filter(([, match]) => match);
        const person = personHere();
        return all.filter(([, match]) => all.length === 1 || match[1].toLowerCase() === person).map(([node, match]) => ({ id: match[2], node }));
      }
      const mark = markOf(row);
      const before = readRows.get(row);
      if (before && before.mark === mark) return before.posts;
      const found = new Map();
      for (const link of row.querySelectorAll('a[href*="/status/"]')) {
        const id = link.pathname.match(MEDIA_LINK)?.[2];
        if (id && !found.has(id)) found.set(id, { id, node: link.parentElement, tile: true });
      }
      const posts = [...found.values()];
      readRows.set(row, { mark, posts });
      return posts;
    }
    // Changes whenever a row holds something else.
    function markOf(row) {
      if (page !== "profile") return idOf(row);
      const all = row.getElementsByTagName("a");
      return all.length ? `${all.length} ${all[0].pathname} ${all[all.length - 1].pathname} ${row.getElementsByTagName("article").length}` : undefined;
    }

    const links = new WeakMap(); // row -> the link its id came from
    function idOf(row) {
      const key = row.dataset.key;
      if (key) return key.match(/^tweet-(\d+)/)?.[1];
      let link = links.get(row);
      if (!link || !row.contains(link)) {
        if (!row.childElementCount) return undefined;
        link = row.querySelector('a[href*="/status/"]:has(time)');
        if (link) links.set(row, link);
      }
      return link?.pathname.match(/\/status\/(\d+)/)?.[1];
    }
    const topOf = (row) => Number(row.style.transform.match(/translateY\((-?[\d.]+)/)?.[1] ?? 0);

    function setState(row, state) {
      if (state) {
        if (row.dataset.xkeep !== state) row.dataset.xkeep = state;
      } else if (row.dataset.xkeep) {
        delete row.dataset.xkeep;
      }
    }

    // Checking hundreds of posts takes a moment, so only do it when there's a post that hasn't been
    // looked at. X keeps empty rows ready and fills or reuses them in place, so watching for new
    // rows isn't enough: compare each row with the post it held last time.
    const handled = new WeakMap(); // row -> post id
    let unfinished = false; // some posts were still loading
    const isNew = (row) => row.nodeType === 1 && markOf(row) !== handled.get(row);
    const anyNew = () => Boolean(list) && [...list.children].some(isNew);
    // Runs on every change to the page, so it only looks at the rows that changed.
    const sawPosts = (records) => Boolean(list) && records.some(({ target, addedNodes }) => addedNodes.length
      && (target === list ? [...addedNodes].some(isNew) : target.parentElement === list && isNew(target)));

    // Collapsing a row makes X close the gap and fetch older posts by itself.
    function apply() {
      if (!retired && !alive()) {
        retire();
        return;
      }
      // Rows can only be hidden while this is set, so nothing stays hidden by accident.
      document.documentElement.toggleAttribute("data-xkeep-filtering", busy());
      if (!list) return;
      // A page that has only just arrived counts straight away, before it can lead to the next one.
      if (wall.isOpen) readRequests(requests.takeRecords());
      const all = [...list.children].map((row) => {
        const posts = postsIn(row);
        return { row, posts, id: posts[0]?.id, tiles: Boolean(posts[0]?.tile) };
      });
      let rows = all.filter(({ id }) => id);
      unfinished = false;
      for (const { row, id } of all) {
        handled.set(row, markOf(row));
        if (!id) setState(row, null); // emptied for reuse
      }
      if (pressing) return; // the list is being moved to a post for a moment
      if (wall.isOpen) {
        keepTop();
        for (const { row, posts, tiles } of rows) {
          if (tiles) continue; // X has no buttons on those
          const at = row.getBoundingClientRect().top + scrollY;
          for (const { id, node } of posts) {
            places.set(id, at);
            noteReaction(id, node);
            if (gone.has(id) && isMarked(node)) scroller.keepPost(id); // bookmarked again some other way
          }
        }
      }
      if (!busy()) {
        for (const { row } of rows) setState(row, null);
        list.querySelectorAll(".pk-pause").forEach((notice) => notice.remove());
        return;
      }
      if (wall.isOpen) {
        for (const { row, tiles } of rows) if (!tiles) setState(row, "past");
        if (stale || Date.now() < readyAt) {
          if (!stale) checkAgain(Math.max(100, readyAt - Date.now() + 10));
          return;
        }
        if (digging || browsing) {
          (digging ? dig : browseOn)();
          return;
        }
        const next = inSequence(all, rows);
        if (!next) return;
        rows = next;
      }
      rows.sort((a, b) => Number(a.row.dataset.index ?? 0) - Number(b.row.dataset.index ?? 0) || topOf(a.row) - topOf(b.row));
      let arrived = false;
      for (const { posts } of rows) {
        for (const { id } of posts) {
          if (order.has(id)) continue;
          order.set(id, order.size);
          arrived = true;
        }
      }

      let firstHeld = null;
      let shown = 0;
      const before = wall.size;
      let quoting = 0; // text posts left out because they quote a photo, video or GIF
      let done = 0; // and ones left out for being saved
      const fitting = new Set(); // rows with something to show
      for (const { row, id, node } of rows.flatMap(({ row, posts }) => posts.map((post) => ({ row, ...post })))) {
        // Ask again: a post can be taken for text before its media is known, and that must not stick.
        const fresh = choice === "all" ? null : kindsOf(id, node);
        if (fresh) kinds.set(id, fresh);
        const found = fresh ?? (choice === "all" ? null : kinds.get(id) ?? null);
        if (!found && choice !== "all") unfinished = true;
        const position = order.get(id);
        if (canNote() && !notes.ids.has(id)) note(id, position, node);
        const fits = choice === "all" || found?.includes(choice);
        // Everything stays in the page while it's all hidden, so these need no memory.
        if (!fits) quoting += 1;
        else if (skip?.has(id)) {
          done += 1;
          skipped.add(id);
        } else {
          shown += 1;
          fitting.add(row);
          lastMatch = Math.max(lastMatch, position);
          if (wall.isOpen && !wall.has(id)) {
            const post = globalThis.XKeepPosts.read(id, node);
            if (isGone(id)) continue;
            if (!post) unfinished = true;
            // Now and then X finds a GIF in a post whose picture can't be shown any more.
            else if (post.items.length || !["gif", "video", "photo"].includes(current.type)) wall.add(post);
          }
        }
      }
      for (const { row, tiles } of rows) if (!tiles) setState(row, wall.isOpen ? "past" : fitting.has(row) ? null : "hide");
      if (wall.isOpen) {
        moveAlong(rows, arrived || wall.size > before);
      } else if (resting() || !allowed) {
        // Posts left out at the end of the list take up room, or X would load the next page to fill it.
        for (const { row } of rows.slice(-5)) {
          if (row.dataset.xkeep !== "hide") continue;
          setState(row, "hold");
          if (!allowed) firstHeld ??= row;
        }
      }
      for (const notice of list.querySelectorAll(".pk-pause")) if (notice.parentElement !== firstHeld) notice.remove();
      if (firstHeld && !wall.isOpen && !firstHeld.querySelector(":scope > .pk-pause")) firstHeld.append(pauseNotice());

      drawHidden();
      const blank = !stale && rows.length > 0 && shown === 0;
      if (page === "bookmarks" && !useScroll) explain(blank, quoting, done);

      // A post can be published before its media is filled in, and nothing else on the page changes
      // when that happens. Look again for a few seconds, while the row can still be on screen.
      if (choice !== "all") {
        let waiting = false;
        const now = Date.now();
        for (const { id } of rows) {
          const post = globalThis.XKeepPosts.known(id);
          if (!post || post.kinds.length || post.items.length) continue;
          const since = lookedAt.get(id) ?? now;
          lookedAt.set(id, since);
          if (now - since < 4000) waiting = true;
        }
        if (waiting) {
          unfinished = true;
          clearTimeout(mediaTimer);
          mediaTimer = setTimeout(() => busy() && apply(), 350);
        }
      }

      // Where X did the finding, a tally would only confuse.
      if (choice === "all" || (page === "bookmarks" && !useScroll)) return;
      const matches = [...kinds.values()].filter((found) => found.includes(choice)).length;
      const text = `${matches.toLocaleString()} of ${kinds.size.toLocaleString()} checked`;
      const count = bar?.querySelector(".pk-count");
      if (count && count.textContent !== text) count.textContent = text;
    }

    // Behind the grid X's list is scrolled along a little at a time, so X loads more and drops the
    // posts it has passed, as it would for anyone scrolling. (Collapsing them instead made X think
    // every post was on screen: after a thousand or so the page ran out of memory.)
    const positionOf = (row) => Number(row.dataset.index ?? topOf(row));
    let waitingSince = 0; // for posts X hasn't finished loading
    let checks = 0; // since a post last arrived
    let checkTimer;
    // X's posts are always next to each other, so if none of these has been seen before, some were
    // passed by: X guesses how tall posts are, and the list moves when it finds out. Go back a bit.
    function checkAgain(after) {
      clearTimeout(checkTimer);
      checkTimer = setTimeout(() => wall.isOpen && scroller.refresh(true), after);
    }
    let goingBack = 0;
    let upTo = -1; // X numbers its rows (in the newer design): the last one reached without a gap
    const places = new Map(); // how far down X's list each post was
    let pressing = false;
    const nodeOf = (id) => {
      for (const row of list?.children ?? []) {
        const post = postsIn(row).find((each) => each.id === id);
        if (post) return post.node;
      }
      return null;
    };
    /**
     * Presses one of X's own buttons on a post, going back to it first if X's list has moved on.
     * Says whether it's on afterwards, or null where X hasn't got the post any more. With `only`, the
     * button is left alone unless that's how it is now.
     */
    let pressed = Promise.resolve(); // one at a time: a second press waits for the first
    const press = (...args) => (pressed = pressed.then(() => pressNow(...args)));
    async function pressNow(id, selector, isOn, only = null) {
      list = findList() ?? list;
      const back = scrollY;
      pressing = true;
      try {
        if (!nodeOf(id) && places.has(id)) {
          for (let tries = 0; tries < 15 && !nodeOf(id); tries++) {
            // X only guesses how tall far-off posts are, so look a little further each time.
            goTo(places.get(id) - innerHeight / 3 + (tries > 3 ? (tries % 2 ? 1 : -1) * tries * 100 : 0));
            await wait(80);
          }
        }
        const find = () => nodeOf(id)?.querySelector(selector) ?? null;
        const button = find();
        if (!button) return null;
        const was = isOn(button);
        if (only !== null && was !== only) return was; // it's as it should be already
        button.click();
        for (let i = 0; i < 20; i++) {
          await wait(75);
          const now = find();
          if (now && isOn(now) !== was) return !was;
        }
        return was; // X said no, and shows its own message
      } finally {
        if (Math.abs(scrollY - back) > 1) scrollTo(0, back);
        pressing = false;
        checkAgain(100);
      }
    }
    function clearOrder() {
      order.clear();
      places.clear();
      upTo = -1;
      goingBack = 0;
    }
    // X's older design can fill in a post after the ones below it, and its rows have no numbers to
    // tell. So wait for one that's still blank, or its place would go to the next. Not for ever:
    // posts that are gone stay blank.
    const blanks = new WeakMap(); // row -> when it was first seen blank
    function upToBlank(all) {
      const inOrder = [...all].sort((a, b) => positionOf(a.row) - positionOf(b.row));
      const last = inOrder.findLastIndex(({ id }) => id);
      const at = inOrder.findIndex(({ row, id }, i) => {
        // On profiles some rows aren't posts at all, but suggestions or adverts.
        if (id || i > last || !row.childElementCount || row.dataset.index !== undefined || (page === "profile" && row.textContent)) {
          blanks.delete(row);
          return false;
        }
        if (!blanks.has(row)) blanks.set(row, Date.now());
        return Date.now() - blanks.get(row) < (page !== "profile" ? 3000 : row.offsetHeight ? 400 : 100); // X puts empty rows between conversations there
      });
      return { waiting: at >= 0, rows: (at < 0 ? inOrder : inOrder.slice(0, at)).filter(({ id }) => id) };
    }
    // The rows that follow on from what was already seen, or null after going back to look for them.
    function inSequence(all, rows) {
      const filled = all.filter(({ row }) => row.childElementCount > 0);
      if (!rows.length) return rows;
      let usable = rows;
      if (filled.every(({ row }) => row.dataset.index !== undefined)) {
        const numbers = filled.map(({ row }) => Number(row.dataset.index)).sort((a, b) => a - b);
        if (goingBack >= 25) upTo = Math.max(upTo, numbers[0] - 1); // X won't show what's between
        let next = upTo + 1;
        for (const number of numbers) if (number === next) next += 1;
        usable = rows.filter(({ row }) => Number(row.dataset.index) < next);
        if (usable.length && next > upTo) {
          upTo = next - 1;
          goingBack = 0;
          return usable;
        }
      } else {
        const settled = upToBlank(all);
        if (settled.waiting) {
          unfinished = true;
          checkAgain(200);
          if (!settled.rows.length) return null;
          rows = settled.rows;
        }
        const follows = order.size ? rows.some(({ posts }) => posts.some(({ id }) => order.has(id))) : rows.some(({ row }) => positionOf(row) === 0);
        if (follows || goingBack >= 25) {
          goingBack = 0;
          return rows;
        }
      }
      goingBack += 1;
      if (order.size) goTo(scrollY - innerHeight * 0.6);
      else goTo(0); // X can bring its list back scrolled to where it was
      checkAgain(120);
      return null;
    }
    // Whether X is showing its "Loading" sign under the list.
    const isLoading = () => {
      for (let node = list?.nextElementSibling; node; node = node.nextElementSibling) {
        if (node.matches("[role='status'][aria-label], [role='progressbar']") || node.querySelector("[role='progressbar']")) return true;
      }
      return Boolean(list?.querySelector(":scope [role='progressbar']"));
    };
    // ---- the top of a profile ----

    // A profile starts with a banner and who they are. The grid goes under the tabs, so the page is
    // kept scrolled down at least to where those stay at the top of the window.
    function topOfList() {
      const holder = page === "profile" && bar?.isConnected ? bar.parentElement : null;
      const from = holder && (list?.isConnected ? list : findList());
      if (!from) return 0;
      const stuck = parseFloat(getComputedStyle(holder).top) || 0;
      return Math.max(0, Math.ceil(from.getBoundingClientRect().top + scrollY - stuck - holder.offsetHeight));
    }
    const goTo = (y) => scrollTo(0, Math.max(y, wall.isOpen ? topOfList() : 0));
    /** Back to the start of the list. Without the grid, never further down than you were. */
    function toTop() {
      if (page !== "profile") scrollTo(0, 0);
      else if (wall.isOpen) keepTop(true);
      else scrollTo(0, Math.min(scrollY, topOfList()));
    }
    let room = 0; // added under a list that's too short to scroll that far
    function keepTop(exactly = false) {
      if (page !== "profile" || !wall.isOpen) return;
      const root = document.documentElement;
      const y = topOfList();
      const short = Math.max(0, Math.ceil(y + innerHeight - (root.scrollHeight - room)));
      if (short !== room) makeRoom(short);
      if (exactly || scrollY < y) scrollTo(0, y);
    }
    function makeRoom(size) {
      room = size;
      const root = document.documentElement;
      root.toggleAttribute("data-xkeep-room", size > 0);
      if (size) root.style.setProperty("--xkeep-room", `${size}px`);
      else root.style.removeProperty("--xkeep-room");
    }

    let shaken = false; // whether X has been prompted once more before calling it finished
    let ended = false;
    let round = 0; // changes with every new set of posts
    function startOver() {
      round += 1;
      checks = 0;
      waitingSince = 0;
      shaken = ended = asked = filling = false;
      remembered = null;
      reserve = [];
      allowed = true;
      scrolledAt = 0;
      quiet = {};
      notes.ids = new Set();
      trouble.clear();
    }
    // X asks for more when its list is scrolled to the end, so do that again.
    function shake() {
      goTo(scrollY - innerHeight * 2.5);
      setTimeout(() => wall.isOpen && scrollTo(0, document.documentElement.scrollHeight), 500);
      checkAgain(900);
    }
    // X's search only knows your newest couple of thousand bookmarks. Your full list has them all.
    const canRecall = () => page === "bookmarks" && wall.isOpen && !useScroll && !digging && !browsing && canCheckHere(current);
    // ---- remembering what was found ----

    // The name in X's own menu tells accounts apart.
    const account = () => document.querySelector('[data-testid="AppTabBar_Profile_Link"], nav a[aria-label="Profile"]')
      ?.getAttribute("href")?.match(/^\/(\w{1,15})$/)?.[1].toLowerCase() ?? null;
    // Without an answer, everything still works; it just takes longer.
    const memory = (action, ...args) => (alive() ? chrome.runtime.sendMessage({ to: "background", type: "memory", action, args }) : Promise.reject())
      .then((reply) => reply?.value ?? null, () => null);
    const notes = { pass: 0, last: 0, found: [], ids: new Set(), timer: 0 };
    // Bookmarks you've removed. X's list goes on holding them for as long as the page is open, and
    // they'd be taken for bookmarks again whenever it's read.
    const gone = new Set();
    const isGone = (id) => page === "bookmarks" && gone.has(id);
    const isMarked = (node) => [...node.querySelectorAll(OWN_BUTTONS.bookmark)].some(isOn);
    // Only from your list itself, starting at its top.
    const canNote = () => remembering === true && wall.isOpen && page === "bookmarks" && !useScroll && !digging && !browsing && choice === "all" && !composeQuery(current);
    function note(id, position, row) {
      const post = globalThis.XKeepPosts.read(id, row);
      if (!post) return false;
      const seen = kinds.get(id) ?? kindsOf(id, row) ?? [...new Set(post.items.map(({ kind }) => kind))];
      record({ id, position, username: post.username, text: post.text, kinds: seen, items: post.items });
      return true;
    }
    function record(post) {
      if (remembering !== true) return;
      if (post.position === 0) {
        saveNotes();
        Object.assign(notes, { pass: Date.now(), found: [], ids: new Set() });
      }
      if (!notes.pass) return;
      notes.ids.add(post.id);
      notes.last = Math.max(post.position, post.position ? notes.last : 0);
      if (isGone(post.id)) return;
      notes.found.push(post);
      clearTimeout(notes.timer);
      if (notes.found.length >= 20) saveNotes();
      else notes.timer = setTimeout(saveNotes, 1500);
    }
    async function saveNotes() {
      clearTimeout(notes.timer);
      const { pass, found } = notes;
      const who = account();
      notes.found = [];
      if (!found.length || !who) return;
      const known = await memory("add", who, pass, found);
      if (known) older.saw(found.toSorted((a, b) => a.position - b.position), known);
      if (known && !library?.total) refreshLibrary(); // there's something to sort now
    }

    /** The whole list has been gone through. Nothing to say where this pass didn't start at its top. */
    async function finishNotes() {
      const { pass, last } = notes;
      await saveNotes();
      if (pass && remembering === true) await memory("finish", account(), pass, last);
    }

    // The plain list is remembered too, as you scroll through it.
    let quiet = {}; // { first, last, count, index, end }
    let quietTimer;
    function noteQuietly() {
      if (remembering !== true || page !== "bookmarks" || useScroll || composeQuery(current) || searchInput() || document.hidden) return;
      const answer = listed(quiet.first ?? "0", quiet.count ?? 0, 40);
      if (!answer?.total) {
        noteRows();
        return;
      }
      if (answer.start === 0 && answer.first !== quiet.first) quiet = { first: answer.first, count: 0 };
      answer.posts.forEach((post, i) => record({ ...post, position: answer.start + i }));
      quiet.count = answer.start + answer.posts.length;
      if (quiet.count < answer.total) { // a few at a time, so scrolling stays smooth
        clearTimeout(quietTimer);
        quietTimer = setTimeout(() => wall.isOpen || noteQuietly(), 30);
      }
      else if (answer.end && !quiet.end) reachedEnd();
    }
    function reachedEnd() {
      quiet.end = true;
      finishNotes().then(() => older.finish());
    }
    // Where X's data can't be read as a list: what's on the page. Only posts that follow on from the
    // last one, so nothing you jumped past goes unnoticed.
    function noteRows() {
      const from = findList();
      if (!from) return;
      const { rows, waiting } = upToBlank([...from.children].map((row) => ({ row, id: idOf(row) })));
      if (waiting) {
        clearTimeout(quietTimer);
        quietTimer = setTimeout(() => wall.isOpen || noteQuietly(), 300);
      }
      if (!rows.length) return;
      let at = rows.findIndex(({ id }) => id === quiet.last) + 1;
      if (positionOf(rows[0].row) === 0 && rows[0].id !== quiet.first) {
        quiet = { first: rows[0].id, count: 0 };
        at = 0;
      } else if (!at) return;
      for (const { row, id } of rows.slice(at)) {
        const index = row.dataset.index === undefined ? null : Number(row.dataset.index);
        if (quiet.count && index !== null && index !== quiet.index + 1) return;
        if (!note(id, quiet.count, row)) return;
        Object.assign(quiet, { last: id, index, count: quiet.count + 1 });
      }
    }

    // ---- finding older ones ----

    // Your own list has them, further down. It loads behind the grid, one page for each time you
    // scroll, and what's new shows up in the grid. Pages are read from what X has loaded, so nothing
    // needs to be drawn on the way.
    function startDigging() {
      const total = remembered?.total ?? 0;
      browsing = null;
      if (!scroller.canList()) {
        older.start(); // X's older design: do it in the open
        return;
      }
      const searched = Boolean(searchInput());
      digging = { total, first: "0", count: 0, found: 0 };
      round += 1;
      reserve = [];
      filling = shaken = ended = false;
      checks = 0;
      allowed = !searched; // going back to the list makes X load its top by itself
      scrolledAt = 0;
      trouble.clear();
      scrollTo(0, 0); // or X would load more to fill the page, being at the end of it
      if (searched) closeSearch();
      showLimit(false);
      readyAt = Date.now() + (searched ? 900 : 0);
      wall.setStatus(statusNow());
      wall.focus();
      checkAgain(searched ? 950 : 10);
    }
    function dig() {
      const { type } = current;
      const answer = listed(digging.first, digging.count, 60);
      if (answer?.total) {
        if (answer.first !== digging.first) Object.assign(digging, { first: answer.first, count: 0 });
        answer.posts.forEach((post, i) => {
          record({ ...post, position: answer.start + i });
          const { id, username, text, items } = post;
          if (wall.has(id)) digging.passed = id;
          if (wall.has(id) || isGone(id) || skip?.has(id) || !(type === "all" || post.kinds.includes(type))) return;
          if (!items.length && ["gif", "video", "photo"].includes(type)) return;
          if (!globalThis.XKeep.checkHere(current, { postId: id, username, text })) return;
          // X's search leaves some out, such as a GIF next to photos. Those go where they belong.
          const early = answer.start + i < digging.total;
          wall.add({ postId: id, username, items, text }, early ? digging.passed : null);
          digging.passed = id;
          if (!early) digging.found += 1;
        });
        if (wall.isHeld) wall.toEnd();
        digging.count = answer.start + answer.posts.length;
        if (answer.posts.length) {
          checks = 0;
          shaken = false;
        }
        if (digging.count < answer.total) { // X had more loaded already
          wall.setStatus(statusNow());
          checkAgain(20);
          return;
        }
        if (answer.end) ended = true;
      } else if (!trouble.status) {
        digging.since ??= Date.now();
        if (Date.now() - digging.since > 5000) { // X keeps its list some other way now
          digging = null;
          if (remembering === true) older.start(); // it goes by what's remembered
          else run();
        } else checkAgain(500);
        return;
      }
      wall.setStatus(statusNow());
      if (ended && !digging.finished) {
        digging.finished = true;
        finishNotes().then(loadLibrary);
      }
      if (!allowed || resting() || trouble.status || ended || !(wall.isHungry || wall.isHeld)) return;
      if (list.isConnected) scrollTo(0, document.documentElement.scrollHeight);
      if (checks++ < (isLoading() ? 60 : 8)) checkAgain(500);
      else if (!shaken) {
        shaken = true;
        checks = 0;
        shake();
      } else {
        ended = true;
        checkAgain(10);
      }
    }
    function diggingText() {
      const n = (count) => count.toLocaleString();
      const { total, count, found } = digging;
      const what = { gif: "GIF", video: "video", photo: "photo", text: "text post" }[current.type] ?? "bookmark";
      const got = `${n(found)} older ${what}${found === 1 ? "" : "s"}`;
      if (ended) return `That's your whole list. ${found ? `Found ${got}.` : `No older ${what}s turned up.`}`;
      const slower = lately.length >= MANY ? " Going slower for a while, to go easy on X." : "";
      if (count < total) return `Going past the ones you've already seen: ${n(count)} of ${n(total)}.${slower}`;
      return `Found ${got} so far. ${n(count)} bookmarks checked.${slower}`;
    }
    // Where the list can't be read behind the grid: X's own list, with how far along you are.
    const older = (() => {
      let trip = null; // { search, total, met, found, fits, ended, node, timer }
      const n = (count) => count.toLocaleString();
      const label = ({ search }) => TYPES.find(([id]) => id === search.type)[1];
      function draw() {
        if (!trip) return;
        const { search, total, found, fits, ended, node } = trip;
        const kind = search.type === "all" ? "" : `, ${n(fits)} of them ${search.type === "text" ? "text posts" : label(trip)}`;
        const passed = Math.min(quiet.count ?? 0, total);
        const text = ended ? `That's your whole list. ${found ? `Found ${n(found)} older bookmarks${kind}.` : "Nothing older turned up."}`
          : found ? `Found ${n(found)} older bookmarks so far${kind}.`
          : total ? `Keep scrolling. New ones start after ${n(total)}: ${n(passed)} so far.` : "Scroll down as far back as you like.";
        node.querySelector("p").textContent = text;
        node.querySelector("small").hidden = ended;
        node.querySelector("i").style.width = `${ended || found || !total ? 100 : Math.round((passed / total) * 100)}%`;
        const at = bar?.getBoundingClientRect();
        if (at) Object.assign(node.style, { left: `${Math.round(at.left + 12)}px`, width: `${Math.round(at.width - 24)}px` });
      }
      function stop() {
        if (!trip) return null;
        const { search, node, timer } = trip;
        clearInterval(timer);
        node.remove();
        trip = null;
        return search;
      }
      return {
        get isOn() { return trip !== null; },
        start() {
          const search = { ...current };
          const total = remembered?.total ?? 0;
          stop();
          setGrid(false);
          change({ ...EMPTY });
          const back = el("button", { type: "button", className: "pk-chip", textContent: search.type === "all" ? "Back to the grid" : `Back to ${label({ search })}` });
          back.addEventListener("click", () => {
            stop();
            saveNotes();
            setGrid(true);
            change(search);
          });
          const node = ui.floating("pk-older");
          node.setAttribute("role", "status");
          node.append(el("div", {}, el("p"), el("small", { textContent: "To go faster, hold the End key or drag the scrollbar." })), back, el("span", {}, el("i")));
          document.body.append(node);
          trip = { search, total, met: !total, found: 0, fits: 0, ended: false, node, timer: 0 };
          let still = 0; // seconds spent at the very bottom with nothing more arriving
          let before = 0;
          trip.timer = setInterval(() => {
            noteQuietly();
            draw();
            const root = document.documentElement;
            const bottom = scrollY + innerHeight >= root.scrollHeight - 50 && quiet.count > 0 && quiet.count === before;
            before = quiet.count;
            list = findList();
            still = bottom && !document.hidden && !isLoading() && !trouble.stuck ? still + 1 : 0;
            if (still >= 6 && !trip.ended && !quiet.end) reachedEnd();
          }, 1000);
          draw();
        },
        stop,
        saw(found, known) {
          if (!trip) return;
          found.forEach(({ kinds: seen }, i) => {
            if (known[i]) trip.met = true;
            else if (trip.met) {
              trip.found += 1;
              if (seen.includes(trip.search.type)) trip.fits += 1;
            }
          });
          draw();
        },
        finish() {
          if (trip) trip.ended = true;
          draw();
        },
      };
    })();

    let remembered = null; // what's known: { total, after, complete, gap }
    let reserve = []; // remembered posts, waiting for room in the grid
    let asked = false; // memory has been asked since the last page
    let filling = false; // and hasn't answered yet
    // Whatever is known to follow the posts on show comes from memory, so X needn't be asked for it.
    async function fillIn() {
      const mine = round;
      asked = filling = true;
      await saveNotes();
      const who = account();
      const answer = who && await memory("recall", who, current.type, [...wall.ids()].slice(-5));
      if (mine !== round) return;
      filling = false;
      if (answer?.total && answer.joined && canRecall()) {
        reserve = answer.posts.filter(({ id, username, text, items }) => !wall.has(id) && !skip?.has(id)
          && (items.length || !["gif", "video", "photo"].includes(current.type))
          && globalThis.XKeep.checkHere(current, { postId: id, username, text }));
        remembered = answer;
      }
      feed();
      if (reserve.length || (remembered && !wall.isHungry)) allowed = false;
      wall.setStatus(statusNow());
      apply();
    }
    function feed() {
      if (browsing) fetchMore();
      for (let i = 0; i < 5 && reserve.length && wall.isHungry; i++) {
        const next = reserve.splice(0, 60);
        for (const { id, username, text, items } of next) if (!wall.has(id) && !isGone(id)) wall.add({ postId: id, username, items, text, copies: browsing?.copies?.[id] });
      }
    }

    // ---- showing what's remembered ----

    // X's plain list stays behind the grid. Its first page tells which bookmarks are new; everything
    // else comes from memory, whatever the search.
    async function startBrowsing() {
      startOver();
      forget();
      clearOrder();
      wall.clear();
      const mine = round;
      const state = (browsing = { since: Date.now(), later: [], known: new Set(), asking: true, fetching: false, gap: false, copies: null, compared: null });
      choice = current.type;
      skip = leaveOut();
      stale = false;
      allowed = false;
      asked = null;
      lastMatch = -1;
      wall.setStatus(null);
      const searched = Boolean(searchInput());
      if (searched) closeSearch();
      showLimit(false);
      scrollTo(0, 0);
      list = findList();
      // X needs a moment to bring its list back.
      let found = false;
      for (let i = 0; i < (unreadable ? 1 : 15) && !(found = readNew(state)) && scroller.canList(); i++) {
        await wait(100);
        if (mine !== round || browsing !== state) return;
      }
      unreadable = !found; // don't wait for it every time
      await Promise.all([saveNotes(), sendLooks()]);
      if (mine === round && browsing === state) await askMemory(state);
    }
    let unreadable = false;
    const topRead = { first: "0", count: 0 }; // how much of the loaded list has been taken in
    /** Takes in the pages X has loaded. Says whether there was a list to read. */
    function readNew(state) {
      for (;;) {
        const answer = listed(topRead.first, topRead.count, 60);
        if (!answer?.total) return false;
        if (answer.first !== topRead.first) Object.assign(topRead, { first: answer.first, count: 0 });
        answer.posts.forEach((post, i) => record({ ...post, position: answer.start + i }));
        if (answer.posts.length) state.fresh = true;
        topRead.count = answer.start + answer.posts.length;
        if (answer.end) state.end = true;
        if (topRead.count >= answer.total) return true;
      }
    }
    async function askMemory(state) {
      state.asking = true;
      state.fresh = false;
      const answer = await memory("search", account(), { ...current, from: current.like ? similarPost : null });
      if (browsing !== state) return;
      state.asking = false;
      if (!answer) {
        state.failed = askMemory;
        wall.setStatus(statusNow());
        return;
      }
      if (library) Object.assign(library, { total: answer.total, size: answer.size, complete: answer.complete });
      if (!usesLibrary() && !needsMemory(current)) { // forgotten in settings meanwhile
        run();
        return;
      }
      Object.assign(state, { gap: answer.gap, copies: answer.copies, compared: answer.compared, plain: answer.plain });
      remembered = { total: answer.total, after: answer.size, complete: answer.complete, gap: answer.gap };
      for (const id of answer.ids) if (skip?.has(id)) skipped.add(id);
      const added = answer.ids.filter((id) => !state.known.has(id) && !skip?.has(id));
      const at = new Map(answer.posts.map((post) => [post.id, post]));
      for (const id of added) state.known.add(id);
      // What came along with the answer needn't be asked for again.
      let i = 0;
      while (i < added.length && at.has(added[i]) && !state.later.length) reserve.push(at.get(added[i++]));
      state.later.push(...added.slice(i));
      drawHidden();
      wall.setCount(countText(state.known));
      feed();
      wall.setStatus(statusNow());
    }
    // How many look like the picture. Its own post is among what was found, unless that's left out.
    const similarOnes = (known) => known.size - Number(known.has(current.like.split(":")[0]));
    function countText(known) {
      const count = known.size;
      if (!count) return "";
      if (current.like) return `${similarOnes(known).toLocaleString()} similar`;
      const name = { gif: "GIF", video: "video", photo: "post with photos", text: "text post" }[wantsVideo(current) ? "video" : current.type] ?? "bookmark";
      const many = { "post with photos": "posts with photos" }[name] ?? `${name}s`;
      return `${count.toLocaleString()} ${count === 1 ? name : many}${remembered?.complete ? "" : " so far"}`;
    }
    async function fetchMore() {
      const state = browsing;
      if (state.fetching || state.failed || !state.later.length || reserve.length > 180) return;
      state.fetching = true;
      const ids = state.later.splice(0, 300);
      const posts = await memory("get", account(), ids);
      if (browsing !== state) return;
      state.fetching = false;
      if (posts) reserve.push(...posts);
      else {
        state.later.unshift(...ids);
        state.failed = fetchMore;
      }
      feed();
      wall.setStatus(statusNow());
    }
    // More was bookmarked since last time than X's first page holds: the pages after it are loaded as
    // you scroll, until they meet what's remembered.
    function browseOn() {
      const state = browsing;
      if (readNew(state) && state.fresh && !state.asking) saveNotes().then(() => browsing === state && askMemory(state));
      feed();
      wall.setStatus(statusNow());
      if (!allowed || resting() || trouble.status || !state.gap || state.end || ended || state.asking || !wall.isHungry) return;
      if (list.isConnected) scrollTo(0, document.documentElement.scrollHeight);
      if (checks++ < (isLoading() ? 60 : 8)) checkAgain(500);
      else {
        ended = true;
        wall.setStatus(statusNow());
      }
    }
    const moreComing = () => reserve.length > 0 || Boolean(browsing && (browsing.later.length || browsing.fetching || browsing.asking));
    function browsedText() {
      const n = (count) => count.toLocaleString();
      if (current.like && browsing.plain) return "That picture is too plain to compare with others.";
      if (current.dupes || current.like) {
        const [compared, all] = browsing.compared ?? [0, 0];
        const rest = compared < all ? ` ${n(compared)} of ${n(all)} pictures compared so far. Scroll past the others once, and they're included too.` : "";
        if (current.like) return `${similarOnes(browsing.known) ? "Those are the closest ones, most alike first." : "Nothing else looks like it."}${rest}`;
        if (current.dupes === "only") return `${wall.size ? "Those are all the copies." : "No copies found."}${rest}`;
        return `That's everything, with one of each.${rest}`;
      }
      if (!wall.size) return `Nothing in your ${n(remembered?.total ?? 0)} remembered bookmarks fits.`;
      return remembered?.complete ? "That's everything." : rememberedText();
    }

    function rememberedText() {
      const { total, complete } = remembered;
      if (!complete) return `That's all from the ${Math.max(total, wall.size).toLocaleString()} bookmarks you've been through so far.`;
      const day = new Date(complete);
      const when = day.toDateString() === new Date().toDateString()
        ? `today at ${day.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`
        : day.toLocaleDateString(undefined, { month: "short", day: "numeric" });
      return `That's everything. You last reached the end of your list ${when}.`;
    }
    // Asking X for more would only bring what's here already: its search knows about 2,000 bookmarks,
    // and your list starts from the top.
    const deep = () => Boolean(remembered) && !remembered.gap && remembered.after >= (composeQuery(current) ? 1500 : 100);
    const done = () => (digging ? ended : ended || (!reserve.length && (Boolean(remembered?.complete) || deep())));
    function statusNow() {
      if (trouble.status) return trouble.status;
      if (digging && ended) {
        // Everything is remembered now, but X keeps each page it loaded until the page is reloaded.
        return digging.count < 1000 ? { text: diggingText() } : {
          text: `${diggingText()} ${remembering === true ? "It's all remembered now, so reload" : "Reload"} to free the memory X used for it.`,
          button: "Reload",
          run() {
            try {
              sessionStorage.setItem("xkeep:resume", "1");
            } catch { /* storage blocked */ }
            location.reload();
          },
        };
      }
      if (digging) {
        const { count, total } = digging;
        return { text: diggingText(), button: "Hold to go further back", hold: true, more: true, run: () => scroller.more(),
          progress: count < total ? count / total : undefined };
      }
      if (browsing?.failed) {
        const state = browsing;
        return {
          text: "Couldn't read your remembered bookmarks.",
          button: "Try again",
          retry: true,
          run() {
            const again = state.failed;
            state.failed = null;
            wall.setStatus(null);
            again(state);
          },
        };
      }
      if (moreComing()) return null;
      if (browsing) {
        if (browsing.gap && !ended && !browsing.end) {
          return allowed ? null : { text: "You've bookmarked a lot since last time. Scroll to catch up.", button: "Load more", more: true, run: () => scroller.more() };
        }
        if (remembered?.complete || needsMemory(current) || !canCheckHere(current)) return { text: browsedText() };
        return { text: browsedText(), button: "Find older ones", run: startDigging };
      }
      if (done()) return finished();
      return allowed || filling ? null : waiting();
    }
    const waiting = () => ({ text: `${soFar()} Scroll for more.`.trim(), button: "Load more", more: true, run: () => scroller.more() });
    function soFar() {
      if (remembered && !remembered.gap) return rememberedText();
      return nothingLately();
    }
    function finished() {
      if (remembered?.complete) return { text: rememberedText() };
      if (canRecall() && (deep() || composeQuery(current)) && (remembering === true || scroller.canList())) {
        return {
          text: deep() ? rememberedText() : "That's everything X's search has. It leaves out older bookmarks.",
          button: "Find older ones",
          run: startDigging,
        };
      }
      return {
        text: !wall.size ? "No posts to show." : !composeQuery(current) ? "That's everything." : "That's everything X's search has.",
        button: "Check for more",
        run() {
          startOver();
          asked = null;
          wall.setStatus(null);
          shake();
        },
      };
    }

    function moveAlong(rows, arrived) {
      if (arrived) {
        checks = 0;
        shaken = ended = false;
      }
      feed();
      wall.setStatus(statusNow());
      if (filling || reserve.length || trouble.status) return;
      if (asked === false && order.size && canRecall()) {
        fillIn();
        return;
      }
      if (!allowed || resting() || done() || !wall.isHungry) return;
      // Going on would lose a post that's still loading, but one that never loads mustn't end it all.
      if (unfinished) {
        waitingSince ||= Date.now();
        if (Date.now() - waitingSince < 1500) {
          checkAgain(200);
          return;
        }
      }
      waitingSince = 0;
      if (rows.length) {
        const last = rows.reduce((low, each) => (positionOf(each.row) > positionOf(low.row) ? each : low));
        const ahead = (last.tiles ? last.posts.at(-1).node : last.row).getBoundingClientRect().top - 200;
        if (ahead > 0) scrollBy(0, ahead);
      }
      // X normally answers with new posts, which brings us back here. If it doesn't, wait four
      // seconds (longer while X says it's loading), prompt it once more, and only then call it done.
      if (checks++ < (isLoading() ? 60 : 8)) checkAgain(500);
      else if (!shaken) {
        shaken = true;
        checks = 0;
        shake();
      } else {
        ended = true;
        wall.setStatus(statusNow());
        if (canNote() && notes.pass) finishNotes().then(refreshLibrary);
      }
    }

    // When a request fails, X stops and shows a Retry button under its list, where the grid covers
    // it. Say what happened, and leave trying again to you.
    const trouble = (() => {
      let status = null;
      let tries = 0;
      let limited = false;
      let clearBy = ""; // when X's limit is over at the latest

      function retryButton() {
        const top = topSection(bar);
        const after = (button) => !list?.isConnected || !list.childElementCount || list.contains(button)
          || Boolean(list.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING);
        return [...document.querySelectorAll("main button")].filter((button) => !bar?.contains(button)
          && !top?.contains(button) && !button.closest("header, article, nav, form, aside, [role='tablist'], [role='dialog'], [data-testid='sidebarColumn']")
          && !button.hasAttribute("aria-haspopup") && after(button) && visible(button)).at(-1) ?? null;
      }
      function press() {
        status = null;
        checks = 0;
        allowed = true;
        const button = retryButton();
        if (button) button.click();
        else shake();
        wall.setStatus(null);
      }
      function explain(search) {
        if (!wall.isOpen) return;
        tries += 1;
        allowed = false;
        const text = !limited ? "X had trouble sending more posts."
          : search ? `X only allows so many bookmark searches at a time. Wait until about ${clearBy}, then try again.`
          : `X is asking for a break before it sends more. Wait until about ${clearBy}, then try again.`;
        status = { text, button: "Try again", retry: true, run: press };
        wall.setStatus(status);
      }
      return {
        get status() { return status; },
        get stuck() { return Boolean(retryButton()); }, // X is showing its own Retry button
        // X can cancel a request itself, which looks like a failure. Its Retry button settles it.
        failed(code, search) {
          setTimeout(() => {
            if (code !== 429 && !retryButton()) return;
            // X refuses searches over its limit without giving a reason, so go by it happening twice.
            const nowLimited = code === 429 || (search && code === 0 && tries > 0);
            if (nowLimited && !limited) {
              tries = 0;
              clearBy = new Date(Date.now() + SEARCH_LIMIT_TIME).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
            }
            limited ||= nowLimited;
            if (search && limited) showLimit(true);
            explain(search);
            if (asked === false && canRecall()) fillIn(); // what's remembered can still be shown
          }, 400);
        },
        clear() {
          status = null;
          tries = 0;
          limited = false;
        },
      };
    })();

    // A page with everything hidden looks broken, so say why. Not at once: more may be loading.
    let explaining = null;
    let reason = "";
    function explain(blank, quoting = 0, done = 0) {
      if (!blank) {
        clearTimeout(explaining);
        explaining = null;
        setNote("");
        return;
      }
      const posts = (n) => `${n.toLocaleString()} ${n === 1 ? "post" : "posts"}`;
      const parts = [quoting && `${posts(quoting)} quoting a photo, video or GIF`, done && saved && `${posts(done)} ${saved.words.left}`].filter(Boolean);
      reason = `Nothing to show so far. Left out: ${parts.join(" and ")}.`;
      if (noteText) setNote(reason);
      else explaining ??= setTimeout(() => setNote(reason), 1200);
    }
    function nothingLately() {
      const since = order.size - 1 - lastMatch;
      if (since < 10) return "";
      const label = choice === "all" || skip ? "matching posts"
        : choice === "text" ? "text posts" : choice === "gif" ? "GIFs" : `${choice}s`;
      return `No ${label} in the last ${since.toLocaleString()} posts.`;
    }
    function pauseNotice() {
      const button = el("button", { type: "button", className: "pk-chip", textContent: "Load more" });
      button.addEventListener("click", () => scroller.more());
      return el("div", { className: "pk-pause" }, el("p", { textContent: `${nothingLately()} Scroll for more.`.trim() }), button);
    }

    function forget() {
      skipped.clear();
      explain(false);
    }

    document.addEventListener("visibilitychange", () => document.hidden || !busy() || apply());
    // Media can arrive after the row was first filtered, with nothing else on the page changing.
    // Asking again is what looks a post up, so an empty answer must not start another pass.
    let postsApply = false;
    document.addEventListener("xkeep:posts", (event) => {
      if (!busy() || postsApply) return;
      let found = false;
      try {
        found = Object.values(JSON.parse(event.detail)).some((post) => post?.kinds?.length || post?.items?.length);
      } catch {
        return;
      }
      if (!found) return;
      postsApply = true;
      queueMicrotask(() => {
        postsApply = false;
        if (busy()) apply();
      });
    });

    return {
      browse: startBrowsing,
      /** Whether X's list can be read from its data. */
      canList: () => listed("0", 0, 1) !== null,
      findList,
      account,
      keepTop: () => keepTop(),
      stats: async () => (account() ? await memory("stats", account()) ?? { total: 0, size: 0, complete: null, tags: [] } : null),
      memory: (action, ...args) => (args.at(-1) === true && action === "look" ? memory(action, args[0]) : memory(action, account(), ...args)),
      get choice() { return choice; },
      get busy() { return busy(); },
      get skipping() { return skip !== null; },
      get skipped() { return skipped.size; },
      apply,
      // The grid is running low, which on its own is no reason to ask X for more.
      low() {
        feed();
        if (scrolledAt) this.gesture();
        apply();
      },
      // You scrolled. Near the end of what's here, that asks for one more page.
      gesture() {
        if (!busy()) return;
        scrolledAt = Date.now();
        if (resting()) return; // looked at again once the gap is over
        const held = !wall.isOpen && list?.querySelector(":scope > [data-xkeep='hold']");
        if (wall.isOpen ? !wall.isHungry || moreComing() : !held || held.getBoundingClientRect().top > innerHeight * 1.5) return;
        this.more();
      },
      more() {
        if (allowed || filling || trouble.status || (browsing ? !browsing.gap || browsing.end || ended || moreComing() : wall.isOpen && done())) return;
        allowed = true;
        checks = 0;
        apply();
      },
      trouble,
      sawPosts,
      // A page of posts has just arrived from X.
      gotPage() {
        if (!busy()) return;
        allowed = false;
        scrolledAt = 0;
        asked &&= false;
        lately.push(Date.now());
        const gap = isMany() ? SLOW_GAP : digging ? HELD_GAP : PAGE_GAP;
        nextPageAt = Date.now() + gap;
        clearTimeout(gapTimer);
        gapTimer = setTimeout(() => {
          apply();
          if (digging && wall.isHeld) scroller.more();
          else if (scrolledAt) scroller.gesture();
        }, gap + 20);
      },
      // The grid was opened or closed. Start from the top, where every row is in the page.
      regrid() {
        startOver();
        clearOrder();
        forget();
        lastMatch = -1;
        list = findList();
        if (!wall.isOpen) makeRoom(0);
        toTop();
        if (wall.isOpen) wall.place(bar);
        readyAt = Date.now() + 350;
        setTimeout(apply, 380);
        apply();
      },
      // For a new set of results, where positions in the old list mean nothing.
      restart(next, newResults = true, patience = 2500) {
        startOver();
        clearOrder();
        forget();
        lastMatch = -1;
        clearTimeout(swapping);
        stale = newResults;
        this.choose(next);
        if (stale) swapping = setTimeout(() => this.arrived(), patience); // results X already had need no request
      },
      // X has answered, so whatever was counted before belongs to the last search.
      arrived() {
        if (!stale) return;
        stale = false;
        clearTimeout(swapping);
        forget();
        wall.clear();
        clearOrder();
        lastMatch = -1;
        allowed = true;
        asked = false;
        readyAt = Date.now() + 600;
        setTimeout(apply, 650);
        const mine = round;
        setTimeout(() => { // X's search found nothing, but it doesn't know older bookmarks
          if (mine === round && !order.size && asked === false && canRecall()) fillIn();
        }, 1600);
      },
      choose(next) {
        const nextSkip = leaveOut();
        if (next === choice && !skip && !nextSkip) {
          if (!wall.isOpen) return;
          wall.clear(); // it may hold what's remembered, in another order
          this.regrid();
          return;
        }
        wall.clear();
        startOver();
        if (wall.isOpen) { // read again from the top
          clearOrder();
          readyAt = Math.max(readyAt, Date.now() + 350);
        }
        choice = next;
        skip = nextSkip;
        forget();
        lastMatch = -1;
        list = findList();
        toTop();
        const count = bar?.querySelector(".pk-count");
        if (count && next === "all") count.textContent = "";
        apply();
      },
      refresh(anyway = false) {
        if (!busy()) {
          for (const row of document.querySelectorAll("[data-xkeep]")) setState(row, null);
          noteQuietly();
          return;
        }
        const now = findList();
        if (now === list && !unfinished && !anyNew() && !anyway) return;
        list = now;
        apply();
      },
      reset() {
        makeRoom(0);
        choice = "all";
        stale = false;
        startOver();
        skip = null;
        forget();
        apply();
        list = null;
        kinds.clear();
        clearOrder();
        lastMatch = -1;
      },
      older,
      press,
      /** Remembering was turned on or off. It always begins at the top of the list. */
      remembers(on) {
        clearTimeout(notes.timer);
        Object.assign(notes, { pass: 0, last: 0, found: [], ids: new Set() });
        topRead.count = 0;
        quiet = {};
        if (!on) older.stop();
        else if (wall.isOpen && !digging && !browsing && (usesLibrary() || (canNote() && order.size))) run();
        else this.refresh();
      },
      /** One more or one less than was found. */
      recount(id, there) {
        if (!browsing) return;
        browsing.known[there ? "add" : "delete"](id);
        wall.setCount(countText(browsing.known));
      },
      /** It's a bookmark after all, so X's list is taken in once more. */
      keepPost(id) {
        if (!gone.delete(id)) return;
        notes.ids.delete(id);
        topRead.count = 0;
        quiet = {};
      },
      forgetPost(id) {
        gone.add(id);
        notes.found = notes.found.filter((post) => post.id !== id);
        return account() && memory("remove", account(), id);
      },
    };
  })();

  // ---------- keeping up with the page ----------

  function tearDown() {
    scroller.older.stop();
    wall.close();
    stickTabs(false);
    document.querySelector("[data-xkeep-holder]")?.removeAttribute("data-xkeep-holder");
    closePanel();
    closeTags();
    stopTyping();
    scroller.reset();
    document.querySelectorAll(".pk-filter").forEach((node) => node.remove());
    tabsCopy?.remove();
    tabsCopy = null;
    document.querySelectorAll("[data-xkeep-covered]").forEach((node) => node.removeAttribute("data-xkeep-covered"));
    bar = null;
    naming = searchOpen = false;
  }

  // Updating the extension cuts off the copy already running in open tabs. Leave X's page as it
  // was, and say so, rather than stopping halfway.
  let retired = false;
  function retire() {
    if (retired) return;
    retired = true;
    const wasInUse = Boolean(bar?.isConnected);
    observer.disconnect();
    requests.disconnect();
    lists.stop();
    tearDown();
    if (!wasInUse) return;
    const reload = el("button", { type: "button", textContent: "Reload" });
    reload.addEventListener("click", () => location.reload());
    const notice = ui.floating("pk-toast pk-acts");
    notice.setAttribute("role", "status");
    notice.append(el("span", { textContent: "Bookmark Filter & Search was updated. Reload this page to keep using it." }), reload);
    document.body.append(notice);
  }

  function refresh() {
    if (!alive()) {
      retire();
      return;
    }
    const before = recall();
    const [here, at] = whereNow();
    if (here !== page || at !== spot) {
      tearDown();
      page = here;
      spot = at;
      useScroll = false;
      digging = browsing = library = restore = null;
      current = here === "bookmarks" && searchInput() ? before : { ...EMPTY, hideSaved: (here === "bookmarks" || here === "likes") && before.hideSaved };
      // What was on show in the grid can come back after a reload without X's search box being open.
      if (here === "bookmarks" && !searchInput() && wantsGrid() && (composeQuery(before) || needsMemory(before))) restore = before;
    }
    if (!page) return;
    const header = headerOf();
    if (!header) return;
    if (!bar?.isConnected) {
      bar ??= buildBar();
      header.append(bar);
      if (page === "profile") header.setAttribute("data-xkeep-holder", "");
      drawBar();
      if (wantsGrid() && !wall.isOpen) setGrid(true);
      if (resume && page === "bookmarks") {
        resume = false;
        if (composeQuery(before) && !composeQuery(current)) change(before);
      }
    }
    if (page === "bookmarks" && pageTabs()?.checkVisibility()) rememberTabs();
    holdTabs();
    if (wall.isOpen) {
      stickTabs(true); // X may have made its tabs anew
      wall.place(bar);
    }
    if (page === "bookmarks" && !library && !loading) loadLibrary().then(comeBack);
    // X's own search icon, while the grid does without X's search: carry on in our box.
    if (browsing && Date.now() - browsing.since > 1500 && searchInput()) {
      closeSearch();
      bar.querySelector(".pk-search input").focus({ preventScroll: true });
    }

    if (page === "bookmarks" && !useScroll && !digging && !browsing && !opening && !starting) {
      const input = searchInput();
      if (input) {
        coverSearchBox();
        // Opened with X's own search icon: carry on in our box.
        const query = composeQuery(current);
        if (!searchOpen && !query) bar.querySelector(".pk-search input").focus({ preventScroll: true });
        searchOpen = true;
        if (query) setNative(input, query);
      } else if (composeQuery(current)) {
        // X's Back button was used to leave the search.
        current = { ...EMPTY };
        remember();
        drawBar();
      }
      searchOpen = Boolean(input);
      // Also covers reloading a search, and leaving one with X's Back button.
      const wanted = input && current.type === "text" ? "text" : "all";
      if (scroller.choice !== wanted || scroller.skipping !== isLeaving()) scroller.choose(wanted);
    } else if (scroller.skipping !== isLeaving()) scroller.choose(scroller.choice);
    scroller.refresh();
  }

  let scheduled = false;
  const observer = new MutationObserver((records) => {
    if (!page && !BOOKMARKS.test(location.pathname) && !LIKES.test(location.pathname) && !FOLDER.test(location.pathname) && !personHere()) return;
    if (scheduled && !scroller.busy && page !== "bookmarks") return;
    if (records.every((record) => bar?.contains(record.target) || panel?.contains(record.target) || wall.contains(record.target))) return;
    // Before the next paint, so neither filtered posts nor X's box flash up.
    if (scroller.busy && scroller.sawPosts(records)) scroller.apply();
    holdTabs();
    if (page === "bookmarks" && (searchOpen || opening || composeQuery(current))) {
      coverSearchBox();
      tidyMessage();
    }
    if (scheduled) return;
    scheduled = true;
    setTimeout(() => {
      scheduled = false;
      try {
        refresh();
      } catch (error) {
        look.note("bar.failed", error);
        console.warn("[Bookmark Filter & Search]", error);
      }
      watch();
    }, 150);
  });
  // Text changes only matter on the pages with a bar (X rewrites its "No results" line in place).
  let watching = null;
  function watch() {
    if (watching === Boolean(page) || !alive()) return;
    watching = Boolean(page);
    observer.observe(document, { childList: true, subtree: true, characterData: watching });
  }
  watch();

  chrome.storage.sync.get({ searches: [] }).then((stored) => {
    searches = stored.searches;
    drawBar();
  });
  chrome.storage.local.get({ remember: null }).then(({ remember: answer }) => heard(answer));
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.remember) heard(changes.remember.newValue ?? null);
    if (area !== "sync" || !changes.searches) return;
    searches = changes.searches.newValue ?? [];
    drawBar();
  });

  // Your own scrolling, however you do it. Scrolling by a script doesn't count.
  let pressed = false; // dragging a scrollbar
  const scrolled = (event) => event.isTrusted && page && !document.querySelector(".pk-viewer") && scroller.gesture();
  addEventListener("wheel", (event) => event.deltaY > 0 && scrolled(event), { capture: true, passive: true });
  addEventListener("touchmove", scrolled, { capture: true, passive: true });
  addEventListener("pointerdown", () => (pressed = true), { capture: true, passive: true });
  for (const type of ["pointerup", "pointercancel"]) addEventListener(type, () => (pressed = false), { capture: true, passive: true });
  addEventListener("scroll", (event) => pressed && scrolled(event), { capture: true, passive: true });
  addEventListener("keydown", (event) => {
    if (["ArrowDown", "PageDown", "End", " "].includes(event.key) && !event.target.closest?.("input, textarea, select, [contenteditable='true']")) scrolled(event);
  }, true);

  // A bookmark removed here is forgotten at once. (One removed elsewhere is, on the next full check.)
  document.addEventListener("click", ({ target }) => {
    const button = target.closest?.(OWN_BUTTONS.bookmark);
    if (!button || !alive()) return;
    setTimeout(() => alive() && globalThis.XKeepPicks.redraw(), 700); // it may be selected
    const post = identify(button.closest("article"));
    if (!post) return;
    if (isOn(button)) scroller.forgetPost(post.postId);
    else scroller.keepPost(post.postId);
  }, true);

  look.found["filter bar"] = () => Boolean(bar?.isConnected);
  look.found["search box"] = () => Boolean(searchInput() ?? searchButton());
  look.setGrid(() => wall.isOpen);

  // ---------- selecting in X's own lists ----------

  const lists = globalThis.XKeepLists({ actions: selectedActions, alive, onGone: retire });

  // ---------- X's Bookmark button, right-clicked ----------

  /** Shows everything bookmarked from an account. Null where that can't be done. */
  function savedFrom(username) {
    if (page !== "bookmarks" || useScroll) return null;
    return () => change({ ...EMPTY, words: `@${username}` });
  }
  document.addEventListener("contextmenu", (event) => {
    const button = alive() && event.target.closest?.(OWN_BUTTONS.bookmark);
    const article = button ? button.closest("article") : null;
    const post = button && identify(article);
    if (!post) return;
    event.preventDefault();
    event.stopPropagation();
    const read = article && globalThis.XKeepPosts.read(post.postId, article);
    ui.openMenu(button, optionsFor(button, { items: [], ...read, ...post }, 0, keeperBy(button)), "Bookmark options");
  }, true);

  // ---------- beside the other extension ----------

  // What it can ask. A post it asks for by its ID has to be in the grid: the ID comes from the page, which
  // mustn't be able to get at others that are remembered this way.
  const { gapOf } = globalThis.XKeepPosts;
  const tellPost = (post) => post && { postId: post.postId, username: post.username, items: post.items.map((item) => ({ ...item, gap: gapOf(item.key) })) };
  beside.start({
    is: "posts",
    wants: "files",
    answers: {
      post: ({ id }) => tellPost(wall.postOf(String(id))),
      showing() {
        const now = wall.showing();
        return now && { ...now, post: tellPost(now.post) };
      },
      selected: () => globalThis.XKeepPicks.chosen().map(tellPost),
      /** A post's tags. The one being looked at comes first, then the order they were added in. */
      async tags({ id }) {
        const [tags = []] = await scroller.memory("tagsOf", [String(id)]) ?? [];
        return page && tags.includes(current.tag) ? [current.tag, ...tags.filter((tag) => tag !== current.tag)] : tags;
      },
      box: ({ busy, stay, drop: ids }) => globalThis.XKeepPicks.hear({ busy, stay, drop: Array.isArray(ids) ? ids : [] }),
      saved: ({ id, on }) => saved?.ids[on ? "add" : "delete"](id),
    },
    onChange() {
      wall.besideChanged();
      globalThis.XKeepPicks.besideChanged();
      lists.soon();
      beside.ask("saved").then(setSaved);
    },
    onEnd: retire,
  });
})();
