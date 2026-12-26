#!/usr/bin/env node
/**
 * Integration test for the pinned references (📌) with the real extension in a visible Chrome:
 * translation when the bible.com version changes, paste in "Add Ref's", click / Shift + Click.
 *
 *   npm run test-pins
 *   SLOW=1 npm run test-pins        # 2s pause after each step, to follow it on the screen
 *   CHROME_PATH=/path/to/chrome node test/integration/pin-references.mjs
 *
 * Uses a temporary Chrome profile, your pins and clipboard are not touched.
 *
 * - The chapter pages (www.bible.com) are minimal ones served by this test, because bible.com
 *   blocks automated browsers: it does NOT check the selectors (see npm run check-selectors).
 * - The book names are loaded live by the extension from the bible.com API (needs internet).
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SLOW = process.env.SLOW ? 2000 : 0;
const CHROME = [
  process.env.CHROME_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome"
].find(p => p && fs.existsSync(p));
if (!CHROME) {
  console.error("Chrome not found, set CHROME_PATH");
  process.exit(1);
}

// title = name of John (chapter 3 is the opened page)
const VERSIONS = {
  ro: { id: 191, code: "VDC", title: "Ioan" },
  en: { id: 111, code: "NIV", title: "John" },
  nkjv: { id: 114, code: "NKJV", title: "John" }, // roman numbers: "II Kings"
  uk: { id: 186, code: "UBIO", title: "Вiд Iвана" },
  ru: { id: 143, code: "НРП", title: "От Иоанна" }
};
const chapterUrl = ({ id, code }) => `https://www.bible.com/bible/${id}/JHN.3.${encodeURIComponent(code)}`;

const chapterPage = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Test page</title></head><body>
  <div class="test_bible-reader"><div class="test_reader"><h1>${VERSIONS.ro.title} 3</h1>
  <div class="test_chapter">${Array.from({ length: 36 }, (_, i) => i + 1)
    .map(
      n => `<span class="test_verse" data-usfm="JHN.3.${n}"><span class="test_label">${n}</span>
        <span class="test_content">Verse ${n}.</span></span>`
    )
    .join("\n")}</div></div></div></body></html>`;

const profile = fs.mkdtempSync(path.join(os.tmpdir(), "pin-references-"));
const chrome = spawn(
  CHROME,
  [
    `--user-data-dir=${profile}`,
    "--remote-debugging-pipe",
    "--enable-unsafe-extension-debugging",
    "--no-first-run",
    "--no-default-browser-check",
    "--window-size=1100,900",
    "about:blank"
  ],
  { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] }
);

// ----- DevTools protocol over pipe (fd 3 -> Chrome, fd 4 <- Chrome, messages end with \0) -----

const toChrome = chrome.stdio[3];
const pending = new Map();
const listeners = [];
let lastId = 0;
let buffer = "";
chrome.stdio[4].setEncoding("utf8");
chrome.stdio[4].on("data", chunk => {
  buffer += chunk;
  let end;
  while ((end = buffer.indexOf("\0")) >= 0) {
    const message = JSON.parse(buffer.slice(0, end));
    buffer = buffer.slice(end + 1);
    const request = pending.get(message.id);
    if (request) {
      pending.delete(message.id);
      message.error ? request.reject(new Error(JSON.stringify(message.error))) : request.resolve(message.result);
    } else if (message.method) {
      listeners.forEach(listener => listener(message));
    }
  }
});

function send(method, params = {}, sessionId) {
  return new Promise((resolve, reject) => {
    const id = ++lastId;
    pending.set(id, { resolve, reject });
    toChrome.write(JSON.stringify({ id, method, params, sessionId }) + "\0");
  });
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function evaluate(expression, sessionId, contextId) {
  const result = await send(
    "Runtime.evaluate",
    { expression: `(async () => { ${expression} })()`, contextId, awaitPromise: true, returnByValue: true },
    sessionId
  );
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.exception?.description || JSON.stringify(result.exceptionDetails));
  }
  return result.result.value;
}

// the last value is returned also when it's not the expected one, to be shown in the report
async function waitFor(read, expected, timeout = 10000) {
  const end = Date.now() + timeout;
  let value;
  do {
    value = await read();
    if (JSON.stringify(value) === JSON.stringify(expected)) {
      break;
    }
    await sleep(200);
  } while (Date.now() < end);
  return value;
}

const failures = [];
async function check(name, before, read, expected) {
  const after = await waitFor(read, expected);
  const ok = JSON.stringify(after) === JSON.stringify(expected);
  console.log(`${ok ? "PASS" : "FAIL"} - ${name}`);
  console.log(`       before: ${JSON.stringify(before)}\n       after:  ${JSON.stringify(after)}`);
  if (!ok) {
    console.log(`       expected: ${JSON.stringify(expected)}`);
    failures.push(name);
  }
  await sleep(SLOW);
}

async function main() {
  await sleep(1500);
  const { id: extensionId } = await send("Extensions.loadUnpacked", { path: ROOT });

  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });

  let contextId;
  listeners.push(({ method, params, sessionId: from }) => {
    if (from !== sessionId) {
      return;
    }
    if (method === "Runtime.executionContextCreated") {
      const { id, origin } = params.context;
      if (origin === `chrome-extension://${extensionId}`) {
        contextId = id; // content scripts
      }
    } else if (method === "Fetch.requestPaused") {
      send(
        "Fetch.fulfillRequest",
        {
          requestId: params.requestId,
          responseCode: 200,
          responseHeaders: [{ name: "content-type", value: "text/html; charset=utf-8" }],
          body: Buffer.from(chapterPage).toString("base64")
        },
        sessionId
      ).catch(() => {});
    }
  });
  await send("Runtime.enable", {}, sessionId);
  await send("Fetch.enable", { patterns: [{ urlPattern: "https://www.bible.com/*" }] }, sessionId);
  await send("Page.navigate", { url: chapterUrl(VERSIONS.ro) }, sessionId);

  const inPage = expression => evaluate(expression, sessionId);
  const inExtension = expression => evaluate(expression, sessionId, contextId);

  for (let i = 0; i < 50 && !contextId; i++) {
    await sleep(200);
  }
  if (!contextId) {
    throw new Error("the extension is not loaded in the page");
  }
  const booksLoaded = await waitFor(() => inExtension(`return booksCacheObj.filter(b => b.key).length;`), 66, 15000);
  if (booksLoaded !== 66) {
    throw new Error(`books not loaded from the bible.com API (${booksLoaded})`);
  }

  const readPins = () =>
    inExtension(`return $$('#pinned-verses-list tbody a[data-key="open"]').map(a => a.innerText);`);
  const readInput = () => inExtension(`return $("#pin-add-verse").value;`);
  const readProjected = () =>
    inExtension(`return $$(selectedSelector()).map(v => parseInt($(verseLabelSelectorMatch, v).innerText));`);
  const setPins = refs =>
    inExtension(`
      pinnedVerses = ${JSON.stringify(refs)}.map(text => makePinItem(text, booksCacheObj));
      updatePinnedRows(pinnedVerses);
      await setPinnedVerses(pinnedVerses);
      $("#pin-add-verse").value = "";
    `);
  // same as bible.com: the url and the title change without a page load
  const openVersion = version =>
    inPage(`
      history.pushState({}, "", ${JSON.stringify(chapterUrl(version))});
      document.querySelector("h1").textContent = ${JSON.stringify(version.title + " 3")};
    `);
  // a real "paste" event, without using the clipboard of the computer
  const paste = text =>
    inExtension(`
      const input = $("#pin-add-verse");
      input.focus();
      const clipboardData = new DataTransfer();
      clipboardData.setData("text/plain", ${JSON.stringify(text)});
      const normal = input.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
      if (normal) document.execCommand("insertText", false, clipboardData.getData("text/plain"));
    `);
  const pressEnter = async () => {
    const key = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" };
    await send("Input.dispatchKeyEvent", { type: "keyDown", ...key }, sessionId);
    await send("Input.dispatchKeyEvent", { type: "keyUp", ...key }, sessionId);
  };
  const clickPin = async (text, modifiers = 0) => {
    await send("Page.bringToFront", {}, sessionId);
    const point = await inExtension(`
      const pin = $$('#pinned-verses-list tbody a[data-key="open"]').find(a => a.innerText === ${JSON.stringify(text)});
      pin.scrollIntoView({ block: "center" });
      const { left, top, width, height } = pin.getBoundingClientRect();
      return { x: left + width / 2, y: top + height / 2 };
    `);
    const click = { ...point, button: "left", clickCount: 1, modifiers };
    await send("Input.dispatchMouseEvent", { type: "mousePressed", ...click }, sessionId);
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", ...click }, sessionId);
  };

  // a new profile is asked about the Release Notes ~2s after the page loads: answer "No",
  // otherwise the dialog covers the pins and gets the clicks
  const dialogClosed = await waitFor(
    () =>
      inExtension(`
        const button = $("#custom-prompt button[value='no']") || $("#custom-prompt button[value='yes']");
        button?.click();
        return !button && !!(await getPreviousVersion());
      `),
    true
  );
  if (!dialogClosed) {
    throw new Error("the Release Notes dialog was not closed");
  }

  // version of the loaded books
  await inExtension(`
    const cache = cacheBooks;
    cacheBooks = async () => {
      const { primary } = getUrlParams();
      await cache();
      window.booksOf = primary;
    };
  `);

  // the saved pins (a default one in a new profile) are loaded after the panel opens
  await inExtension(`showVersesBox();`);
  await waitFor(readPins, ["Mat 5:1"]);

  console.log("\n# Pins are translated when the version changes\n");
  await setPins(["Ioan 3:16", "Geneza 1:1-3", "Ef 4:4", "2 Samuel 7:12", "Rugăciune"]);
  const translations = [
    ["en", ["John 3:16", "Genesis 1:1-3", "Ephesians 4:4", "2 Samuel 7:12", "Rugăciune"]],
    ["nkjv", ["John 3:16", "Genesis 1:1-3", "Ephesians 4:4", "II Samuel 7:12", "Rugăciune"]],
    ["uk", ["Вiд Iвана 3:16", "Буття 1:1-3", "До ефесян 4:4", "2-а Самуїлова 7:12", "Rugăciune"]],
    ["ru", ["От Иоанна 3:16", "Бытие 1:1-3", "Послание эфесянам 4:4", "2-я книга Царств 7:12", "Rugăciune"]],
    ["ro", ["Ioan 3:16", "Geneza 1:1-3", "Ef 4:4", "2 Samuel 7:12", "Rugăciune"]]
  ];
  let previous = "ro";
  for (const [language, expected] of translations) {
    const before = await readPins();
    await openVersion(VERSIONS[language]);
    await check(`${previous} -> ${language} (${VERSIONS[language].code})`, before, readPins, expected);
    previous = language;
  }

  console.log("\n# Paste in Add Ref's, then Enter\n");
  const pastes = [
    [
      "ro",
      `Ioan 3:16
I Corinteni 13:4-7
Rugăciune`,
      ["Ioan 3:16", "1 Corinteni 13:4-7", "Rugăciune"]
    ],
    ["ro", "ef 4:4, Efeseni 4:5, 7", ["Ef 4:4", "Efeseni 4:5", "Efeseni 4:7"]],
    ["en", "John 3:16, I Corinthians 13:4-7; Opening hymn", ["John 3:16", "1 Corinthians 13:4-7", "Opening hymn"]],
    [
      "en",
      `1. Eph 4:4
2. Romans 8:28`,
      ["Eph 4:4", "Romans 8:28"]
    ],
    ["en", "II Kings 5:14", ["2 Kings 5:14"]],
    ["nkjv", "II Kings 5:14", ["II Kings 5:14"]],
    [
      "nkjv",
      `2 Kings 5:14
1 John 3:16`,
      ["II Kings 5:14", "I John 3:16"]
    ],
    [
      "uk",
      `Буття 1:1
До римлян 8:28`,
      ["Буття 1:1", "До римлян 8:28"]
    ],
    [
      "ru",
      `Бытие 1:1
От Иоанна 3:16–18`,
      ["Бытие 1:1", "От Иоанна 3:16-18"]
    ]
  ];
  let openedId = VERSIONS.ro.id;
  for (const [language, text, expected] of pastes) {
    await openVersion(VERSIONS[language]);
    const { id } = VERSIONS[language];
    if (id !== openedId) {
      // en and nkjv have the same title, so wait for the books of the new version
      await waitFor(() => inExtension(`return window.booksOf;`), id);
      openedId = id;
    }
    await setPins([]);
    await paste(text);
    await check(`${language}: pasted text in the input`, text, readInput, expected.join("; "));
    await pressEnter();
    await check(`${language}: pins after Enter`, [], readPins, expected);
  }

  console.log("\n# Click projects the first verse, Shift + Click the entire range\n");
  await openVersion(VERSIONS.ro);
  await waitFor(() => inExtension(`return booksCacheObj.find(b => b.key === "JHN").name;`), VERSIONS.ro.title);
  await setPins(["Ioan 3:5-11"]);
  let before = await readProjected();
  await clickPin("Ioan 3:5-11");
  await check("Click on Ioan 3:5-11", before, readProjected, [5]);
  await sleep(1500); // the projection window opens
  before = await readProjected();
  await clickPin("Ioan 3:5-11", 8);
  await check("Shift + Click on Ioan 3:5-11", before, readProjected, [5, 6, 7, 8, 9, 10, 11]);

  console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL PASSED");
  return !failures.length;
}

let passed = false;
main()
  .then(result => (passed = result))
  .catch(error => console.error("ERROR", error))
  .finally(async () => {
    try {
      await send("Browser.close");
    } catch (e) {}
    setTimeout(() => {
      chrome.kill();
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      process.exit(passed ? 0 : 1);
    }, 1000);
  });
