import { readFileSync } from "fs";
import { join } from "path";
import * as vm from "vm";
import { findExtensionWindows } from "../../views/common/utilities";

const base = "chrome-extension://id/views/projector/tab.html";
const views = join(__dirname, "../../views");
const sources = ["common/utilities.js", "common/display-settings.js", "background.js"].map(file =>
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
  tabs = [bibleTab] as any[]
} = {}) {
  const listeners: Record<string, Function> = {};
  const event = (name: string) => ({ addListener: (fn: Function) => (listeners[name] = fn) });
  const created: any[] = [];
  let nextId = 100;
  let failures = 0;
  const chrome = {
    storage: { sync: storageArea(sync), session: storageArea(session), local: storageArea(local) },
    runtime: {
      getURL: (path: string) => `chrome-extension://id/${path}`,
      onInstalled: event("installed"),
      onMessage: event("message"),
      onMessageExternal: event("external"),
      onConnectExternal: event("connect")
    },
    action: { setBadgeText: async () => {}, setBadgeBackgroundColor: async () => {} },
    tabs: {
      onUpdated: event("tabUpdated"),
      onActivated: event("tabActivated"),
      onRemoved: event("tabRemoved"),
      query: async () => [...tabs],
      sendMessage: async () => ({ status: 200 }),
      create: async (tab: any) => {
        await later();
        tabs.push(tab);
      }
    },
    windows: {
      onRemoved: event("windowRemoved"),
      onBoundsChanged: event("bounds"),
      getAll: async () => [{ id: 1, type: "normal", tabs: [] }, ...windows],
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
    expect(local).toEqual({
      displaySettings: [1, 2],
      projectorWindow: bounds,
      projectorWindow2: { ...bounds, left: 50 },
      savedWindowPositions: saved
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
