// What each projection window displays: [window1, window2]
//   0 [00] none (disabled), 1 [01] parallel, 2 [10] primary, 3 [11] parallel & primary
// Kept on each computer (storage.local), its screens decide how many windows are used.
// Shared by the bible.com page, the toolbar popup and the service worker.

async function getDisplaySettings() {
  let { displaySettings } = await chrome.storage.local.get("displaySettings");
  if (typeof displaySettings === "undefined") {
    // saved until 2.24, not copied yet (views/background.js -> copySyncedData)
    ({ displaySettings } = await chrome.storage.sync.get("displaySettings"));
  }
  if (typeof displaySettings === "number") {
    // old format, before Window 2
    return [displaySettings, 0];
  }
  return Array.isArray(displaySettings) ? displaySettings : [3, 0];
}

async function saveDisplaySettings(displaySettings) {
  await chrome.storage.local.set({ displaySettings });
}
