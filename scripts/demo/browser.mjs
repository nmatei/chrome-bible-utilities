// The real extension in a visible Chrome, with demo data. The profile is kept (~/.cache/bible-demo-chrome, never the
// one of the user), so the cookies of bible.com are reused.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sleep, startChrome } from "../../test/integration/helpers/chrome.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const PROFILE_DIR = path.join(os.homedir(), ".cache/bible-demo-chrome");
const SAVED_PAGES = path.join(ROOT, "test/integration/bible.com.content");

// size of the captured pages, in css px: the stage shows them smaller
export const VIEWPORTS = {
  bible: { width: 800, height: 720 },
  displays: { width: 800, height: 720 },
  settings: { width: 900, height: 810 },
  projector: { width: 1280, height: 720 }
};

const SLIDES = [
  { id: "night", slideName: "Night", slideDescription: "White on blue", background: "night", verseColor: "#ffffff" },
  {
    id: "paper",
    slideName: "Paper",
    slideDescription: "Dark text",
    background: "paper",
    pageBackgroundColor: "#eadfc4",
    referenceColor: "#5b3d1e",
    verseColor: "#33261a",
    verseNumberColor: "#8a5a2b",
    parallelVerseColor: "#7a2e12",
    parallelVerseNumberColor: "#8a5a2b"
  },
  { id: "dawn", slideName: "Dawn", slideDescription: "Warm light", background: "dawn", verseColor: "#ffffff" },
  { id: "black", slideName: "Simple", slideDescription: "Black background", pageBackgroundColor: "#000000" }
];

const SLIDE_DEFAULTS = {
  rootPaddingTop: "40",
  rootPaddingRight: "60",
  rootPaddingBottom: "40",
  rootPaddingLeft: "60",
  pageBackgroundColor: "#0b1736",
  referenceColor: "#ffd479",
  referenceFontSize: "56",
  referenceFontFamily: "Arial",
  verseFontFamily: "Arial",
  verseNumberColor: "#ffd479",
  parallelVerseColor: "#ffe9b0",
  parallelVerseNumberColor: "#ffd479",
  verseFontWeight: "normal",
  maxFontSize: "84",
  clockPosition: "none",
  actionsDisplay: "false"
};

// runs in an extension page: backgrounds drawn here, no image to license or to keep in the repository
async function addSlides(slides, defaults) {
  const common = await import("/views/settings/common.js");
  await common.applyLoadOptions(common.getDefaults());
  for (const { key } of await common.retrieveFiles()) {
    await common.removeFile(key);
  }
  const draw = {
    night: ["#071331", "#1b3f7d", "#3b73b9"],
    dawn: ["#3a1c4a", "#b0485a", "#f2a65a"],
    paper: ["#f4ead2", "#e8dabb", "#d8c49c"]
  };
  // same picture on every run
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const createBackground = name => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 1280, height: 720 });
    const ctx = canvas.getContext("2d");
    const gradient = ctx.createLinearGradient(0, 0, 0, 720);
    draw[name].forEach((color, i) => gradient.addColorStop(i / 2, color));
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 1280, 720);
    if (name === "paper") {
      for (let i = 0; i < 900; i++) {
        ctx.fillStyle = `rgba(120, 85, 40, ${random() * 0.07})`;
        ctx.fillRect(random() * 1280, random() * 720, 20 + random() * 90, 1);
      }
    } else {
      // hills
      [0.16, 0.24, 0.34].forEach((alpha, i) => {
        ctx.fillStyle = `rgba(0, 0, 0, ${alpha})`;
        ctx.beginPath();
        ctx.moveTo(0, 720);
        for (let x = 0; x <= 1280; x += 20) {
          ctx.lineTo(x, 560 + i * 45 + Math.sin(x / (170 + i * 60) + i * 2) * 42);
        }
        ctx.lineTo(1280, 720);
        ctx.fill();
      });
    }
    return canvas.toDataURL("image/jpeg", 0.9);
  };
  const saved = [];
  for (const { background, ...slide } of slides) {
    const data = background && createBackground(background);
    const image = data
      ? {
          pageBackgroundImageKey: await common.storeFile({ data, fileName: `${background}.jpg` }),
          pageBackgroundImageId: await common.getImageId(data)
        }
      : {};
    saved.push({ ...defaults, ...slide, ...image });
  }
  await chrome.storage.sync.set({ options: { selected: [0, 0], slides: saved } });
}

export async function openDemoBrowser() {
  const browser = await startChrome("demo", {
    profileDir: PROFILE_DIR,
    args: [
      "--window-size=900,860",
      "--lang=en-US",
      // the windows are captured also when they are behind others
      "--disable-backgrounding-occluded-windows",
      "--disable-renderer-backgrounding",
      "--disable-features=CalculateNativeWinOcclusion"
    ]
  });
  const { origin, listeners, send, evaluate, attach, waitTarget } = browser;
  const panes = {};

  const addPane = async (name, targetId, size) => {
    const session = await attach(targetId);
    await send("Emulation.setDeviceMetricsOverride", { ...size, deviceScaleFactor: 2, mobile: false }, session);
    await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }] }, session);
    panes[name] = { session, size, targetId };
    return panes[name];
  };
  const openPage = async (name, url, size) => {
    const { targetId } = await send("Target.createTarget", { url, newWindow: true });
    return addPane(name, targetId, size);
  };

  const worker = await attach(
    (await waitTarget(t => t.type === "service_worker" && t.url.startsWith(origin))).targetId
  );
  const inWorker = expression => evaluate(expression, worker);

  const closePane = async name => {
    if (panes[name]) {
      await send("Target.closeTarget", { targetId: panes[name].targetId }).catch(() => {});
      delete panes[name];
    }
  };

  /** Same start for every scene: nothing is left from the previous one */
  async function reset({ windows, pins = [], open = {} }) {
    for (const name of Object.keys(panes)) {
      await closePane(name);
    }
    await sleep(700);
    await inWorker(`
      const [real] = await chrome.system.display.getInfo();
      self.realScreen ||= real;
      const { left, top, width } = self.realScreen.workArea;
      const half = Math.floor(width / 2);
      const screen = (id, left, height) => {
        const bounds = { left, top, width: half, height: Math.round(height) };
        return { id, isInternal: id === "1", isPrimary: id === "1", bounds, workArea: bounds };
      };
      const screens = [screen("1", left, half * 0.64), screen("2", left + half, half * 0.5625)];
      chrome.system.display.getInfo = async () => screens;
      await chrome.storage.sync.clear();
      await chrome.storage.local.clear();
      await chrome.storage.local.set({
        screenLabels: { 1: "Laptop", 2: "Church projector" },
        displayWindows: ${JSON.stringify(windows)}
      });
      await chrome.storage.sync.set({
        previousVersion: chrome.runtime.getManifest().version,
        pinnedVerses: ${JSON.stringify(pins.map(text => ({ text })))},
        openStates: ${JSON.stringify(open)}
      });
    `);
    const { targetId } = await send("Target.createTarget", { url: `${origin}/views/popup/popup.html` });
    const session = await attach(targetId);
    await evaluate(`await (${addSlides})(${JSON.stringify(SLIDES)}, ${JSON.stringify(SLIDE_DEFAULTS)});`, session);
    await send("Target.closeTarget", { targetId });
  }

  // content scripts run in their own context, recreated at every page load
  let bibleContext;
  let savedPage;
  listeners.push(({ method, params, sessionId }) => {
    if (!panes.bible || sessionId !== panes.bible.session) {
      return;
    }
    if (method === "Runtime.executionContextCreated" && params.context.origin === origin) {
      bibleContext = params.context.id;
    } else if (method === "Fetch.requestPaused") {
      const file = savedPage && savedPage(params.request.url);
      const answer = file
        ? send(
            "Fetch.fulfillRequest",
            {
              requestId: params.requestId,
              responseCode: 200,
              responseHeaders: [{ name: "content-type", value: file.type }],
              body: Buffer.from(file.body).toString("base64")
            },
            sessionId
          )
        : send("Fetch.continueRequest", { requestId: params.requestId }, sessionId);
      answer.catch(() => {});
    }
  });
  const inBible = expression => evaluate(expression, panes.bible.session, bibleContext);

  const waitUntil = async (read, message, timeout = 15000) => {
    const end = Date.now() + timeout;
    while (!(await read().catch(() => false))) {
      if (Date.now() > end) {
        throw new Error(message);
      }
      await sleep(200);
    }
  };

  /**
   * bible.com refuses the parallel view in an automated browser: that page is the one saved by `npm run capture-pages`,
   * without its scripts (the extension works on it the same way)
   */
  function readSavedPage(name) {
    const file = path.join(SAVED_PAGES, `${name}.html`);
    if (!fs.existsSync(file)) {
      throw new Error(`"${name}" is not saved on this computer, run: npm run capture-pages`);
    }
    const html = fs
      .readFileSync(file, "utf8")
      .replace(/<script\b[\s\S]*?<\/script>/g, "")
      .replace(/<html([^>]*?)class="dark"([^>]*?)color-scheme: dark/, '<html$1class="light"$2color-scheme: light');
    return url => {
      const { pathname, host } = new URL(url);
      if (host === "www.bible.com" && pathname.startsWith("/bible/")) {
        return { body: html, type: "text/html; charset=utf-8" };
      }
      const css = path.join(SAVED_PAGES, `${name}_files`, path.basename(pathname));
      return pathname.endsWith(".css") && fs.existsSync(css) ? { body: fs.readFileSync(css), type: "text/css" } : null;
    };
  }

  async function openBible(url, { saved } = {}) {
    bibleContext = undefined;
    savedPage = saved ? readSavedPage(saved) : null;
    const { session } = await openPage("bible", "about:blank", VIEWPORTS.bible);
    await send("Emulation.setFocusEmulationEnabled", { enabled: true }, session);
    await send("Runtime.enable", {}, session);
    if (savedPage) {
      await send("Fetch.enable", { patterns: [{ urlPattern: "https://www.bible.com/*" }] }, session);
    }
    await send("Page.navigate", { url }, session);
    const isChallenge = () => evaluate(`return document.title === "Client Challenge";`, session).catch(() => false);
    const hasVerses = () => evaluate(`return document.querySelectorAll('[class*="_verse"]').length > 5;`, session);
    await sleep(1500);
    if (await isChallenge()) {
      console.log("   bible.com bot check: solve it in the Chrome window (waiting up to 3 min)...");
      await waitUntil(hasVerses, "bible.com refused the browser (bot check), try again later", 180000);
    }
    await waitUntil(hasVerses, `no verses on ${url}`);
    await waitUntil(() => inBible(`return !!$("#project-actions");`), "the extension did not start on bible.com");
    // cookies message and the floating menu of the site cover the verses
    await inBible(`
      const style = document.createElement("style");
      style.textContent = ".demo-hidden { display: none !important; }";
      document.head.append(style);
      const hide = () => $$("body *").forEach(el => {
        if (getComputedStyle(el).position === "fixed" && !el.closest("[id*=project], .info-fixed-box, [role=dialog]") &&
          el.getBoundingClientRect().top > innerHeight / 2) {
          el.classList.add("demo-hidden");
        }
      });
      hide();
      setInterval(hide, 500);
    `);
    if (savedPage) {
      // duplicate version button, hidden on wide screens, but counted by getVersionsName()
      await inBible(`$$(versionsNameSelector).filter(el => !el.getClientRects().length).forEach(el => el.remove());`);
    }
    await sleep(2500); // names of the books
  }

  /** The projection window, opened by the extension or here */
  async function openProjector(index) {
    await inWorker(`await openProjector(${index});`);
    const target = await waitTarget(t => t.type === "page" && t.url.endsWith(`/tab.html?index=${index}`));
    await addPane(`projector${index}`, target.targetId, VIEWPORTS.projector);
    // bible.com learns the id of the window the same way as after the first click
    await inBible(`projectTabs[${index}] = (await createChromeWindow(${index})).id;`).catch(() => {});
  }

  const openExtensionPage = (name, file) => openPage(name, `${origin}/views/${file}`, VIEWPORTS[name]);

  return {
    ...browser,
    panes,
    inWorker,
    inBible,
    waitUntil,
    reset,
    openBible,
    openProjector,
    openExtensionPage,
    inPane: (name, expression) => (name === "bible" ? inBible(expression) : evaluate(expression, panes[name].session))
  };
}
