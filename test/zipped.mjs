// For the tests of the zip: its files, and what's said about them once some are changed.
import { check, readFiles } from "../tools/build.mjs";

export const files = readFiles();
/** What check() says once some files are changed: { name: new contents, or a function of the old } */
export function checked(changes) {
  const all = { ...files };
  for (const [name, change] of Object.entries(changes)) {
    if (change === null) delete all[name];
    else all[name] = typeof change === "function" ? change(String(all[name])) : change;
  }
  return check(all);
}
export const manifest = (change) => ({ "manifest.json": (text) => JSON.stringify({ ...JSON.parse(text), ...change(JSON.parse(text)) }) });
export const line = (name, text) => ({ [name]: (before) => `${before}${text}\n` });
