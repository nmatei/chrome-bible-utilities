// The projection windows defined on this computer (max 5), storage.local -> displayWindows:
//   [{ index, name, icon, display, slide }]
//   index: 1..5, identity of the window (never renumbered). Windows 1 and 2 always exist, 3..5 are added by the user
//   display: 0 [00] none (disabled), 1 [01] parallel, 2 [10] primary, 3 [11] parallel & primary
//   slide: id of the slide (options.slides, storage.sync), the first slide when it's missing
// Kept on each computer, its screens decide how many windows are used.
// Shared by the bible.com page, the extension pages and the service worker.

const MAX_WINDOWS = 5;
const MAX_WINDOW_NAME = 40;
const WINDOW_COLORS = {
  1: "#1565c0",
  2: "#c2410c",
  3: "#2e7d32",
  4: "#7b1fa2",
  5: "#ad1457"
};
// see windowTypes in views/icons/icons.js
const WINDOW_ICONS = ["projector", "tv", "laptop", "tablet", "tablet-landscape", "stream"];

function isWindowIndex(index) {
  return Number.isInteger(index) && index >= 1 && index <= MAX_WINDOWS;
}

function createDisplayWindow(index, values = {}) {
  return {
    index,
    name: "",
    icon: WINDOW_ICONS[0],
    display: 0,
    slide: "",
    ...values
  };
}

/**
 * Valid windows, ordered by index, 1 and 2 always included
 */
function normalizeDisplayWindows(windows) {
  const byIndex = {};
  [createDisplayWindow(1), createDisplayWindow(2), ...(windows || [])].forEach(win => {
    if (win && isWindowIndex(win.index)) {
      byIndex[win.index] = createDisplayWindow(win.index, win);
    }
  });
  return Object.values(byIndex).sort((a, b) => a.index - b.index);
}

/**
 * Slides with ids. The ones saved before ids existed get one from their position: the same on all computers.
 * Not saved here, only together with the next change of the slides.
 */
function getSlidesWithIds(slides) {
  const used = new Set((slides || []).map(slide => slide.id).filter(Boolean));
  return (slides || []).map((slide, i) => {
    if (slide.id) {
      return slide;
    }
    let id = `s${i + 1}`;
    while (used.has(id)) {
      id += "_";
    }
    used.add(id);
    return {
      ...slide,
      id
    };
  });
}

function createSlideId() {
  return "n" + Math.random().toString(36).slice(2, 8);
}

/**
 * @returns {number} position of the slide, 0 when it does not exist anymore
 */
function getSlideIndex(slides, id) {
  return Math.max(
    0,
    slides.findIndex(slide => slide.id === id)
  );
}

/**
 * Windows from the settings used before displayWindows
 * @param {number|number[]} [displaySettings] - what Window 1 / 2 display
 * @param {{selected?: number|number[], slides?: Object[]}} [options] - selected: slide position of each window
 */
function createWindowsFromOldSettings(displaySettings, options = {}) {
  const displays =
    typeof displaySettings === "number"
      ? [displaySettings, 0]
      : Array.isArray(displaySettings)
        ? displaySettings
        : [3, 0];
  const slides = getSlidesWithIds(options.slides);
  const selected = Array.isArray(options.selected) ? options.selected : [options.selected, options.selected];
  return normalizeDisplayWindows(
    [1, 2].map(index => {
      const slide = slides[selected[index - 1] || 0] || slides[0];
      return createDisplayWindow(index, { display: displays[index - 1] || 0, slide: slide ? slide.id : "" });
    })
  );
}

async function getDisplayWindows() {
  const local = await chrome.storage.local.get(["displayWindows", "displaySettings"]);
  if (Array.isArray(local.displayWindows)) {
    return normalizeDisplayWindows(local.displayWindows);
  }
  // not migrated yet (views/background.js -> migrateDisplays)
  const synced = await chrome.storage.sync.get(["displaySettings", "options"]);
  return createWindowsFromOldSettings(local.displaySettings ?? synced.displaySettings, synced.options);
}

async function saveDisplayWindows(windows) {
  await chrome.storage.local.set({ displayWindows: normalizeDisplayWindows(windows) });
}

let displayWindowsQueue = Promise.resolve();

// one change at a time, two quick ones would overwrite each other
function changeDisplayWindows(change) {
  const result = displayWindowsQueue.then(async () => {
    const windows = await getDisplayWindows();
    const changed = change(windows);
    await saveDisplayWindows(changed);
    return changed;
  });
  displayWindowsQueue = result.catch(() => {});
  return result;
}

/**
 * @param {number} index
 * @param {{name?: string, icon?: string, display?: number, slide?: string}} values
 */
function saveDisplayWindow(index, values) {
  return changeDisplayWindows(windows => windows.map(win => (win.index === index ? { ...win, ...values } : win)));
}

/**
 * @returns {number|undefined} the first free index
 */
function getFreeWindowIndex(windows) {
  for (let index = 1; index <= MAX_WINDOWS; index++) {
    if (!windows.some(win => win.index === index)) {
      return index;
    }
  }
}

function getWindowName(win) {
  return win.name || `Window ${win.index}`;
}

/**
 * The windows as other extensions see them (external API: getWindows, "windows" message)
 * @param {Object[]} windows
 * @param {number[]} openIndexes - the projection windows open now
 * @returns {{ index: number, name: string, icon: string, enabled: boolean, open: boolean }[]}
 */
function describeWindows(windows, openIndexes) {
  return windows.map(win => ({
    index: win.index,
    name: getWindowName(win),
    icon: win.icon,
    enabled: win.display !== 0,
    open: openIndexes.includes(win.index)
  }));
}

/**
 * The windows an external request is limited to (index: 1 or indexes: [1, 3])
 * @returns {{ indexes?: number[], error?: string }} indexes: without duplicates, missing = all enabled windows
 */
function getRequestedWindows({ index, indexes }) {
  const hasIndex = typeof index !== "undefined";
  if (typeof indexes === "undefined") {
    if (hasIndex && !isWindowIndex(index)) {
      return { error: `Invalid index. Use 1 to ${MAX_WINDOWS} (or omit it for all enabled windows)` };
    }
    return hasIndex ? { indexes: [index] } : {};
  }
  if (hasIndex) {
    return { error: "Use index or indexes, not both" };
  }
  if (!Array.isArray(indexes) || !indexes.length || !indexes.every(isWindowIndex)) {
    return { error: `Invalid indexes. Use a list of windows from 1 to ${MAX_WINDOWS}, eg. [1, 3]` };
  }
  return { indexes: [...new Set(indexes)] };
}

/**
 * What each window displays, by position (index - 1): always MAX_WINDOWS values, 0 for the ones not defined
 * @returns {number[]}
 */
function getWindowsDisplays(windows) {
  return Array.from({ length: MAX_WINDOWS }, (_, i) => {
    const win = windows.find(({ index }) => index === i + 1);
    return win ? win.display : 0;
  });
}

// slides that can be selected for a window (popup, bible.com, Displays)
async function getSlides() {
  const { options } = await chrome.storage.sync.get("options");
  const slides = getSlidesWithIds(options && options.slides);
  return slides.length ? slides : [{ id: "", slideName: "Main", slideDescription: "Default Slide" }];
}

async function getDisplaySettings() {
  return getWindowsDisplays(await getDisplayWindows());
}

if (typeof module === "object" && typeof module.exports === "object") {
  module.exports = {
    MAX_WINDOWS,
    isWindowIndex,
    normalizeDisplayWindows,
    getSlidesWithIds,
    createSlideId,
    getSlideIndex,
    createWindowsFromOldSettings,
    getFreeWindowIndex,
    getWindowName,
    describeWindows,
    getRequestedWindows,
    getWindowsDisplays
  };
}
