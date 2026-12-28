// The settings page: backups and reporting a problem. The extension's own settings.js says what's in a
// backup, and looks after everything else on the page.
const $ = (id) => document.getElementById(id);

// The toolbar popup closes as soon as Chrome's file or folder window opens, so picking happens in a tab.
async function inTab(what = "") {
  if (await chrome.tabs.getCurrent()) return true;
  await chrome.tabs.create({ url: `${chrome.runtime.getURL("src/settings.html")}${what}` });
  window.close();
  return false;
}

// ---------- backups ----------

const say = (n, one, many) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
// read() gives { data, what }, and add(backup) says how it went. `file` is the start of its name. `wrong` is
// what's said of a file that isn't a backup, and lacks(backup) of one that has nothing for this extension.
const BACKUP = {};

async function backUp() {
  $("state").textContent = "Making a backup…";
  try {
    const { data, what } = await BACKUP.read();
    const file = { app: "bookmark-filter", version: chrome.runtime.getManifest().version, made: new Date().toISOString(), ...data };
    const link = Object.assign(document.createElement("a"), {
      href: URL.createObjectURL(new Blob([JSON.stringify(file)], { type: "application/json" })),
      // Swedish dates look like 2026-12-24, and go by the time where you are.
      download: `${BACKUP.file}-${new Date().toLocaleDateString("sv")}.json`,
    });
    link.click();
    $("state").textContent = `Backed up ${what}.`;
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  } catch {
    $("state").textContent = "Couldn't make that backup. Try again.";
  }
}

/** Asks again on the button itself before running something that can't be undone. */
function sure(button, question, run) {
  const usual = button.textContent;
  let timer = null;
  const calm = () => {
    clearTimeout(timer);
    timer = null;
    button.textContent = usual;
  };
  button.addEventListener("click", () => {
    if (timer) {
      calm();
      run();
      return;
    }
    button.textContent = question;
    timer = setTimeout(calm, 5000);
  });
  button.addEventListener("blur", calm);
}

/** Says how it went. */
async function bringIn(file) {
  let backup;
  try {
    backup = globalThis.XKeep.readBackup(await file.text());
  } catch {
    return BACKUP.wrong;
  }
  const lacking = BACKUP.lacks(backup);
  if (lacking) return lacking;
  $("state").textContent = "Importing…";
  try {
    return await BACKUP.add(backup);
  } catch {
    return "Couldn't import everything. Your disk may be full, or Chrome's limit for synced settings reached.";
  }
}

$("backup").addEventListener("click", backUp);
$("import").addEventListener("click", async () => (await inTab("#import")) && $("backupFile").click());
$("backupFile").addEventListener("change", async () => {
  const [file] = $("backupFile").files;
  $("backupFile").value = "";
  if (file) $("state").textContent = await bringIn(file);
});
// It opens in a tab: the popup closes when you click elsewhere, and what you wrote would be lost.
$("report").addEventListener("click", () => chrome.runtime.sendMessage({ to: "background", type: "report" }));
// Sent here from the toolbar popup, which can't open files.
if (location.hash === "#import") {
  history.replaceState(null, "", location.pathname);
  $("import").scrollIntoView({ block: "center" });
  $("import").focus();
  $("state").textContent = "Press Import once more to pick your backup file.";
}

// ---------- approving a partner ----------

// Approving the extension this one works together with, in settings. Only this page can do that: neither X's
// page nor another extension can reach it. The ID stays on this computer, and isn't in backups.
(() => {
  const { BESIDE } = globalThis.XKeep;
  const box = $("partner");
  const list = $("partnerList");
  const isId = (id) => typeof id === "string" && /^[a-p]{32}$/.test(id);
  const make = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  };
  const ask = (id) => chrome.runtime.sendMessage(id, { to: "beside", type: "here" }).then((reply) => (reply?.version === BESIDE ? reply : null), () => null);

  function button(label, run) {
    const node = make("button", { type: "button", textContent: label });
    node.addEventListener("click", async ({ isTrusted }) => {
      if (!isTrusted) return;
      try {
        $("state").textContent = await run();
      } catch {
        $("state").textContent = "Couldn't save that. Try again.";
      }
    });
    return node;
  }
  const row = (title, id, press) => make("div", { className: "row" },
    make("span", { className: "partner-name" }, title, make("span", { className: "partner-id", textContent: id })), press);
  const hint = (textContent) => make("p", { className: "hint", textContent });

  let drawing = 0;
  let drawn = null;
  async function draw() {
    const mine = ++drawing;
    const { partner, met } = await chrome.storage.local.get(["partner", "met"]);
    const approved = isId(partner) ? partner : null;
    const others = (Array.isArray(met) ? met : []).filter((id) => isId(id) && id !== approved);
    const [now, ...found] = await Promise.all([approved ? ask(approved) : null, ...others.map(ask)]);
    if (mine !== drawing) return;
    const offered = others.filter((_, i) => found[i]);
    const shown = JSON.stringify([approved, now, offered]);
    if (shown === drawn) return; // so a button isn't replaced while it's being pressed
    drawn = shown;
    box.hidden = !approved && !offered.length;
    $("ownId").textContent = chrome.runtime.id;
    const parts = [];
    if (approved) {
      parts.push(row("Approved", approved, button("Disconnect", async () => {
        await chrome.storage.local.remove("partner");
        return "Disconnected. Nothing more is shared with it.";
      })));
      parts.push(hint(!now ? `It isn't answering. It may be turned off or removed. ${offered.length ? "If you installed it again, approve its new ID below." : "If you installed it again, reload an X tab and come back here."}`
        : now.approved ? "Both are approved. They work together once you reload your X tabs."
          : "Now approve this extension in the other one's settings too, then reload your X tabs."));
    }
    for (const id of offered) {
      parts.push(row(approved ? "Another one found on X" : "Found on X", id, button(approved ? "Use this one instead" : "Approve", async () => {
        await chrome.storage.local.set({ partner: id });
        return (await ask(id))?.approved ? "Approved. Reload your X tabs." : "Approved. Now approve this extension in the other one's settings too.";
      })));
    }
    list.replaceChildren(...parts);
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && (changes.partner || changes.met)) draw();
  });
  addEventListener("focus", draw); // back from the other one's settings
  draw();
})();
