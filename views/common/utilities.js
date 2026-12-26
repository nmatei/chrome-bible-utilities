let isShiftKeyPressed = false;

function $(selector, parent) {
  return (parent || document).querySelector(selector);
}

function $$(selector, parent) {
  return [...(parent || document).querySelectorAll(selector)];
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function swapElements(array, index1, index2) {
  [array[index1], array[index2]] = [array[index2], array[index1]];
}

function setFormValues(form, values) {
  Object.entries(values).forEach(([key, value]) => {
    const input = form[key];
    if (input && input.type !== "file") {
      input.value = value;
      if (typeof input.setAttribute === "function") {
        // Ensure the attribute is updated
        input.setAttribute("value", value);
      }
    }
  });
}

/**
 * use when sleep is needed in background script to be sure is executed correctly.
 * when a tab is inactive in Chrome it will trotle the setTimeout to 1000ms
 */
async function backgroundSleep(ms) {
  return chrome.runtime.sendMessage({
    action: "backgroundSleep",
    payload: ms
  });
}

async function asyncForEach(array, callback) {
  for (let index = 0; index < array.length; index++) {
    await callback(array[index], index, array);
  }
}

/**
 *
 * @param fn
 * @param delay
 * @returns {(function(): void)|*}
 */
function debounce(fn, delay) {
  let timer = null;
  return function () {
    const context = this,
      args = arguments;
    clearTimeout(timer);
    timer = setTimeout(function () {
      fn.apply(context, args);
    }, delay);
  };
}

/**
 *
 * @param {String} selector
 * @param {Number} timeout
 * @param {Number} retryInterval
 * @returns {Promise<null | HTMLElement>}
 */
function waitElement(selector, timeout = 30000, retryInterval = 100) {
  return new Promise((resolve, reject) => {
    let el = $(selector);
    if (el) {
      resolve(el);
      return;
    }
    const endTime = Date.now() + timeout;
    const refreshIntervalId = setInterval(() => {
      el = $(selector);
      if (el) {
        clearInterval(refreshIntervalId);
        resolve(el);
      } else if (endTime < Date.now()) {
        clearInterval(refreshIntervalId);
        //reject("timeout");
        resolve(null);
      }
    }, retryInterval);
  });
}

function download(text, name, type) {
  const anchor = document.createElement("a");
  anchor.className = "download-js-link";
  anchor.id = "download-html";
  anchor.innerHTML = "downloading...";
  anchor.style.display = "none";
  document.body.appendChild(anchor);

  const file = new Blob([text], { type: type });
  anchor.href = URL.createObjectURL(file);
  anchor.download = name;
  anchor.click();
  document.body.removeChild(anchor);
}

function fillNumbers(from, to) {
  let numbers = [from, to];
  numbers.sort((a, b) => a - b);
  const [first, last] = numbers;
  numbers = new Array(last - first + 1).fill(0).map((n, i) => first + i);
  return numbers;
}

function copyToClipboard(text) {
  navigator.clipboard.writeText(text);
}

const referenceSplitterRegExp = /\s*[;,\n]\s*/;

const multiSpaceRegExp = /\s+/g;
// dashes copied from web pages (‐ ‑ ‒ – — ― −) are not the "-" used in references
const dashesRegExp = /[‐-―−]/g;

function normalizeDashes(text) {
  return text.replace(dashesRegExp, "-");
}
// used to identify if the reference is having only [verses] only from current book
const searchVersesNrsRegExp = /^\s*\d+\s*(-\s*\d+)?\s*$/;
// used to identify if the reference is [chapter + verses] only from current book
const searchChapterNrRegExp = /^\s*\d+\s*[:\s]\s*\d+\s*(-\s*\d+)?\s*$/;

function splitVerses(verses) {
  verses = verses.trim();
  if (!verses) {
    return [];
  }
  return verses
    .split(referenceSplitterRegExp)
    .map(v => v.trim())
    .filter(v => v);
}

/**
 * Find a book by a partial name, ignoring case and diacritics: the names that start with the text
 *   come first ("Eph" -> Ephesians, not Zephaniah), then the ones that contain it ("cor" -> 1 Corinteni).
 * @template T
 * @param {T[]} items
 * @param {String} book - full or partial name, in the language of the items
 * @param {(item: T) => String|undefined} getName
 * @returns {T|undefined}
 */
function findByBookName(items, book, getName) {
  book = latinizeText(book.toLowerCase());
  const names = items.map(item => latinizeText((getName(item) || "").toLowerCase()));
  let index = names.findIndex(name => name.startsWith(book));
  if (index === -1) {
    index = names.findIndex(name => name.includes(book));
  }
  return items[index];
}

function findBookText(book, booksCache) {
  return findByBookName(booksCache, book, name => name);
}

// Resolve a localized/partial book name to its entry in the books cache.
function findBook(book, booksCacheObj) {
  return findByBookName(booksCacheObj, book, e => e.name);
}

// Resolve a localized/partial book name to its USFM url key (e.g. "ioan" -> "JHN").
function findBookKey(book, booksCacheObj) {
  const found = findBook(book, booksCacheObj);
  return found ? found.key : undefined;
}

/**
 * Chapter of a reference, capped to the last chapter of its book, so 'Matei 44' opens
 *   Matei 28 instead of a url that does not exist (eg. .../MAT.44.VDC).
 * @param {String} book - book name in the current language
 * @param {Number|String} chapter - chapter as written in the reference
 * @param {BibleBook[]} booksCacheObj - books of the loaded version
 * @returns {Number|String} chapter - unchanged when the book or its chapter count is unknown,
 *   eg. the cache was scraped from the book popover, which only has names
 */
function limitChapter(book, chapter, booksCacheObj) {
  const chapters = findBook(book, booksCacheObj)?.chapters;
  return chapters && parseInt(chapter) > chapters ? chapters : chapter;
}

// Build a pin item from raw text. Stamps the language-independent USFM `key`
// when the text parses as a reference AND its book resolves in the current cache.
// Custom text (or refs added before the cache loaded) come back as `{ text }`.
function makePinItem(text, booksCacheObj) {
  const item = { text };
  const match = getVerseInfo(text);
  if (match) {
    const key = findBookKey(match.book, booksCacheObj);
    if (key) {
      item.key = key;
    }
  }
  return item;
}

// Display text for a pin. References are rebuilt from their `key` using the
// current language's book name (so they relocalize on a version switch);
// numbers come from parsing the stored text (digits are language-independent).
function displayPinText(pin, booksCacheObj) {
  if (pin.key) {
    const match = getVerseInfo(pin.text);
    // Keep the user's stored shorthand (e.g. "Mat", "Ps") as long as it still
    // resolves to the same book in the current language. Only rebuild from the
    // key (full localized name) when the text no longer matches — i.e. the
    // source language/version was switched after the pin was added.
    if (match && findBookKey(match.book, booksCacheObj) === pin.key) {
      return pin.text;
    }
    const book = booksCacheObj.find(b => b.key === pin.key);
    if (book && book.name) {
      if (match) {
        return getVerseStr({
          book: book.name,
          chapter: match.chapter,
          verse: match.verse,
          to: match.to
        });
      }
      return book.name;
    }
  }
  return pin.text;
}

// True when a pin is a bible reference. Re-resolves against the cache so a ref
// added before the cache loaded still colors correctly once it is available.
function isPinReference(pin, booksCacheObj) {
  if (pin.key) {
    return true;
  }
  const match = getVerseInfo(pin.text);
  return !!(match && findBookKey(match.book, booksCacheObj));
}

// Identity used to dedupe pins (book key + numbers for refs, raw text otherwise).
function pinKey(pin) {
  if (pin.key) {
    const match = getVerseInfo(pin.text) || {};
    return `${pin.key}|${match.chapter || ""}:${match.verse || ""}-${match.to || ""}`;
  }
  return `t|${pin.text}`;
}

function improveBookName(book, bookText) {
  if (!bookText || bookText.startsWith(book)) {
    return book;
  }
  // diacritic-insensitive prefix check, so an accent-free shortcut ("1 imp") is completed
  // with the proper book name's diacritics & casing ("1 Împ") instead of expanding to the full name
  if (latinizeText(bookText.toLowerCase()).startsWith(latinizeText(book.toLowerCase()))) {
    return bookText.substring(0, book.length);
  }
  return bookText;
}

function improveReference(from, booksCache) {
  const match = getVerseInfo(from);
  if (match) {
    const book = match.book;
    const bookText = findBookText(book, booksCache);
    const improved = improveBookName(book, bookText);
    const ref = improved + from.substring(book.length);
    return formatVerseRef(ref);
  }
  return from;
}

function fixSplitedRefereces(verses) {
  if (verses.length < 2) {
    return verses;
  }
  // fix if we have referece in simplified format
  // make sure to add them to pinned list using Book name
  // search book name from preview reference (first available)

  let lastBookReference = null;
  // verses only ("18") continue the reference right before them, not one before a custom text
  let afterReference = false;

  return verses.map(v => {
    // Check if the verse has a book name reference
    const match = getVerseInfo(v);

    // If this is a full reference with a book name, remember it and return as is
    if (match && match.book) {
      lastBookReference = match;
      afterReference = true;
      return v;
    }

    // If it's just a chapter:verse format (no book name), use the last book reference
    if (lastBookReference && searchChapterNrRegExp.test(v)) {
      const reference = `${lastBookReference.book} ${v}`;
      lastBookReference = getVerseInfo(reference);
      afterReference = true;
      return reference;
    }

    // "John 3:16, 18" -> "John 3:18", but "Ps 23, 24" (no verses) -> "Ps 24"
    if (afterReference && searchVersesNrsRegExp.test(v)) {
      const { book, chapter, verse } = lastBookReference;
      return verse ? `${book} ${chapter}:${v}` : `${book} ${v}`;
    }

    afterReference = false;
    return v;
  });
}

const listBulletRegExp = /^[•·▪*-]\s+/;
const listNumberRegExp = /^(\d+)[.)]\s+/;
// number of a book: 1-3 or I-III (latin or cyrillic letters), followed by its name
const bookNumberRegExp = /^([1-3]|[IІ]{1,3})\s+(?=\p{L})/iu;

function isBookReference(text, booksCacheObj) {
  const match = getVerseInfo(text);
  return !!(match && findBookKey(match.book, booksCacheObj));
}

/**
 * Write the number of a book as the loaded version does, some use "2 Kings" (NIV), others
 *   "II Kings" (NKJV) or "2. Könige" (German).
 * @param {String} text - reference, eg. "II Kings 5:14"
 * @param {BibleBook[]} booksCacheObj - books of the loaded version
 * @returns {String} text - unchanged when its book is already found or there is no such book
 */
function adaptBookNumber(text, booksCacheObj) {
  const match = text.match(bookNumberRegExp);
  if (!match || isBookReference(text, booksCacheObj)) {
    return text;
  }
  const number = parseInt(match[1]) || match[1].length;
  const name = text.substring(match[0].length);
  return (
    [`${number}`, "I".repeat(number), `${number}.`]
      .map(prefix => `${prefix} ${name}`)
      .find(reference => isBookReference(reference, booksCacheObj)) || text
  );
}

/**
 * Format a pasted list of references as one line for the "Add Ref's" input, which would
 *   otherwise drop the new lines ("John 3:16Romans 8:28").
 * Book names stay in the user's language, short or long as they were written.
 * Text that is not a reference is kept.
 * @param {String} text - separated by new lines, [ , ] or [ ; ]
 * @param {BibleBook[]} booksCacheObj - books of the loaded version
 * @returns {String} references separated by "; "
 */
function formatPastedReferences(text, booksCacheObj) {
  let lines = normalizeDashes(text)
    .split(/[\r\n]+/)
    .map(line => line.replace(multiSpaceRegExp, " ").trim().replace(listBulletRegExp, ""))
    .filter(Boolean);

  // numbered list (1. 2. 3.), but not numbered books (eg. German "1. Mose 3", "2. Mose 4")
  const numbered = lines.length > 1 && lines.every((line, i) => line.match(listNumberRegExp)?.[1] === `${i + 1}`);
  if (numbered && !lines.every(line => isBookReference(splitVerses(line)[0] || "", booksCacheObj))) {
    lines = lines.map(line => line.replace(listNumberRegExp, ""));
  }

  const booksCache = booksCacheObj.map(b => b.name);
  const references = lines
    .flatMap(splitVerses)
    .map(v => adaptBookNumber(v, booksCacheObj))
    .map(v => (isBookReference(v, booksCacheObj) ? improveReference(v, booksCache) : v));
  return fixSplitedRefereces(references).join("; ");
}

function initShiftKeyEvents() {
  window.addEventListener("keydown", e => {
    if (e.key === "Shift") {
      isShiftKeyPressed = true;
      document.body.classList.add("shift-pressed");
    }
  });
  window.addEventListener("keyup", e => {
    if (e.key === "Shift") {
      isShiftKeyPressed = false;
      document.body.classList.remove("shift-pressed");
    }
  });
}

/**
 * Validate a URL that will be loaded inside the projector iframe.
 * Only https (or http on localhost) pages are allowed, without embedded credentials,
 * so the page can never be same-origin with the extension.
 * @param {string} url
 * @returns {string|null} normalized href or null when not allowed
 */
function getSafeFrameUrl(url) {
  if (typeof url !== "string" || !url.trim() || url.length > 2048) {
    return null;
  }
  let parsed;
  try {
    parsed = new URL(url.trim());
  } catch (e) {
    return null;
  }
  if (parsed.username || parsed.password) {
    return null;
  }
  const isLocalhost = ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
  if (parsed.protocol === "https:" || (parsed.protocol === "http:" && isLocalhost)) {
    return parsed.href;
  }
  return null;
}

/**
 * Live text shortcut to project an external page: the whole text is "iframe: <url>"
 * or an embed snippet copied as is (eg. YouTube Share / Embed): <iframe ... src="<url>" ...></iframe>
 * @param {string} text
 * @returns {string|null} the url (not validated) or null when text is not an iframe command
 */
function getLiveTextFrameUrl(text) {
  if (typeof text !== "string") {
    return null;
  }
  text = text.trim();
  const match = text.match(/^iframe:\s*(\S+)$/i);
  if (match) {
    return match[1];
  }
  const snippet = text.match(/^<iframe\b[^>]*?\ssrc\s*=\s*(["'])([^"'<>\s]+)\1[^>]*>\s*(<\/iframe>)?$/i);
  return snippet ? snippet[2].replaceAll("&amp;", "&") : null;
}

const windowBoundsKeys = ["left", "top", "width", "height", "state"];

/**
 * Only the position/size of a window (chrome.windows.Window or stored settings).
 * @returns {{left, top, width, height, state}|null}
 */
function pickWindowBounds(win) {
  if (!win || typeof win.left !== "number" || typeof win.top !== "number") {
    return null;
  }
  return windowBoundsKeys.reduce((bounds, key) => {
    if (typeof win[key] !== "undefined") {
      bounds[key] = win[key];
    }
    return bounds;
  }, {});
}

/**
 * true when two window positions are different (a few px tolerance for OS rounding)
 */
function windowBoundsDiffer(a, b, tolerance = 4) {
  if (!a || !b) {
    return !!a !== !!b;
  }
  if ((a.state || "normal") !== (b.state || "normal")) {
    return true;
  }
  return ["left", "top", "width", "height"].some(key => Math.abs((a[key] || 0) - (b[key] || 0)) > tolerance);
}

/**
 * Same rule as chrome.windows.create: at least 50% of the window must be on the connected displays.
 * @param {{left, top, width, height}} bounds
 * @param {{bounds: {left, top, width, height}}[]} displays - chrome.system.display.getInfo()
 */
function isOnConnectedDisplay(bounds, displays) {
  if (!bounds || !displays || !displays.length) {
    return false;
  }
  const width = bounds.width || 1;
  const height = bounds.height || 1;
  const visible = displays.reduce((sum, display) => {
    const d = display.bounds || display;
    const w = Math.min(bounds.left + width, d.left + d.width) - Math.max(bounds.left, d.left);
    const h = Math.min(bounds.top + height, d.top + d.height) - Math.max(bounds.top, d.top);
    return sum + (w > 0 && h > 0 ? w * h : 0);
  }, 0);
  return visible >= (width * height) / 2;
}

/**
 * The display that shows most of the window (null when the window is not on any display).
 */
function findWindowDisplay(bounds, displays) {
  if (!bounds || !displays) {
    return null;
  }
  let best = null;
  let bestArea = 0;
  displays.forEach(display => {
    const d = display.bounds || display;
    const w = Math.min(bounds.left + (bounds.width || 1), d.left + d.width) - Math.max(bounds.left, d.left);
    const h = Math.min(bounds.top + (bounds.height || 1), d.top + d.height) - Math.max(bounds.top, d.top);
    const area = w > 0 && h > 0 ? w * h : 0;
    if (area > bestArea) {
      best = display;
      bestArea = area;
    }
  });
  return best;
}

/**
 * Normal size bounds, centered on the display (to move a window there before making it fullscreen / maximized).
 */
function centerOnDisplay(size, display) {
  const area = display.workArea || display.bounds || display;
  const width = Math.min(size.width || 800, Math.round(area.width * 0.8));
  const height = Math.min(size.height || 600, Math.round(area.height * 0.8));
  return {
    left: area.left + Math.round((area.width - width) / 2),
    top: area.top + Math.round((area.height - height) / 2),
    width,
    height
  };
}

/**
 * Name of a display: its real name (screenLabels, from window.getScreenDetails, see
 * views/popup/screen-labels.js) or a description when the user did not allow it.
 */
function getDisplayName(display, screenLabels = {}) {
  const label = screenLabels[display.id];
  if (label) {
    return display.isPrimary ? `${label}, main` : label;
  }
  const kind = display.isInternal ? "built-in" : display.isPrimary ? "main" : "external";
  const { width, height } = display.bounds;
  return `${kind} ${width}×${height}`;
}

/**
 * Displays numbered by position: left to right, then top to bottom (System Settings > Displays).
 * @returns {{id, number, name}[]} in the same order as displays
 */
function describeDisplays(displays, screenLabels = {}) {
  const sorted = [...displays].sort((a, b) => a.bounds.left - b.bounds.left || a.bounds.top - b.bounds.top);
  return displays.map(display => ({
    id: display.id,
    number: sorted.indexOf(display) + 1,
    name: getDisplayName(display, screenLabels)
  }));
}

/**
 * eg. "fullscreen on Screen 3 – DELL S2721QS (2)"
 * @param {{state?: string}|null} bounds
 * @param {{number?: number, name: string}|null} screen - from describeDisplays, number missing when not connected
 */
function formatWindowPosition(bounds, screen) {
  const state = (bounds && bounds.state) || "normal";
  if (!screen) {
    return `${state} on an unknown screen`;
  }
  return screen.number
    ? `${state} on Screen ${screen.number} – ${screen.name}`
    : `${state} on ${screen.name} (not connected)`;
}

/**
 * The popup windows that show a page of this extension
 * @param {Array<{id?: number, type?: string, tabs?: Array<{url?: string, pendingUrl?: string}>}>} windows
 * @param {string} pageUrl - full url, without parameters
 * @param {number} [index] - projection window (?index=1), 0 / missing for pages without index
 */
function findExtensionWindows(windows, pageUrl, index) {
  return windows.filter(
    win =>
      win.type === "popup" &&
      (win.tabs || []).some(tab => {
        // a just created window has only pendingUrl
        const [page, search] = (tab.url || tab.pendingUrl || "").split("#")[0].split("?");
        return page === pageUrl && (!index || Number(new URLSearchParams(search).get("index") || 1) === index);
      })
  );
}

if (typeof module === "object" && typeof module.exports === "object") {
  module.exports = {
    splitVerses,
    normalizeDashes,
    improveReference,
    improveBookName,
    findBookText,
    findBook,
    findBookKey,
    limitChapter,
    makePinItem,
    displayPinText,
    isPinReference,
    pinKey,
    fixSplitedRefereces,
    adaptBookNumber,
    formatPastedReferences,
    searchVersesNrsRegExp,
    searchChapterNrRegExp,
    getSafeFrameUrl,
    getLiveTextFrameUrl,
    pickWindowBounds,
    windowBoundsDiffer,
    isOnConnectedDisplay,
    findWindowDisplay,
    centerOnDisplay,
    getDisplayName,
    describeDisplays,
    formatWindowPosition,
    findExtensionWindows
  };
}
