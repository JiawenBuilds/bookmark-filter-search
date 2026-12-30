// Working together with the extension this one is made to go with, where both are installed and you've approved
// each in the other's settings. Each does its own work without the other.
//
// They find each other as a page opens, by saying their ID in an event. That's only listened to while the
// page is still empty, before any script of X's could have run. All else goes through Chrome, by way of
// relay.js in the other's background, where a page can't see, change or make up anything.
(() => {
  const { BESIDE } = globalThis.XKeep;
  const { connected } = globalThis.XKeepUI;
  const HELLO = "beside:hello";
  const CHECK = "beside:check"; // "I've been cut off", which says nothing by itself: the other goes and looks
  const MOST_MET = 4;
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));

  let approved = null; // the ID you approved in settings
  let peer = null; // that one, once it's been met here
  let on = false; // whether it answers
  let settled = false; // whether that's known yet
  let here = false; // the other extension said hello on this page, approved or not
  let me = {};

  const send = (type, data) => (peer && peer === approved ? chrome.runtime.sendMessage(peer, { to: "beside", type, data }).catch(() => null) : Promise.resolve(null));
  const answers = async () => {
    if (!connected()) return false;
    const reply = await send("ping");
    return reply?.refused ? "refused" : reply?.value === BESIDE;
  };
  // Chrome may be starting its background, or updating it, so once isn't enough to go by. Unless it said no.
  const isThere = async () => {
    const first = await answers();
    if (first === "refused") return false;
    return first || (await wait(1000), (await answers()) === true);
  };

  function change(next) {
    if (settled && on === next) return;
    on = next;
    settled = true;
    me.onChange();
  }

  let checking = false;
  async function check() {
    if (!peer || checking) return;
    checking = true;
    const there = await isThere();
    checking = false;
    // Once gone it stays so until the page is reloaded: what's left of an old copy can't be reached again.
    if (settled && !on) return;
    change(there && Boolean(peer));
  }

  /** Asks the other for something, or tells it. Null if it isn't there, or has no answer. */
  async function ask(type, data = null) {
    if (!on || !connected()) return null;
    const reply = await send(type, data);
    if (!reply?.ok) check();
    return on ? reply?.value ?? null : null;
  }

  /** Keeps the ones met here that answer like one of ours, for settings to offer. Nothing else is sent to them. */
  async function remember(ids) {
    const found = await Promise.all(ids.map((id) => (id === approved ? id
      : chrome.runtime.sendMessage(id, { to: "beside", type: "here" }).then((reply) => (reply?.version === BESIDE ? id : null), () => null))));
    const real = found.filter(Boolean);
    if (!real.length || !connected()) return;
    const { met } = await chrome.storage.local.get("met");
    const before = Array.isArray(met) ? met : [];
    const next = [...new Set([...real, ...before])].slice(0, MOST_MET);
    if (next.join() !== before.join()) await chrome.storage.local.set({ met: next });
  }

  /**
   * `is` is what this one offers and `wants` what the other has to. `answers` is what it can be asked:
   * { type: (data) => value }. `onChange()` hears when the other is there or gone, and once if it never was.
   * `onEnd()` hears if this one was cut off while they worked together.
   */
  function start({ is, wants, answers: can, onChange, onEnd }) {
    me = { onChange };
    const isEmpty = () => !document.head && !document.body && document.contentType === "text/html";
    const say = () => document.dispatchEvent(new CustomEvent(HELLO, { detail: JSON.stringify({ id: chrome.runtime.id, is, version: BESIDE }) }));
    const met = [];
    let decided;
    const chosen = new Promise((done) => (decided = done));
    let changed = false;
    const known = chrome.storage.local.get("partner").then(({ partner }) => changed || (approved = partner ?? null), () => null);

    function join() {
      if (peer || settled || !approved || !met.includes(approved)) return;
      peer = approved;
      decided();
      check();
    }
    function onHello({ detail }) {
      if (!isEmpty()) {
        close();
        return;
      }
      let said = null;
      try {
        said = JSON.parse(detail);
      } catch { /* not one of ours */ }
      if (said?.is !== wants || said.version !== BESIDE || !/^[a-p]{32}$/.test(said.id) || said.id === chrome.runtime.id) return;
      if (met.includes(said.id) || (met.length >= 20 && said.id !== approved)) return;
      met.push(said.id);
      here = true;
      say(); // it may have been the first here, with nobody to hear it yet
      known.then(join);
    }
    // Chrome tells this before it runs the page's first script. So a page that takes its <head> away again
    // is still too late.
    const filled = new MutationObserver(() => isEmpty() || close());
    let closed = false;
    function close() {
      if (closed) return;
      closed = true;
      filled.disconnect();
      document.removeEventListener(HELLO, onHello);
      if (!met.length) {
        decided();
        change(false);
        return;
      }
      known.then(() => {
        join();
        decided();
        if (!peer) change(false);
        remember(met).catch(() => {});
      });
    }

    chrome.runtime.onMessage.addListener((message, sender, respond) => {
      if (message?.type !== "beside" || sender.id !== chrome.runtime.id || sender.tab) return;
      const run = async () => {
        await chosen;
        if (!peer || peer !== approved || message.from !== peer) return null;
        const value = message.what === "ping" ? BESIDE : Object.hasOwn(can, message.what) ? await can[message.what](message.data) : null;
        return peer === message.from ? { ok: true, value: value ?? null } : null;
      };
      run().catch(() => ({ ok: true, value: null })).then(respond);
      return true;
    });

    // Taking the approval back in settings ends it at once.
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local" || !changes.partner) return;
      changed = true;
      approved = changes.partner.newValue ?? null;
      if (!peer || peer === approved) return;
      peer = null;
      const was = on;
      change(false);
      if (was) document.dispatchEvent(new CustomEvent(CHECK));
    });

    document.addEventListener(CHECK, check);
    const watching = setInterval(() => {
      if (connected()) return;
      clearInterval(watching);
      if (!on) return;
      on = false;
      onEnd();
      document.dispatchEvent(new CustomEvent(CHECK));
    }, 2000);

    if (!isEmpty()) {
      closed = true;
      decided();
      change(false);
      return;
    }
    document.addEventListener(HELLO, onHello);
    filled.observe(document, { childList: true, subtree: true });
    say();
  }

  globalThis.XKeepBeside = { start, ask, get on() { return on; }, get settled() { return settled; }, get here() { return here; }, get peer() { return on ? peer : null; } };
})();
