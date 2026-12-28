// Display profiles (eg. Home, Church): the projection windows, their slides and positions, for the screens
// connected when the profile was saved. storage.local -> displayProfiles:
//   { active, profiles: [{ id, name, autoSwitch, savedAt, usedAt, screens, windows }] }
// Only pure functions, the storage and the windows are handled in views/background.js

const windowSettingsKeys = ["index", "name", "icon", "display", "slide"];

function createProfileId() {
  return "p" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
}

/**
 * @param {Object[]} displays - chrome.system.display.getInfo()
 * @param {Object<string, string>} labels - real names by display id
 */
function getScreensInfo(displays, labels = {}) {
  return displays.map(({ id, isInternal, bounds }) => ({
    id,
    label: labels[id] || "",
    isInternal: !!isInternal,
    left: bounds.left,
    top: bounds.top,
    width: bounds.width,
    height: bounds.height
  }));
}

// "DELL S2721QS (2)": the number depends on what else is connected
function getScreenModel(label) {
  return (label || "").replace(/\s*\(\d+\)$/, "").trim();
}

/**
 * Same real name, or same kind and resolution when a name is not known
 */
function isSameScreen(a, b) {
  const [modelA, modelB] = [getScreenModel(a.label), getScreenModel(b.label)];
  if (modelA && modelB) {
    return modelA === modelB;
  }
  return a.isInternal === b.isInternal && a.width === b.width && a.height === b.height;
}

/**
 * true when all the screens are the same, in any order and arrangement
 */
function matchScreens(saved, connected) {
  if (!saved || !saved.length || saved.length !== connected.length) {
    return false;
  }
  const left = [...connected];
  return saved.every(screen => {
    const i = left.findIndex(other => isSameScreen(screen, other));
    return i >= 0 && left.splice(i, 1).length;
  });
}

/**
 * The saved screens that are not connected now
 */
function getMissingScreens(saved, connected) {
  const left = [...connected];
  const isMissing = (screen, isSame) => {
    const i = left.findIndex(other => isSame(other) && isSameScreen(screen, other));
    return i < 0 || !left.splice(i, 1).length;
  };
  // two screens of the same model: first the ones with the same id
  return (saved || [])
    .filter(screen => isMissing(screen, other => other.id === screen.id))
    .filter(screen => isMissing(screen, () => true));
}

/**
 * How much the arrangement of the screens was moved since it was saved (eg. another main screen)
 */
function getScreensOffset(saved, connected) {
  const missing = getMissingScreens(saved, connected);
  const screen = (saved || []).find(s => !missing.includes(s));
  const now = findSavedScreen(screen, connected);
  return now ? { left: now.left - screen.left, top: now.top - screen.top } : { left: 0, top: 0 };
}

/**
 * The connected screen where a window was saved. More screens of the same model: the one with the same id / number.
 */
function findSavedScreen(saved, connected) {
  if (!saved || typeof saved.width !== "number") {
    return null;
  }
  const same = connected.filter(screen => isSameScreen(saved, screen));
  return (
    same.find(screen => screen.id === saved.id) ||
    same.find(screen => screen.label && screen.label === saved.label) ||
    same[0] ||
    null
  );
}

/**
 * The saved position on the screens connected now: the same screen can be arranged in another place
 * @param {{left, top, width, height, state}} bounds
 * @param {Object} savedScreen - from getScreensInfo, when the position was saved
 * @param {Object[]} connected - from getScreensInfo
 */
function adaptBounds(bounds, savedScreen, connected) {
  const screen = bounds && findSavedScreen(savedScreen, connected);
  if (!screen || (screen.left === savedScreen.left && screen.top === savedScreen.top)) {
    return bounds;
  }
  return {
    ...bounds,
    left: bounds.left + screen.left - savedScreen.left,
    top: bounds.top + screen.top - savedScreen.top
  };
}

function pickWindowSettings(win) {
  return windowSettingsKeys.reduce((settings, key) => ({ ...settings, [key]: win[key] }), {});
}

/**
 * true when the windows, their names, icons, slides or what they display are not the same (positions are ignored)
 */
function windowSettingsDiffer(windows1, windows2) {
  return (
    windows1.length !== windows2.length ||
    windows1.some((win, i) => windowSettingsKeys.some(key => win[key] !== windows2[i][key]))
  );
}

/**
 * The profile to suggest for the connected screens, the last used one when more match.
 * null when the active profile is also for these screens.
 */
function findMatchingProfile({ active, profiles }, connected) {
  const matching = profiles.filter(profile => matchScreens(profile.screens, connected));
  if (matching.some(profile => profile.id === active)) {
    return null;
  }
  return matching.sort((a, b) => (b.usedAt || 0) - (a.usedAt || 0))[0] || null;
}

if (typeof module === "object" && typeof module.exports === "object") {
  module.exports = {
    getScreensInfo,
    isSameScreen,
    matchScreens,
    getMissingScreens,
    getScreensOffset,
    findSavedScreen,
    adaptBounds,
    pickWindowSettings,
    windowSettingsDiffer,
    findMatchingProfile
  };
}
