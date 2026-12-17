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

function verseNumberSpan(verseNr) {
  const raw = String(verseNr || "").trim();
  if (!raw) {
    return null;
  }
  if (typeof parseGroupedVerseLabel === "function") {
    const group = parseGroupedVerseLabel(raw);
    if (group) {
      return { start: group.from, end: group.to };
    }
  }
  const m = raw.match(/^(\d+)(?:\s*-\s*(\d+))?/);
  if (!m) {
    return null;
  }
  const start = parseInt(m[1], 10);
  const end = m[2] ? parseInt(m[2], 10) : start;
  return { start, end };
}

function verseDisplayBreaks(versesInfo) {
  const lastEnd = { false: null, true: null };
  return (versesInfo || []).map(v => {
    const span = verseNumberSpan(v && v.verseNr);
    const stream = !!(v && v.parallel);
    const gap = !!(span && lastEnd[stream] != null && span.start > lastEnd[stream] + 1);
    if (span) {
      lastEnd[stream] = span.end;
    }
    return gap;
  });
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

function bookQueryText(book) {
  return latinizeText(String(book || "").toLowerCase()).trim();
}

function bookQueryReady(query) {
  return query.replace(/\s/g, "").length >= 2;
}

// Prefix match first, then substring. No match until two characters are typed.
function findMatchingBook(query, items, getName) {
  const q = bookQueryText(query);
  if (!items || !items.length || !bookQueryReady(q)) {
    return undefined;
  }
  const prefix = items.find(item => {
    const name = latinizeText(String(getName(item) || "").toLowerCase());
    return name.startsWith(q);
  });
  if (prefix) {
    return prefix;
  }
  return items.find(item => {
    const name = latinizeText(String(getName(item) || "").toLowerCase());
    return name.includes(q);
  });
}

function findBookText(book, booksCache) {
  if (typeof booksCacheObj !== "undefined" && booksCacheObj && booksCacheObj.length) {
    const found = findBook(book, booksCacheObj);
    if (found && found.name) {
      return found.name;
    }
  }
  return findMatchingBook(book, booksCache, e => e);
}

// Resolve a localized/partial book name to its entry in the books cache.
function findBook(book, booksCacheObj) {
  const found = findMatchingBook(book, booksCacheObj, e => e && e.name);
  if (found) {
    return found;
  }
  if (!bookQueryReady(bookQueryText(book))) {
    return undefined;
  }
  const key = typeof resolveBookKeyFromMap === "function" ? resolveBookKeyFromMap(book) : undefined;
  return key && booksCacheObj ? booksCacheObj.find(e => e.key === key) : undefined;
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
 * @param {Array} booksCacheObj - books of the loaded version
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

  return verses.map(v => {
    // Check if the verse has a book name reference
    const match = getVerseInfo(v);

    // If this is a full reference with a book name, remember it and return as is
    if (match && match.book) {
      lastBookReference = match;
      return v;
    }

    // If it's just a chapter:verse format (no book name), use the last book reference
    if (lastBookReference && searchChapterNrRegExp.test(v)) {
      return `${lastBookReference.book} ${v}`;
    }

    return v;
  });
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

if (typeof module === "object" && typeof module.exports === "object") {
  module.exports = {
    splitVerses,
    normalizeDashes,
    improveReference,
    improveBookName,
    findBookText,
    findBook,
    findBookKey,
    findMatchingBook,
    limitChapter,
    makePinItem,
    displayPinText,
    isPinReference,
    pinKey,
    fixSplitedRefereces,
    searchVersesNrsRegExp,
    searchChapterNrRegExp,
    getSafeFrameUrl,
    getLiveTextFrameUrl,
    verseNumberSpan,
    verseDisplayBreaks
  };
}
