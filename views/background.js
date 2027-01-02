importScripts("common/utilities.js", "common/display-settings.js", "common/profiles.js");

const BIBLE_TABS_URL = ["https://www.bible.com/bible*", "https://www.bible.com/*/bible*"];
const BIBLE_DEFAULT_URL = "https://www.bible.com/bible";

const projectorPage = "views/projector/tab.html";
const settingsPage = "views/settings/options.html";
const displaysPage = "views/displays/displays.html";
const identifyPage = "views/displays/identify.html";

const projectorStorageKey = "projectorWindow";
const settingsStorageKey = "settingsWindow";
const displaysStorageKey = "displaysWindow";
// projectorWindow, projectorWindow2 ... projectorWindow5
const projectorWindows = Array.from({ length: MAX_WINDOWS }, (_, i) => getWindowKey(i + 1));
const allWindows = [...projectorWindows, settingsStorageKey, displaysStorageKey];
const profilesKey = "displayProfiles";

function getWindowKey(index) {
  return projectorStorageKey + (index === 1 ? "" : index);
}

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
  notifyWindowsChanged();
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

// ----- display profiles: windows and their positions (popup, Displays: Save / Restore) -----
// projectorWindow[2-5] keep tracking the last position automatically (also when Chrome opens the window on
// another screen because the external screen was not connected yet) and displayWindows the current settings;
// the active profile is what the user chose to keep, changed only by "Save".

// a screen was (re)connected / disconnected, or its resolution / arrangement changed
if (chrome.system && chrome.system.display) {
  let changes = 0;
  const checkScreens = debounce(change => onDisplayChanged(() => change === changes), 1500);
  chrome.system.display.onDisplayChanged.addListener(() => checkScreens(++changes));
}

// the computer can be opened directly where other screens are connected
chrome.runtime.onStartup.addListener(() => {
  suggestProfile();
});

async function getProfiles() {
  await localDataReady;
  const data = (await chrome.storage.local.get(profilesKey))[profilesKey];
  if (data && data.profiles && data.profiles.length) {
    const active = data.profiles.some(({ id }) => id === data.active) ? data.active : data.profiles[0].id;
    return { ...data, active };
  }
  const profile = { ...createProfile("Default"), windows: await getDisplayWindows() };
  return { active: profile.id, profiles: [profile] };
}

function createProfile(name) {
  return { id: createProfileId(), name, autoSwitch: false, savedAt: Date.now(), screens: null, windows: [] };
}

async function saveProfiles(data) {
  await chrome.storage.local.set({ [profilesKey]: data });
}

function getActiveProfile({ active, profiles }) {
  return profiles.find(({ id }) => id === active);
}

let profilesQueue = Promise.resolve();

// the changes of the profiles run one after another
function queueProfiles(fn) {
  const result = profilesQueue.then(fn);
  profilesQueue = result.catch(() => {});
  return result;
}

// saved position of each window, on the screens connected now: { index: bounds }
function getSavedBounds(profile, screens) {
  return Object.fromEntries(
    profile.windows.map(win => [win.index, pickWindowBounds(adaptBounds(win.bounds, win.screen, screens))])
  );
}

async function getConnectedScreens() {
  const displays = await getDisplays();
  const labels = await getScreenLabels();
  return { displays, screens: getScreensInfo(displays, labels), described: describeDisplays(displays, labels) };
}

// current and saved position of each projection window
async function getPositionsSnapshot() {
  const profile = getActiveProfile(await getProfiles());
  const { screens } = await getConnectedScreens();
  const saved = getSavedBounds(profile, screens);
  const snapshot = {};
  for (const [i, key] of projectorWindows.entries()) {
    snapshot[key] = { current: await getCurrentBounds(key), saved: saved[i + 1] || null };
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
    ["current", "saved"].every(type => !windowBoundsDiffer(snapshot[key][type], dismissedRestore[key]?.[type]))
  );
}

async function onDisplayChanged(isLastChange) {
  if (await suggestProfile(isLastChange)) {
    return;
  }
  const status = await getPositionsStatus();
  if (status.canRestore) {
    await showBadge();
    if (!(await isRestoreDismissed())) {
      await notifyAllWindows({ action: "displayReconnected" });
    }
  } else {
    await clearReconnectedBadge();
  }
}

async function showBadge() {
  await chrome.storage.session.set({ displayReconnected: true });
  await chrome.action.setBadgeBackgroundColor({ color: "#2ca9bc" });
  await chrome.action.setBadgeText({ text: "↺" });
}

async function clearReconnectedBadge() {
  await chrome.storage.session.set({ displayReconnected: false });
  await chrome.action.setBadgeText({ text: "" });
}

async function clearReconnectedBadgeIfNotNeeded() {
  const { displayReconnected } = await chrome.storage.session.get("displayReconnected");
  if (displayReconnected) {
    const status = await getPositionsStatus();
    if (!status.canRestore && !status.suggestion) {
      await clearReconnectedBadge();
    }
  }
}

// a profile that switches automatically waits: a screen can disconnect only for a moment
const autoSwitchDelay = 5000;

/**
 * When the connected screens are the ones of another profile: ask to switch to it, or switch (autoSwitch).
 * @param {function(): boolean} isLastChange - false when the screens changed again meanwhile
 * @returns {Promise<Boolean>} true when there is such a profile
 */
async function suggestProfile(isLastChange = () => true) {
  const { suggestion, settingsChanged } = await getPositionsStatus();
  if (!suggestion) {
    return false;
  }
  await showBadge();
  if (suggestion.autoSwitch && !settingsChanged) {
    await wait(autoSwitchDelay);
    const status = isLastChange() ? await getPositionsStatus() : {};
    if (status.suggestion && status.suggestion.id === suggestion.id && !status.settingsChanged) {
      await switchProfile(suggestion.id);
    }
    return true;
  }
  const { profileSuggestion } = await chrome.storage.session.get("profileSuggestion");
  if (!(await isSameSuggestion(profileSuggestion, suggestion)) || !profileSuggestion.dismissed) {
    await notifyAllWindows({ action: "profileSuggested", payload: suggestion });
  }
  return true;
}

async function isSameSuggestion(saved, suggestion) {
  const { screens } = await getConnectedScreens();
  return !!saved && saved.id === suggestion.id && matchScreens(saved.screens, screens);
}

// bible.com was loaded: ask only once for the same screens, it can be reloaded many times
async function getPageSuggestion() {
  const { suggestion, settingsChanged } = await getPositionsStatus();
  if (!suggestion || (suggestion.autoSwitch && !settingsChanged)) {
    if (suggestion) {
      suggestProfile();
    }
    return null;
  }
  const { profileSuggestion } = await chrome.storage.session.get("profileSuggestion");
  if (await isSameSuggestion(profileSuggestion, suggestion)) {
    return null;
  }
  await rememberSuggestion(suggestion.id, false);
  return suggestion;
}

async function rememberSuggestion(id, dismissed) {
  const { screens } = await getConnectedScreens();
  await chrome.storage.session.set({ profileSuggestion: { id, screens, dismissed } });
}

// 'x' on the page message: don't ask again for the same profile and screens
async function dismissProfileSuggestion({ id }) {
  await rememberSuggestion(id, true);
  await notifyAllWindows({ action: "hideDisplayReconnected" });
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

// The projection windows (now and saved in the active profile), the profiles and the screens:
// everything shown by the popup and by the Displays page
async function getPositionsStatus() {
  const data = await getProfiles();
  const profile = getActiveProfile(data);
  const { displays, screens, described } = await getConnectedScreens();
  const savedBounds = getSavedBounds(profile, screens);
  const displayWindows = await getDisplayWindows();
  const { displayReconnected } = await chrome.storage.session.get("displayReconnected");
  let positionsChanged = false;
  let canRestore = false;
  const windows = [];
  for (const displayWindow of displayWindows) {
    const { index } = displayWindow;
    const { win, settings } = await getWindowByKey(getWindowKey(index));
    const current = pickWindowBounds(win) || pickWindowBounds(settings);
    const saved = savedBounds[index] || null;
    const savedOnDisplay = !!saved && isOnConnectedDisplay(saved, displays);
    const changed = !!current && windowBoundsDiffer(current, saved);
    if (changed) {
      positionsChanged = true;
      if (savedOnDisplay) {
        canRestore = true;
      }
    }
    let savedScreen = saved ? getWindowScreen(saved, displays, described) : null;
    if (saved && !savedScreen) {
      // saved on a screen that is not connected now -> name remembered on save
      const { screen } = profile.windows.find(w => w.index === index);
      savedScreen = screen ? { name: screen.name } : null;
    }
    let currentScreen = current ? getWindowScreen(current, displays, described) : null;
    if (current && !currentScreen && !changed) {
      currentScreen = savedScreen; // closed, waiting for its screen to be connected
    }
    windows.push({
      ...displayWindow,
      open: !!win,
      changed,
      current: current ? formatWindowPosition(current, currentScreen) : null,
      saved: saved ? formatWindowPosition(saved, savedScreen) : null,
      savedOnDisplay,
      bounds: current,
      // short info in the popup and Displays: state + screen {number, name}
      currentInfo: current ? { state: current.state || "normal", screen: currentScreen } : null,
      savedInfo: saved ? { state: saved.state || "normal", screen: savedScreen } : null
    });
  }
  const settingsChanged = windowSettingsDiffer(displayWindows, profile.windows);
  const sameScreens = matchScreens(profile.screens, screens);
  const suggestion = findMatchingProfile(data, screens);
  return {
    // saving also remembers the connected screens
    canSave: positionsChanged || settingsChanged || !sameScreens,
    canRestore,
    settingsChanged,
    modified: positionsChanged || settingsChanged,
    // the active profile was saved for other screens
    otherScreens: !!profile.screens && !sameScreens,
    reconnected: !!displayReconnected && canRestore,
    suggestion: suggestion && { id: suggestion.id, name: suggestion.name, autoSwitch: suggestion.autoSwitch },
    profile: { id: profile.id, name: profile.name },
    profiles: data.profiles.map(({ id, name, autoSwitch, screens: saved }) => ({
      id,
      name,
      autoSwitch,
      matches: matchScreens(saved, screens)
    })),
    displays: displays.map(({ bounds, workArea, isPrimary }, i) => ({
      ...described[i],
      bounds,
      workArea: workArea || bounds,
      isPrimary
    })),
    missingScreens: describeMissingScreens(profile, screens, displayWindows),
    windows
  };
}

// screens of the profile that are not connected now, with the windows saved on them
function describeMissingScreens(profile, screens, displayWindows) {
  const offset = getScreensOffset(profile.screens, screens);
  const move = ({ left, top, ...bounds }) => ({ ...bounds, left: left + offset.left, top: top + offset.top });
  return getMissingScreens(profile.screens, screens).map(({ id, label, isInternal, left, top, width, height }) => {
    const bounds = move({ left, top, width, height });
    return {
      id,
      name: getDisplayName({ id, isInternal, bounds }, { [id]: label }),
      bounds,
      windows: profile.windows
        .filter(win => win.bounds && win.screen && win.screen.id === id)
        .filter(win => displayWindows.some(({ index }) => index === win.index))
        .map(win => ({ index: win.index, bounds: move(win.bounds) }))
    };
  });
}

// the current windows and positions, for a profile (previous: its content until now)
async function getCurrentProfileContent({ windows: previous = [], screens: previousScreens } = {}) {
  const { displays, screens, described } = await getConnectedScreens();
  const windows = [];
  const waiting = []; // screens not connected, that still have windows
  for (const win of await getDisplayWindows()) {
    const old = previous.find(({ index }) => index === win.index) || {};
    const bounds = await getCurrentBounds(getWindowKey(win.index));
    const display = findWindowDisplay(bounds, displays);
    const i = displays.indexOf(display);
    const keepsPosition = !display && (!bounds || !windowBoundsDiffer(bounds, old.bounds));
    if (keepsPosition && old.screen) {
      waiting.push(old.screen.id);
    }
    windows.push({
      ...pickWindowSettings(win),
      bounds: bounds || old.bounds || null,
      // name: to show it also when the screen is not connected
      screen: display ? { ...screens[i], name: described[i].name } : (keepsPosition && old.screen) || null
    });
  }
  // a screen only disconnected now stays in the profile; with other screens connected, the profile is for those
  const missing = getMissingScreens(previousScreens, screens);
  const onlyMissing = !!previousScreens && previousScreens.length - missing.length === screens.length;
  const allScreens = [...screens, ...(onlyMissing ? missing.filter(({ id }) => waiting.includes(id)) : [])];
  return { savedAt: Date.now(), usedAt: Date.now(), screens: allScreens.length ? allScreens : null, windows };
}

async function clearRestoreMessages() {
  await chrome.storage.session.remove("dismissedRestore");
  await clearReconnectedBadgeIfNotNeeded();
  await notifyAllWindows({ action: "hideDisplayReconnected" });
}

/**
 * Save the current windows and positions in the active profile, or in a new one
 * @param {{name?: string}} [payload] - name of the new profile
 */
async function saveProfile({ name } = {}) {
  const data = await getProfiles();
  const profile = name ? createProfile(name) : getActiveProfile(data);
  const saved = { ...profile, ...(await getCurrentProfileContent(name ? {} : profile)) };
  await saveProfiles({
    active: saved.id,
    profiles: name ? [...data.profiles, saved] : data.profiles.map(p => (p.id === saved.id ? saved : p))
  });
  await clearRestoreMessages();
}

/**
 * @param {{id: string, name?: string, autoSwitch?: boolean}} payload
 */
async function updateProfile({ id, name, autoSwitch }) {
  const data = await getProfiles();
  await saveProfiles({
    ...data,
    profiles: data.profiles.map(profile =>
      profile.id === id
        ? { ...profile, name: name || profile.name, autoSwitch: autoSwitch ?? profile.autoSwitch }
        : profile
    )
  });
}

async function deleteProfile({ id }) {
  const data = await getProfiles();
  if (id === data.active) {
    throw new Error("The active profile can't be deleted");
  }
  await saveProfiles({ ...data, profiles: data.profiles.filter(profile => profile.id !== id) });
}

function switchProfile(id) {
  return queueProfiles(() => applyProfile(id));
}

// The windows, slides and positions of a profile (also for the active one, to undo the changes not saved)
async function applyProfile(id) {
  const data = await getProfiles();
  const profile = data.profiles.find(p => p.id === id);
  if (!profile) {
    throw new Error("Profile not found");
  }
  const { displays, screens } = await getConnectedScreens();
  const savedBounds = getSavedBounds(profile, screens);
  const windows = normalizeDisplayWindows(profile.windows.map(pickWindowSettings));
  const isEnabled = index => windows.some(win => win.index === index && win.display !== 0);

  // 1. positions first: a window opened meanwhile (eg. by bible.com) is created there
  const open = {};
  for (const [i, key] of projectorWindows.entries()) {
    const index = i + 1;
    const { win, settings } = await getWindowByKey(key);
    if (win) {
      open[index] = win;
    }
    // closed window: also when its screen is not connected, it waits there (see findOrCreateWindow)
    if (isOnConnectedDisplay(savedBounds[index], displays) || (!win && savedBounds[index])) {
      await setWindowSettings(key, { ...settings, ...savedBounds[index] });
    }
  }

  // 2. the windows not used by this profile
  for (const index of Object.keys(open).map(Number)) {
    if (!isEnabled(index)) {
      await closeProjectorWindow(index);
    }
  }

  // 3. bible.com projects again the selected verses, the open windows change their slide and title
  await saveDisplayWindows(windows);
  await saveProfiles({
    active: id,
    profiles: data.profiles.map(p => (p === profile ? { ...p, usedAt: Date.now() } : p))
  });

  // 4. move the open windows; the missing ones are opened only when the user is already projecting
  const isProjecting = Object.keys(open).length > 0;
  for (const index of windows.map(win => win.index).filter(isEnabled)) {
    const key = getWindowKey(index);
    try {
      if (!open[index]) {
        isProjecting && (await openProjector(index));
      } else if (isOnConnectedDisplay(savedBounds[index], displays)) {
        await moveWindow(open[index].id, savedBounds[index], displays);
      }
    } catch (e) {
      console.warn("could not restore window", key, e);
    }
  }
  await clearRestoreMessages();
}

// closed by a setting, not by the user: the verses selected on bible.com stay projected in the other windows
async function closeProjectorWindow(index) {
  const { win } = await getWindowByKey(getWindowKey(index));
  if (win) {
    await closeWindowByKey(getWindowKey(index));
    await notifyAllWindows({ action: "windowRemoved", payload: { id: win.id, index, keepSelection: true } });
  }
}

async function removeDisplayWindow({ index }) {
  if (!isWindowIndex(index) || index <= 2) {
    throw new Error("Only windows 3 to 5 can be removed");
  }
  await changeDisplayWindows(windows => windows.filter(win => win.index !== index));
  await closeProjectorWindow(index);
  await chrome.storage.local.remove(getWindowKey(index));
}

/**
 * Position chosen in Displays: an open window is moved, a closed one will be opened there
 */
async function setWindowPosition({ index, bounds }) {
  const key = getWindowKey(index);
  const { win, settings } = await getWindowByKey(key);
  await setWindowSettings(key, { ...settings, ...bounds });
  if (win) {
    await moveWindow(win.id, bounds, await getDisplays());
  }
}

// the number of each screen, shown on it for a few seconds
function identifyScreens() {
  return runOnce("identify", async () => {
    const { displays, described } = await getConnectedScreens();
    const size = { width: 420, height: 300 };
    const previous = await chrome.windows.getLastFocused().catch(() => null);
    const windows = await Promise.allSettled(
      displays.map((display, i) => {
        const { number, name } = described[i];
        const params = new URLSearchParams({ number, name });
        return chrome.windows.create({
          url: `${chrome.runtime.getURL(identifyPage)}?${params}`,
          type: "popup",
          focused: true, // else it opens under the focused window (eg. the Displays page)
          ...centerOnDisplay(size, display)
        });
      })
    );
    await wait(3000);
    const opened = windows.filter(w => w.status === "fulfilled").map(w => w.value);
    const focused = await chrome.windows.getLastFocused().catch(() => null);
    await closeWindows(opened);
    // back to the window used before, if the user didn't select another one meanwhile
    if (previous && focused && opened.some(({ id }) => id === focused.id)) {
      await chrome.windows.update(previous.id, { focused: true }).catch(() => {});
    }
  });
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
  const profile = getActiveProfile(await getProfiles());
  const { displays, screens } = await getConnectedScreens();
  const saved = getSavedBounds(profile, screens);
  for (const [i, key] of projectorWindows.entries()) {
    const bounds = saved[i + 1];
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
  await clearRestoreMessages();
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

// simple actions: payload -> nothing to return
const displayActions = {
  saveProfile: payload => queueProfiles(() => saveProfile(payload)),
  applyProfile: ({ id }) => switchProfile(id),
  updateProfile: payload => queueProfiles(() => updateProfile(payload)),
  deleteProfile: payload => queueProfiles(() => deleteProfile(payload)),
  restoreWindowPositions,
  dismissRestorePositions,
  dismissProfileSuggestion,
  removeDisplayWindow,
  setWindowPosition,
  identifyScreens
};

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (Object.hasOwn(displayActions, request.action)) {
    displayActions[request.action](request.payload).then(
      () => sendResponse({ status: 200 }),
      error => sendResponse({ status: 500, error: error.message })
    );
    return true;
  }
  switch (request.action) {
    case "createTab": {
      openProjector(request.payload.index || 1).then(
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
    case "getPageSuggestion": {
      getPageSuggestion().then(sendResponse, () => sendResponse(null));
      return true;
    }
    case "fullscreen": {
      getWindowByKey(getWindowKey(request.payload.index || 1))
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
    case "createDisplaysTab":
    case "createSettingsTab": {
      (request.action === "createDisplaysTab"
        ? getWindow(displaysStorageKey, createDisplaysTab)
        : getWindow(settingsStorageKey, createSettingsTab)
      )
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
      request.payload.forEach(payload => postToExternalPorts({ action: "verse", payload }));
      sendResponse({ status: 200 });
      break;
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
    case "getWindows": {
      getExternalWindows().then(
        windows => sendResponse({ status: 200, windows }),
        error => sendResponse({ status: 500, error: error.message })
      );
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
//   { action: "verse", payload: { index, reference, text } } per window (see "versesProjected")
// and the changes of the projection windows: { action: "windows", payload: [...] } (same list as getWindows).
// No externally_connectable in manifest.json, so every extension may connect (and no web page).
const externalPorts = new Set();
chrome.runtime.onConnectExternal.addListener(port => {
  if (!externalPorts.size) {
    knownWindows = getExternalWindows().then(JSON.stringify, () => "");
  }
  externalPorts.add(port);
  port.onDisconnect.addListener(() => externalPorts.delete(port));
});

function postToExternalPorts(message) {
  externalPorts.forEach(port => {
    try {
      port.postMessage(message);
    } catch (e) {
      externalPorts.delete(port);
    }
  });
}

// The defined projection windows, for other extensions. Only reads: nothing is opened or saved.
async function getExternalWindows() {
  const [displayWindows, windows] = await Promise.all([getDisplayWindows(), chrome.windows.getAll({ populate: true })]);
  const page = chrome.runtime.getURL(projectorPage);
  const isOpen = ({ index }) => findExtensionWindows(windows, page, index).length > 0;
  return describeWindows(
    displayWindows,
    displayWindows.filter(isOpen).map(({ index }) => index)
  );
}

// The list the connected extensions know (Promise of JSON). Kept only in memory, like the ports:
// when the service worker stops both are lost, and the extensions connect again.
let knownWindows = Promise.resolve("");

// Debounced: one change can save more keys (eg. switching the profile), and a window is closed
// after its id is removed from the storage.
const notifyWindowsChanged = debounce(async () => {
  if (!externalPorts.size) {
    return;
  }
  const before = await knownWindows;
  const windows = await getExternalWindows();
  const after = JSON.stringify(windows);
  if (after !== before) {
    knownWindows = Promise.resolve(after);
    postToExternalPorts({ action: "windows", payload: windows });
  }
}, 300);

chrome.storage.onChanged.addListener((changes, area) => {
  const renamedOrEnabled = area === "local" && changes.displayWindows;
  const openedOrClosed = area === "session" && projectorWindows.some(key => changes[key]);
  if (renamedOrEnabled || openedOrClosed) {
    notifyWindowsChanged();
  }
});

async function projectExternal(action, payload) {
  const { indexes, error } = getRequestedWindows(payload);
  if (error) {
    return { status: 400, error };
  }
  if (action === "updateFrame" && payload.url && !getSafeFrameUrl(payload.url)) {
    return {
      status: 400,
      error: "Invalid url. Only https:// (or http://localhost) urls without credentials are allowed"
    };
  }

  const displaySettings = await getDisplaySettings();
  const enabled = projectorWindows.map((_, i) => i + 1).filter(idx => displaySettings[idx - 1] !== 0);
  const targets = indexes || (enabled.length ? enabled : [1]);
  // nothing to show (eg. remove external page) -> don't open new windows for it
  const canOpen = action === "updateText" || !!payload.url;

  const responses = [];
  for (const idx of targets) {
    let { win, duplicates } = await getWindowByKey(getWindowKey(idx));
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
      win = await openProjector(idx);
    }
    const tab = win.tabs && win.tabs[0];
    if (!tab) {
      responses.push({ status: 404, error: `No tab in window ${idx}` });
      continue;
    }
    // keepSame: the page is not reloaded when it's already shown
    responses.push(await sendToTab(tab.id, { action, payload: { ...payload, index: idx, keepSame: true } }));
  }

  return responses.find(r => !r || r.status !== 200) || responses[0] || { status: 200 };
}

// getVerses / projectVerses are resolved by the bible.com tab (books of its version, verses from the bible.com API,
//   and for projectVerses: open the chapter, select & project the verses like a pinned reference)
async function versesExternal(action, payload) {
  const { reference, version } = payload;
  if (typeof reference !== "string" || !reference.trim()) {
    return {
      status: 400,
      error: 'Missing reference, eg. { reference: "John 3:16-18" }'
    };
  }
  const project = action === "projectVerses";
  let indexes;
  if (project) {
    const requested = getRequestedWindows(payload);
    if (requested.error) {
      return {
        status: 400,
        error: requested.error
      };
    }
    if (requested.indexes) {
      const displaySettings = await getDisplaySettings();
      // the disabled ones are skipped, the verses are still projected in the others
      indexes = requested.indexes.filter(index => displaySettings[index - 1] !== 0);
      if (!indexes.length) {
        const disabled = requested.indexes;
        return {
          status: 404,
          error:
            disabled.length > 1
              ? `Windows ${disabled.join(", ")} are disabled in projector settings`
              : `Window ${disabled[0]} is disabled in projector settings`
        };
      }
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
        indexes,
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
          index: "number (optional) - Window index (1 to 5). If omitted, updates all enabled windows",
          indexes: "number[] (optional) - More windows, eg. [1, 3] (instead of index)",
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
          index: "number (optional) - Window index (1 to 5). If omitted, updates all enabled windows",
          indexes: "number[] (optional) - More windows, eg. [1, 3] (instead of index)",
          url: "string (required) - https:// url (or http://localhost). Empty string removes the page"
        },
        notes: [
          "The projection window is opened if it is not already (only windows enabled in projector settings)",
          "The page is cross-origin: it can't read anything from the projector window",
          "Sites that block framing (X-Frame-Options / frame-ancestors) can't be displayed",
          "Any updateText (verse selection, ESC) replaces the external page",
          "The page is not reloaded when the same url is already shown"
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
          index: "number (optional) - Window index (1 to 5). If omitted, projects to all enabled windows",
          indexes: "number[] (optional) - More windows, eg. [1, 3] (instead of index). The disabled ones are skipped"
        },
        response: "same as getVerses (the verses of the primary version)",
        notes: [
          "Uses the versions open on bible.com (parallel version included), like a pinned reference",
          "Responds when the reference is valid and the projection started",
          "Nothing is projected for an invalid reference (status 400 / 422)"
        ]
      },
      getWindows: {
        description: "Get the projection windows defined by the user (nothing is opened)",
        response: "{ status, windows: [{ index, name, icon, enabled, open }] }",
        notes: [
          'name: as the user sees it, eg. "Window 2" when it has no name',
          `icon: ${WINDOW_ICONS.join(", ")}`,
          "enabled: it displays verses (not disabled in projector settings), open: the window is open now"
        ]
      }
    },
    connect: {
      description:
        "chrome.runtime.connect(extensionId) to hear what bible.com projects (one message per window that changed) and the changes of the projection windows",
      messages: {
        verse: {
          description:
            "Verses projected (or cleared) from bible.com: a verse click, arrows, ESC, a pinned reference or projectVerses (not updateText / updateFrame)",
          message: '{ action: "verse", payload: { index, reference, text } }',
          payload: {
            index: "number - Window index (1 to 5)",
            reference:
              'string | null - The reference in the window header as plain text, eg. "VDC Ioan 3:16-18" (null when cleared)',
            text: 'string - The verses as plain text, one verse per line, without verse numbers ("" when cleared)'
          }
        },
        windows: {
          description:
            "The projection windows changed: renamed, icon, enabled / disabled, added / removed, profile switched, opened or closed",
          message: '{ action: "windows", payload: [{ index, name, icon, enabled, open }] }',
          payload: "the new list, same as the windows from getWindows"
        }
      },
      notes: [
        "The connection closes when this extension's service worker stops (eg. idle): connect again on port.onDisconnect, then send getWindows for the changes missed meanwhile"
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
const oldKeys = {
  windows: [projectorStorageKey, projectorStorageKey + "2", settingsStorageKey],
  savedPositions: "savedWindowPositions",
  display: "displaySettings"
};
const localDataReady = copySyncedData().then(migrateDisplays);

// Until 2.26 there were only 2 windows (displaySettings, options.selected) and one saved position for each
// (savedWindowPositions): they become the "Default" profile. The old keys are not removed.
async function migrateDisplays() {
  try {
    const local = await chrome.storage.local.get([
      "displayWindows",
      profilesKey,
      oldKeys.savedPositions,
      ...oldKeys.windows
    ]);
    if (local.displayWindows && local[profilesKey]) {
      return;
    }
    const windows = await getDisplayWindows();
    if (!local.displayWindows) {
      await saveDisplayWindows(windows);
    }
    if (!local[profilesKey]) {
      const positions = local[oldKeys.savedPositions];
      const profile = {
        ...createProfile("Default"),
        // screens: not known until the next save
        windows: windows.map(win => {
          const key = getWindowKey(win.index);
          return {
            ...win,
            // nothing saved by the user: the last known positions
            bounds: pickWindowBounds((positions || local)[key]),
            screen: (positions && positions.screens && positions.screens[key]) || null
          };
        })
      };
      await saveProfiles({ active: profile.id, profiles: [profile] });
    }
  } catch (e) {
    console.warn("could not migrate the display settings", e); // tried again when the service worker restarts
  }
}

async function copySyncedData() {
  try {
    const keys = [...oldKeys.windows, oldKeys.savedPositions, oldKeys.display];
    const local = await chrome.storage.local.get(keys);
    const missing = keys.filter(key => !local[key]);
    if (!missing.length) {
      return;
    }
    const synced = await chrome.storage.sync.get(missing);
    for (const key of oldKeys.windows) {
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
  const page = chrome.runtime.getURL(index ? projectorPage : key === displaysStorageKey ? displaysPage : settingsPage);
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
    settings = null; // its screen is not connected: not fullscreen over the main one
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

function openProjector(index) {
  return getWindow(getWindowKey(index), settings => createProjectorTab(settings, index));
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
    const win = await openProjector(index);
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

function createDisplaysTab(settings = {}) {
  return createWindow({
    url: chrome.runtime.getURL(displaysPage),
    width: 820,
    height: 720,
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
