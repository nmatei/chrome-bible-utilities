// Toolbar popup — quick access to the most common features.
// Self-contained extension page: reads/writes chrome.storage.sync directly and
// reuses existing runtime messages. It does NOT load the bible.com content
// scripts, so it has no dependency on the in-page #project-actions toolbar.

const BIBLE_TABS_URL = ["https://www.bible.com/bible*", "https://www.bible.com/*/bible*"];
const DEFAULT_URL = "https://www.bible.com/bible";

// Display states mirror views/main/actions/settings.js:
//   0 [00] none, 1 [01] parallel, 2 [10] primary, 3 [11] primary & parallel
const DISPLAY_MODES = [
  { state: 0, label: "Off" },
  { state: 2, label: "Primary" },
  { state: 1, label: "Parallel" },
  { state: 3, label: "Both" }
];

let displaySettings = [3, 0];
let userOptions = { selected: [0, 0], slides: [{ slideName: "Main", slideDescription: "Default Slide" }] };
let openStates = {};

// ----- storage accessors (same shapes as settings.js) -----

async function getDisplaySettings() {
  const data = await chrome.storage.sync.get("displaySettings");
  const settings = data.displaySettings;
  if (typeof settings === "number") {
    return [settings, 0];
  } else if (Array.isArray(settings)) {
    return settings;
  }
  return [3, 0];
}

async function saveDisplaySettings(settings) {
  await chrome.storage.sync.set({ displaySettings: settings });
}

async function getUserOptions() {
  const data = await chrome.storage.sync.get("options");
  const options = data.options;
  if (!options || !options.slides) {
    return {
      selected: [0, 0],
      slides: [{ slideName: "Main", slideDescription: "Default Slide" }]
    };
  }
  if (typeof options.selected === "number") {
    options.selected = [options.selected, options.selected];
  } else if (!Array.isArray(options.selected)) {
    options.selected = [0, 0];
  }
  return options;
}

async function saveSelectedSlide(windowIndex, slideIndex) {
  userOptions.selected[windowIndex - 1] = slideIndex;
  await chrome.storage.sync.set({ options: userOptions });
  // Notify an open projector window (handled in views/background.js)
  return chrome.runtime.sendMessage({
    action: "updateSlideSelection",
    payload: { windowIndex, slideIndex }
  });
}

// openStates mirrors views/main/actions.js: an object map keyed by the in-page
// toolbar button's data-key. Values: -1 hidden, 0 closed, 1 open. The popup
// only ever toggles between -1 (hidden) and 0 (visible) — it never force-opens
// a panel (1).
async function getOpenStates() {
  const data = await chrome.storage.sync.get("openStates");
  return data.openStates || {};
}

async function saveOpenStates(openStates) {
  await chrome.storage.sync.set({
    openStates
  });
}

// ----- actions -----

async function refreshBibleDot() {
  const tabs = await chrome.tabs.query({ url: BIBLE_TABS_URL });
  document.getElementById("bibleDot").classList.toggle("open", tabs.length > 0);
}

async function refreshProjectorDot() {
  const base = chrome.runtime.getURL("views/projector/tab.html");
  const wins = await chrome.windows.getAll({ populate: true });
  const open = wins.some(w => (w.tabs || []).some(t => t.url && t.url.startsWith(base)));
  document.getElementById("projectorDot").classList.toggle("open", open);
}

async function focusBibleTab() {
  const tabs = await chrome.tabs.query({ url: BIBLE_TABS_URL });
  if (tabs.length) {
    const tab = tabs.find(t => t.active) || tabs[0];
    await chrome.tabs.update(tab.id, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true });
  } else {
    const { lastBibleUrl } = await chrome.storage.sync.get("lastBibleUrl");
    await chrome.tabs.create({ url: lastBibleUrl || DEFAULT_URL });
  }
}

async function openBible() {
  await focusBibleTab();
  window.close();
}

function openProjector() {
  // Delegate the whole sequence to the background service worker: focusing
  // bible.com / the projector windows changes window focus, which dismisses this
  // popup and would abort the rest. The background finishes after the popup closes.
  const enabled = [1, 2].filter(idx => displaySettings[idx - 1] !== 0);
  const targets = enabled.length ? enabled : [1];
  chrome.runtime.sendMessage({
    action: "openBibleAndProjector",
    payload: { targets }
  });
  window.close();
}

// Save / Restore the position of the projection windows (logic in views/background.js)
// aria-disabled (not disabled): a disabled button shows no tooltip.
function setPositionButton(btn, enabled, title) {
  btn.setAttribute("aria-disabled", String(!enabled));
  btn.title = `${title}\n\n${STATES_LEGEND}\nScreens are numbered left to right (🖥 Show screen names)`;
}

// eg. "Window 1: fullscreen on Screen 3 – DELL S2721QS (2)"
function windowsLines(windows, field) {
  return windows
    .map(win => {
      const text = win[field];
      if (!text) {
        return `Window ${win.index}: ${field === "saved" ? "not saved" : "never opened"}`;
      }
      return `Window ${win.index}: ${text}` + (field === "current" && !win.open ? " (closed)" : "");
    })
    .join("\n");
}

const STATE_CODES = { fullscreen: "F", maximized: "M", normal: "N", minimized: "m" };
const STATES_LEGEND = "[F] fullscreen · [M] maximized · [N] normal";

// short info under the button title, one line per window: "[1] [F] 3·DELL S2721QS (2)"
// field: "currentInfo" (Save: where the windows are now) or "savedInfo" (Restore: saved positions)
function renderPositionsInfo(container, windows, field) {
  container.innerHTML = "";
  windows.forEach(win => {
    const info = win[field];
    const line = document.createElement("span");
    line.className = "pos-line";
    line.classList.toggle("changed", win.changed);

    const index = document.createElement("b");
    index.textContent = `[${win.index}]`;
    line.appendChild(index);

    const state = document.createElement("span");
    state.className = "pos-state";
    state.textContent = info ? `[${STATE_CODES[info.state] || "?"}]` : "";
    line.appendChild(state);

    const screen = document.createElement("span");
    screen.className = "pos-screen";
    if (!info) {
      screen.textContent = field === "savedInfo" ? "not saved" : "never opened";
    } else if (!info.screen) {
      screen.textContent = "unknown screen";
    } else if (!info.screen.number) {
      screen.textContent = `✕·${info.screen.name}`; // saved on a screen that is not connected
      line.classList.add("offline");
    } else {
      screen.textContent = `${info.screen.number}·${info.screen.name}`;
    }
    if (field === "currentInfo" && info && !win.open) {
      line.classList.add("closed");
    }
    line.appendChild(screen);
    container.appendChild(line);
  });
}

async function refreshPositionsButtons() {
  let status = {};
  try {
    status = (await chrome.runtime.sendMessage({ action: "getPositionsStatus" })) || {};
  } catch (e) {}
  const windows = status.windows || [];
  const current = windowsLines(windows, "current");
  const saved = windowsLines(windows, "saved");

  setPositionButton(
    document.getElementById("savePositions"),
    status.canSave,
    status.canSave
      ? `Save the current positions as your chosen ones:\n${current}\n\nSaved now:\n${saved}`
      : `Nothing to save, the windows are at the saved positions:\n${saved}`
  );

  let restoreTitle;
  if (status.canRestore) {
    restoreTitle = `Move the windows back to the saved positions:\n${saved}\n\nNow:\n${current}`;
  } else if (windows.some(win => win.changed && win.saved && !win.savedOnDisplay)) {
    restoreTitle = `The saved screen is not connected:\n${saved}\n\nNow:\n${current}`;
  } else {
    restoreTitle = `Nothing to restore, the windows are at the saved positions:\n${saved}`;
  }
  const restoreBtn = document.getElementById("restorePositions");
  setPositionButton(restoreBtn, status.canRestore, restoreTitle);
  renderPositionsInfo(document.getElementById("savePositionsInfo"), windows, "currentInfo");
  renderPositionsInfo(document.getElementById("restorePositionsInfo"), windows, "savedInfo");
  restoreBtn.classList.toggle("highlight", !!status.reconnected);
}

async function positionsAction(btn, action) {
  if (btn.getAttribute("aria-disabled") === "true") {
    return;
  }
  document.getElementById("savePositions").setAttribute("aria-disabled", "true");
  document.getElementById("restorePositions").setAttribute("aria-disabled", "true");
  await chrome.runtime.sendMessage({ action });
  await refreshPositionsButtons();
}

// real screen names need the user's permission once (views/popup/screen-names.html)
async function initScreenNames() {
  const permission = await getScreenNamesPermission();
  const link = document.getElementById("screenNames");
  link.hidden = permission === "granted" || permission === "unsupported";
  if (permission === "granted") {
    await refreshScreenLabels();
  }
}

async function openScreenNames(e) {
  e.preventDefault();
  await chrome.windows.create({
    url: chrome.runtime.getURL("views/popup/screen-names.html"),
    type: "popup",
    width: 480,
    height: 420
  });
  window.close();
}

async function openAdvancedSettings() {
  // Await the response so the message port stays open until the background
  // worker has actually created/focused the settings window. Otherwise, on a
  // cold MV3 service worker, window.close() can tear down the popup before the
  // fire-and-forget message is processed — which is why it used to take a
  // second click to open settings.
  await chrome.runtime.sendMessage({
    action: "createSettingsTab"
  });
  window.close();
}

// A button is "shown on bible.com" unless it's explicitly hidden (-1).
function isHidden(key) {
  return openStates[key] === -1;
}

function toggleVisibility(key) {
  // Flip between hidden (-1) and visible/closed (0). Never write 1.
  openStates[key] = isHidden(key) ? 0 : -1;
  saveOpenStates(openStates);
  renderVisibilityToggles();
}

function renderVisibilityToggles() {
  ["settings", "help"].forEach(key => {
    const btn = document.querySelector(`.vis-toggle[data-key="${key}"]`);
    if (btn) {
      btn.classList.toggle("active", !isHidden(key));
    }
  });
}

// ----- rendering -----

function renderWindows() {
  const container = document.getElementById("windowCols");
  container.innerHTML = "";

  [1, 2].forEach(windowIndex => {
    const i = windowIndex - 1;
    const col = document.createElement("div");
    col.className = "win-col";

    const header = document.createElement("div");
    header.className = "win-col-header";
    header.innerHTML = `<span class="screen-badge" data-display="${windowIndex}" data-state="${displaySettings[i]}">Window</span>`;
    col.appendChild(header);

    const seg = document.createElement("div");
    seg.className = "seg";
    DISPLAY_MODES.forEach(mode => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.innerHTML = `<span class="ic screen-source" data-state="${mode.state}">${icons.screenSources}</span><span class="seg-label">${mode.label}</span>`;
      if (displaySettings[i] === mode.state) {
        btn.classList.add("active");
      }
      btn.addEventListener("click", async () => {
        if (displaySettings[i] === mode.state) return;
        displaySettings[i] = mode.state;
        await saveDisplaySettings(displaySettings);
        renderWindows();
      });
      seg.appendChild(btn);
    });
    col.appendChild(seg);

    const select = document.createElement("select");
    select.className = "slide-select";
    select.title = "Slide for this window";
    const selectedIndex = userOptions.selected[i] || 0;
    userOptions.slides.forEach((slide, index) => {
      const option = document.createElement("option");
      option.value = index;
      option.textContent = slide.slideName;
      if (index === selectedIndex) {
        option.selected = true;
      }
      select.appendChild(option);
    });
    select.addEventListener("change", () => {
      saveSelectedSlide(windowIndex, parseInt(select.value, 10));
    });
    col.appendChild(select);

    container.appendChild(col);
  });
}

function wireStaticControls() {
  document.getElementById("openBible").addEventListener("click", openBible);
  document.getElementById("openProjector").addEventListener("click", openProjector);
  document.getElementById("advancedBtn").addEventListener("click", openAdvancedSettings);
  document
    .getElementById("savePositions")
    .addEventListener("click", e => positionsAction(e.currentTarget, "saveWindowPositions"));
  document
    .getElementById("restorePositions")
    .addEventListener("click", e => positionsAction(e.currentTarget, "restoreWindowPositions"));
  document.getElementById("screenNames").addEventListener("click", openScreenNames);

  document.getElementById("toggleSettings").addEventListener("click", () => toggleVisibility("settings"));
  document.getElementById("toggleHelp").addEventListener("click", () => toggleVisibility("help"));

  document.getElementById("projectorIcon").innerHTML = icons.lightExport;
  document.getElementById("windowsIcon").innerHTML = icons.screenSources;
  document.getElementById("windowsChevron").innerHTML = icons.rightArrow;
  document.getElementById("advancedIcon").innerHTML = icons.lightSettings;
  document.getElementById("helpSummaryIcon").innerHTML = icons.question;
  document.getElementById("helpChevron").innerHTML = icons.rightArrow;
  document.getElementById("visSettingsIcon").innerHTML = icons.lightSettings;
  document.getElementById("visHelpIcon").innerHTML = icons.question;

  const versionLink = document.getElementById("helpVersion");
  versionLink.textContent = `[ v.${chrome.runtime.getManifest().version} ]`;
  // don't toggle the <details> when opening the release-notes link
  versionLink.addEventListener("click", e => e.stopPropagation());

  document.getElementById("helpBody").innerHTML =
    `<div id="help-text-box" class="info-fixed-box"><div class="info-text-content-wrapper">${getHelpContent()}</div></div>`;
}

// Keep the popup in sync when settings change elsewhere (an open bible.com
// tab or another popup). The content scripts react to the same storage event.
chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== "sync") return;
  if (changes.displaySettings || changes.options) {
    [displaySettings, userOptions] = await Promise.all([getDisplaySettings(), getUserOptions()]);
    renderWindows();
  }
  if (changes.openStates) {
    openStates = changes.openStates.newValue || {};
    renderVisibilityToggles();
  }
  if (changes.projectorWindow || changes.projectorWindow2) {
    refreshProjectorDot();
  }
  if (changes.projectorWindow || changes.projectorWindow2 || changes.savedWindowPositions) {
    refreshPositionsButtons();
  }
});

async function init() {
  wireStaticControls();
  [displaySettings, userOptions, openStates] = await Promise.all([
    getDisplaySettings(),
    getUserOptions(),
    getOpenStates()
  ]);
  renderWindows();
  renderVisibilityToggles();
  refreshBibleDot();
  refreshProjectorDot();
  refreshPositionsButtons();
  // names first read after the permission -> refresh the tooltips again
  initScreenNames().then(refreshPositionsButtons);
}

init();
