// Everything a problem report may say, apart from the user's own words. What isn't listed here is left
// out, so nothing private gets in by accident. The extension's own allowlist.js adds its part, and what it's
// called in a report. The feedback service checks reports against its own copies.
(() => {
  const codes = new Set(["unknown", "worker.stopped", "worker.no-answer"]);
  const files = new Set(["allowlist", "beside", "core", "look", "page", "picks", "posts", "problems", "reader", "relay", "report", "select", "settings", "slots", "ui"].map((name) => `src/shared/${name}.js`));
  const found = new Set(["posts"]);
  const settings = new Set(); // each with its value
  const editions = []; // { edition, read }: one in an extension, and more in the service
  const MOST_WORDS = 2000; // characters
  const MOST_PROBLEMS = 20;

  /** `options` is { "name of a setting": ["one", "another"] }, and read() gives what's set now. */
  function add({ edition, codes: ours, files: names, found: things, options = {}, read = async () => ({}) }) {
    for (const code of ours) codes.add(code);
    for (const name of names) files.add(name);
    for (const thing of things) found.add(thing);
    for (const [name, values] of Object.entries(options)) for (const value of values) settings.add(`${name} ${value}`);
    editions.push({ edition, read });
  }
  const edition = () => editions[0].edition;
  const readSettings = () => editions[0].read().catch(() => ({}));

  // ---------- problems ----------

  const knownCode = (code) => (codes.has(code) ? code : "unknown");
  /**
   * Where in the extension's own code an error came from, as "src/shared/ui.js:12". That's all that's
   * kept of an error: its text can quote what it was working on. `base` is the extension's address.
   */
  function placeOf(error, base) {
    for (const line of String(error?.stack ?? "").split("\n")) {
      if (!/^\s+at /.test(line) || !line.includes(base)) continue;
      const [, file, row] = line.slice(line.indexOf(base) + base.length).match(/^(src\/[\w/-]+\.js):(\d{1,5})\b/) ?? [];
      if (files.has(file)) return `${file}:${row}`;
    }
    return "";
  }
  const knownPlace = (place) => {
    const [, file] = String(place ?? "").match(/^(.+):\d{1,5}$/) ?? [];
    return files.has(file) ? place : "";
  };
  const problemText = ({ code, place, count }) => `${knownCode(code)} x${count}${place ? ` (${place})` : ""}`;

  // ---------- the lines of a report ----------

  const oneOf = (...values) => (text) => values.includes(text);
  const matches = (pattern) => (text) => pattern.test(text);
  const LANGUAGE = "[a-z]{2,3}(?:-[A-Z][a-z]{3})?(?:-(?:[A-Z]{2}|\\d{3}))?";
  const LINES = {
    Problem: (text) => {
      const [code, kind, ...more] = text.split(", ");
      return codes.has(code) && !more.length && (kind === undefined || ["photo", "video", "GIF"].includes(kind));
    },
    Extension: (text) => editions.some(({ edition: name }) => text.endsWith(`, ${name}`) && /^\d{1,3}(\.\d{1,4}){1,3}$/.test(text.slice(0, -name.length - 2))),
    Browser: matches(/^(Chrome|Edge|Opera|Brave|Vivaldi|Chromium) \d{1,4}, (Windows|macOS|Linux|Chrome OS|other)$/),
    Language: matches(new RegExp(`^Chrome ${LANGUAGE}(, X ${LANGUAGE})?$`)),
    "X layout": oneOf("new", "old", "unknown"),
    Page: matches(/^(home|bookmarks|likes|folder|profile|post|search|other)(, grid open)?$/),
  };
  // These hold several things, each of which has to be known.
  const LISTS = {
    "Found on X": (text) => /^(.+) (yes|no)$/.test(text) && found.has(text.replace(/ (yes|no)$/, "")),
    Settings: (text) => settings.has(text),
    Recent: (text) => {
      const [, code, place] = text.match(/^(\S+) x\d{1,4}(?: \((\S+)\))?$/) ?? [];
      return codes.has(code) && (place === undefined || knownPlace(place) !== "");
    },
  };
  const LABELS = [...Object.keys(LINES), ...Object.keys(LISTS)];

  /** What of `given`, { "X layout": "new", ... }, is allowed. */
  function check(given) {
    const facts = {};
    for (const label of LABELS) {
      const text = given !== null && typeof given === "object" && Object.hasOwn(given, label) ? given[label] : null;
      if (typeof text !== "string" || text.length > 3000) continue;
      const kept = LINES[label] ? (LINES[label](text) ? text : "") : [...new Set(text.split(", "))].filter(LISTS[label]).slice(0, 40).join(", ");
      if (kept) facts[label] = kept;
    }
    return facts;
  }

  // Long lines go on underneath, further in, which is how readText knows them.
  const INDENT = 13;
  const WIDTH = 60;
  function factsText(facts) {
    return LABELS.filter((label) => facts[label]).map((label) => {
      const rows = [""];
      for (const piece of facts[label].split(", ")) {
        const row = rows.at(-1);
        if (row && row.length + piece.length > WIDTH) rows.push(piece);
        else rows[rows.length - 1] = row ? `${row}, ${piece}` : piece;
      }
      return label.padEnd(INDENT) + rows.join(`,\n${" ".repeat(INDENT)}`);
    }).join("\n");
  }
  /** The other way around, for reading an issue again. */
  function readFacts(text) {
    const given = {};
    let label = null;
    for (const line of text.split("\n")) {
      const name = line.slice(0, INDENT).trim();
      if (name) label = name;
      if (label) given[label] = given[label] ? `${given[label]} ${line.slice(INDENT)}` : line.slice(INDENT);
    }
    return check(given);
  }
  /** The whole report, exactly as it's shown and sent. */
  const reportText = (words, facts) => [words, factsText(facts)].filter(Boolean).join("\n\n");

  // Control characters, and ones that can't be seen or turn text around, which could hide something in it.
  const UNSEEN = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb\u{e0000}-\u{e0fff}]/gu;
  const cleanWords = (text) => String(text ?? "").replace(/\r\n?/g, "\n").replace(UNSEEN, "").slice(0, MOST_WORDS).toWellFormed().trim();

  /** Text that GitHub shows as it is: no links, pictures or mentions, whatever is in it. */
  function fenced(text) {
    const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map(([ticks]) => ticks.length));
    const fence = "`".repeat(longest + 1);
    return `${fence}text\n${text}\n${fence}`;
  }

  globalThis.XKeepAllowed = {
    add, edition, readSettings, knownCode, knownPlace, placeOf, problemText, check, factsText, readFacts, reportText, cleanWords, fenced, codes, files, MOST_WORDS, MOST_PROBLEMS,
  };
})();
