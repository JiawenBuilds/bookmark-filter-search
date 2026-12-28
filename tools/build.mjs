// Makes the zip: node tools/build.mjs [zip file]
//
// Only the files listed here and in package.mjs go in, and only after check() has found nothing in them that
// package.mjs doesn't allow. The same files always make exactly the same zip.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, deflateRawSync } from "node:zlib";
import { CHROME_APIS, HOSTS, MANIFEST_KEYS, MAY_FETCH, NAME, NEVER, OWN_FILES, PERMISSIONS, REPORTS, SITES } from "./package.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

export const FILES = [
  "manifest.json",
  ...["16", "32", "48", "128"].map((size) => `icons/${size}.png`),
  "src/background.js",
  "src/report.html",
  "src/settings.html",
  ...OWN_FILES,
  ...["addresses.js", "allowlist.js", "beside.js", "core.js", "look.js", "page.js", "picks.js", "posts.js", "problems.js", "reader.js", "relay.js", "report.js", "select.js", "settings.js", "slots.css", "slots.js", "ui.css", "ui.js"].map((name) => `src/shared/${name}`),
];

const SITE = "https://x.com/*";
const NOWHERE = [
  [/\beval\(|\bnew Function\b|\bimport\(|\bXMLHttpRequest\b|\bWebSocket\b|\bEventSource\b|\bsendBeacon\b/, "isn't allowed"],
  [/\{\{[A-Z ]+\}\}/, "was never filled in"],
];

/** What's wrong with these files, { name: contents }: a list of sentences, empty if nothing is. */
export function check(files) {
  const wrong = [];
  const names = Object.keys(files);
  for (const name of FILES) if (!(name in files)) wrong.push(`${name} is missing`);
  for (const name of names) if (!FILES.includes(name)) wrong.push(`${name} isn't in the list of files`);

  const manifest = JSON.parse(files["manifest.json"] ?? "{}");
  for (const key of Object.keys(manifest)) if (!MANIFEST_KEYS.includes(key)) wrong.push(`manifest.json has ${key}`);
  for (const permission of manifest.permissions ?? []) if (!PERMISSIONS.includes(permission)) wrong.push(`manifest.json asks for ${permission}`);
  for (const site of manifest.host_permissions ?? []) if (!SITES.includes(site)) wrong.push(`manifest.json asks for ${site}`);
  for (const { matches = [] } of manifest.content_scripts ?? []) for (const match of matches) if (match !== SITE) wrong.push(`manifest.json runs on ${match}`);
  const uses = (from, file) => names.includes(file) || wrong.push(`${from} uses ${file}, which isn't there`);
  const { background, action, options_ui: options, icons = {}, content_scripts: scripts = [] } = manifest;
  for (const file of [background?.service_worker, action?.default_popup, options?.page, ...Object.values(icons), ...scripts.flatMap(({ js = [], css = [] }) => [...js, ...css])].filter(Boolean)) uses("manifest.json", file);

  for (const name of names.filter((each) => /\.(js|css|html|json)$/.test(each))) {
    const text = String(files[name]);
    for (const [, list] of text.matchAll(/importScripts\((.*?)\)/g)) for (const [, file] of list.matchAll(/"(.+?)"/g)) uses(name, posix.join(posix.dirname(name), file));
    for (const [, file] of text.matchAll(/(?:\bfrom |^import |new Worker\()"(\..+?)"/gm)) uses(name, posix.join(posix.dirname(name), file));
    for (const [, file] of text.matchAll(/(?:getURL\(|url: |new Worker\()"(src\/[\w/.-]+|[\w-]+\.js)"/g)) uses(name, file.startsWith("src/") ? file : posix.join(posix.dirname(name), file));
    if (name.endsWith(".html")) for (const [, file] of text.matchAll(/<(?:script|link|img|iframe)\b[^>]*?(?:src|href)="(.+?)"/g)) uses(name, posix.join(posix.dirname(name), file));
    text.split("\n").forEach((line, i) => {
      const at = `${name}:${i + 1}`;
      for (const [pattern, what, fine = []] of [...NOWHERE, ...NEVER]) if (pattern.test(line) && !fine.some((each) => each.test(line))) wrong.push(`${at}: ${line.match(pattern)[0]} ${what}`);
      for (const [, api] of line.matchAll(/\bchrome\??\.(\w+)/g)) if (!CHROME_APIS.includes(api)) wrong.push(`${at} uses chrome.${api}`);
      if (/\bfetch\(/.test(line) && !MAY_FETCH.includes(name)) wrong.push(`${at} sends a request`);
      for (const [, host] of line.matchAll(/\b(?:https?|wss?):\/\/([\w.-]+)/g)) if (!HOSTS.includes(host)) wrong.push(`${at} has the address ${host}`);
    });
  }
  // Changing these has to go along with what's said about privacy. See the file itself.
  for (const [key, value] of Object.entries(REPORTS)) {
    const lines = String(files["src/shared/addresses.js"] ?? "").split("\n").filter((line) => new RegExp(`\\b${key}\\s*:`).test(line));
    if (lines.length !== 1 || !lines[0].startsWith(`  ${key}: "${value}",`)) wrong.push(`src/shared/addresses.js: ${key} isn't the one in package.mjs`);
  }
  const service = REPORTS.service.replace("https://", "");
  for (const name of names) if (service && name !== "src/shared/addresses.js" && String(files[name]).includes(service)) wrong.push(`${name} has the feedback service's address`);
  return wrong;
}

/** Everything in src, and the listed files, as they are on disk. */
export function readFiles(root = ROOT) {
  const inSrc = readdirSync(join(root, "src"), { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(join(root, "/").length).replaceAll("\\", "/"));
  return Object.fromEntries([...new Set([...FILES, ...inSrc])].map((name) => [name, readFileSync(join(root, name))]));
}

/** A zip of { name: contents }, in that order. Every date is the first one a zip can have. */
export function zip(files) {
  const parts = [];
  const list = [];
  let at = 0;
  for (const [name, contents] of Object.entries(files)) {
    const data = Buffer.from(contents);
    const packed = deflateRawSync(data, { level: 9 });
    const title = Buffer.from(name);
    const about = Buffer.alloc(26); // what both of its headers say
    [20, 0x800, 8, 0, 0x21].forEach((value, i) => about.writeUInt16LE(value, i * 2));
    [crc32(data), packed.length, data.length].forEach((value, i) => about.writeUInt32LE(value, 10 + i * 4));
    about.writeUInt16LE(title.length, 22);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    about.copy(entry, 6);
    entry.writeUInt32LE(at, 42);
    list.push(entry, title);
    parts.push(Buffer.from([0x50, 0x4b, 3, 4]), about, title, packed);
    at += 30 + title.length + packed.length;
  }
  const directory = Buffer.concat(list);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(list.length / 2, 8);
  end.writeUInt16LE(list.length / 2, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, directory, end]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = readFiles();
  const wrong = check(files);
  if (wrong.length) {
    console.error(`Nothing was built:\n${wrong.map((each) => `- ${each}`).join("\n")}`);
    process.exit(1);
  }
  const { version } = JSON.parse(files["manifest.json"]);
  const out = process.argv[2] ?? join(ROOT, "dist", `${NAME}-${version}.zip`);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, zip(files));
  console.log(`${out}: ${Object.keys(files).length} files`);
}
