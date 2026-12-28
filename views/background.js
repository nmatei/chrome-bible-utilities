importScripts("common/utilities.js", "common/display-settings.js");

const BIBLE_TABS_URL = ["https://www.bible.com/bible*", "https://www.bible.com/*/bible*"];
const BIBLE_DEFAULT_URL = "https://www.bible.com/bible";

const projectorPage = "views/projector/tab.html";
const settingsPage = "views/settings/options.html";

const projectorStorageKey = "projectorWindow";
const settingsStorageKey = "settingsWindow";
const projectorWindows = [projectorStorageKey, projectorStorageKey + "2"];
const allWindows = [...projectorWindows, settingsStorageKey];
const savedPositionsKey = "savedWindowPositions";

const postCreateWindowStates = ["maximized", "fullscreen"];
const ignoreCreateWindowStates = [...postCreateWindowStates, "minimized"];

// Remember the last bible.com page the user had open, so the toolbar popup
// can reopen exactly that page (see views/popup/popup.js).
function trackBibleUrl(url) {
  if (url && BIBLE_TABS_URL.some(pattern => url.match(pattern))) {
    chrome.storage.sync.set({ lastBibleUrl: url });
  }
}

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  // changeInfo.url also fires on bible.com SPA navigations
  if (changeInfo.url) {
    trackBibleUrl(changeInfo.url);
  }
});

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  try {
    const tab = await chrome.tabs.get(tabId);
    trackBibleUrl(tab.url);
  } catch (e) {}
});

chrome.windows.onRemoved.addListener(windowId => {
  // in case window is closed from 'x' button / Alt+F4
  notifyOnWindowRemoved(windowId);
});

chrome.tabs.onRemoved.addListener(() => {
  checkIfLastTabClosed();
});

chrome.windows.onBoundsChanged.addListener(
  debounce(async win => {
    try {
      const updateWin = await changeWindowsBounds(win);
      if (updateWin) {
        const config = checkMinSize(win);
        if (config) {
          await chrome.windows.update(win.id, {
            ...config
          });
        }
      }
    } catch (e) {
      // the window was closed meanwhile (debounced)
    }
  }, 500)
);

async function changeWindowsBounds(win) {
  const ids = await chrome.storage.session.get(allWindows);
  const key = allWindows.find(k => ids[k] === win.id);

  if (key) {
    const settings = await getWindowSettings(key);
    await setWindowSettings(key, {
      ...settings,
      ...win
    });
    if (projectorWindows.includes(key)) {
      // eg. user moved the window back by hand -> no need to restore anymore
      clearReconnectedBadgeIfNotNeeded();
    }
    return true;
  }
}

// ----- saved positions of the projection windows (popup: Save / Restore) -----
// projectorWindow[2] keeps tracking the last position automatically (also when Chrome
// opens the window on another screen because the external screen was not connected yet);
// savedWindowPositions is the position chosen by the user, changed only by "Save".

chrome.runtime.onInstalled.addListener(() => {
  initSavedPositions();
});

// a screen was (re)connected / disconnected, or its resolution / arrangement changed
if (chrome.system && chrome.system.display) {
  chrome.system.display.onDisplayChanged.addListener(debounce(onDisplayChanged, 1500));
}

// current and saved position of each projection window
async function getPositionsSnapshot() {
  const saved = await initSavedPositions();
  const snapshot = {};
  for (const key of projectorWindows) {
    snapshot[key] = { current: await getCurrentBounds(key), saved: pickWindowBounds(saved[key]) };
  }
  return snapshot;
}

// 'x' on the page message: don't ask again while the current and saved positions stay the same
async function dismissRestorePositions() {
  await chrome.storage.session.set({ dismissedRestore: await getPositionsSnapshot() });
  // the message can be visible in more Chrome windows
  await notifyAllWindows({ action: "hideDisplayReconnected" });
}

async function isRestoreDismissed() {
  const { dismissedRestore } = await chrome.storage.session.get("dismissedRestore");
  if (!dismissedRestore) {
    return false;
  }
  const snapshot = await getPositionsSnapshot();
  return projectorWindows.every(key =>
    ["current", "saved"].every(type => !windowBoundsDiffer(snapshot[key][type], dismissedRestore[key][type]))
  );
}

async function onDisplayChanged() {
  const status = await getPositionsStatus();
  if (status.canRestore) {
    await chrome.storage.session.set({ displayReconnected: true });
    await chrome.action.setBadgeBackgroundColor({ color: "#2ca9bc" });
    await chrome.action.setBadgeText({ text: "↺" });
    if (!(await isRestoreDismissed())) {
      await notifyAllWindows({ action: "displayReconnected" });
    }
  } else {
    await clearReconnectedBadge();
  }
}

async function clearReconnectedBadge() {
  await chrome.storage.session.set({ displayReconnected: false });
  await chrome.action.setBadgeText({ text: "" });
}

async function clearReconnectedBadgeIfNotNeeded() {
  const { displayReconnected } = await chrome.storage.session.get("displayReconnected");
  if (displayReconnected) {
    const status = await getPositionsStatus();
    if (!status.canRestore) {
      await clearReconnectedBadge();
    }
  }
}

// first run: the positions already tracked in storage become the saved ones
async function initSavedPositions() {
  await localDataReady;
  const data = await chrome.storage.local.get([savedPositionsKey, ...projectorWindows]);
  if (data[savedPositionsKey]) {
    return data[savedPositionsKey];
  }
  const saved = { savedAt: Date.now() };
  projectorWindows.forEach(key => {
    const bounds = pickWindowBounds(data[key]);
    if (bounds) {
      saved[key] = bounds;
    }
  });
  await chrome.storage.local.set({ [savedPositionsKey]: saved });
  return saved;
}

// position of the open window, or the last one tracked in storage
async function getCurrentBounds(key) {
  const { win, settings } = await getWindowByKey(key);
  return pickWindowBounds(win) || pickWindowBounds(settings);
}

async function getDisplays() {
  try {
    return await chrome.system.display.getInfo();
  } catch (e) {
    return [];
  }
}

async function getScreenLabels() {
  const { screenLabels } = await chrome.storage.local.get("screenLabels");
  return screenLabels || {};
}

// the screen of a window: {id, name, number}, number only when the screen is connected
function getWindowScreen(bounds, displays, described) {
  const display = findWindowDisplay(bounds, displays);
  return display ? described[displays.indexOf(display)] : null;
}

async function getPositionsStatus() {
  const saved = await initSavedPositions();
  const displays = await getDisplays();
  const described = describeDisplays(displays, await getScreenLabels());
  const { displayReconnected } = await chrome.storage.session.get("displayReconnected");
  let canSave = false;
  let canRestore = false;
  const windows = [];
  for (const [i, key] of projectorWindows.entries()) {
    const { win, settings } = await getWindowByKey(key);
    const current = pickWindowBounds(win) || pickWindowBounds(settings);
    const savedBounds = saved[key];
    const savedOnDisplay = !!savedBounds && isOnConnectedDisplay(savedBounds, displays);
    const changed = !!current && windowBoundsDiffer(current, savedBounds);
    if (changed) {
      canSave = true;
      if (savedOnDisplay) {
        canRestore = true;
      }
    }
    let savedScreen = savedBounds ? getWindowScreen(savedBounds, displays, described) : null;
    if (!savedScreen && saved.screens && saved.screens[key]) {
      // saved on a screen that is not connected now -> name remembered on save
      savedScreen = { name: saved.screens[key].name };
    }
    const currentScreen = current ? getWindowScreen(current, displays, described) : null;
    windows.push({
      index: i + 1,
      open: !!win,
      changed,
      current: current ? formatWindowPosition(current, currentScreen) : null,
      saved: savedBounds ? formatWindowPosition(savedBounds, savedScreen) : null,
      savedOnDisplay,
      // short info on the popup buttons: state + screen {number, name}
      currentInfo: current ? { state: current.state || "normal", screen: currentScreen } : null,
      savedInfo: savedBounds ? { state: savedBounds.state || "normal", screen: savedScreen } : null
    });
  }
  return {
    canSave,
    canRestore,
    reconnected: !!displayReconnected && canRestore,
    windows
  };
}

async function saveWindowPositions() {
  const displays = await getDisplays();
  const described = describeDisplays(displays, await getScreenLabels());
  const saved = { savedAt: Date.now(), screens: {} };
  for (const key of projectorWindows) {
    const bounds = await getCurrentBounds(key);
    if (bounds) {
      saved[key] = bounds;
      const screen = getWindowScreen(bounds, displays, described);
      if (screen) {
        // to name the screen also when it is not connected
        saved.screens[key] = { id: screen.id, name: screen.name };
      }
    }
  }
  await localDataReady;
  await chrome.storage.local.set({ [savedPositionsKey]: saved });
  await chrome.storage.session.remove("dismissedRestore");
  await clearReconnectedBadge();
}

// chrome.windows.update resolves before the window is really changed: on macOS Chrome
// already reports the new state while leaving / entering fullscreen is still animated (~1s),
// and a move or a new state sent meanwhile is ignored. So wait, check and retry.
const windowAnimationDelay = 1200;

function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function waitForWindow(id, isReady, timeout = 2000) {
  const end = Date.now() + timeout;
  let win = await chrome.windows.get(id);
  while (!isReady(win) && Date.now() < end) {
    await wait(150);
    win = await chrome.windows.get(id);
  }
  return win;
}

async function setWindowState(id, state) {
  let win;
  for (let attempt = 0; attempt < 3; attempt++) {
    await chrome.windows.update(id, { state });
    win = await waitForWindow(id, w => w.state === state);
    if (win.state === state) {
      break;
    }
  }
  if (postCreateWindowStates.includes(state) || state === "normal") {
    // let the (fullscreen) animation end before the next change
    await wait(windowAnimationDelay);
  }
  return win;
}

// moves an open window to the given bounds ({left, top, width, height, state})
async function moveWindow(id, bounds, displays) {
  const { state, ...position } = bounds;
  const targetDisplay = findWindowDisplay(bounds, displays);
  let win = await chrome.windows.get(id);
  if (win.state !== "normal") {
    // a fullscreen / maximized window can't be moved
    win = await setWindowState(id, "normal");
  }

  const fillsDisplay = postCreateWindowStates.includes(state);
  // fullscreen / maximized: saved bounds are the whole display (macOS shrinks them, eg. menu bar),
  // so only move a normal size window to that display, the state makes it fill the display
  const target = fillsDisplay && targetDisplay ? centerOnDisplay(win, targetDisplay) : position;
  const isMoved = w =>
    fillsDisplay
      ? findWindowDisplay(w, displays) === targetDisplay
      : !windowBoundsDiffer(pickWindowBounds(w), { ...position, state: "normal" }, 10);

  for (let attempt = 0; attempt < 3 && !isMoved(win); attempt++) {
    await chrome.windows.update(id, target);
    win = await waitForWindow(id, isMoved, 1000);
  }

  if (fillsDisplay) {
    await setWindowState(id, state);
  }
}

async function restoreWindowPositions() {
  const saved = await initSavedPositions();
  const displays = await getDisplays();
  for (const key of projectorWindows) {
    const bounds = saved[key];
    if (!bounds || !isOnConnectedDisplay(bounds, displays)) {
      continue;
    }
    const { win, settings } = await getWindowByKey(key);
    // next time the window is created, it opens at the saved position
    await setWindowSettings(key, {
      ...settings,
      ...bounds
    });
    if (win) {
      try {
        await moveWindow(win.id, bounds, displays);
      } catch (e) {
        console.warn("could not restore window position", key, e);
      }
    }
  }
  await chrome.storage.session.remove("dismissedRestore");
  await clearReconnectedBadge();
}

// https://stackoverflow.com/questions/11555051/chrome-extension-update-notification
// chrome.runtime.onInstalled.addListener(details => {
//   const version = chrome.runtime.getManifest().version;
//   setTimeout(async () => {
//     await notifyAllWindows({
//       action: "install",
//       payload: {
//         reason: details.reason,
//         previousVersion: details.previousVersion,
//         version: version
//       }
//     });
//   }, 5000);
// });

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  switch (request.action) {
    case "createTab": {
      const index = request.payload.index || 1;
      const key = projectorStorageKey + (index === 1 ? "" : index);
      getWindow(key, settings => createProjectorTab(settings, index)).then(
        win => sendResponse({ status: 200, id: win.id }),
        error => sendResponse({ status: 500, error: error.message })
      );
      return true;
    }
    case "focusTab": {
      const id = request.payload.id;
      chrome.windows
        .update(id, { focused: true })
        .then(async win => {
          const config = checkMinSize(win);
          if (config) {
            await chrome.windows.update(id, config);
          }
          sendResponse({ status: 200 });
        })
        .catch(e => sendResponse({ status: 404, error: e.message }));
      return true;
    }
    case "openBibleAndProjector": {
      // Runs the whole sequence in the service worker so it isn't interrupted
      // when the toolbar popup closes (focusing another window dismisses it).
      openBibleAndProjector(request.payload && request.payload.targets).then(
        () => sendResponse({ status: 200 }),
        error => sendResponse({ status: 500, error: error.message })
      );
      return true;
    }
    case "getPositionsStatus": {
      getPositionsStatus().then(sendResponse, error => {
        sendResponse({ status: 500, error: error.message });
      });
      return true;
    }
    case "saveWindowPositions": {
      saveWindowPositions().then(
        () => sendResponse({ status: 200 }),
        error => sendResponse({ status: 500, error: error.message })
      );
      return true;
    }
    case "restoreWindowPositions": {
      restoreWindowPositions().then(
        () => sendResponse({ status: 200 }),
        error => sendResponse({ status: 500, error: error.message })
      );
      return true;
    }
    case "dismissRestorePositions": {
      dismissRestorePositions().then(
        () => sendResponse({ status: 200 }),
        error => sendResponse({ status: 500, error: error.message })
      );
      return true;
    }
    case "fullscreen": {
      const index = request.payload.index || 1;
      const key = projectorStorageKey + (index === 1 ? "" : index);
      getWindowByKey(key)
        .then(async ({ win }) => {
          if (!win) {
            sendResponse({ status: 404 });
            return;
          }
          await chrome.windows.update(win.id, {
            state: win.state === "fullscreen" ? "normal" : "fullscreen"
          });
          sendResponse({ status: 200 });
        })
        .catch(e => sendResponse({ status: 404, error: e.message }));
      return true;
    }
    case "createSettingsTab": {
      getWindow(settingsStorageKey, createSettingsTab)
        .then(async win => {
          await chrome.windows.update(win.id, { focused: true });
          sendResponse({
            status: 200,
            id: win.id
          });
        })
        .catch(e => sendResponse({ status: 404, error: e.message }));
      return true;
    }
    case "closeSettingsTab": {
      closeSettingsWindow().then(() => {
        sendResponse({ status: 200 });
      });
      return true;
    }
    case "backgroundSleep": {
      setTimeout(() => {
        sendResponse({ status: 200 });
      }, request.payload);
      return true;
    }
    case "showReleaseNotes": {
      chrome.tabs.create({
        url: "https://nmatei.github.io/chrome-bible-utilities/release-notes"
      });
      sendResponse({ status: 200 });
      break;
    }
    case "versesProjected": {
      // sent only by bible.com (this extension's content script): external updateText / updateFrame never reach here
      request.payload.forEach(payload => {
        externalPorts.forEach(port => {
          try {
            port.postMessage({ action: "verse", payload });
          } catch (e) {
            externalPorts.delete(port);
          }
        });
      });
      sendResponse({ status: 200 });
      break;
    }
    case "updateSlideSelection": {
      const { windowIndex } = request.payload;
      const key = projectorStorageKey + (windowIndex === 1 ? "" : windowIndex);

      getWindowByKey(key)
        .then(async ({ win }) => {
          if (!win) {
            sendResponse({
              status: 404,
              error: "Window not found"
            });
            return;
          }

          if (!win.tabs || !win.tabs[0]) {
            sendResponse({
              status: 404,
              error: "No tabs in window"
            });
            return;
          }

          chrome.tabs
            .sendMessage(win.tabs[0].id, {
              action: "slideSelectionChanged",
              payload: request.payload
            })
            .then(() => {
              sendResponse({ status: 200 });
            })
            .catch(error => {
              sendResponse({ status: 500, error: error.message });
            });
        })
        .catch(error => {
          sendResponse({ status: 500, error: error.message });
        });
      return true;
    }
  }
});

// Allow external extensions to project (updateText / updateFrame).
// Handled here (not in the projector page) so a missing projection window can be opened first.
chrome.runtime.onMessageExternal.addListener((request, sender, sendResponse) => {
  switch (request.action) {
    case "updateText":
    case "updateFrame": {
      projectExternal(request.action, request.payload || {}).then(sendResponse, error => {
        sendResponse({
          status: 500,
          error: error.message
        });
      });
      return true;
    }
    case "getVerses":
    case "projectVerses": {
      versesExternal(request.action, request.payload || {}).then(sendResponse, error => {
        sendResponse({
          status: 500,
          error: error.message
        });
      });
      return true;
    }
    case "help": {
      sendResponse(getExternalHelp());
      break;
    }
    default: {
      sendResponse({
        status: 403,
        error: "Action not allowed from external extensions",
        hint: 'Send action: "help" for available commands'
      });
    }
  }
});

// Other extensions connect (chrome.runtime.connect(extensionId)) to hear the verses bible.com projects:
//   { action: "verse", payload: { index, reference, text } } per window (see "versesProjected").
// No externally_connectable in manifest.json, so every extension may connect (and no web page).
const externalPorts = new Set();
chrome.runtime.onConnectExternal.addListener(port => {
  externalPorts.add(port);
  port.onDisconnect.addListener(() => externalPorts.delete(port));
});

async function projectExternal(action, payload) {
  const { index } = payload;
  if (typeof index !== "undefined" && index !== 1 && index !== 2) {
    return { status: 400, error: "Invalid index. Use 1 or 2 (or omit it for all enabled windows)" };
  }
  if (action === "updateFrame" && payload.url && !getSafeFrameUrl(payload.url)) {
    return {
      status: 400,
      error: "Invalid url. Only https:// (or http://localhost) urls without credentials are allowed"
    };
  }

  const displaySettings = await getDisplaySettings();
  const enabled = [1, 2].filter(idx => displaySettings[idx - 1] !== 0);
  const targets = index ? [index] : enabled.length ? enabled : [1];
  // nothing to show (eg. remove external page) -> don't open new windows for it
  const canOpen = action === "updateText" || !!payload.url;

  const responses = [];
  for (const idx of targets) {
    const key = projectorStorageKey + (idx === 1 ? "" : idx);
    let { win, duplicates } = await getWindowByKey(key);
    await closeWindows(duplicates);
    if (!win) {
      if (!canOpen) {
        continue;
      }
      if (!enabled.includes(idx) && !(idx === 1 && !enabled.length)) {
        responses.push({ status: 404, error: `Window ${idx} is disabled in projector settings` });
        continue;
      }
      await openBibleTabInBackground();
      win = await getWindow(key, settings => createProjectorTab(settings, idx));
    }
    const tab = win.tabs && win.tabs[0];
    if (!tab) {
      responses.push({ status: 404, error: `No tab in window ${idx}` });
      continue;
    }
    responses.push(await sendToTab(tab.id, { action, payload: { ...payload, index: idx } }));
  }

  return responses.find(r => !r || r.status !== 200) || responses[0] || { status: 200 };
}

// getVerses / projectVerses are resolved by the bible.com tab (books of its version, verses from the bible.com API,
//   and for projectVerses: open the chapter, select & project the verses like a pinned reference)
async function versesExternal(action, payload) {
  const { reference, index, version } = payload;
  if (typeof reference !== "string" || !reference.trim()) {
    return {
      status: 400,
      error: 'Missing reference, eg. { reference: "John 3:16-18" }'
    };
  }
  const project = action === "projectVerses";
  if (project) {
    if (typeof index !== "undefined" && index !== 1 && index !== 2) {
      return {
        status: 400,
        error: "Invalid index. Use 1 or 2 (or omit it for all enabled windows)"
      };
    }
    const displaySettings = await getDisplaySettings();
    if (index && displaySettings[index - 1] === 0) {
      return {
        status: 404,
        error: `Window ${index} is disabled in projector settings`
      };
    }
  } else if (typeof version !== "undefined" && !(parseInt(version) > 0)) {
    return {
      status: 400,
      error: "Invalid version. Use a bible.com version id (eg. 111 for NIV)"
    };
  }

  await openBibleTabInBackground();
  const tabs = await getBibleTabs();
  const tab = tabs.find(t => t.active) || tabs[0];
  if (!tab) {
    return {
      status: 500,
      error: "bible.com tab could not be opened"
    };
  }
  // a just opened bible.com tab needs a few seconds to load (and cache the books)
  return sendToTab(
    tab.id,
    {
      action: "externalVerses",
      payload: {
        reference: reference.trim(),
        project,
        index,
        version
      }
    },
    75
  );
}

// a just created projector window (or bible.com tab) may not listen yet -> retry for a few seconds
async function sendToTab(tabId, message, retries = 20) {
  try {
    const response = await chrome.tabs.sendMessage(tabId, message);
    if (typeof response === "undefined") {
      // tab is loaded, but its listener is not registered yet
      throw new Error("No response from tab");
    }
    return response;
  } catch (e) {
    if (retries <= 0) {
      return { status: 500, error: e.message };
    }
    await new Promise(resolve => setTimeout(resolve, 200));
    return sendToTab(tabId, message, retries - 1);
  }
}

function getExternalHelp() {
  return {
    status: 200,
    availableActions: {
      updateText: {
        description: "Update the projection window content",
        payload: {
          index: "number (optional) - Window index (1 or 2). If omitted, updates all enabled windows",
          text: "string (required) - Content to display",
          markdown: "boolean (optional) - Parse text as Markdown. Supports tables, lists, checkboxes, etc.",
          nonBreakingHyphens: "boolean (optional) - Replace hyphens with non-breaking hyphens in text nodes"
        },
        notes: [
          "The projection window is opened if it is not already (only windows enabled in projector settings)",
          "Use .singlelines class on container for non-wrapping paragraphs that auto-fit screen width",
          "Double spaces are preserved in markdown mode",
          "Removes the external page shown with updateFrame"
        ]
      },
      updateFrame: {
        description: "Show an external web page (full size iframe) in the projection window",
        payload: {
          index: "number (optional) - Window index (1 or 2). If omitted, updates all enabled windows",
          url: "string (required) - https:// url (or http://localhost). Empty string removes the page"
        },
        notes: [
          "The projection window is opened if it is not already (only windows enabled in projector settings)",
          "The page is cross-origin: it can't read anything from the projector window",
          "Sites that block framing (X-Frame-Options / frame-ancestors) can't be displayed",
          "Any updateText (verse selection, ESC) replaces the external page"
        ]
      },
      getVerses: {
        description: "Get the text of a Bible reference (nothing is projected)",
        payload: {
          reference:
            'string (required) - eg. "John 3:16-18", "JHN 3:16" or a chapter "Psalm 23". Book name in the bible.com language or USFM code',
          version:
            "number (optional) - bible.com version id (eg. 111 for NIV). Defaults to the version open on bible.com"
        },
        response: "{ status, reference, usfm, version: { id, name }, verses: [{ verse, text }], text }",
        notes: [
          "bible.com is opened in background if no bible.com tab is open",
          "status 400 for an invalid reference format, 422 when the book, chapter or verse does not exist"
        ]
      },
      projectVerses: {
        description: "Open a Bible reference on bible.com and project it (only if the reference is valid)",
        payload: {
          reference: 'string (required) - eg. "John 3:16-18" or "JHN 3:16" (a verse is required)',
          index: "number (optional) - Window index (1 or 2). If omitted, projects to all enabled windows"
        },
        response: "same as getVerses (the verses of the primary version)",
        notes: [
          "Uses the versions open on bible.com (parallel version included), like a pinned reference",
          "Responds when the reference is valid and the projection started",
          "Nothing is projected for an invalid reference (status 400 / 422)"
        ]
      }
    },
    connect: {
      description:
        "chrome.runtime.connect(extensionId) to hear what bible.com projects: the port gets one message per window that changed",
      messages: {
        verse: {
          description:
            "Verses projected (or cleared) from bible.com: a verse click, arrows, ESC, a pinned reference or projectVerses (not updateText / updateFrame)",
          message: '{ action: "verse", payload: { index, reference, text } }',
          payload: {
            index: "number - Window index (1 or 2)",
            reference:
              'string | null - The reference in the window header as plain text, eg. "VDC Ioan 3:16-18" (null when cleared)',
            text: 'string - The verses as plain text, one verse per line, without verse numbers ("" when cleared)'
          }
        }
      },
      notes: [
        "The connection closes when this extension's service worker stops (eg. idle): connect again on port.onDisconnect"
      ]
    },
    statusCodes: {
      200: "Done",
      400: "Invalid payload (eg. url, index or reference format not allowed)",
      403: "Action not allowed",
      404: "Window is disabled in projector settings",
      422: "Reference not found (book, chapter or verse)",
      500: "Projection window did not respond"
    }
  };
}

// Window positions and display settings depend on the screens of each computer -> storage.local.
// Until 2.24 they were in storage.sync: copy the ones missing here, without changing sync
// (other computers with the same account may not have copied theirs yet).
const localDataReady = copySyncedData();

async function copySyncedData() {
  try {
    const keys = [...allWindows, savedPositionsKey, "displaySettings"];
    const local = await chrome.storage.local.get(keys);
    const missing = keys.filter(key => !local[key]);
    if (!missing.length) {
      return;
    }
    const synced = await chrome.storage.sync.get(missing);
    for (const key of allWindows) {
      if (synced[key]) {
        const { id, tabs, ...position } = synced[key];
        synced[key] = position;
      }
    }
    await chrome.storage.local.set(synced);
  } catch (e) {
    console.warn("could not copy the synced data", e); // tried again when the service worker restarts
  }
}

async function getWindowSettings(key) {
  await localDataReady;
  const result = await chrome.storage.local.get(key);
  return result[key];
}

// position, size and state, kept after Chrome restarts (the window id is not, see getWindowId)
async function setWindowSettings(key, settings) {
  const { id, tabs, ...bounds } = settings;
  await localDataReady;
  await chrome.storage.local.set({
    [key]: {
      ...bounds,
      ...checkMinSize(bounds)
    }
  });
}

// A window id is valid only in this browser, until it restarts -> storage.session.
async function getWindowId(key) {
  const result = await chrome.storage.session.get(key);
  return result[key];
}

async function setWindowId(key, id) {
  if (id) {
    await chrome.storage.session.set({ [key]: id });
  } else {
    await chrome.storage.session.remove(key);
  }
}

function getWinMinSize() {
  return {
    width: 300,
    height: 200
  };
}

function getWinDefaultSize() {
  return {
    width: 850,
    height: 800,
    top: 200,
    left: 150
  };
}

function createWindow(config) {
  return chrome.windows.create({
    ...getWinDefaultSize(),
    type: "popup",
    ...config
  });
}

// The open windows are the source of truth, the stored id only tells which one to use
// when more are open for the same key (the others are returned as duplicates).
async function getWindowByKey(key) {
  const [settings, id, windows] = await Promise.all([
    getWindowSettings(key),
    getWindowId(key),
    chrome.windows.getAll({ populate: true })
  ]);
  const index = projectorWindows.indexOf(key) + 1;
  const page = chrome.runtime.getURL(index ? projectorPage : settingsPage);
  const found = findExtensionWindows(windows, page, index);
  const win = found.find(w => w.id === id) || found[0];
  if (win && win.id !== id) {
    await setWindowId(key, win.id);
  }
  return {
    settings,
    win,
    duplicates: found.filter(w => w !== win)
  };
}

const pendingRuns = {};

// requests received while the same thing is already running wait for its result
function runOnce(key, fn) {
  if (!pendingRuns[key]) {
    pendingRuns[key] = fn().finally(() => {
      delete pendingRuns[key];
    });
  }
  return pendingRuns[key];
}

// The window of the given key, created when it's not open. Only one at a time for each key:
// two requests at once (eg. from more norless.com pages) would open two windows.
function getWindow(key, createWindowFn) {
  return runOnce(key, () => findOrCreateWindow(key, createWindowFn));
}

async function findOrCreateWindow(key, createWindowFn) {
  let { win, settings, duplicates } = await getWindowByKey(key);
  await closeWindows(duplicates);

  if (win) {
    await wait(100);
    return win;
  }

  const createSettings = mapWindowsSettings(settings);
  try {
    win = await createWindowFn(createSettings);
  } catch (er) {
    // fix causes:
    //  - Error: Invalid value for bounds. Bounds must be at least 50% within visible screen space
    win = await createWindowFn({});
  }
  await setWindowId(key, win.id);
  if (settings && postCreateWindowStates.includes(settings.state)) {
    await chrome.windows.update(win.id, {
      state: settings.state
    });
  }
  // TODO find best solution for this timeout:
  //  tmp: simulate onload right after window is created
  await wait(500);
  return win;
}

function mapWindowsSettings(settings = {}) {
  // exclude not allowed props
  const { id, alwaysOnTop, state, ...createSettings } = settings;
  if (!ignoreCreateWindowStates.includes(state)) {
    createSettings.state = state;
  }
  return createSettings;
}

function createProjectorTab(settings = {}, index = 1) {
  const url = chrome.runtime.getURL(projectorPage) + `?index=${index}`;
  return createWindow({
    url,
    ...settings
  });
}

// Focus an existing bible.com tab, or open one (reusing the last page the user
// had open). Mirrors the "Open bible.com" popup button.
async function focusBibleTab() {
  const tabs = await chrome.tabs.query({ url: BIBLE_TABS_URL });
  if (tabs.length) {
    const tab = tabs.find(t => t.active) || tabs[0];
    await chrome.tabs.update(tab.id, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true });
  } else {
    const { lastBibleUrl } = await chrome.storage.sync.get("lastBibleUrl");
    await chrome.tabs.create({
      url: lastBibleUrl || BIBLE_DEFAULT_URL
    });
  }
}

// Like focusBibleTab, but without focus: only opens bible.com (last page) when no tab is open.
// Needed next to a projector window opened from outside, also because
// checkIfLastTabClosed closes the projector windows when there is no bible.com tab.
function openBibleTabInBackground() {
  return runOnce("bibleTab", createBibleTabIfMissing);
}

async function createBibleTabIfMissing() {
  const tabs = await getBibleTabs();
  if (tabs.length) {
    return;
  }
  const { lastBibleUrl } = await chrome.storage.sync.get("lastBibleUrl");
  const url = lastBibleUrl || BIBLE_DEFAULT_URL;
  const normalWindows = await chrome.windows.getAll({ windowTypes: ["normal"] });
  if (normalWindows.length) {
    await chrome.tabs.create({ url, active: false, windowId: normalWindows[0].id });
  } else {
    await chrome.windows.create({ url, focused: false, type: "normal" });
  }
  // a new tab has only a pendingUrl at first: wait until it's found, or the next request opens another one
  for (let i = 0; i < 20 && !(await getBibleTabs()).length; i++) {
    await wait(100);
  }
}

// Open/focus the main bible.com page, bring the projection window(s) for the
// given displays to the front, then focus bible.com again at the end so the
// user lands back on the control page ready to type.
async function openBibleAndProjector(targets) {
  await focusBibleTab();
  const indexes = targets && targets.length ? targets : [1];
  for (const index of indexes) {
    const key = projectorStorageKey + (index === 1 ? "" : index);
    const win = await getWindow(key, settings => createProjectorTab(settings, index));
    try {
      await chrome.windows.update(win.id, { focused: true });
    } catch (e) {
      // the window was closed meanwhile
    }
  }
  await focusBibleTab();
}

function createSettingsTab(settings = {}) {
  return createWindow({
    url: chrome.runtime.getURL(settingsPage),
    width: 700,
    height: 650,
    ...settings
  });
}

async function notifyAllWindows(message) {
  const tabs = await getBibleTabs();
  tabs.forEach(tab => {
    chrome.tabs.sendMessage(tab.id, message);
  });
}

// closes a window, ignoring the error when it is already closed (stale id from storage)
async function removeWindow(id) {
  try {
    await chrome.windows.remove(id);
  } catch (e) {}
}

// forget the id of a closed window (projectors + settings), keep its bounds
async function notifyRemoved(windowId, key) {
  if ((await getWindowId(key)) === windowId) {
    await setWindowId(key, null);

    const index = projectorWindows.indexOf(key) + 1;
    if (index) {
      await notifyAllWindows({
        action: "windowRemoved",
        payload: {
          id: windowId,
          index
        }
      });
    }
  }
}

async function notifyOnWindowRemoved(windowId) {
  for (const key of allWindows) {
    await notifyRemoved(windowId, key);
  }
}

async function closeWindows(windows) {
  for (const win of windows) {
    await removeWindow(win.id);
  }
}

async function closeWindowByKey(key) {
  const { win, duplicates } = await getWindowByKey(key);
  if (win) {
    await setWindowId(key, null);
    await closeWindows([win, ...duplicates]);
  }
}

async function closeSettingsWindow() {
  await closeWindowByKey(settingsStorageKey);
}

/**
 * wait until is removed then do tabs.query
 * to see if we should also close projector window (if is last)
 */
function checkIfLastTabClosed() {
  setTimeout(async () => {
    const tabs = await getBibleTabs();
    if (!tabs.length) {
      for (const key of allWindows) {
        await closeWindowByKey(key);
      }
    } else {
      console.info("There are %d tabs opened", tabs.length, tabs);
    }
  }, 100);
}

function checkMinSize(win) {
  const minSize = getWinMinSize();
  let defaultSize = getWinDefaultSize();
  const config = {};
  if (win.height < minSize.height) {
    config.height = minSize.height;
    if (win.top > 700) {
      config.top = defaultSize.top;
      config.left = defaultSize.left;
    }
  }
  if (win.width < minSize.width) {
    config.width = minSize.width;
  }

  return Object.keys(config).length ? config : null;
}

function getBibleTabs() {
  return chrome.tabs.query({
    url: BIBLE_TABS_URL
  });
}
