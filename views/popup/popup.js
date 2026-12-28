// Toolbar popup — quick access to the most common features.
// Self-contained extension page: reads/writes chrome.storage directly and
// reuses existing runtime messages. It does NOT load the bible.com content
// scripts, so it has no dependency on the in-page #project-actions toolbar.

const BIBLE_TABS_URL = ["https://www.bible.com/bible*", "https://www.bible.com/*/bible*"];
const DEFAULT_URL = "https://www.bible.com/bible";

let openStates = {};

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

async function openProjector() {
  // Delegate the whole sequence to the background service worker: focusing
  // bible.com / the projector windows changes window focus, which dismisses this
  // popup and would abort the rest. The background finishes after the popup closes.
  const displaySettings = await getDisplaySettings();
  const enabled = displaySettings.map((display, i) => (display ? i + 1 : 0)).filter(Boolean);
  const targets = enabled.length ? enabled : [1];
  chrome.runtime.sendMessage({
    action: "openBibleAndProjector",
    payload: { targets }
  });
  window.close();
}

const STATE_CODES = { fullscreen: "F", maximized: "M", normal: "N", minimized: "m" };
const STATES_LEGEND = "[F] fullscreen · [M] maximized · [N] normal";

// short position of a window: "[F] 3·DELL S2721QS (2)"
function createPosition(win) {
  const position = document.createElement("span");
  position.className = "pos-line";
  position.classList.toggle("changed", win.changed);
  position.classList.toggle("closed", !win.open);
  const info = win.currentInfo;
  if (!info) {
    position.textContent = "never opened";
  } else {
    const { screen } = info;
    position.textContent = `[${STATE_CODES[info.state] || "?"}] ${screen ? `${screen.number || "✕"}·${screen.name}` : "unknown screen"}`;
  }
  position.title = [
    `Now: ${win.current || "never opened"}${win.current && !win.open ? " (closed)" : ""}`,
    `Saved: ${win.saved || "not saved"}`,
    "",
    STATES_LEGEND,
    "Screens are numbered left to right"
  ].join("\n");
  return position;
}

// profile, windows and their positions (status from views/background.js)
async function refreshWindows() {
  const [status, slides] = await Promise.all([getPositionsStatus(), getSlides()]);
  if (!status) {
    return;
  }
  renderProfileBar(document.getElementById("profileBar"), status, refreshWindows);
  renderProfileSuggestion(document.getElementById("profileSuggestion"), status, refreshWindows);
  renderWindows(status.windows, slides);
}

// real screen names need the user's permission once (Displays page)
async function initScreenNames() {
  const permission = await getScreenNamesPermission();
  const link = document.getElementById("screenNames");
  link.hidden = permission === "granted" || permission === "unsupported";
  if (permission === "granted") {
    await refreshScreenLabels();
  }
}

async function openDisplays(e) {
  e.preventDefault();
  // wait for the response, see openAdvancedSettings
  await chrome.runtime.sendMessage({ action: "createDisplaysTab" });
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

function renderWindows(windows, slides) {
  const container = document.getElementById("windowRows");
  container.innerHTML = "";
  windows.forEach(win => {
    const row = document.createElement("div");
    row.className = "win-row";
    row.dataset.index = win.index;
    row.classList.toggle("off", win.display === 0);

    const name = document.createElement("span");
    name.className = "win-name";
    name.textContent = name.title = getWindowName(win);

    row.append(
      createWindowIcon(win),
      name,
      createDisplayModes(win),
      createSlideSelect(win, slides),
      createPosition(win)
    );
    container.appendChild(row);
  });
}

function wireStaticControls() {
  document.getElementById("openBible").addEventListener("click", openBible);
  document.getElementById("openProjector").addEventListener("click", openProjector);
  document.getElementById("advancedBtn").addEventListener("click", openAdvancedSettings);
  document.getElementById("displaysBtn").addEventListener("click", openDisplays);
  document.getElementById("screenNames").addEventListener("click", openDisplays);

  document.getElementById("toggleSettings").addEventListener("click", () => toggleVisibility("settings"));
  document.getElementById("toggleHelp").addEventListener("click", () => toggleVisibility("help"));

  document.getElementById("projectorIcon").innerHTML = icons.lightExport;
  document.getElementById("windowsIcon").innerHTML = icons.screenSources;
  document.getElementById("windowsChevron").innerHTML = icons.rightArrow;
  document.getElementById("displaysIcon").innerHTML = icons.displays;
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
chrome.storage.onChanged.addListener(changes => {
  // sync: slides, local: windows, profiles and positions, session: ids of the open windows
  if (changes.openStates) {
    openStates = changes.openStates.newValue || {};
    renderVisibilityToggles();
  }
  refreshWindowsLater();
});

const refreshWindowsLater = debounce(() => {
  refreshProjectorDot();
  refreshWindows();
}, 100);

async function init() {
  wireStaticControls();
  openStates = await getOpenStates();
  renderVisibilityToggles();
  refreshBibleDot();
  refreshProjectorDot();
  await refreshWindows();
  // names first read after the permission -> show them
  initScreenNames().then(refreshWindows);
}

init();
