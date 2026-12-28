#!/usr/bin/env node
/**
 * Integration test for the background images of the slides (🛠 Settings) with the real extension in a visible Chrome:
 * export menu, import on another computer with the same account, images uploaded before 2.26.0.
 *
 *   npm run test-integration -- slide-images
 *
 * Uses a temporary Chrome profile. The computers are simulated: each one has its own images (IndexedDB),
 * `options` (storage.sync) are moved from one to the other.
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

const profile = fs.mkdtempSync(path.join(os.tmpdir(), "slide-images-"));
const downloads = fs.mkdtempSync(path.join(os.tmpdir(), "slide-images-downloads-"));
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
  await send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: downloads });

  const open = async page => {
    const { targetId } = await send("Target.createTarget", { url: `chrome-extension://${extensionId}/${page}` });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    await send("Runtime.enable", {}, sessionId);
    await waitFor(() => evaluate(`return document.readyState;`, sessionId), "complete");
    return { sessionId, close: () => send("Target.closeTarget", { targetId }) };
  };
  // a page without the database opened, to replace the data of the "computer"
  const blank = await open("manifest.json");
  const inBlank = expression => evaluate(expression, blank.sessionId);
  const readOptions = () => inBlank(`return (await chrome.storage.sync.get("options")).options;`);
  const setOptions = options => inBlank(`await chrome.storage.sync.set({ options: ${JSON.stringify(options)} });`);
  // images = {key: color}, saved in the database of the versions before 2.26.0
  const setComputer = images =>
    inBlank(`
      await new Promise((resolve, reject) => {
        const request = indexedDB.deleteDatabase("fileDB");
        request.onsuccess = resolve;
        request.onerror = reject;
      });
      const db = await new Promise(resolve => {
        const request = indexedDB.open("fileDB", 1);
        request.onupgradeneeded = () => request.result.createObjectStore("files", { autoIncrement: true });
        request.onsuccess = () => resolve(request.result);
      });
      const store = db.transaction("files", "readwrite").objectStore("files");
      for (const [key, color] of Object.entries(${JSON.stringify(images)})) {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 8;
        const context = canvas.getContext("2d");
        context.fillStyle = color;
        context.fillRect(0, 0, 8, 8);
        store.put({ data: canvas.toDataURL(), fileName: color + ".png" }, Number(key));
      }
      await new Promise(resolve => (store.transaction.oncomplete = resolve));
      db.close();
    `);

  // [slide name, name of its image]
  const readSlides = settings =>
    evaluate(
      `
      const tiles = [...document.querySelectorAll("#background-previews .file")];
      return [...document.querySelectorAll("#slides-master-list .background-preview")].map(slide => {
        const image = slide.style.backgroundImage;
        const tile = tiles.find(tile => tile.style.backgroundImage === image);
        return [slide.querySelector("h2").innerText, tile ? tile.title : image];
      });`,
      settings.sessionId
    );
  const openSettings = async () => {
    const settings = await open("views/settings/options.html");
    await waitFor(
      () => evaluate(`return !!document.querySelector("#background-previews .selected");`, settings.sessionId),
      true
    );
    await sleep(300); // the events are added
    return settings;
  };
  const exportJson = async (settings, text, name) => {
    await evaluate(`document.querySelector('[data-key="export"]').click();`, settings.sessionId);
    await sleep(200); // the menu must stay open
    await evaluate(
      `[...document.querySelectorAll("#context-menu button")].find(b => b.innerText.trim() === "${text}").click();`,
      settings.sessionId
    );
    const file = path.join(downloads, name);
    await waitFor(() => fs.existsSync(file), true);
    await sleep(300);
    return JSON.parse(fs.readFileSync(file, "utf8"));
  };
  const importJson = (settings, json) =>
    evaluate(
      `
      const input = document.querySelector("#uploadSettings");
      const data = new DataTransfer();
      data.items.add(new File([${JSON.stringify(JSON.stringify(json))}], "a.json", { type: "application/json" }));
      input.files = data.files;
      input.dispatchEvent(new Event("change"));`,
      settings.sessionId
    );
  const summary = json => [json.slides.length, json.files.length];

  console.log("\n# Computer A: images uploaded before 2.26.0\n");
  const optionsA = {
    selected: [0, 0],
    slides: [
      { slideName: "Main", slideDescription: "", pageBackgroundImage: "none", pageBackgroundImageKey: 3 },
      { slideName: "Songs", slideDescription: "", pageBackgroundImage: "none", pageBackgroundImageKey: 5 },
      { slideName: "Simple", slideDescription: "", pageBackgroundImage: "none", pageBackgroundImageKey: -1 }
    ]
  };
  const imagesA = { 3: "red", 5: "green" };
  const visible = [
    ["Main", "red.png"],
    ["Songs", "green.png"],
    ["Simple", "none"]
  ];
  const hidden = visible.map(([name]) => [name, "none"]);
  await setComputer(imagesA);
  await setOptions(optionsA);
  let settings = await openSettings();
  await check("the images are displayed in Settings", null, () => readSlides(settings), visible);

  const all = await exportJson(settings, "Export All", "bible-settings.json");
  await check("Export All [slides, images]", null, () => summary(all), [3, 2]);
  const images = await exportJson(settings, "Export Images only", "bible-images.json");
  await check("Export Images only", null, () => summary(images), [0, 2]);
  const only = await exportJson(settings, "Export Settings only", "bible-settings-only.json");
  await check("Export Settings only", null, () => summary(only), [3, 0]);
  await settings.close();

  for (const [name, json] of [
    ["all", all],
    ["images only", images]
  ]) {
    console.log(`\n# Computer B, same account: import ${name}\n`);
    await setComputer({});
    await setOptions(optionsA);
    settings = await openSettings();
    const before = await readSlides(settings);
    await check("only the settings are synchronized", null, () => before, hidden);
    await importJson(settings, json);
    await check("the images are added, without copies", before, () => readSlides(settings), visible);
    await check(
      "the keys of computer A are kept",
      null,
      async () => (await readOptions()).slides.map(slide => slide.pageBackgroundImageKey),
      [3, 5, -1]
    );
    await settings.close();

    const projector = await open("views/projector/tab.html?index=1");
    await check(
      "the image is projected",
      null,
      () =>
        evaluate(
          `return document.querySelector(".page-background-image").style.backgroundImage.startsWith('url("data:image');`,
          projector.sessionId
        ),
      true
    );
    await projector.close();

    const optionsB = await readOptions();
    await setComputer(imagesA);
    await setOptions(optionsB);
    settings = await openSettings();
    await check("back on computer A: same images", null, () => readSlides(settings), visible);
    await settings.close();
  }

  console.log("\n# Computer B has another image with the same key\n");
  await setComputer({ 3: "blue" });
  await setOptions(optionsA);
  settings = await openSettings();
  let before = await readSlides(settings);
  await importJson(settings, all);
  await check("copy with the imported image", before, () => readSlides(settings), [
    ["Main", "blue.png"],
    ["Songs", "green.png"],
    ["Simple", "none"],
    ["Main (copy)", "red.png"]
  ]);
  await settings.close();

  console.log("\n# Another account: settings only, then images only\n");
  await setComputer({});
  await setOptions({ selected: [0, 0], slides: [{ slideName: "Mine", slideDescription: "" }] });
  settings = await openSettings();
  before = await readSlides(settings);
  await importJson(settings, only);
  await check("slides without images", before, () => readSlides(settings), [["Mine", "none"], ...hidden]);
  await importJson(settings, images);
  await check("the images are added", hidden, () => readSlides(settings), [["Mine", "none"], ...visible]);

  console.log("\n# Too many slides\n");
  const saved = await readOptions();
  before = await readSlides(settings);
  const many = Array.from({ length: 12 }, (_, i) => ({ ...only.slides[0], slideName: `Slide ${i}` }));
  await importJson(settings, { slides: many, files: [] });
  await check(
    "clear message",
    null,
    () =>
      evaluate(
        `return !!document.querySelector("#custom-prompt")?.innerText.includes("there are too many");`,
        settings.sessionId
      ),
    true
  );
  await evaluate(`document.querySelector("#custom-prompt button").click();`, settings.sessionId);
  await sleep(500);
  await check("the slides are not changed", before, () => readSlides(settings), before);
  await check(
    "the saved slides are not changed",
    null,
    async () => (await readOptions()).slides.length,
    saved.slides.length
  );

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
      fs.rmSync(downloads, { recursive: true, force: true });
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      process.exit(passed ? 0 : 1);
    }, 1000);
  });
