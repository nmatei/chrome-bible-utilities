#!/usr/bin/env node
/**
 * Integration test for the Displays page, the popup and the display profiles, with the real extension:
 * add / name / drag windows, save profiles, switch when the screens of another profile are connected.
 *
 *   npm run test-integration -- display-profiles
 *   SCREENSHOTS=/some/folder npm run test-integration -- display-profiles
 *
 * One screen is enough: the connected screens are simulated (chrome.system.display.getInfo in the service worker)
 * as areas of the real one. Fullscreen on real screens is tested by window-positions.mjs.
 */

import fs from "node:fs";
import path from "node:path";
import { sleep, startChrome } from "./helpers/chrome.mjs";

const failures = [];
const { SCREENSHOTS } = process.env;

async function main({ origin, listeners, send, evaluate, attach, waitTarget }) {
  // the expected values are only a part of the object
  const includes = (value, expected) =>
    expected && typeof expected === "object"
      ? !!value && Object.keys(expected).every(key => includes(value[key], expected[key]))
      : value === expected;
  const check = async (name, read, expected, timeout = 10000) => {
    const end = Date.now() + timeout;
    let value = await read();
    while (!includes(value, expected) && Date.now() < end) {
      await sleep(200);
      value = await read();
    }
    const ok = includes(value, expected);
    console.log(`${ok ? "PASS" : "FAIL"} - ${name}`);
    if (!ok) {
      console.log(`       expected: ${JSON.stringify(expected)}\n       received: ${JSON.stringify(value)}`);
      failures.push(name);
    }
  };
  const screenshot = async (name, session) => {
    if (SCREENSHOTS) {
      const { data } = await send("Page.captureScreenshot", {}, session);
      fs.writeFileSync(path.join(SCREENSHOTS, `${name}.png`), Buffer.from(data, "base64"));
    }
  };

  const worker = await attach(
    (await waitTarget(t => t.type === "service_worker" && t.url.startsWith(origin))).targetId
  );
  const inWorker = expression => evaluate(expression, worker);

  // ----- simulated screens -----
  await inWorker(`
    const [real] = await chrome.system.display.getInfo();
    const { left, top, width, height } = real.workArea;
    const half = Math.floor(width / 2);
    const screen = (id, isInternal, left, width, height) => {
      const bounds = { left, top, width, height };
      return { id, isInternal, isPrimary: isInternal, bounds, workArea: bounds };
    };
    const laptop = screen("1", true, left, half, height);
    self.simulated = {
      home: [laptop, screen("2", false, left + half, half, height)],
      church: [laptop, screen("3", false, left + half, half, height - 60)]
    };
    self.connected = simulated.home;
    chrome.system.display.getInfo = async () => connected;
    await chrome.storage.local.set({ screenLabels: { 1: "Built-in Retina Display", 2: "Sidecar Display (AirPlay)", 3: "EPSON" } });
  `);
  const connect = name => inWorker(`self.connected = simulated.${name}; onDisplayChanged(); return true;`);

  // ----- bible.com -----
  const page = await attach((await send("Target.createTarget", { url: "about:blank" })).targetId);
  let contextId;
  listeners.push(({ method, params, sessionId }) => {
    if (sessionId !== page) {
      return;
    }
    if (method === "Runtime.executionContextCreated" && params.context.origin === origin) {
      contextId = params.context.id;
    } else if (method === "Fetch.requestPaused") {
      const body = Buffer.from("<!doctype html><title>Bible</title><h1>John 3</h1>").toString("base64");
      const responseHeaders = [{ name: "content-type", value: "text/html" }];
      send(
        "Fetch.fulfillRequest",
        { requestId: params.requestId, responseCode: 200, responseHeaders, body },
        page
      ).catch(() => {});
    }
  });
  await send("Runtime.enable", {}, page);
  await send("Fetch.enable", { patterns: [{ urlPattern: "https://www.bible.com/*" }] }, page);
  await send("Page.navigate", { url: "https://www.bible.com/bible/1/JHN.3.KJV" }, page);
  for (let i = 0; i < 50 && !contextId; i++) {
    await sleep(200);
  }
  const inBible = expression => evaluate(expression, page, contextId);
  await sleep(1500);

  const readStatus = () => inWorker(`return getPositionsStatus();`);
  const readWindows = () => inWorker(`return getDisplayWindows();`);
  const readOpen = () =>
    inWorker(`
      const wins = await chrome.windows.getAll({ populate: true });
      return wins.flatMap(w => w.tabs.filter(t => (t.url || "").includes("tab.html")).map(t => t.title)).sort();
    `);

  // ----- Displays page -----
  await inBible(`
    actionsClick($('#project-actions [data-key="settings"]'));
    $('#display-settings-box [data-key="displays"]').click();
  `);
  const displaysTarget = await waitTarget(t => t.type === "page" && t.url.endsWith("/views/displays/displays.html"));
  const displays = await attach(displaysTarget.targetId);
  const inDisplays = expression => evaluate(expression, displays);

  await check(
    "the map shows the connected screens",
    () => inDisplays(`return $$(".map-screen-name").map(el => el.textContent);`),
    ["1 · Built-in Retina Display, main", "2 · Sidecar Display (AirPlay)"]
  );

  await inDisplays(`byId("addWindow").click();`);
  await check("a window is added", readWindows, [{ index: 1 }, { index: 2 }, { index: 3, display: 3 }]);
  await check("the new window is selected", () => inDisplays(`return byId("details").dataset.index;`), "3");
  await inDisplays(`
    const input = byId("windowName");
    input.value = "TV <b>scenă</b>";
    input.dispatchEvent(new Event("change"));
  `);
  await check("the window is renamed", readWindows, { 2: { name: "TV <b>scenă</b>" } });
  await check(
    "the name is shown on bible.com as text",
    () => inBible(`return $$("#display-settings-box .window-name").map(el => el.textContent);`),
    ["", "", "TV <b>scenă</b>"]
  );
  await inDisplays(`$$("#details [aria-label=TV]")[0].click();`);
  await check("the icon is changed", readWindows, { 2: { icon: "tv" } });

  const selectScreen = async (index, id) => {
    await inDisplays(`
      selectWindow(${index});
      const select = $("#details [aria-label=Screen]");
      select.value = "${id}";
      select.dispatchEvent(new Event("change"));
    `);
    await sleep(500);
    await inDisplays(`$$("#details .seg button").find(b => b.textContent === "Window").click();`);
  };
  await selectScreen(1, "2");
  await selectScreen(3, "1");
  await check("closed windows are placed on the screens", readStatus, {
    windows: {
      0: { currentInfo: { state: "normal", screen: { id: "2" } } },
      2: { currentInfo: { screen: { id: "1" } } }
    }
  });

  await inWorker(`await openProjector(1); await openProjector(3);`);
  await check("the title has the name", async () => (await readOpen()).map(t => t.replace(/^\d\S* /, "")), [
    "Bible - Window 1",
    "Bible - TV <b>scenă</b>"
  ]);
  await sleep(1000);

  // drag Window 1 from the monitor to the laptop, with the mouse
  const center = selector =>
    inDisplays(`
      const { left, top, width, height } = $(${JSON.stringify(selector)}).getBoundingClientRect();
      return { x: left + width / 2, y: top + height / 2 };
    `);
  const drag = async (from, to) => {
    const mouse = (type, point) =>
      send("Input.dispatchMouseEvent", { type, ...point, button: "left", buttons: 1, clickCount: 1 }, displays);
    await mouse("mousePressed", from);
    await mouse("mouseMoved", { x: (from.x + to.x) / 2, y: from.y });
    await mouse("mouseMoved", to);
    await mouse("mouseReleased", to);
  };
  await send("Page.bringToFront", {}, displays);
  await inDisplays(`selectWindow(1);`);
  await screenshot("displays", displays);
  await drag(await center('.map-window[data-index="1"]'), await center(".map-screen"));
  await check("the dragged window is moved to the other screen", readStatus, {
    windows: { 0: { open: true, currentInfo: { screen: { id: "1" } } } }
  });
  await selectScreen(1, "2");
  await sleep(1500);

  // ----- profiles -----
  await inDisplays(`$('#profileBar [data-key="save"]').click();`);
  await check("the profile is saved, with its screens", readStatus, {
    modified: false,
    canSave: false,
    profile: { name: "Default" }
  });
  await inDisplays(
    `byId("renameProfile").click(); $("#custom-prompt-input").value = "Home"; $("#custom-prompt button[type=submit]").click();`
  );
  await check("the profile is renamed", readStatus, { profile: { name: "Home" } });

  await connect("church");
  await sleep(1000);
  await inWorker(`
    await saveDisplayWindow(1, { name: "Projector", display: 2 });
    await changeDisplayWindows(windows => windows.filter(w => w.index !== 3));
    await closeProjectorWindow(3);
  `);
  await sleep(500);
  await inDisplays(`$('#profileBar [data-key="save"]').click();`);
  await check(
    "Save asks when the screens are not the ones of the profile",
    () => inDisplays(`return $$("#custom-prompt button").map(b => b.textContent);`),
    ["Save as a new profile", "Update Home", "Cancel"]
  );
  await screenshot("save-other-screens", displays);
  await inDisplays(`$('#custom-prompt button[value="new"]').click();`);
  await sleep(300);
  await inDisplays(`$("#custom-prompt-input").value = "Church"; $("#custom-prompt button[type=submit]").click();`);
  await check("a new profile is saved", readStatus, {
    profile: { name: "Church" },
    profiles: [{ name: "Home" }, { name: "Church" }]
  });

  await send("Page.bringToFront", {}, page);
  await connect("home");
  await check(
    "bible.com asks to switch to the profile of the connected screens",
    () => inBible(`return $("#display-reconnected-toast .toast-text strong")?.textContent;`),
    "Home"
  );
  await screenshot("bible", page);

  // ----- popup -----
  const popup = await attach((await send("Target.createTarget", { url: `${origin}/views/popup/popup.html` })).targetId);
  await send(
    "Emulation.setDeviceMetricsOverride",
    { width: 440, height: 560, deviceScaleFactor: 2, mobile: false },
    popup
  );
  await check(
    "the popup shows the windows and the suggested profile",
    () =>
      evaluate(
        `return { names: $$(".win-name").map(el => el.textContent), suggestion: $("#profileSuggestion span")?.textContent };`,
        popup
      ),
    { names: ["Projector", "Window 2"], suggestion: "These are the screens of Home" }
  );
  await screenshot("popup", popup);
  await evaluate(`$('#profileBar [data-key="save"]').click();`, popup);
  await check(
    "the buttons of the question are one under the other, with the same width",
    () =>
      evaluate(
        `const buttons = $$("#custom-prompt button").map(b => b.getBoundingClientRect());
        return [buttons.length, new Set(buttons.map(b => b.width)).size, new Set(buttons.map(b => b.top)).size];`,
        popup
      ),
    [3, 1, 3]
  );
  await screenshot("popup-question", popup);
  await evaluate(`$('#custom-prompt button[value="new"]').click();`, popup);
  await sleep(300);
  await screenshot("popup-name", popup);
  await evaluate(`$("#custom-prompt button[name=cancel]").click();`, popup);

  await send("Page.bringToFront", {}, page);
  await connect("home");
  await sleep(500);
  await inBible(
    `$("#display-reconnected-toast input").click(); $("#display-reconnected-toast .toast-restore").click();`
  );
  await check("the windows of the profile are back", readWindows, [
    { name: "", display: 3 },
    { index: 2 },
    { name: "TV <b>scenă</b>" }
  ]);
  await check("the missing window is opened", async () => (await readOpen()).length, 2);
  await check("the profile switches automatically from now on", readStatus, {
    profile: { name: "Home" },
    profiles: [{ name: "Home", autoSwitch: true }],
    windows: { 0: { changed: false } }
  });

  await inWorker(`await switchProfile((await getProfiles()).profiles[1].id);`);
  await sleep(1000);
  await connect("home");
  await check("the profile is switched automatically", readStatus, { profile: { name: "Home" } }, 15000);

  // ----- a screen of the profile is not connected -----
  await inWorker(`
    simulated.laptop = [simulated.home[0]];
    await closeProjectorWindow(1);
    await closeProjectorWindow(3);
  `);
  await connect("laptop");
  await inWorker(`
    const { profiles } = await getProfiles();
    await switchProfile(profiles[1].id);
    await switchProfile(profiles[0].id);
  `);
  await check(
    "the missing screen is shown disabled, with its window",
    () =>
      inDisplays(`await refresh(); return [".map-screen.missing .map-screen-name", ".map-window.missing .map-window-name"]
        .map(s => $$(s).map(el => el.textContent).join());`),
    ["✕ Sidecar Display (AirPlay) · not connected", "Window 1"]
  );
  await check("the profile is not modified", readStatus, { modified: false });
  const detailsHeight = index =>
    inDisplays(`selectWindow(${index}); return $("#details").getBoundingClientRect().height;`);
  await check("Remove does not move the page", async () => (await detailsHeight(3)) - (await detailsHeight(1)), 0);
  await screenshot("displays-missing", displays);
  await connect("home");
  await check(
    "the screen is connected again, the window is still there",
    // simulated screens: the page doesn't receive the event of the real ones (onDisplayChanged)
    () => inDisplays(`await refresh(); return [$$(".missing").length, status.windows[0].currentInfo.screen.id];`),
    [0, "2"]
  );

  // ----- 5 windows -----
  await inWorker(`self.identified = identifyScreens(); return true;`);
  await check(
    "Identify shows the number of each screen",
    async () => (await send("Target.getTargets")).targetInfos.filter(t => t.url.includes("identify.html")).length,
    2
  );
  await check(
    "in front of the other windows",
    () =>
      inWorker(`const { tabs } = await chrome.windows.getLastFocused({ populate: true });
        return (tabs[0].url || tabs[0].pendingUrl).includes("identify.html");`),
    true
  );
  await inWorker(`await identified;`);
  await check(
    "and closes them",
    async () => (await send("Target.getTargets")).targetInfos.filter(t => t.url.includes("identify.html")).length,
    0
  );

  await inDisplays(`byId("addWindow").click();`);
  await check("4 windows", async () => (await readWindows()).length, 4);
  await inDisplays(`byId("addWindow").click();`);
  await check(
    "no more than 5 windows",
    () => inDisplays(`return [status.windows.length, byId("addWindow").offsetWidth];`),
    [5, 0]
  );
  await sleep(500);
  await check(
    "the names of the screens are not cut in the popup",
    () => evaluate(`return $$(".pos-line").filter(el => el.scrollWidth > el.clientWidth).length;`, popup),
    0
  );
  await screenshot("popup-5", popup);
  await screenshot("displays-5", displays);

  // ----- slides -----
  const settings = await attach(
    (await send("Target.createTarget", { url: `${origin}/views/settings/options.html` })).targetId
  );
  await check(
    "Settings shows the windows that use the slide",
    () => evaluate(`return $$(".slide-windows span").map(el => el.textContent).join();`, settings),
    "1,2,3,4,5"
  );
  await sleep(1000); // the events are added after the images are loaded
  await evaluate(`$('#slides-master [data-key="copy"]').click();`, settings);
  await check("the slide is copied", () => evaluate(`return $$(".slide-windows").length;`, settings), 2);
  await screenshot("settings", settings);
  await evaluate(`$('#settings-actions [data-key="save"]').click();`, settings);
  await check(
    "saving the slides keeps the slide of each window (more windows enabled)",
    async () => ({
      slides: await inWorker(`return (await chrome.storage.sync.get("options")).options?.slides.length;`),
      used: (await readWindows()).map(({ slide }) => slide || "s1").join()
    }),
    { slides: 2, used: "s1,s1,s1,s1,s1" }
  );
}

let browser;
try {
  browser = await startChrome("display-profiles");
  await main(browser);
} catch (e) {
  console.error("ERROR", e);
  failures.push("error");
}
await browser?.close().catch(() => {});
console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL PASSED");
process.exit(failures.length ? 1 : 0);
