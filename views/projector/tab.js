/**
 * @global marked
 * @global DOMPurify
 */

// Get displayIndex from URL parameters
const urlParams = new URLSearchParams(window.location.search);
const displayIndex = parseInt(urlParams.get("index")) || 1;

import { applyRootStyles, BIBLE_TABS_URL, initUserOptions } from "../settings/common.js";
import { showWindowNumber } from "./window-icon.js";

// ================================
//    C o n s t a n t s
// ================================

const animateKeys = {
  //"⌃⌘F": "F11", // TODO test on mac Os (isMac)
  F11: "F11",
  ArrowUp: "ArrowUp",
  ArrowDown: "ArrowDown"
};

const isMac = /(Mac)/i.test(navigator.platform);

let slide;
let maxFontSize;

// Load slide after displayIndex is properly set
async function loadSlideForWindow() {
  slide = await initUserOptions(true, displayIndex);
  maxFontSize = getMaxFontSize(slide);
  applyRootStyles(slide);
}

// ================================
//   Helper functions
// ================================

/**
 * Replace hyphens with non-breaking hyphens in text nodes only
 * This preserves hyphens in HTML attributes like style="margin-top" or class="favorite-link"
 */
function replaceHyphensInTextNodes(element) {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT, null, false);
  const textNodes = [];

  // Collect all text nodes first to avoid modifying during traversal
  while (walker.nextNode()) {
    textNodes.push(walker.currentNode);
  }

  // Replace hyphens only in text content
  textNodes.forEach(node => {
    if (node.nodeValue && node.nodeValue.includes("-")) {
      node.nodeValue = node.nodeValue.replaceAll("-", "\u2011"); // Unicode non-breaking hyphen
    }
  });
}

// Features the external page may use; everything else (camera, mic, geolocation, clipboard...) is denied
// No "sandbox" attribute: most embeds (YouTube, Slides) need allow-scripts + allow-same-origin,
// and that combination makes Chrome report a warning in extension Errors.
// Reading the projector window is still blocked by Same-Origin Policy,
// because getSafeFrameUrl only allows https/localhost urls (never chrome-extension://)
const FRAME_ALLOW = "autoplay; fullscreen; encrypted-media; picture-in-picture";

function showFrame(url) {
  let frame = document.getElementById("external-frame");
  if (!frame) {
    frame = document.createElement("iframe");
    frame.id = "external-frame";
    frame.allow = FRAME_ALLOW;
    frame.allowFullscreen = true; // legacy attribute, some embeds still check it (eg. YouTube fullscreen button)
    frame.referrerPolicy = "strict-origin-when-cross-origin"; // YouTube embeds require a referrer (Error 153 without it)
    try {
      document.body.appendChild(frame);
    } catch (e) {
      console.info("Error appending iframe:", e);
    }
    document.body.appendChild(frame);
  }
  frame.src = url;
  document.body.classList.add("frame-mode");
}

function removeFrame() {
  const frame = document.getElementById("external-frame");
  if (frame) {
    frame.src = "about:blank"; // stop audio/video before removing
    frame.remove();
  }
  document.body.classList.remove("frame-mode");
}

function updateText(text, markdown, nonBreakingHyphens = false) {
  removeFrame();
  const root = document.getElementById("root");
  if (markdown) {
    text = window.marked.parse(text);
    text = text.replaceAll("  ", " &nbsp;"); // replace double spaces with non-breaking space
  }
  text = window.DOMPurify.sanitize(text);

  root.innerHTML = text;

  if (nonBreakingHyphens) {
    replaceHyphensInTextNodes(root);
  }

  // Live Text checkboxes (markdown or html) can be checked from projector
  $$('li input[type="checkbox"]').forEach(checkbox => {
    checkbox.disabled = false;
  });

  adjustRefFontSize();
  adjustBodySize();
}

// Reload the slide for this window
function reloadSlide(sendResponse) {
  loadSlideForWindow()
    .then(() => {
      adjustRefFontSize();
      adjustBodySize();
      sendResponse({ status: 200 });
    })
    .catch(error => {
      sendResponse({ status: 500, error: error.message });
    });
}

function updateTextEvent({ index, text, markdown, nonBreakingHyphens }, sendResponse) {
  if (typeof index === "undefined" || index === displayIndex) {
    updateText(text, markdown, nonBreakingHyphens);
    sendResponse({ status: 200 });
  } else {
    sendResponse({ status: 201 });
  }
}

function updateFrameEvent({ index, url } = {}, sendResponse) {
  if (typeof index !== "undefined" && index !== displayIndex) {
    sendResponse({ status: 201 });
    return;
  }
  if (!url) {
    removeFrame();
    sendResponse({ status: 200 });
    return;
  }
  const safeUrl = getSafeFrameUrl(url);
  if (!safeUrl) {
    sendResponse({
      status: 400,
      error: "Invalid url. Only https:// (or http://localhost) urls without credentials are allowed"
    });
    return;
  }
  showFrame(safeUrl);
  sendResponse({ status: 200 });
}

function initRuntimeEvents() {
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    switch (request.action) {
      case "updateText": {
        updateTextEvent(request.payload, sendResponse);
        break;
      }
      case "updateFrame": {
        updateFrameEvent(request.payload, sendResponse);
        break;
      }
      case "previewRootStyles": {
        setRootStyles(request.payload);
        maxFontSize = getMaxFontSize(slide);
        adjustRefFontSize();
        adjustBodySize();
        sendResponse({ status: 200 });
        break;
      }
      case "slideSelectionChanged": {
        const { windowIndex } = request.payload;

        if (windowIndex === displayIndex) {
          reloadSlide(sendResponse);
          return true; // Will respond asynchronously
        } else {
          sendResponse({ status: 200 });
        }
        break;
      }
      case "resetRootStyles": {
        reloadSlide(sendResponse);
        return true; // Will respond asynchronously
      }
    }
  });
}

function initEvents() {
  initRuntimeEvents();
  // TODO check if we want to have clock?
  initClock();
  const dockBar = createDockBar();
  dockBar.addEventListener("submit", e => {
    e.preventDefault();
    onReferenceSubmit(dockBar);
    dockBar.classList.remove("focused");
  });

  window.addEventListener(
    "resize",
    debounce(() => {
      maxFontSize = getMaxFontSize(slide);
      adjustRefFontSize();
      adjustBodySize();
      animateFocusBtn("F11");
    }, 300)
  );

  initShiftKeyEvents();

  document.addEventListener("keydown", e => {
    selectByKeys(e.key);
    animateFocusBtn(e.key);
  });
  if (slide.actionsDisplay === "false") {
    document.body.classList.add("focus-lost");
  }
  window.addEventListener("blur", () => {
    document.body.classList.add("focus-lost");
  });
  window.addEventListener("focus", () => {
    if (slide.actionsDisplay === "true") {
      document.body.classList.remove("focus-lost");
    }
  });

  document.querySelector(".actions").addEventListener("click", e => {
    if (e.target.matches(".action-btn")) {
      selectByKeys(e.target.getAttribute("data-key"));
    }
  });

  const fullScreenBtn = document.querySelector('.action-btn[data-key="F11"]');
  if (isMac) {
    fullScreenBtn.innerText = "⌃⌘F";
  }
  fullScreenBtn.addEventListener("click", () => {
    // TODO need to support multiple projectors
    toggleFullScreen(1);
  });

  setTimeout(() => {
    animateFocusBtn("F11");
  }, 1000);

  // Add listener for checkbox clicks in the document
  document.addEventListener("click", async function (e) {
    const checkbox = e.target;
    if (!(checkbox.tagName === "INPUT" && checkbox.type === "checkbox")) {
      return;
    }
    const li = checkbox.closest("li");
    if (!li) {
      return;
    }
    const index = $$('li input[type="checkbox"]').findIndex(input => input === checkbox);

    const tab = await getTab();
    chrome.tabs.sendMessage(tab.id, {
      action: "checkboxUpdate",
      index: index,
      checked: checkbox.checked
    });
    // focus checked checkbox (as it was replaced)
    setTimeout(() => {
      $$('li input[type="checkbox"]')[index]?.focus();
    }, 100);
  });
}

function animateFocusBtn(key) {
  key = animateKeys[key];
  if (key) {
    const btn = document.querySelector(`.action-btn[data-key="${key}"]`);
    if (btn) {
      btn.classList.remove("focus");
      btn.classList.add("focus");
      setTimeout(() => {
        btn.classList.remove("focus");
      }, 200);
    }
  }
}

function toggleFullScreen(index) {
  chrome.runtime.sendMessage({
    action: "fullscreen",
    payload: {
      index
    }
  });
}

async function selectByKeys(key) {
  const tab = await getTab();
  if (tab) {
    chrome.tabs.sendMessage(tab.id, {
      action: "tabkeydown",
      payload: key
    });
  } else {
    if (key === "Escape") {
      updateText("");
    }
  }
}

async function getTab() {
  let [tab] = await chrome.tabs.query({
    active: true,
    url: BIBLE_TABS_URL
  });
  if (!tab) {
    [tab] = await chrome.tabs.query({
      url: BIBLE_TABS_URL
    });
  }
  return tab;
}

async function onReferenceSubmit(dockBar) {
  const tab = await getTab();
  if (tab) {
    const input = $("[name=reference]", dockBar);
    const reference = input.value;
    input.value = "";
    await chrome.tabs.sendMessage(tab.id, {
      action: "referencerequest",
      shiftKey: isShiftKeyPressed,
      payload: reference
    });
  }
}

function getMaxFontSize(slide) {
  const fontSize = parseInt(slide.maxFontSize);
  // calculate browser width and minimum font size
  const zoom = Math.round(window.innerWidth / 12);
  // console.debug("max font size %o -> %o", { fontSize, zoom }, Math.min(fontSize, zoom));
  return Math.min(fontSize, zoom);
}

const shadowBreakpoints = {
  35: [1, 1, 1],
  50: [1, 1, 2],
  70: [4, 2, 4]
};

function getIntervalValue(intervals, limit) {
  const keys = Object.keys(intervals);
  const [first] = keys;
  let value = intervals[first];
  keys.forEach(function (key) {
    if (limit >= key) {
      value = intervals[key];
    }
  });
  return value;
}

function updateShadows(fontSize) {
  const [shadowX, shadowY, shadowBlur] = getIntervalValue(shadowBreakpoints, fontSize);
  const root = $(":root");
  root.style.setProperty("--shadowOffsetX", shadowX + "px");
  root.style.setProperty("--shadowOffsetY", shadowY + "px");
  root.style.setProperty("--shadowBlur", shadowBlur + "px");
}

function decreaseFontSize(el) {
  if (el && el.scrollWidth > el.offsetWidth) {
    const computedStyle = window.getComputedStyle(el);
    const fontSize = computedStyle.fontSize;
    const newFontSize = parseInt(fontSize) - 1;
    el.style.fontSize = newFontSize + "px";
    return true;
  }
  return false;
}

function adjustRefFontSize() {
  const ref = $("h1.reference");
  if (ref && ref.style.fontSize) {
    // reset it to initial value from css then let it decrease to fit the screen if needed
    ref.style.fontSize = "";
  }
  while (decreaseFontSize(ref)) {}
}

function adjustBodySize() {
  const minFontSize = 10;
  let fontSize = maxFontSize;
  const body = document.body;
  // elements that could exceed screen width
  const wideElements = $$("table, .singlelines p");
  const padding = 1 * slide.rootPaddingLeft + 1 * slide.rootPaddingRight;
  let shouldDecrease = false;
  do {
    body.style.fontSize = fontSize + "px";
    const zoom = Math.round(body.offsetHeight / window.innerHeight);
    const step = Math.max(1, Math.min(zoom, fontSize - minFontSize, 20));
    //console.debug({ step, zoom, fontSize });
    fontSize = fontSize - step;
    shouldDecrease = body.offsetHeight > window.innerHeight;
    if (fontSize >= minFontSize && !shouldDecrease) {
      const hasWideElement = wideElements.some(el => el.scrollWidth > window.innerWidth - padding);
      if (hasWideElement) {
        shouldDecrease = true;
      }
    }
  } while (fontSize >= minFontSize && shouldDecrease);

  updateShadows(fontSize + 1);
}

function setRootStyles(styles) {
  Object.assign(slide, styles);
  applyRootStyles(styles);
}

function formatClockTime(date, format) {
  if (format === "12h" || format === "12h-ampm") {
    const minutes = date.getMinutes().toString().padStart(2, "0");
    const hours = date.getHours();
    const h = hours % 12 || 12;
    if (format === "12h-ampm") {
      const ampm = hours >= 12 ? "PM" : "AM";
      return `${h}:${minutes} ${ampm}`;
    }
    return `${h}:${minutes}`;
  }
  return date.toTimeString().substring(0, 5);
}

function initClock() {
  const root = document.getElementById("root");
  const date = new Date();
  root.dataset.text = formatClockTime(date, slide && slide.clockFormat);
  setTimeout(initClock, (60 - date.getSeconds()) * 1000);
}

async function start() {
  // Set title and icon based on displayIndex
  // Chrome on macOS doesn't show the page icon in the title bar of popup windows -> number emoji in title.
  // The icon is set there too: harmless, and if Chrome shows it one day, only the emoji must be removed.
  const emoji = isMac ? (displayIndex === 2 ? "2️⃣ " : "1️⃣ ") : "";
  document.title = `${emoji}Bible - Window ${displayIndex}`;
  showWindowNumber(displayIndex).catch(e => console.warn("could not set the window icon", e));

  // Load slide for this window
  await loadSlideForWindow();

  initEvents();
}

// ================================
//   S t a r t
// ================================

start();
