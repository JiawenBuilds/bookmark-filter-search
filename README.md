# Bookmark Filter & Search

A Chrome extension that adds a search and filter bar, tags and a picture grid to your bookmarks on X.
Works with X. Not made by or connected to X.

## Install
1. Build it (see below) and unzip `dist/bookmark-filter-search-VERSION.zip` into a new, empty folder that can stay where it
   is. Chrome loads it from there each time. This folder itself works too.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose that folder.
4. Reload any X tabs you have open.

It needs Chrome 120 or newer.

**To update**, empty that folder and unzip the new version into it. Then press the round arrow on the extension's card in
`chrome://extensions`, and reload your X tabs. Without the arrow, Chrome goes on using part of the old version, even after a
restart. Don't remove the extension or use another folder: that would delete what it has saved.

## Use
- **The first time** you open your Bookmarks page, it asks whether it may remember the bookmarks you scroll past. Until you
  agree, nothing is remembered. After **Not now** the filters, X's own search and the grid still work, but tags, sorting and
  Find similar don't. The extension's settings can change your answer at any time.
- On your **Bookmarks** page, search by word, `"exact phrase"` or `@account`, put `-` in front to leave something out, and
  pick **GIFs, Videos, Photos** or **Text** (no pictures at all, not even in a quoted post). The sliders button has more:
  people you follow, links, replies, the date a post was written, and language. Press **Save** to keep a search as a button.
  Right-click it to rename or remove it.

  ![Searching bookmarks for "sunset", with seven matching posts in the grid and a Save button under the search box](screenshots/02-search.png)

- **The grid** button shows everything as a wall of tiles, in the column, or as wide as you drag it. Hover to play videos and
  GIFs. Click a photo or a text post to see it large. A video or GIF opens in that large view only when the companion
  extension is installed; otherwise the click opens the post, and X's own player is the one that plays it. Videos on X's
  home timeline stay with X's player. Ctrl-click or middle-click opens the post in a new tab. To keep scrolling without
  turning the wheel, middle-click an empty space in either of X's sidebars, in the bar above the grid, or between tiles,
  and move the mouse down or up. You can also hold the button there and drag. More loads as you near the end. Click again or press Escape to stop.

  ![Bookmarks shown as a grid of picture, video, GIF and text tiles, below the search bar, media filters and tags](screenshots/01-grid.png)

- In the **large view**, scroll to zoom in where the mouse is, drag to move, and double-click to reset. Videos and GIFs have
  frame-by-frame buttons, speed and loop. Keys: arrows, `T` tag, `F` find similar, `L` like (or `B` bookmark), `Space` play,
  `,` and `.` one frame, `+` `-` `0` zoom.
- **Tags**: use **Tag** in the large view, or right-click a tile's heart or X's own Bookmark button on any post. A post that
  isn't bookmarked yet is bookmarked along with its first tag. Click a tag under the bar to see just those, and right-click
  it to rename or remove it.

  ![The Tags menu open on a grid tile, with #recipes chosen and "weeknight" typed in the box for a new tag](screenshots/03-tags.png)

- **Several at once**: in X's own lists, press the box under a post's profile picture, on any page. On a post's own page only
  posts with pictures or videos have one. In the grid, press the box in a tile's corner, or the Select button in the bar, which
  is there while the grid is open. Shift-click takes everything in between, and Escape ends it. You can then tag them or copy
  their links.
- The sliders button can also **sort** what's remembered (oldest first, by account, longest videos, shuffled and more), pick
  videos by length, shape and quality, hide copies of the same picture, and list the accounts you save from most. These
  don't go together with what only X's search knows: language, people you follow, links and replies.

  ![The filter menu sorting videos longest first and showing only those over 3 minutes, with choices for people you follow, links, replies, date and language](screenshots/04-filters.png)

- **Find similar** shows the bookmarks that look most like a picture, even if it's cropped, flipped or recoloured. It goes by
  shapes and colours, and only knows pictures you've scrolled past in the grid.
- **Find older ones** goes further back than X's search does, as you scroll. X only loads more when you scroll or press
  **Load more**, one page at a time, and after about 200 pages in a short while it slows down.
- Liking, bookmarking and **Remove bookmark** are one press of X's own button, never for more than one post at a time. Where X
  hasn't got the post loaded, it opens in a small window for you to press the button there.
- The filters and the grid also work on your **Likes**, on X's own **bookmark folders** and on **profiles**, with fewer
  choices.
- **Settings** open from the extension's icon in Chrome's toolbar. **Back up** saves your bookmarks, tags and searches to a
  file, and **Import** adds them on another computer. Import never removes anything.

  ![The extension's settings, with Remember bookmarks turned on and buttons for Forget them, Import, Back up and Report a problem](screenshots/05-settings.png)

## Privacy
The bookmarks it remembers, your tags and small fingerprints of pictures stay on this computer, and only once you've agreed
to it. **Forget them** in settings deletes the bookmarks and the fingerprints, and keeps your tags. Saved searches sync
through Chrome if you have that on. Pictures and videos come from X's own servers, and X gets what you search for when X's
own search is used. X's page can see what the extension shows on it.

The extension sends the developer only the problem reports you choose to send, from **Report a problem** in settings. Tips
and memberships happen entirely on Ko-fi and Patreon, where the developer receives your supporter details. Each report shows
everything that's in it: what you write, versions, languages, the kind of page, and codes for recent problems, which are
only kept until Chrome closes. It goes through our service at Cloudflare to a private list on GitHub, and the developer
reads it with help from Cursor's AI tools. **Open on GitHub** instead opens it as a new public issue on
[JiawenBuilds/bookmark-filter-search](https://github.com/JiawenBuilds/bookmark-filter-search), which you post there
yourself.

If you also install our own companion extension, which saves media, the two can work together. Nothing is shared until you
approve it in settings, and approve this one in its settings. This one then tells it who wrote a post in the grid or one you've
selected, where its pictures and videos are, and its tags when a file is named after them. It hears which posts have been saved.
That goes from one to the other inside Chrome, on this computer. X's page and other extensions can't read it, and nothing is sent
anywhere. Which extension you approved is kept on this computer only, and **Disconnect** in settings takes it back. Without that
extension, none of this shows.

It asks Chrome for two permissions, `storage` and `unlimitedStorage`, and runs on x.com only. It reads posts from the page
you're looking at and leaves X's own code and network traffic alone. X can still notice or limit extensions like this one.

## Support
Bookmark Filter & Search is free, and every feature is open to everyone. If you'd like to support it, you can leave a tip or become a member on [Ko-fi](https://ko-fi.com/jiawenbuilds), or become a member on [Patreon](https://www.patreon.com/cw/JiawenBuilds). Memberships are monthly. They don't unlock anything in the extension. Builder members can vote in occasional polls about ideas for it.

## Tests
`node --test "test/*.test.mjs"`, with Node 22.2 or newer. Nothing needs to be installed.

## Build
`node tools/build.mjs` makes `dist/bookmark-filter-search-VERSION.zip`, for the Chrome Web Store. The same files always make
exactly the same zip.

Only the files listed in `tools/build.mjs` and `tools/package.mjs` go in. It refuses to build when there's a file in `src` that
isn't listed, another permission or site, another address, a request from anywhere but the report page, or anything about
downloading. `test/build.test.mjs` and `test/package.test.mjs` check the same, so a new file or address has to be added to the
list on purpose.

## How it's put together
- `src/bookmarks` has the filter bar, search, grid, large view, tags and what's remembered.
- `src/shared` has reading posts, menus and icons, selecting posts, backups, and problem reports. `beside.js` and `relay.js` are
  for working together with the companion extension, and `settings.js` for approving it.

`reader.js`, `page.js` and `list.js` run in X's page, to read the posts it has loaded. Everything else runs apart from it.
`src/bookmarks/background.js` is where nothing new gets in without your agreement.

Problem reports may only say what's in the two `allowlist.js` files, so a new code has to be added there. Where reports go is
in `src/shared/addresses.js`.
