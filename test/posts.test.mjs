// Looking posts up, including one whose media wasn't there the first time.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "./helpers.mjs";

function page(answer) {
  const document = new EventTarget();
  const asked = [];
  document.addEventListener("xkeep:need", ({ detail }) => {
    const id = String(detail).split(" ")[0];
    asked.push(id);
    document.dispatchEvent(new CustomEvent("xkeep:posts", { detail: JSON.stringify({ [id]: answer(id) }) }));
  });
  const globals = run("shared/posts.js", { document, CustomEvent });
  return { asked, posts: globals.XKeepPosts };
}

test("a post looked up before its media arrived is read again", () => {
  let ready = false;
  const { asked, posts } = page(() => ready
    ? { items: [{ kind: "gif", key: "g", thumb: "https://pbs.twimg.com/media/g.jpg", seconds: 0, variants: [{ url: "https://video.twimg.com/tweet_video/g.mp4", bitrate: 0, width: 0, height: 0 }] }], quoted: null, kinds: ["gif"] }
    : { items: [], quoted: null, kinds: [] });
  posts.lookUp("7");
  assert.deepEqual(posts.known("7").kinds, []);
  posts.lookUp("7");
  assert.deepEqual(asked, ["7", "7"], "an empty answer is looked up again");
  ready = true;
  posts.lookUp("7");
  assert.deepEqual(posts.known("7").kinds, ["gif"]);
  posts.lookUp("7");
  assert.deepEqual(asked, ["7", "7", "7"], "once the media is known it isn't asked for again");
});
