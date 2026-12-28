// What the tests use: stand-ins for Chrome and X's page, and posts as X has them.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import "../src/shared/core.js";
import "../src/shared/reader.js";
import "../src/shared/allowlist.js";

export const { XKeep, XKeepAllowed, XKeepReader: R } = globalThis;
export const ROOT = fileURLToPath(new URL("..", import.meta.url));
export const read = (file) => readFileSync(join(ROOT, file), "utf8");
export const plain = (value) => JSON.parse(JSON.stringify(value));

// ---------- posts ----------

export const video = (key) => ({ type: "video", media_url_https: `https://pbs.twimg.com/media/${key}.jpg`,
  video_info: { duration_millis: 10000, variants: [
    { content_type: "application/x-mpegURL", url: "https://video.twimg.com/a.m3u8" },
    { bitrate: 832000, content_type: "video/mp4", url: "https://video.twimg.com/a/vid/avc1/640x360/x.mp4" },
    { bitrate: 5000000, content_type: "video/mp4", url: "https://video.twimg.com/a/vid/avc1/1080x1920/x.mp4" },
    { bitrate: 2176000, content_type: "video/mp4", url: "https://video.twimg.com/a/vid/avc1/720x1280/x.mp4" }] } });
export const photo = (key, ext = "jpg") => ({ type: "photo", media_url_https: `https://pbs.twimg.com/media/${key}.${ext}` });
/** The posts in some of X's data, with each file finished the way posts.js does it. */
export const posts = (json) => Object.fromEntries(Object.entries(R.collectPosts(json)).map(([id, post]) => [id, { ...post, items: post.items.map(XKeep.finishItem) }]));

// ---------- a few scripts on their own ----------

/** Runs scripts one after another as Chrome would, with `env` in place of the globals they use. */
export function run(files, env) {
  const all = { ...env, globalThis: { XKeep, XKeepAllowed, ...env.globalThis } };
  for (const file of [files].flat()) new Function(...Object.keys(all), read(`src/${file}`))(...Object.values(all));
  return all.globalThis;
}
export const settle = async (turns = 60) => {
  for (let i = 0; i < turns; i++) await new Promise((done) => setImmediate(done));
};
export function storage(held = {}) {
  return {
    held,
    async get(asked) {
      if (asked === null) return structuredClone(held);
      if (typeof asked === "string") asked = [asked];
      if (Array.isArray(asked)) return structuredClone(Object.fromEntries(asked.filter((key) => key in held).map((key) => [key, held[key]])));
      return { ...asked, ...structuredClone(Object.fromEntries(Object.keys(asked).filter((key) => key in held).map((key) => [key, held[key]]))) };
    },
    async set(values) { Object.assign(held, structuredClone(values)); },
    async remove(keys) { for (const key of [keys].flat()) delete held[key]; },
  };
}

/** Just enough of an element for the box of selected posts. */
export const el = (tag, className = "", text = "") => ({
  tag, className, textContent: text, dataset: {}, style: {}, attributes: {}, children: [], listeners: {},
  append(...nodes) { this.children.push(...nodes); },
  replaceChildren(...nodes) { this.children = nodes; },
  setAttribute(name, value) { this.attributes[name] = value; },
  addEventListener(name, listener) { this.listeners[name] = listener; },
  querySelectorAll: () => [],
  remove() {},
});

// ---------- a page of the extension ----------

export const HOME = "chrome-extension://me/";
/** Everything a page of the extension has, with stand-ins for Chrome. `scripts` run in order. */
export function extension(scripts, { session = {}, sync = {}, local = {}, addresses, env = {} } = {}) {
  const heard = [];
  const opened = [];
  const chrome = {
    runtime: { id: "me", getURL: (path) => HOME + path, getManifest: () => JSON.parse(read("manifest.json")), onMessage: { addListener: (callback) => heard.push(callback) } },
    storage: { session: storage(session), sync: storage(sync), local: storage(local) },
    i18n: { getUILanguage: () => "en-US" },
    tabs: { query: async () => [], sendMessage: async () => null, create: async (tab) => opened.push(tab) },
  };
  const globals = {};
  for (const file of scripts) {
    const all = { chrome, addEventListener() {}, ...env, globalThis: globals };
    new Function(...Object.keys(all), read(file))(...Object.values(all));
    if (addresses && file.endsWith("addresses.js")) globals.XKeepAddresses = addresses;
  }
  const tell = (message, sender = {}) => new Promise((respond) => heard.forEach((callback) => callback({ to: "background", ...message }, { id: "me", ...sender }, respond)));
  return { chrome, session, opened, tell, ...globals };
}

/** The report page, with just enough of a page for it. */
export async function reportPage(options = {}) {
  const nodes = {};
  const node = (id) => (nodes[id] ??= { id, value: "", textContent: "", hidden: false, disabled: false, on: {}, addEventListener(type, run) { this.on[type] = run; }, focus() {}, scrollIntoView() {} });
  const sent = [];
  const copied = [];
  const links = [];
  const html = read("src/report.html");
  const scripts = [...html.matchAll(/<script src="(.+?)"/g)].map(([, file]) => `src/${file}`);
  const made = extension(scripts, {
    ...options,
    env: {
      document: { getElementById: node },
      navigator: { userAgentData: { brands: [{ brand: "Not_A Brand", version: "99" }, { brand: "Google Chrome", version: "161" }], platform: "Windows" }, clipboard: { writeText: async (text) => void copied.push(text) } },
      fetch: async (url, request) => {
        sent.push({ url, ...request });
        return options.reply ?? { ok: true, status: 201, json: async () => ({ number: 142 }) };
      },
      open: (link) => links.push(link),
    },
  });
  await settle();
  const write = (text) => {
    node("words").value = text;
    node("words").on.input();
  };
  const press = async (id) => {
    await node(id).on.click();
    await settle();
  };
  return { ...made, node, sent, copied, links, write, press };
}
