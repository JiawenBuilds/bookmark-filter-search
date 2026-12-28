// The buttons in the row under a post.
import test from "node:test";
import assert from "node:assert/strict";
import { el, run } from "./helpers.mjs";

test("a button only does something when you press it, not for a script on the page", () => {
  const button = Object.assign(el("button"), { classList: { add() {} }, matches: () => true, querySelector: () => el("svg"), removeAttribute() {}, querySelectorAll: () => [] });
  const slot = Object.assign(el("div"), { classList: { add() {} } });
  const { XKeepSlots } = run("shared/slots.js", { document: {}, globalThis: { XKeepUI: { el: () => slot, icons: {} } } });
  let pressed = 0;
  XKeepSlots.build({ cloneNode: () => button, previousElementSibling: null }, "old", "save", () => (pressed += 1));
  let kept = 0;
  const click = (isTrusted) => button.listeners.click({ isTrusted, preventDefault() {}, stopPropagation: () => (kept += 1) });
  click(false);
  assert.equal(pressed, 0);
  click(true);
  assert.deepEqual([pressed, kept], [1, 2], "X never sees either");
});
