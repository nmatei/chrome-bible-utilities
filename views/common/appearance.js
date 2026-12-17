/**
 * Extension appearance: system (follow bible.com), light, or dark.
 * Stored in chrome.storage.local so it stays on this computer.
 */

const APPEARANCE_KEY = "appearance";
const APPEARANCE_MODES = ["system", "light", "dark"];

function normalizeAppearance(value) {
  return APPEARANCE_MODES.indexOf(value) >= 0 ? value : "system";
}

let appearanceObserver = null;
let currentAppearance = "system";

function applyForcedAppearance(mode) {
  if (typeof document === "undefined" || !document.documentElement) {
    return;
  }
  const html = document.documentElement;
  const wantDark = mode === "dark";
  if (html.classList.contains("dark") !== wantDark) {
    html.classList.toggle("dark", wantDark);
  }
  const scheme = wantDark ? "dark" : "light";
  if (html.style.colorScheme !== scheme) {
    html.style.colorScheme = scheme;
  }
}

function stopAppearanceObserver() {
  if (appearanceObserver) {
    appearanceObserver.disconnect();
    appearanceObserver = null;
  }
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.style.removeProperty("color-scheme");
  }
}

function startAppearanceObserver(mode) {
  if (typeof document === "undefined" || !document.documentElement) {
    return;
  }
  stopAppearanceObserver();
  if (mode !== "light" && mode !== "dark") {
    return;
  }
  applyForcedAppearance(mode);
  appearanceObserver = new MutationObserver(() => applyForcedAppearance(mode));
  appearanceObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class", "style"]
  });
}

function setCurrentAppearance(value) {
  currentAppearance = normalizeAppearance(value);
  startAppearanceObserver(currentAppearance);
  return currentAppearance;
}

async function loadAppearance() {
  if (typeof chrome === "undefined" || !chrome.storage || !chrome.storage.local) {
    return setCurrentAppearance("system");
  }
  const data = await chrome.storage.local.get(APPEARANCE_KEY);
  return setCurrentAppearance(data[APPEARANCE_KEY]);
}

async function saveAppearance(value) {
  const mode = normalizeAppearance(value);
  if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
    await chrome.storage.local.set({ [APPEARANCE_KEY]: mode });
  }
  return setCurrentAppearance(mode);
}

function watchAppearanceStorage() {
  if (typeof chrome === "undefined" || !chrome.storage || !chrome.storage.onChanged) {
    return;
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes[APPEARANCE_KEY]) {
      return;
    }
    setCurrentAppearance(changes[APPEARANCE_KEY].newValue);
  });
}

if (typeof window === "object" && typeof chrome !== "undefined" && chrome.storage) {
  loadAppearance();
  watchAppearanceStorage();
}

if (typeof module === "object" && typeof module.exports === "object") {
  module.exports = {
    APPEARANCE_KEY,
    APPEARANCE_MODES,
    normalizeAppearance,
    setCurrentAppearance,
    loadAppearance,
    saveAppearance
  };
}
