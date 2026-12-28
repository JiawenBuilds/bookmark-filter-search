// The page for reporting a problem. What the preview shows is what's sent, copied or opened on GitHub:
// it's made once from what allowlist.js lets through, and nothing is added after that.
(() => {
  const { edition, readSettings, problemText, check, factsText, reportText, cleanWords, fenced, MOST_WORDS } = globalThis.XKeepAllowed;
  const $ = (id) => document.getElementById(id);
  // Anything else than a proper address counts as not having one.
  const service = /^https:\/\/[^/\s]+$/.test(globalThis.XKeepAddresses.service) ? globalThis.XKeepAddresses.service : "";
  const repo = /^[\w-]+\/[\w.-]+$/.test(globalThis.XKeepAddresses.repo) ? globalThis.XKeepAddresses.repo : "";
  const LONGEST_LINK = 5000; // characters; GitHub turns down links of about 7,000

  function browserName() {
    const { brands = [], platform = "" } = navigator.userAgentData ?? {};
    const known = { "Google Chrome": "Chrome", "Microsoft Edge": "Edge", Opera: "Opera", Brave: "Brave", Vivaldi: "Vivaldi", Chromium: "Chromium" };
    const name = Object.keys(known).find((each) => brands.some(({ brand }) => brand === each));
    const version = brands.find(({ brand }) => brand === name)?.version;
    return `${known[name]} ${version}, ${["Windows", "macOS", "Linux", "Chrome OS"].includes(platform) ? platform : "other"}`;
  }

  async function gather() {
    const { report, problems = [] } = await chrome.storage.session.get(["report", "problems"]);
    const { code, kind, look } = report ?? {};
    const settings = Object.entries(await readSettings());
    const chromeLanguage = `Chrome ${chrome.i18n.getUILanguage()}`;
    const languages = [look?.language ? `${chromeLanguage}, X ${look.language}` : chromeLanguage, chromeLanguage];
    return check({
      Problem: code ? [code, kind].filter(Boolean).join(", ") : null,
      Extension: `${chrome.runtime.getManifest().version}, ${edition()}`,
      Browser: browserName(),
      Language: languages.find((Language) => check({ Language }).Language),
      "X layout": look?.layout,
      Page: look && `${look.page}${look.grid ? ", grid open" : ""}`,
      "Found on X": look?.found?.join(", "),
      Settings: settings.map(([name, value]) => `${name} ${value}`).join(", "),
      Recent: problems.map(problemText).join(", "),
    });
  }

  // Things in the user's own words that they may not have meant to pass on.
  const PRIVATE = [
    ["an email address", "[email]", /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g],
    ["a link", "[link]", /\bhttps?:\/\/\S+|\bwww\.\S+|\b(?:[\w-]+\.)+(?:com|org|net|co|io)\/\S*/gi],
    ["an @name", "[name]", /(?<![\w@])@\w{1,30}/g],
    ["a file location", "[file]", /\b[A-Z]:\\[^\s"']+|(?<![\w/])\/(?:Users|home)\/[^\s"']+/g],
  ];

  gather().then((facts) => {
    const started = Boolean(facts.Problem);
    let busy = false;
    let sent = false;
    const words = () => cleanWords($("words").value);
    const enough = () => started || words() !== "";
    const ready = () => ({ words: words(), facts });

    function draw() {
      const said = PRIVATE.filter(([, , pattern]) => words().search(pattern) >= 0).map(([what]) => what);
      $("private").hidden = !said.length;
      $("privateWhat").textContent = `You've written ${said.join(" and ")}. It will be included unless you take it out.`;
      $("preview").textContent = reportText(words(), facts);
      for (const id of ["send", "copy", "github"]) $(id).disabled = busy || !enough() || (id === "send" && sent);
    }

    function say(text) {
      $("state").textContent = text;
      $("state").scrollIntoView({ block: "nearest" }); // the buttons can be at the very bottom of a small window
    }
    async function send() {
      busy = true;
      draw();
      $("words").readOnly = true; // so the preview goes on showing what was sent
      say("Sending…");
      try {
        const reply = await fetch(`${service}/report`, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(ready()),
          credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(20_000),
        });
        const answer = await reply.json().catch(() => ({}));
        if (reply.ok && Number.isInteger(answer.number)) {
          sent = true;
          say(`Sent, thank you. Your report is number ${answer.number}.`);
        } else if (reply.status === 429) {
          say(answer.error === "full" ? "No more reports can be taken today. Try again tomorrow, or use Copy." : "Several reports came from your connection already. Try again in an hour, or use Copy.");
        } else {
          say("That didn't send. Your text is still here, so try again or use Copy.");
        }
      } catch {
        say("That didn't send. Your text is still here, so try again or use Copy.");
      }
      busy = false;
      $("words").readOnly = sent;
      draw();
    }

    const copy = () => navigator.clipboard.writeText(reportText(words(), facts)).then(() => true, () => false);
    async function openOnGithub() {
      const link = new URL(`https://github.com/${repo}/issues/new`);
      link.searchParams.set("title", [facts.Problem ?? "Problem", facts.Extension].join(", "));
      const short = link.href;
      link.searchParams.set("body", [words(), factsText(facts)].filter(Boolean).map(fenced).join("\n\n"));
      const fits = link.href.length <= LONGEST_LINK;
      if (!fits) {
        if (!(await copy())) {
          say("That's too long for a GitHub link. Shorten it, or use Copy.");
          return;
        }
        say("That's too long for a GitHub link, so it was copied. Paste it into the box there.");
      }
      open(fits ? link.href : short, "_blank", "noopener,noreferrer");
    }

    $("send").hidden = $("who").hidden = !service;
    $("github").hidden = $("aboutGithub").hidden = !repo;
    $("nowhere").hidden = Boolean(service || repo);
    $("all").textContent = service ? "This is everything that will be sent:" : "This is the whole report:";
    $("optional").hidden = !started;
    $("words").maxLength = MOST_WORDS;
    $("words").addEventListener("input", draw);
    $("takeOut").addEventListener("click", () => {
      for (const [, instead, pattern] of PRIVATE) $("words").value = $("words").value.replace(pattern, instead);
      draw();
      $("words").focus();
    });
    $("send").addEventListener("click", send);
    $("copy").addEventListener("click", async () => say(await copy() ? "Copied." : "Chrome didn't allow copying. Select the text above instead."));
    $("github").addEventListener("click", openOnGithub);
    draw();
    $("words").focus();
  });
})();
