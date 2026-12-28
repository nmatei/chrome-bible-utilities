// ids of the open projection windows, by window index
const projectTabs = {};

/**
 *
 * @returns {Promise}
 */
function createChromeWindow(index) {
  return chrome.runtime.sendMessage({
    action: "createTab",
    payload: {
      index
    }
  });
}

function createSettingsWindow() {
  return chrome.runtime.sendMessage({
    action: "createSettingsTab"
  });
}

function createDisplaysWindow() {
  return chrome.runtime.sendMessage({
    action: "createDisplaysTab"
  });
}

/**
 * @param {String} text
 * @param {Boolean} markdown
 * @param {Number} index
 * @param {Boolean} nonBreakingHyphens
 */
function projectText(text, markdown = false, index, nonBreakingHyphens = false) {
  return chrome.runtime.sendMessage({
    action: "updateText",
    payload: {
      text,
      markdown,
      index,
      nonBreakingHyphens
    }
  });
}

/**
 * "verse" message for the extensions connected to background.js (chrome.runtime.connect):
 *   what a projection window shows after bible.com projected (or cleared) its verses
 * @param {Number} index - window 1 to 5
 * @param {{ references: String[], versesInfo: Array }} [verses] - see getDisplayVerses, none = cleared
 * @returns {{ index: Number, reference: String|null, text: String }}
 */
function getVerseEvent(index, { references = [], versesInfo = [] } = {}) {
  const text = versesInfo
    .map(v => v.content)
    .filter(Boolean)
    .join("\n");
  const reference = references
    .join(" ")
    .replace(/<[^>]*>/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return { index, reference: (text && reference) || null, text };
}

function notifyVersesProjected(events) {
  return chrome.runtime.sendMessage({
    action: "versesProjected",
    payload: events
  });
}

function projectFrame(url, index) {
  return chrome.runtime.sendMessage({
    action: "updateFrame",
    payload: {
      url,
      index
    }
  });
}

async function bringTabToFront() {
  const tabs = await getProjectTab();
  await Promise.allSettled(
    tabs
      .filter(t => t)
      .map(tab =>
        chrome.runtime.sendMessage({
          action: "focusTab",
          payload: {
            id: tab
          }
        })
      )
  );
}

/**
 * Opens the missing projection windows
 * @param {Number[]} displays - what each window displays, by position (index - 1)
 * @returns {Promise<Number[]>} ids of all open windows
 */
async function getProjectTab(displays = displaySettings) {
  for (const [i, display] of displays.entries()) {
    const index = i + 1;
    if (display && !projectTabs[index]) {
      projectTabs[index] = await createProjectTab(index);
    }
  }
  return Object.values(projectTabs);
}

function closeProjectTab(index) {
  delete projectTabs[index];
}

async function createProjectTab(index) {
  const response = await createChromeWindow(index);
  return response ? response.id : null;
}

if (typeof module === "object" && typeof module.exports === "object") {
  module.exports = {
    getVerseEvent
  };
}
