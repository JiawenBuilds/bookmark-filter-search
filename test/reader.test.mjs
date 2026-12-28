// Reading posts from X's data, and the helpers everything goes by.
import { test } from "node:test";
import assert from "node:assert/strict";
import { photo, posts, R, video, XKeep } from "./helpers.mjs";

const K = { ...XKeep, ...R, collectPosts: posts };

test("reads the current and older post formats", () => {
  const now = K.collectPosts({ data: { r: { __typename: "Tweet", rest_id: "1", media_entities2: [video("V"), photo("P", "png")] } } });
  assert.deepEqual(now["1"].items.map((i) => [i.kind, i.key]), [["video", "V"], ["photo", "P"]]);
  assert.equal(now["1"].items[1].url, "https://pbs.twimg.com/media/P?format=png&name=orig");
  const old = K.collectPosts({ rest_id: "2", legacy: { full_text: "", entities: { media: [photo("V")] }, extended_entities: { media: [video("V")] } } });
  assert.deepEqual(old["2"].items.map((i) => i.kind), ["video"]);
  assert.deepEqual(old["2"].kinds, ["video"]);
  const streamOnly = K.collectPosts({ rest_id: "3", media_entities2: [{ ...video("S"), video_info: { variants: [] } }] });
  assert.deepEqual(streamOnly["3"], { items: [], quoted: null, kinds: ["video"] });
});
test("keeps quoted posts and profile pictures apart", () => {
  const out = K.collectPosts({ __typename: "Tweet", rest_id: "1", core: { user_results: { result: { __typename: "User", rest_id: "9", x: photo("NO") } } },
    quoted_tweet_results: { result: { __typename: "TweetWithVisibilityResults", tweet: { __typename: "Tweet", rest_id: "2", media_entities2: [photo("Q")] } } } });
  assert.deepEqual(out["1"], { items: [], quoted: "2", kinds: [] });
  assert.equal(out["2"].items.length, 1);
  assert.equal(out["9"], undefined);
});
test("post date comes from the id", () => {
  assert.equal(K.postDate("2135391832578126157").getTime(), 1797952061000 + (K.postDate("2135391832578126157").getTime() % 1000));
});
test("only X's media servers are allowed", () => {
  assert.ok(K.isAllowedMediaUrl("https://video.twimg.com/a.mp4"));
  for (const bad of ["http://video.twimg.com/a", "https://video.twimg.com.evil.com/a", "https://a@pbs.twimg.com/", "data:text/html,x", "https://twimg.com/a", "javascript:1"]) assert.ok(!K.isAllowedMediaUrl(bad), bad);
});

test("rebuilding a post leaves X's bookkeeping behind", () => {
  let shared = { leaf: 1 };
  for (let i = 0; i < 40; i++) shared = { a: shared, b: shared }; // would never finish if followed
  const records = {
    root: { __id: "root", __typename: "TweetResults", rest_id: "9", result: { __ref: "post" }, "$r:permalink": { __ref: "live" } },
    post: { __id: "post", __typename: "Tweet", rest_id: "9", media_entities2: { __refs: ["m"] }, __resolverSnapshot: shared, "$r:card_data": { __ref: "live" } },
    m: { __id: "m", id: "x", ...photo("P"), __resolverValue: shared },
    live: { __id: "live", __resolverSnapshot: shared },
  };
  const post = R.expand({ get: (id) => records[id] }, "root");
  assert.deepEqual(post, { __typename: "TweetResults", rest_id: "9", result: { __typename: "Tweet", rest_id: "9", media_entities2: [photo("P")] } });
  assert.deepEqual(K.collectPosts(post)["9"].items.map((i) => i.key), ["P"]);
});

test("only a backup from here or from the full version is opened", () => {
  assert.deepEqual(K.openBackup('{"app":"bookmark-filter","more":1}'), { app: "bookmark-filter", more: 1 });
  for (const other of ['{"app":"other"}', "null", "nonsense"]) assert.throws(() => K.openBackup(other), other);
});
