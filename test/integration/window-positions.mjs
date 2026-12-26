#!/usr/bin/env node
/**
 * Integration test for Save / Restore positions of the projection windows (popup buttons,
 * views/background.js -> saveWindowPositions / restoreWindowPositions) on the REAL screens.
 *
 *   npm run test-window-positions
 *   CHROME_PATH=/path/to/chrome node test/integration/window-positions.mjs
 *
 * Needs at least 2 connected screens. Starts the locally installed Chrome with a temporary
 * profile, loads this unpacked extension over the DevTools protocol (pipe: branded Chrome
 * ignores --load-extension) and runs the code in the extension's service worker.
 * Windows are opened, moved between screens and made fullscreen while it runs (~2 min):
 * don't use the computer meanwhile.
 *
 * Each scenario: put projection window 1 at a position (screen + state) -> Save -> move it to
 * another screen / state -> Restore -> check it is back on the saved screen with the saved state.
 * Also checks the screen names (Window Management API permission granted over CDP) and the
 * Save / Restore tooltips of the popup.
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CHROME = [
  process.env.CHROME_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome"
].find(p => p && fs.existsSync(p));
if (!CHROME) {
  console.error("Chrome not found, set CHROME_PATH");
  process.exit(1);
}

const profile = fs.mkdtempSync(path.join(os.tmpdir(), "window-positions-"));
const chrome = spawn(
  CHROME,
  [
    `--user-data-dir=${profile}`,
    "--remote-debugging-pipe",
    "--enable-unsafe-extension-debugging",
    "--no-first-run",
    "--no-default-browser-check",
    "about:blank"
  ],
  { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] }
);

// ----- DevTools protocol over pipe (fd 3 -> Chrome, fd 4 <- Chrome, messages end with \0) -----

const toChrome = chrome.stdio[3];
const fromChrome = chrome.stdio[4];
const pending = new Map();
let lastId = 0;
let buffer = "";
fromChrome.on("data", chunk => {
  buffer += chunk.toString();
  let end;
  while ((end = buffer.indexOf("\0")) >= 0) {
    const message = JSON.parse(buffer.slice(0, end));
    buffer = buffer.slice(end + 1);
    const request = pending.get(message.id);
    if (request) {
      pending.delete(message.id);
      message.error ? request.reject(new Error(JSON.stringify(message.error))) : request.resolve(message.result);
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

async function attach(targetId) {
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  attach.lastSessionId = sessionId;
  return async expression => {
    const result = await send(
      "Runtime.evaluate",
      { expression: `(async () => { ${expression} })()`, awaitPromise: true, returnByValue: true, userGesture: true },
      sessionId
    );
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description || JSON.stringify(result.exceptionDetails));
    }
    return result.result.value;
  };
}

// ----- code evaluated in the service worker (views/background.js functions) -----

const windowKey = index => `projectorStorageKey + ${JSON.stringify(index === 1 ? "" : String(index))}`;

// the same steps as a user: leave fullscreen, move, then fullscreen / maximize
const placeWindow = (index, target) => `
  const key = ${windowKey(index)};
  const { win } = await getWindowByKey(key);
  const w = win || (await getWindow(key, s => createProjectorTab(s, ${index})));
  const { state, ...position } = ${JSON.stringify(target)};
  if ((await chrome.windows.get(w.id)).state !== "normal") {
    await chrome.windows.update(w.id, { state: "normal" });
    await wait(1500);
  }
  await chrome.windows.update(w.id, position);
  await wait(800);
  if (state !== "normal") {
    await chrome.windows.update(w.id, { state });
  }
  await wait(2000);
`;

const readWindow = index => `
  const { win } = await getWindowByKey(${windowKey(index)});
  const displays = await chrome.system.display.getInfo();
  const display = findWindowDisplay(win, displays);
  return { state: win.state, left: win.left, top: win.top, width: win.width, height: win.height, display: display && display.id };
`;

async function main() {
  await sleep(1500);
  const { id: extensionId } = await send("Extensions.loadUnpacked", { path: ROOT });
  const origin = `chrome-extension://${extensionId}`;

  let worker;
  for (let i = 0; i < 50 && !worker; i++) {
    const { targetInfos } = await send("Target.getTargets");
    worker = targetInfos.find(t => t.type === "service_worker" && t.url.startsWith(origin));
    if (!worker) await sleep(200);
  }
  if (!worker) throw new Error("extension service worker not found");
  const inWorker = await attach(worker.targetId);

  const displays = await inWorker(
    `return (await chrome.system.display.getInfo()).map(d => ({ id: d.id, primary: d.isPrimary, ...d.bounds }))`
  );
  console.log(
    "screens:",
    displays.map(d => `${d.id} ${d.width}x${d.height} at ${d.left},${d.top}${d.primary ? " (main)" : ""}`).join(" | ")
  );
  if (displays.length < 2) {
    console.log("SKIPPED: connect at least 2 screens");
    // set by scripts/run-integration-tests.mjs, to not report it as passed
    exitCode = Number(process.env.SKIPPED_EXIT_CODE) || 0;
    return true;
  }

  // screen names: permission given over CDP, read by the popup (views/popup/screen-labels.js)
  await send("Browser.grantPermissions", { permissions: ["windowManagement"], origin });
  const { targetId: popupTarget } = await send("Target.createTarget", { url: `${origin}/views/popup/popup.html` });
  await sleep(1500);
  const inPopup = await attach(popupTarget);
  const popupSession = attach.lastSessionId;
  const labels = await inPopup(
    `await refreshScreenLabels(); return (await chrome.storage.local.get("screenLabels")).screenLabels;`
  );
  console.log("screen names:", labels);

  const [A, B, C] = [displays.find(d => d.primary), ...displays.filter(d => !d.primary)];
  const on = (d, state, shift = 100) => ({ left: d.left + shift, top: d.top + shift, width: 800, height: 600, state });
  const scenarios = [
    ["fullscreen on A <- fullscreen on B", on(A, "fullscreen"), on(B, "fullscreen")],
    ["fullscreen on A <- normal on B", on(A, "fullscreen"), on(B, "normal")],
    ["normal on A <- fullscreen on B", on(A, "normal"), on(B, "fullscreen")],
    ["normal on A <- normal on B", on(A, "normal"), on(B, "normal")],
    ["maximized on A <- fullscreen on B", on(A, "maximized"), on(B, "fullscreen")],
    ["fullscreen on B <- fullscreen on A", on(B, "fullscreen"), on(A, "fullscreen")],
    ["fullscreen on A <- maximized on B", on(A, "fullscreen"), on(B, "maximized")],
    ["fullscreen on B <- normal on A", on(B, "fullscreen"), on(A, "normal")]
  ];
  if (C) {
    scenarios.push(
      ["fullscreen on C <- fullscreen on B", on(C, "fullscreen"), on(B, "fullscreen")],
      ["normal on C <- fullscreen on A", on(C, "normal"), on(A, "fullscreen")]
    );
  }

  const failures = [];
  const check = (name, ok, details) => {
    console.log(`${ok ? "PASS" : "FAIL"} - ${name}${ok ? "" : "\n       " + JSON.stringify(details)}`);
    if (!ok) failures.push(name);
  };

  for (const [name, saved, moved] of scenarios) {
    await inWorker(placeWindow(1, saved));
    const savedWindow = await inWorker(readWindow(1));
    await inWorker(`await saveWindowPositions();`);
    await inWorker(placeWindow(1, moved));
    const status = await inWorker(`return await getPositionsStatus();`);
    const started = Date.now();
    await inWorker(`await restoreWindowPositions();`);
    const ms = Date.now() - started;
    await sleep(2000);
    const restored = await inWorker(readWindow(1));
    const ok = status.canRestore && restored.state === savedWindow.state && restored.display === savedWindow.display;
    check(`${name} (${ms}ms)`, ok, { savedWindow, restored, canRestore: status.canRestore });
  }

  // both windows at once + texts of the popup tooltips
  await inWorker(placeWindow(1, on(A, "fullscreen")));
  await inWorker(placeWindow(2, on(B, "normal")));
  const saved1 = await inWorker(readWindow(1));
  const saved2 = await inWorker(readWindow(2));
  // Save / Restore by clicking the popup buttons (also tests their click handlers)
  const savedAtBefore = await inWorker(
    `return (await chrome.storage.local.get("savedWindowPositions")).savedWindowPositions.savedAt;`
  );
  await inPopup(`await refreshPositionsButtons(); document.getElementById("savePositions").click(); return true;`);
  let savedAt = savedAtBefore;
  for (let i = 0; i < 20 && savedAt === savedAtBefore; i++) {
    await sleep(250);
    savedAt = await inWorker(
      `return (await chrome.storage.local.get("savedWindowPositions")).savedWindowPositions.savedAt;`
    );
  }
  check("popup Save button saves the positions", savedAt !== savedAtBefore, { savedAtBefore, savedAt });
  await inWorker(placeWindow(1, on(B, "fullscreen", 50)));
  await inWorker(placeWindow(2, on(A, "normal")));

  const status = await inWorker(`return await getPositionsStatus();`);
  const named = Object.keys(labels || {}).length > 0;
  const savedText = status.windows.map(w => w.saved).join(" | ");
  check(
    "status describes the saved screens" + (named ? " by name" : ""),
    /^fullscreen on Screen \d – /.test(status.windows[0].saved) &&
      /^normal on Screen \d – /.test(status.windows[1].saved) &&
      (!named || Object.values(labels).some(label => savedText.includes(label))),
    status.windows
  );
  const tooltips = await inPopup(`
    await refreshPositionsButtons();
    const restore = document.getElementById("restorePositions");
    return { restore: restore.title, enabled: restore.getAttribute("aria-disabled") === "false", save: document.getElementById("savePositions").title };
  `);
  console.log("Restore tooltip:\n  " + tooltips.restore.replaceAll("\n", "\n  "));
  check(
    "popup Restore tooltip lists both windows",
    tooltips.enabled &&
      tooltips.restore.includes(`Window 1: ${status.windows[0].saved}`) &&
      tooltips.restore.includes(`Window 2: ${status.windows[1].saved}`),
    tooltips
  );

  // short info inside the buttons: "[1] [F] 3·DELL S2721QS (2)" (Save = now, Restore = saved)
  const infoLines = await inPopup(`
    const lines = id => [...document.querySelectorAll("#" + id + " .pos-line")].map(l => ({ text: l.textContent, changed: l.classList.contains("changed") }));
    return { save: lines("savePositionsInfo"), restore: lines("restorePositionsInfo") };
  `);
  console.log(
    "Save button:",
    infoLines.save.map(l => l.text).join(" | "),
    "\nRestore button:",
    infoLines.restore.map(l => l.text).join(" | ")
  );
  const screenNumber = text => text.match(/on Screen (\d)/)[1];
  check(
    "popup buttons show [window] [state] screen per window",
    infoLines.restore[0].text.startsWith(`[1][F]${screenNumber(status.windows[0].saved)}·`) &&
      infoLines.restore[1].text.startsWith(`[2][N]${screenNumber(status.windows[1].saved)}·`) &&
      infoLines.save[0].text.startsWith(`[1][F]${screenNumber(status.windows[0].current)}·`) &&
      infoLines.restore.every(l => l.changed),
    infoLines
  );
  if (process.env.SCREENSHOT) {
    // eg. SCREENSHOT=/tmp/popup.png npm run test-window-positions
    const { data } = await send(
      "Page.captureScreenshot",
      { clip: { x: 0, y: 0, width: 340, height: 220, scale: 2 } },
      popupSession
    );
    fs.writeFileSync(process.env.SCREENSHOT, Buffer.from(data, "base64"));
    console.log("popup screenshot:", process.env.SCREENSHOT);
  }

  await inPopup(`document.getElementById("restorePositions").click(); return true;`);
  let restored1, restored2;
  for (let i = 0; i < 30; i++) {
    await sleep(500);
    restored1 = await inWorker(readWindow(1));
    restored2 = await inWorker(readWindow(2));
    if (
      restored1.state === saved1.state &&
      restored1.display === saved1.display &&
      restored2.display === saved2.display
    ) {
      break;
    }
  }
  await sleep(2000);
  restored1 = await inWorker(readWindow(1));
  restored2 = await inWorker(readWindow(2));
  check(
    "popup Restore button restores both windows",
    restored1.state === saved1.state &&
      restored1.display === saved1.display &&
      restored2.state === saved2.state &&
      restored2.display === saved2.display,
    { saved1, restored1, saved2, restored2 }
  );

  // "Show screen names" link opens the permission page (the popup closes itself after it)
  await inPopup(
    `document.getElementById("screenNames").hidden = false; document.getElementById("screenNames").click(); return true;`
  ).catch(() => {});
  let namesPage;
  for (let i = 0; i < 20 && !namesPage; i++) {
    await sleep(250);
    const { targetInfos } = await send("Target.getTargets");
    namesPage = targetInfos.find(t => t.type === "page" && t.url === `${origin}/views/popup/screen-names.html`);
  }
  let namesList = [];
  if (namesPage) {
    const inNamesPage = await attach(namesPage.targetId);
    await sleep(500);
    namesList = await inNamesPage(`return [...document.querySelectorAll("#screens li")].map(li => li.textContent);`);
    console.log("screen-names page:", namesList);
  }
  check(
    "popup Show screen names link opens the screen names page",
    !!namesPage && namesList.length === displays.length,
    {
      namesPage: !!namesPage,
      namesList
    }
  );

  console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL PASSED");
  return !failures.length;
}

let passed = false;
let exitCode = 0;
main()
  .then(result => (passed = result))
  .catch(error => console.error("ERROR", error))
  .finally(async () => {
    try {
      await send("Browser.close");
    } catch (e) {}
    setTimeout(() => {
      chrome.kill();
      fs.rmSync(profile, { recursive: true, force: true });
      process.exit(passed ? exitCode : 1);
    }, 1000);
  });
