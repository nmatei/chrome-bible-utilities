// Real names of the screens (eg. "DELL S2721QS (1)", "Built-in Retina Display").
// chrome.system.display has no names outside ChromeOS, so they come from the Window
// Management API (window.getScreenDetails), which needs the user's permission once
// (Displays page: Show screen names). Saved in chrome.storage.local (this computer only),
// by chrome.system.display id, and used by views/background.js (Save / Restore tooltips).

function canReadScreenNames() {
  return typeof window.getScreenDetails === "function";
}

async function getScreenNamesPermission() {
  if (!canReadScreenNames()) {
    return "unsupported";
  }
  try {
    const status = await navigator.permissions.query({ name: "window-management" });
    return status.state; // granted | prompt | denied
  } catch (e) {
    return "unsupported";
  }
}

// asks for the permission when it was not given yet
async function saveScreenLabels() {
  const details = await window.getScreenDetails();
  const displays = await chrome.system.display.getInfo();
  const { screenLabels = {} } = await chrome.storage.local.get("screenLabels");
  details.screens.forEach(screen => {
    const display = displays.find(
      ({ bounds }) =>
        bounds.left === screen.left &&
        bounds.top === screen.top &&
        bounds.width === screen.width &&
        bounds.height === screen.height
    );
    if (display && screen.label) {
      screenLabels[display.id] = screen.label;
    }
  });
  await chrome.storage.local.set({ screenLabels });
  return screenLabels;
}

// without prompt: only when the permission was already given
async function refreshScreenLabels() {
  if ((await getScreenNamesPermission()) !== "granted") {
    return false;
  }
  try {
    await saveScreenLabels();
    return true;
  } catch (e) {
    return false;
  }
}
