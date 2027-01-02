import { readFileSync } from "fs";
import { join } from "path";
import * as vm from "vm";
import { findExtensionWindows } from "../../views/common/utilities";

const base = "chrome-extension://id/views/projector/tab.html";
const views = join(__dirname, "../../views");
const sources = ["common/utilities.js", "common/display-settings.js", "common/profiles.js", "background.js"].map(file =>
  readFileSync(join(views, file), "utf8")
);
const bibleTab = {
  id: 1,
  active: true,
  windowId: 1,
  url: "https://www.bible.com/bible/1"
};

const popup = (id: number, index: number) => ({
  id,
  type: "popup",
  state: "normal",
  tabs: [{ id: id * 10, url: `${base}?index=${index}` }]
});

const later = () => new Promise(resolve => setImmediate(resolve));

function storageArea(data: any) {
  return {
    get: async (keys: string | string[]) => {
      await later();
      return Object.fromEntries(
        [keys]
          .flat()
          .filter(k => k in data)
          .map(k => [k, structuredClone(data[k])])
      );
    },
    set: async (items: any) => {
      await later();
      Object.assign(data, structuredClone(items));
    },
    remove: async (key: string) => {
      delete data[key];
    }
  };
}

// views/background.js in its own context, as a browser with its own windows and storage.session
function startBrowser({
  sync = {} as any,
  local = {} as any,
  session = {} as any,
  windows = [] as any[],
  tabs = [bibleTab] as any[],
  displays = [] as any[]
} = {}) {
  const listeners: Record<string, Function> = {};
  const event = (name: string) => ({ addListener: (fn: Function) => (listeners[name] = fn) });
  const created: any[] = [];
  const messages: string[] = [];
  const payloads: any[] = [];
  const badge = { text: "" };
  let nextId = 100;
  let failures = 0;
  const chrome = {
    storage: {
      sync: storageArea(sync),
      session: storageArea(session),
      local: storageArea(local),
      onChanged: event("storage")
    },
    runtime: {
      getURL: (path: string) => `chrome-extension://id/${path}`,
      onStartup: event("startup"),
      onMessage: event("message"),
      onMessageExternal: event("external"),
      onConnectExternal: event("connect")
    },
    action: {
      setBadgeText: async ({ text }: any) => {
        badge.text = text;
      },
      setBadgeBackgroundColor: async () => {}
    },
    system: { display: { onDisplayChanged: event("display"), getInfo: async () => [...displays] } },
    tabs: {
      onUpdated: event("tabUpdated"),
      onActivated: event("tabActivated"),
      onRemoved: event("tabRemoved"),
      query: async () => [...tabs],
      sendMessage: async (_: number, { action, payload }: any) => {
        messages.push(action);
        payloads.push({ action, payload });
        return { status: 200 };
      },
      create: async (tab: any) => {
        await later();
        tabs.push(tab);
      }
    },
    windows: {
      onRemoved: event("windowRemoved"),
      onBoundsChanged: event("bounds"),
      getAll: async () => [{ id: 1, type: "normal", tabs: [] }, ...windows],
      get: async (id: number) => ({ ...windows.find(w => w.id === id) }),
      update: async (id: number, changes: any) =>
        Object.assign(
          windows.find(w => w.id === id),
          changes
        ),
      create: async (config: any) => {
        const { url } = config;
        await later();
        created.push(config);
        if (failures-- > 0) {
          throw new Error("can't create");
        }
        const id = nextId++;
        const win = { id, type: "popup", state: "normal", tabs: [{ id: id * 10, url: "", pendingUrl: url }] };
        windows.push(win);
        return win;
      },
      remove: async (id: number) => {
        const i = windows.findIndex(w => w.id === id);
        if (i < 0) {
          throw new Error("No window with id");
        }
        windows.splice(i, 1);
        listeners.windowRemoved(id);
      }
    }
  };
  // timers without their delays, so the tests are fast
  const setTimeout = (fn: () => void) => setImmediate(fn);
  const quiet = { info() {}, warn() {}, debug() {} };
  const context = vm.createContext({
    chrome,
    console: quiet,
    setTimeout,
    clearTimeout: clearImmediate,
    URL,
    URLSearchParams,
    importScripts() {}
  });
  sources.forEach(source => vm.runInContext(source, context));

  return {
    sync,
    local,
    session,
    windows,
    tabs,
    created,
    listeners,
    messages,
    payloads,
    badge,
    displays,
    send: (action: string, payload?: any) =>
      new Promise<any>(resolve => listeners.message({ action, payload }, {}, resolve)),
    external: (action: string, payload?: any) =>
      new Promise<any>(resolve => listeners.external({ action, payload }, {}, resolve)),
    failNext: (count: number) => (failures = count),
    project: (index?: number) =>
      new Promise<any>(resolve =>
        listeners.external({ action: "updateText", payload: { index, text: "x" } }, {}, resolve)
      )
  };
}

const enabled = () => ({ displaySettings: [1, 2] });
const settle = async () => {
  for (let i = 0; i < 50; i++) {
    await later();
  }
};

describe("projection windows", () => {
  it("opens one window per index for requests received at the same time", async () => {
    const browser = startBrowser({ sync: enabled(), tabs: [] });
    const responses = await Promise.all([1, 2, 1, 2, 1, 2].map(browser.project));
    expect(responses.map(r => r.status)).toEqual([200, 200, 200, 200, 200, 200]);
    expect(browser.windows).toHaveLength(2);
    expect(browser.tabs).toHaveLength(1);
    expect(browser.session).toEqual({ projectorWindow: expect.any(Number), projectorWindow2: expect.any(Number) });
  });

  it.each([
    ["missing", {}],
    ["wrong", { projectorWindow: 999, projectorWindow2: 1 }]
  ])("reuses the open windows when their stored id is %s", async (_, session) => {
    const browser = startBrowser({ sync: enabled(), session, windows: [popup(7, 1), popup(8, 2)] });
    await browser.project();
    expect(browser.windows.map(w => w.id)).toEqual([7, 8]);
    expect(browser.session).toEqual({ projectorWindow: 7, projectorWindow2: 8 });
  });

  it("closes the duplicates, keeping the known window", async () => {
    const browser = startBrowser({
      sync: enabled(),
      session: { projectorWindow: 9 },
      windows: [popup(7, 1), popup(8, 2), popup(9, 1), popup(10, 2)]
    });
    await browser.project();
    expect(browser.windows.map(w => w.id)).toEqual([8, 9]);
  });

  it("keeps its windows when another computer with the same account closes a tab", async () => {
    const browser = startBrowser({ sync: enabled() });
    await browser.project();
    const ids = browser.windows.map(w => w.id);
    const other = startBrowser({ sync: browser.sync, tabs: [] });
    other.listeners.tabRemoved();
    await settle();
    await browser.project();
    expect(browser.windows.map(w => w.id)).toEqual(ids);
  });

  it("closes the windows with the last bible.com tab and forgets their ids", async () => {
    const browser = startBrowser({ sync: enabled() });
    await browser.project();
    browser.tabs.length = 0;
    browser.listeners.tabRemoved();
    await settle();
    expect(browser.windows).toEqual([]);
    expect(browser.session).toEqual({});
  });

  it("opens the window at the next request after a failure", async () => {
    const browser = startBrowser({ sync: enabled() });
    browser.failNext(2); // with the stored position, then without it
    expect((await browser.project(1)).status).toBe(500);
    expect((await browser.project(1)).status).toBe(200);
    expect(browser.windows).toHaveLength(1);
  });

  it("keeps the position on this computer, without the window id", async () => {
    const sync = { ...enabled(), projectorWindow: { id: 5, top: 1 } };
    const browser = startBrowser({ sync, session: { projectorWindow: 7 }, windows: [popup(7, 1)] });
    browser.listeners.bounds({ id: 7, left: 10, top: 20, width: 800, height: 600, state: "normal" });
    await settle();
    expect(browser.local.projectorWindow).toEqual({ left: 10, top: 20, width: 800, height: 600, state: "normal" });
    expect(browser.sync.projectorWindow).toEqual({ id: 5, top: 1 });
  });

  it("copies the positions and display settings synced by older versions, once", async () => {
    const bounds = { left: 1, top: 2, width: 800, height: 600, state: "fullscreen" };
    const saved = { savedAt: 1, projectorWindow: bounds };
    const sync = {
      ...enabled(),
      projectorWindow: { id: 5, ...bounds },
      projectorWindow2: { id: 6, ...bounds },
      savedWindowPositions: saved
    };
    const before = structuredClone(sync);
    const local = { projectorWindow2: { ...bounds, left: 50 } };
    startBrowser({ sync, local });
    await settle();
    const windows = [
      { index: 1, name: "", icon: "projector", display: 1, slide: "" },
      { index: 2, name: "", icon: "projector", display: 2, slide: "" }
    ];
    expect(local).toEqual({
      displaySettings: [1, 2],
      projectorWindow: bounds,
      projectorWindow2: { ...bounds, left: 50 },
      savedWindowPositions: saved,
      displayWindows: windows,
      displayProfiles: {
        active: expect.any(String),
        profiles: [
          expect.objectContaining({
            name: "Default",
            screens: null,
            windows: [
              { ...windows[0], bounds, screen: null },
              { ...windows[1], bounds: null, screen: null }
            ]
          })
        ]
      }
    });
    expect(sync).toEqual(before);
  });

  it("uses the windows enabled on this computer, not the synced ones", async () => {
    const local = { displaySettings: [3, 0] };
    const browser = startBrowser({ sync: enabled(), local });
    expect((await browser.project(2)).status).toBe(404);
    await browser.project();
    expect(browser.windows).toHaveLength(1);
    expect(local.displaySettings).toEqual([3, 0]);
  });

  it("opens the window at the synced position right after the update, and after a restart", async () => {
    const bounds = { left: 1, top: 2, width: 800, height: 600 };
    const updated = startBrowser({ sync: { ...enabled(), projectorWindow: { id: 5, state: "normal", ...bounds } } });
    await updated.project(1);
    expect(updated.created[0]).toMatchObject(bounds);
    const restarted = startBrowser({ sync: enabled(), local: updated.local });
    await restarted.project(1);
    expect(restarted.created[0]).toMatchObject(bounds);
  });
});

describe("screens changed message", () => {
  const laptop = { id: "1", bounds: { left: 0, top: 0, width: 1000, height: 800 } };
  const external = { id: "2", bounds: { left: 1000, top: 0, width: 1000, height: 800 } };
  const onLaptop = { left: 100, top: 100, width: 500, height: 400, state: "normal" };
  const onExternal = { ...onLaptop, left: 1100 };

  // window saved on the external screen, now on the laptop, where only the laptop is connected
  async function start() {
    const browser = startBrowser({
      sync: enabled(),
      local: { savedWindowPositions: { savedAt: 1, projectorWindow: onExternal }, projectorWindow: onLaptop },
      windows: [{ ...popup(7, 1), ...onLaptop }],
      displays: [laptop]
    });
    return browser;
  }

  type Browser = ReturnType<typeof startBrowser>;

  async function setDisplays(browser: Browser, ...displays: any[]) {
    browser.displays.splice(0, browser.displays.length, ...displays);
    browser.listeners.display();
    await settle();
  }

  async function reconnect(browser: Browser) {
    await setDisplays(browser, laptop);
    await setDisplays(browser, laptop, external);
  }

  const shown = (browser: Browser) => browser.messages.filter(m => m === "displayReconnected").length;

  it("is shown at each connection while it is ignored", async () => {
    const browser = await start();
    await setDisplays(browser, laptop, external);
    expect(shown(browser)).toBe(1);
    await reconnect(browser);
    expect(shown(browser)).toBe(2);
  });

  it("is shown when a screen is disconnected or its resolution changes", async () => {
    const browser = await start();
    const third = { id: "3", bounds: { left: 2000, top: 0, width: 1000, height: 800 } };
    await setDisplays(browser, laptop, external, third);
    await setDisplays(browser, laptop, external);
    expect(shown(browser)).toBe(2);
    await setDisplays(browser, { ...laptop, bounds: { ...laptop.bounds, height: 700 } }, external);
    expect(shown(browser)).toBe(3);
  });

  it("is shown again after 'x' when a new resolution moves the window", async () => {
    const browser = await start();
    await setDisplays(browser, laptop, external);
    await browser.send("dismissRestorePositions");
    Object.assign(browser.windows[0], { left: 50, width: 400 });
    await setDisplays(browser, { ...laptop, bounds: { ...laptop.bounds, width: 800 } }, external);
    expect(shown(browser)).toBe(2);
  });

  it("is not shown when there is nothing to restore", async () => {
    const browser = await start();
    await setDisplays(browser, laptop); // the saved screen is not connected
    Object.assign(browser.windows[0], onExternal);
    await setDisplays(browser, laptop, external); // already at the saved position
    expect(shown(browser)).toBe(0);
    expect(browser.badge.text).toBe("");
  });

  it("is not shown again for the same positions after 'x', also when the service worker restarts", async () => {
    const browser = await start();
    await setDisplays(browser, laptop, external);
    expect((await browser.send("dismissRestorePositions")).status).toBe(200);
    expect(browser.messages).toContain("hideDisplayReconnected");
    await reconnect(browser);
    expect(shown(browser)).toBe(1);
    expect(browser.badge.text).toBe("↺");

    const { sync, local, session, windows } = browser;
    const restarted = startBrowser({ sync, local, session, windows, displays: [laptop] });
    await reconnect(restarted);
    expect(shown(restarted)).toBe(0);
    expect(restarted.badge.text).toBe("↺");
  });

  it.each([
    ["the window is moved", (b: Browser) => Object.assign(b.windows[0], { left: 300 })],
    [
      "the saved position is changed",
      (b: Browser) => (b.local.displayProfiles.profiles[0].windows[0].bounds.left = 1300)
    ]
  ])("is shown again after 'x' when %s", async (_, change) => {
    const browser = await start();
    await setDisplays(browser, laptop, external);
    await browser.send("dismissRestorePositions");
    change(browser);
    await reconnect(browser);
    expect(shown(browser)).toBe(2);
  });

  it.each(["saveProfile", "restoreWindowPositions"])("forgets the 'x' after %s", async action => {
    const browser = await start();
    await setDisplays(browser, laptop, external);
    await browser.send("dismissRestorePositions");
    expect(browser.session.dismissedRestore).toBeDefined();
    expect((await browser.send(action)).status).toBe(200);
    expect(browser.session.dismissedRestore).toBeUndefined();
  });
});

describe("5 windows", () => {
  const define = (...displays: number[]) => ({
    displayWindows: displays.map((display, i) => ({ index: i + 1, name: "", icon: "tv", display, slide: "s1" }))
  });

  it("projects to all enabled windows, or only to the requested one", async () => {
    const browser = startBrowser({ local: define(3, 0, 2, 1, 3) });
    expect((await browser.project(5)).status).toBe(200);
    expect(browser.windows).toHaveLength(1);
    expect((await browser.project()).status).toBe(200);
    expect(browser.created.map(({ url }) => url.split("=")[1])).toEqual(["5", "1", "3", "4"]);
  });

  it.each([
    [0, 400],
    [6, 400],
    ["1", 400],
    [2, 404], // off
    [4, 404] // not defined
  ])("answers to index %p with %p", async (index, status) => {
    const browser = startBrowser({ local: define(3, 0, 2) });
    expect((await browser.project(index as number)).status).toBe(status);
    expect(browser.windows).toEqual([]);
  });

  it("removes only the windows added by the user, together with their position", async () => {
    const browser = startBrowser({ local: { ...define(3, 0, 2, 1), projectorWindow3: { left: 1, top: 1 } } });
    await browser.project();
    expect((await browser.send("removeDisplayWindow", { index: 2 })).status).toBe(500);
    expect((await browser.send("removeDisplayWindow", { index: 3 })).status).toBe(200);
    expect(browser.local.displayWindows.map((w: any) => w.index)).toEqual([1, 2, 4]);
    expect(browser.local.projectorWindow3).toBeUndefined();
    expect(browser.windows).toHaveLength(2);
    expect(browser.payloads).toContainEqual({
      action: "windowRemoved",
      payload: expect.objectContaining({ index: 3, keepSelection: true })
    });
  });
});

describe("external API", () => {
  const windows = () => [
    { index: 1, name: "Projector", icon: "tv", display: 3 },
    { index: 2, display: 0 },
    { index: 3, display: 1 }
  ];
  const start = () => startBrowser({ local: { displayWindows: windows() }, windows: [popup(7, 1)], tabs: [] });
  const updated = ({ payloads }: any) =>
    payloads.filter((p: any) => p.action === "updateText").map((p: any) => p.payload.index);

  it("getWindows: only reads, nothing is opened or saved", async () => {
    const browser = start();
    await settle();
    const session = { ...browser.session };
    expect(await browser.external("getWindows")).toEqual({
      status: 200,
      windows: [
        { index: 1, name: "Projector", icon: "tv", enabled: true, open: true },
        { index: 2, name: "Window 2", icon: "projector", enabled: false, open: false },
        { index: 3, name: "Window 3", icon: "projector", enabled: true, open: false }
      ]
    });
    await settle();
    expect(browser.created).toEqual([]);
    expect(browser.tabs).toEqual([]);
    expect(browser.session).toEqual(session);
  });

  it("indexes: only those windows, the others are updated also when one is disabled", async () => {
    const browser = start();
    expect((await browser.external("updateText", { text: "x", indexes: [3, 3] })).status).toBe(200);
    expect(updated(browser)).toEqual([3]);
    expect((await browser.external("updateText", { text: "x", indexes: [2, 1] })).status).toBe(404);
    expect(updated(browser)).toEqual([3, 1]);
    expect((await browser.external("updateText", { text: "x", index: 1, indexes: [1] })).status).toBe(400);
    expect(updated(browser)).toEqual([3, 1]);
  });

  it("projectVerses skips the disabled windows, 404 when all are disabled", async () => {
    const browser = start();
    browser.tabs.push(bibleTab);
    const reference = "JHN 3:16";
    expect((await browser.external("projectVerses", { reference, indexes: [2, 3] })).status).toBe(200);
    expect(browser.payloads[0].payload.indexes).toEqual([3]);
    expect((await browser.external("projectVerses", { reference, indexes: [2] })).status).toBe(404);
    expect((await browser.external("projectVerses", { reference, index: 2 })).status).toBe(404);
    expect((await browser.external("projectVerses", { reference })).status).toBe(200);
    expect(browser.payloads).toHaveLength(2);
    expect(browser.payloads[1].payload.indexes).toBeUndefined();
  });

  it("sends the windows to the connected extensions only when they changed", async () => {
    const browser = start();
    const received: any[] = [];
    browser.listeners.connect({
      postMessage: (message: any) => received.push(message),
      onDisconnect: { addListener() {} }
    });
    await settle();
    browser.listeners.storage({ displayWindows: {} }, "local");
    await settle();
    expect(received).toEqual([]);

    browser.local.displayWindows[2].name = "Stage";
    browser.listeners.storage({ displayWindows: {} }, "local");
    await settle();
    expect(received).toHaveLength(1);
    expect(received[0].action).toBe("windows");
    expect(received[0].payload[2].name).toBe("Stage");

    browser.windows.splice(0, 1);
    browser.listeners.windowRemoved(7);
    await settle();
    expect(received).toHaveLength(2);
    expect(received[1].payload[0].open).toBe(false);
  });
});

describe("display profiles", () => {
  const laptop = { id: "1", isInternal: true, bounds: { left: 0, top: 0, width: 1000, height: 800 } };
  const monitor = { id: "2", isInternal: false, bounds: { left: 1000, top: 0, width: 1000, height: 800 } };
  const projector = { id: "3", isInternal: false, bounds: { left: 1000, top: 0, width: 1280, height: 720 } };
  const position = (left: number) => ({ left, top: 100, width: 500, height: 400, state: "normal" });
  const windows = (...displays: number[]) =>
    displays.map((display, i) => ({ index: i + 1, name: "", icon: "projector", display, slide: "s1" }));
  const screen = ({ id, isInternal, bounds }: any) => ({ id, label: "", isInternal, ...bounds });

  function profiles({ autoSwitch = false } = {}) {
    return {
      active: "home",
      profiles: [
        {
          id: "home",
          name: "Home",
          screens: [screen(laptop), screen(monitor)],
          windows: windows(3, 2).map((w, i) => ({ ...w, bounds: position(1100 + i), screen: screen(monitor) }))
        },
        {
          id: "church",
          name: "Church",
          autoSwitch,
          screens: [screen(laptop), screen(projector)],
          windows: windows(3, 0, 1).map((w, i) => ({
            ...w,
            slide: "s2",
            bounds: position(1200 + i),
            screen: screen(projector)
          }))
        }
      ]
    };
  }

  function start({ autoSwitch = false, displays = [laptop, monitor] as any[], open = [1, 2] } = {}) {
    return startBrowser({
      local: {
        displayWindows: windows(3, 2),
        displayProfiles: profiles({ autoSwitch }),
        projectorWindow: position(1100),
        projectorWindow2: position(1101)
      },
      windows: open.map(index => ({ ...popup(index + 5, index), ...position(1099 + index) })),
      displays: [...displays]
    });
  }

  type Browser = ReturnType<typeof startBrowser>;
  async function connect(browser: Browser, ...displays: any[]) {
    browser.displays.splice(0, browser.displays.length, ...displays);
    browser.listeners.display();
    await settle();
    await settle();
  }
  const suggested = (browser: Browser) => browser.payloads.filter(({ action }) => action === "profileSuggested");

  it("moves, closes and opens the windows of the profile", async () => {
    const browser = start({ displays: [laptop, projector] });
    expect((await browser.send("applyProfile", { id: "church" })).status).toBe(200);
    expect(browser.local.displayProfiles.active).toBe("church");
    expect(browser.local.displayWindows).toEqual(windows(3, 0, 1).map(w => ({ ...w, slide: "s2" })));
    expect(browser.windows.map(w => w.id)).toEqual([6, 100]);
    expect(browser.windows[0].left).toBe(1200);
    expect(browser.created[0]).toMatchObject({ left: 1202, url: expect.stringContaining("index=3") });
    expect(browser.payloads).toContainEqual({
      action: "windowRemoved",
      payload: { id: 7, index: 2, keepSelection: true }
    });
  });

  it("opens no window when nothing is projected", async () => {
    const browser = start({ displays: [laptop, projector], open: [] });
    await browser.send("applyProfile", { id: "church" });
    expect(browser.windows).toEqual([]);
    expect(browser.local.projectorWindow3).toMatchObject(position(1202));
  });

  it("keeps the positions when the saved screen is not connected", async () => {
    const browser = start({ displays: [laptop] });
    await browser.send("applyProfile", { id: "church" });
    expect(browser.windows[0].left).toBe(1100);
  });

  it("shows the missing screen with its windows, a closed window waits there", async () => {
    const browser = start({ displays: [laptop], open: [] });
    await browser.send("applyProfile", { id: "church" });
    const status = await browser.send("getPositionsStatus");
    expect(status).toMatchObject({ modified: false, missingScreens: [{ id: "3" }] });
    expect(status.missingScreens[0].windows.map((w: any) => w.index)).toContain(1);
    expect(status.windows[0].current).toContain("(not connected)");
  });

  it("keeps the missing screen when the profile is updated", async () => {
    const browser = start({ displays: [laptop], open: [] });
    await browser.send("applyProfile", { id: "church" });
    const before = browser.local.displayProfiles.profiles[1];
    await browser.send("saveProfile");
    const { screens, windows: saved } = browser.local.displayProfiles.profiles[1];
    expect(screens.map((s: any) => s.id)).toEqual(["1", "3"]);
    expect(saved[0]).toMatchObject({ bounds: before.windows[0].bounds, screen: before.windows[0].screen });
  });

  it("follows a screen arranged in another place", async () => {
    const moved = { ...projector, bounds: { ...projector.bounds, left: -1280 } };
    const browser = start({ displays: [laptop, moved] });
    await browser.send("applyProfile", { id: "church" });
    expect(browser.windows[0].left).toBe(1200 - 2280);
  });

  it("saves in the active profile, or in a new one", async () => {
    const browser = start();
    expect(await browser.send("getPositionsStatus")).toMatchObject({ canSave: false, modified: false });
    browser.windows[0].left = 1300;
    browser.local.displayWindows[1].name = "Stage";
    expect(await browser.send("getPositionsStatus")).toMatchObject({
      canSave: true,
      canRestore: true,
      settingsChanged: true
    });
    await browser.send("saveProfile", { name: "New" });
    const [home, , created] = browser.local.displayProfiles.profiles;
    expect(browser.local.displayProfiles.active).toBe(created.id);
    expect(home.windows[0].bounds.left).toBe(1100);
    expect(created).toMatchObject({
      name: "New",
      screens: [{ id: "1" }, { id: "2" }],
      windows: [{ bounds: { left: 1300 } }, { name: "Stage" }]
    });
    expect(await browser.send("getPositionsStatus")).toMatchObject({ canSave: false, modified: false });
  });

  it("does not delete the active profile", async () => {
    const browser = start();
    expect((await browser.send("deleteProfile", { id: "home" })).status).toBe(500);
    expect((await browser.send("deleteProfile", { id: "church" })).status).toBe(200);
    expect(browser.local.displayProfiles.profiles.map((p: any) => p.id)).toEqual(["home"]);
  });

  it("asks to switch when the screens of another profile are connected, not after 'x'", async () => {
    const browser = start();
    await connect(browser, laptop, projector);
    expect(suggested(browser)).toEqual([
      { action: "profileSuggested", payload: { id: "church", name: "Church", autoSwitch: false } }
    ]);
    expect(browser.badge.text).toBe("↺");
    expect(browser.local.displayProfiles.active).toBe("home");

    await browser.send("dismissProfileSuggestion", { id: "church" });
    await connect(browser, laptop, projector);
    expect(suggested(browser)).toHaveLength(1);

    await browser.send("applyProfile", { id: "church" });
    expect(browser.badge.text).toBe("");
  });

  it("asks only once when bible.com is loaded", async () => {
    const browser = start({ displays: [laptop, projector] });
    expect(await browser.send("getPageSuggestion")).toMatchObject({ id: "church" });
    expect(await browser.send("getPageSuggestion")).toBeNull();
  });

  it("asks nothing for the screens of the active profile or for unknown ones", async () => {
    const browser = start();
    await connect(browser, monitor, laptop);
    await connect(browser, laptop);
    expect(suggested(browser)).toEqual([]);
  });

  it("switches automatically when the user allowed it", async () => {
    const browser = start({ autoSwitch: true });
    await connect(browser, laptop, projector);
    expect(browser.local.displayProfiles.active).toBe("church");
    expect(suggested(browser)).toEqual([]);
  });

  it("asks instead of losing the settings not saved", async () => {
    const browser = start({ autoSwitch: true });
    browser.local.displayWindows[0].name = "Main";
    await connect(browser, laptop, projector);
    expect(browser.local.displayProfiles.active).toBe("home");
    expect(suggested(browser)).toHaveLength(1);
  });

  it("does not switch when the screens change again meanwhile", async () => {
    const browser = start({ autoSwitch: true });
    browser.displays.splice(0, 2, laptop, projector);
    browser.listeners.display();
    await later();
    await connect(browser, laptop, monitor);
    expect(browser.local.displayProfiles.active).toBe("home");
  });
});

describe("findExtensionWindows", () => {
  it("matches popups by page and index", () => {
    const asTab = { ...popup(3, 1), type: "normal" };
    const other = { id: 4, type: "popup", tabs: [{ url: "https://example.com/?index=1" }] };
    const windows = [popup(1, 1), popup(2, 2), asTab, other, { id: 5, type: "popup" }];
    expect(findExtensionWindows(windows, base, 1).map(w => w.id)).toEqual([1]);
    expect(findExtensionWindows(windows, base, 2).map(w => w.id)).toEqual([2]);
    expect(findExtensionWindows(windows, base).map(w => w.id)).toEqual([1, 2]);
  });
});
