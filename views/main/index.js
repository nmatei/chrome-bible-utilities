//let selectedVerses = {};
let selectedVersesNr = [];
let focusChapter = null;
/**
 * Books of the loaded (primary) version, in its language. Rebuilt when the version changes (cacheBooks).
 * @type {BibleBook[]} see the fields in views/bibles/bible.com/common.js
 */
let booksCacheObj = [];
/** @type {String[]} only the names from booksCacheObj */
let booksCache = [];

// true once a page load started (other chapter url / reload) - from that point the stored
//   autoSelectVerse must be kept, it will be used to select the verse after the page loads
let chapterLoading = false;

// true when the book/chapter picker button was not found after page load (bible.com changed it)
//   - selecting a chapter by simulated clicks can't work, don't wait for the titles to change
let chapterPickerMissing = false;

window.addEventListener("load", () => {
  setTimeout(async () => {
    console.info("\x1b[34m\x1b[42m [%s] \x1b[0m", "extension loaded", "Project verses from bible.com");
    await createSettingsActions();
    await loadDisplaySettings();
    await initEvents();
    await checkVerseSelectors();
    makeVerseFocusable();
    syncParallelLines();
    await checkAutoProject();
    await checkProfileSuggestion();
  }, 100);
});

// Keep this tab in sync when display settings change elsewhere (the toolbar
// popup or another bible.com tab) and re-project the current selection so the
// projector reflects the change live.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !changes.displayWindows) return;
  const before = displaySettings;
  setDisplayWindows(normalizeDisplayWindows(changes.displayWindows.newValue));
  // eg. only a name or a slide was changed
  if (displaySettings.every((display, i) => display === before[i])) return;
  const selected = $$(selectedSelector());
  if (selected.length) {
    displayVerses(selected);
  }
});

function makeVerseFocusable() {
  // TODO extract selector
  const versesSelector = `${verseSelectorMatch} > ${verseLabelSelectorMatch}`;
  $$(versesSelector).forEach(label => {
    label.tabIndex = 0;
    // TODO make them selectable on enter...
  });
}

function hasParallelView() {
  return !!$(parallelViewSelector);
}

/**
 * if verse is on multiple line (more paragraphs), merge them in 1 (eg. Mica 5:2)
 * @param versesInfo
 * @returns {array} verses
 */
function mergeParagraphs(versesInfo) {
  return versesInfo.reduce((verses, v) => {
    const prev = verses[verses.length - 1];
    if (v.verseNr) {
      if (prev && prev.parallel === v.parallel && prev.verseNr === v.verseNr) {
        // fixing the case where some verses are 2 times
        // https://www.bible.com/bible/191/PSA.23.VDC?parallel=143
        prev.content = v.content;
      } else {
        verses.push({ ...v });
      }
    } else if (v.content) {
      prev.content += " " + v.content;
    }
    return verses;
  }, []);
}

function getReferences(chapters, versesInfo) {
  return chapters
    .map(chapter => {
      const verses = versesInfo.filter(verse => verse.verseNr && chapter.parallel === verse.parallel);
      let numbers = verses.map(verse => parseInt(verse.verseNr.trim()));

      const groupedNumbers = numbers
        .reduce((acc, n) => {
          const prev = acc[acc.length - 1];
          if (prev && prev[1] + 1 === n) {
            prev[1] = n;
          } else {
            acc.push([n, n]);
          }
          return acc;
        }, [])
        .map(p => (p[0] === p[1] ? p[0] : `${p[0]}-${p[1]}`))
        .join(",");

      let baseRef = chapter.content;
      const v1 = verses[0];
      if (v1 && v1.chapter) {
        baseRef = baseRef.replace(/\d+\s*$/, v1.chapter);
        //console.info("title chapter changed to %o", baseRef);
      }
      return groupedNumbers
        ? `${chapter.version ? `<span class="version">${chapter.version}</span> ` : ""}${baseRef}:${groupedNumbers}`
        : "";
    })
    .filter(Boolean);
}

// TODO https://stackoverflow.com/questions/15532791/getting-around-x-frame-options-deny-in-a-chrome-extension
async function getOtherChapter(url, ref) {
  return new Promise((resolve, reject) => {
    const iframe = document.createElement("iframe");
    iframe.style.display = "none";
    iframe.src = url;
    iframe.onload = function () {
      try {
        const doc = iframe.contentWindow.document;
        cleanUp(doc);
        const verses = [...doc.querySelectorAll(`${verseSelectorMatch}`)];
        const versesInfo = getVersesInfo(verses, false);
        resolve(versesInfo);
      } catch (e) {
        console.debug("read iframe error", e);
        reject("Could not load");
      }
      setTimeout(() => {
        document.body.removeChild(iframe);
      }, 100);
    };
    document.body.appendChild(iframe);
  });
}

function getVersesInfo(verses, showParallel, labelSelector) {
  let separator = " separator";
  let versesInfo = verses.map(v => {
    const verseNr = getVerseNr(v, labelSelector);
    let cls = "";
    let parallel = false;
    if (showParallel) {
      if (v.closest(parallelViewSelector)) {
        cls = `parallel${separator}`;
        separator = ""; // only first parallel verse will have separator
        parallel = true;
      }
    }
    return {
      verseNr,
      content: (v.innerText.substring(verseNr.length) || "").replace(multiSpaceRegExp, " ").trim(),
      parallel,
      cls
    };
  });
  return mergeParagraphs(versesInfo);
}

function addMissingVerses(versesInfo, isParallel) {
  const urlParams = getUrlParams();
  const targetRef = youVersionReferenceMap(urlParams, parseInt(versesInfo[0].verseNr), isParallel);
  const loadUrl = createChapterUrl({
    primary: isParallel ? urlParams.primary : urlParams.parallel,
    book: urlParams.book,
    chapter: targetRef.chapter
  });
  const cache = getCacheVerses(loadUrl);
  if (cache) {
    versesInfo = [
      ...(isParallel ? [] : versesInfo),
      ...versesInfo
        .map((v, i) => {
          // for multi select
          const targetRef = youVersionReferenceMap(urlParams, parseInt(v.verseNr), isParallel);
          const element = cache[Math.max(0, targetRef.verse - 1)];
          if (element) {
            return {
              ...{
                ...element,
                cls: (isParallel ? "" : "parallel") + (i ? "" : " separator"),
                parallel: !isParallel,
                chapter: targetRef.chapter
              }
            };
          } else {
            // TODO Iosua 6:1
            // https://www.bible.com/bible/191/JOS.6.VDC?parallel=201
            console.log("!ref not found", targetRef);
          }
        })
        .filter(Boolean),
      ...(isParallel ? versesInfo : [])
    ];
  }
  return versesInfo;
}

function addVersesFromCache(versesInfo) {
  // will enter only when parallel version is other chapter
  if (!versesInfo.some(v => v.parallel === true)) {
    versesInfo = addMissingVerses(versesInfo, false);
  } else if (!versesInfo.some(v => v.parallel === false)) {
    versesInfo = addMissingVerses(versesInfo, true);
  }
  return versesInfo;
}

function getDisplayVerses(verses, displays) {
  const parallelEnabled = hasParallelView();
  let versesInfo = getVersesInfo(verses, parallelEnabled);
  let chapters = getTitles();

  if ((displays === 1 || displays === 3) && parallelEnabled) {
    versesInfo = addVersesFromCache(versesInfo);
  }
  if (displays !== 3) {
    chapters = chapters.filter(({ parallel }) => displays && parallel === (displays === 1));
    versesInfo = versesInfo.filter(({ parallel }) => displays && parallel === (displays === 1));
  }

  return {
    references: getReferences(chapters, versesInfo),
    versesInfo
  };
}

function getDisplayText({ references, versesInfo }) {
  const versesContent = versesInfo.map(
    ({ cls, verseNr, content }) =>
      `<p class="verse ${cls}">${verseNr ? `<sup>${verseNr}</sup>&nbsp;` : ""}${content}</p>`
  );

  const reference = references.length ? `<h1 class="reference">${references.join(" ")}</h1> ` : "";
  return reference + versesContent.join("\n");
}

async function printSelectedVerses(verses) {
  // an external projectVerses can target only some windows (the others are left as they are)
  const targets = displayWindows.filter(({ index }) => isProjectTarget(index));
  const displays = displaySettings.map((display, i) => (isProjectTarget(i + 1) ? display : 0));
  // windows that display the same thing share the result
  const byDisplay = {};
  const getContent = display => {
    if (!display || !verses.length) {
      return { text: "" };
    }
    if (!byDisplay[display]) {
      const displayVerses = getDisplayVerses(verses, display);
      byDisplay[display] = { verses: displayVerses, text: getDisplayText(displayVerses) };
    }
    return byDisplay[display];
  };
  const contents = targets.map(({ index }) => ({ index, ...getContent(displays[index - 1]) }));
  if (contents.some(({ text }) => text)) {
    // create projector windows first
    await getProjectTab(displays);
  }

  const events = contents.map(({ index, text, verses }) => {
    projectText(text, false, index, true);
    return getVerseEvent(index, verses);
  });
  // other extensions connected to background.js hear what bible.com projects
  notifyVersesProjected(events);
}

function deselectAll() {
  $$(selectedSelector()).forEach(v => {
    v.classList.remove(projected);
  });
}

function selectVerses(verses, deselect) {
  if (deselect === true) {
    deselectAll();
  }
  return verses
    .map(v => {
      v.classList.toggle(projected);

      const label = v.querySelector(`:scope > ${verseLabelSelectorMatch}`);
      return label ? parseInt(label.innerText) : 0;
    })
    .filter(Boolean);
}

function getVerseNumber(verse) {
  const label = verse.querySelector(verseLabelSelectorMatch);
  return label ? parseInt(label.innerText.trim()) || 1 : 1;
}

/**
 * For grouped verses (e.g. label "43-47"), returns the edge verse number
 * based on navigation direction: last number when going forward, first when going back.
 * Falls back to verseNr for regular single verses.
 */
function getVerseEdgeNumber(verseNr, dir) {
  const el = getVerseEls(primaryViewSelector, verseNr)[0] || getVerseEls(parallelViewSelector, verseNr)[0];
  if (el) {
    const label = el.querySelector(`:scope > ${verseLabelSelectorMatch}`);
    if (label) {
      const parsed = parseGroupedVerseLabel(label.innerText);
      if (parsed) {
        return dir > 0 ? parsed.to : parsed.from;
      }
    }
  }
  return verseNr;
}

function setFocusChapter(isParallel) {
  const nextFocusChapter = isParallel ? "parallel" : "primary";
  if (nextFocusChapter !== focusChapter) {
    document.body.classList.remove(`focus-${focusChapter}`);
    document.body.classList.add(`focus-${nextFocusChapter}`);
    focusChapter = nextFocusChapter;
  }
}

function getBulkNumbers(verseNumber, isParallel, selectedVersesNr) {
  let [primary] = selectedVersesNr;
  if (isParallel) {
    if (selectedVersesNr.length % 2 === 0) {
      primary = selectedVersesNr[selectedVersesNr.length / 2];
    } else {
      // TODO test more cases..
      //console.debug("selectedVersesNr.length", selectedVersesNr.length);
    }
  }
  // Expand to the far edge of a grouped verse (e.g. "29-30") based on direction
  const dir = verseNumber >= primary ? 1 : -1;
  const edgeNumber = getVerseEdgeNumber(verseNumber, dir);
  return fillNumbers(edgeNumber, primary);
}

/**
 *
 * @param {number} number - verse number
 * @param {string} view - (primaryViewSelector or parallelViewSelector)
 * @returns {*}
 */
function getVersesContent(number, view = primaryViewSelector) {
  const verses = getVerseEls(view, number);
  return getVersesInfo(verses, false);
}

async function doSelectVerses(verseNumber, isParallel, wasProjected, multiSelect, bulkSelect) {
  const views = [primaryViewSelector, parallelViewSelector];
  if (isParallel) {
    views.reverse();
  }

  let numbers = [verseNumber];

  if (bulkSelect) {
    numbers = getBulkNumbers(verseNumber, isParallel, selectedVersesNr);
  }

  const parallelEnabled = hasParallelView();
  const verses = [];
  const urlParams = isParallel || parallelEnabled ? getUrlParams() : undefined;

  let ref;
  let loadUrl = "";
  numbers.forEach(number => {
    verses.push(...getVerseEls(views[0], number));
    if (isParallel || parallelEnabled) {
      const targetRef = youVersionReferenceMap(urlParams, number, isParallel);
      //console.warn("target reference %o", targetRef);
      if (targetRef.chapter === urlParams.chapter) {
        verses.push(...getVerseEls(views[1], targetRef.verse));
      } else {
        if (!loadUrl) {
          ref = {
            primary: isParallel ? urlParams.primary : urlParams.parallel,
            book: urlParams.book,
            chapter: targetRef.chapter
          };
          loadUrl = createChapterUrl(ref);
          //console.warn("missing %o", isParallel ? "primary" : "parallel", targetRef, loadUrl);
        }
      }
    }
  });

  // Deduplicate: grouped verses (e.g. "29-30") match multiple numbers in the range
  // and the same element would be pushed more than once, causing toggle to cancel.
  const uniqueVerses = [...new Set(verses)];

  setFocusChapter(isParallel);

  if (!multiSelect || bulkSelect) {
    deselectAll();
  }

  if (!wasProjected || multiSelect) {
    selectedVersesNr = selectVerses(uniqueVerses);
  }

  await cacheVersesInfo(loadUrl, ref);

  const selectedVerses = $$(selectedSelector());
  await displayVerses(selectedVerses);
  return selectedVerses;
}

function showVerseContextMenu(e) {
  const target = e.target;
  const verse = target.closest(verseSelectorMatch);
  const verseNumber = getVerseNumber(verse);
  const isParallel = target.closest(parallelViewSelector);

  const actions = [
    {
      text: "Add to list & project",
      icon: icons.bringToFront,
      handler: () => {
        onReferenceRequest({ payload: verseNumber, shiftKey: true, altKey: true });
      }
    },
    {
      text: "Add to list",
      icon: icons.favorite,
      handler: () => {
        onReferenceRequest({ payload: verseNumber, project: false });
      }
    },
    "-",
    {
      text: "Copy verse",
      icon: icons.copy,
      handler: async () => {
        // TODO check Parallel refs for Russian
        const verses = getAllVersesContent([verseNumber], isParallel ? parallelViewSelector : undefined);
        const titles = getChapterTitles();
        const ref = formatVerseRef((isParallel ? titles[1] : titles[0]) + ":" + verseNumber);
        const allVerses = [`📌 ${ref}`, verses.join("\n") + "\n"].join("\n");
        copyToClipboard(allVerses);
        //await onReferenceCopy([e.target]);
      }
    }
  ];
  const menu = getContextMenu(actions);
  showByCursor(menu, e);
}

async function selectVersesToProject(e) {
  const target = e.target;
  if (target.matches(verseLabelSelectorMatch)) {
    e.stopPropagation();
    e.preventDefault();

    const multiSelect = e.ctrlKey || e.metaKey; // metaKey for MacOs
    const bulkSelect = e.shiftKey;
    const altKey = e.altKey;

    const verse = target.closest(verseSelectorMatch);
    const verseNumber = getVerseNumber(verse);
    const isParallel = target.closest(parallelViewSelector);
    const wasProjected = altKey ? false : verse.classList.contains(projected);

    await doSelectVerses(verseNumber, !!isParallel, wasProjected, multiSelect, bulkSelect);

    // const parallelEnabled = hasParallelView();
    // const verses = $$(selectedSelector());
    // const versesInfo = getVersesInfo(verses, parallelEnabled);
    // selectedVerses[verseNumber] = versesInfo;
    // console.warn("selectedVerses", selectedVerses);

    if (altKey) {
      await bringTabToFront();
    }
  }
}

async function displayVerses(verses) {
  return printSelectedVerses(verses);
}

async function selectByKeys(key) {
  let dir = 0;
  switch (key) {
    case "Escape": {
      deselectAll();
      await displayVerses([]);
      return;
    }
    // Left / Right are not used: bible.com uses them to change the chapter
    case "ArrowUp": {
      dir = -1;
      break;
    }
    case "ArrowDown": {
      dir = 1;
      break;
    }
  }

  if (dir) {
    const view = [primaryViewSelector, parallelViewSelector];

    const next = selectedVersesNr.map(v => getVerseEdgeNumber(v, dir) + dir);
    let [primary] = next;
    let parallel;

    const parallelEnabled = hasParallelView();
    if (parallelEnabled) {
      const urlParams = getUrlParams();
      // TODO find 'correct' value for last param
      const targetRef = youVersionReferenceMap(urlParams, primary, focusChapter === "parallel");
      //console.debug("key %o", targetRef);
      if (targetRef.chapter === urlParams.chapter) {
        parallel = targetRef.verse;
      }
    }

    if (focusChapter === "parallel") {
      view.reverse();
    }

    const verses = getVerseEls(view[0], primary);

    if (typeof parallel === "number") {
      verses.push(...getVerseEls(view[1], parallel));
    }

    if (verses.length) {
      selectedVersesNr = next;
    } else {
      return;
    }
    selectVerses(verses, true);
    await displayVerses(verses);
    const focusEl = focusChapter === "primary" ? verses[0] : verses[1] || verses[0];
    if (focusEl) {
      setTimeout(() => {
        // focusEl.scrollIntoView({ behavior: "smooth", block: "end", inline: "nearest" });
        // focusEl.scrollIntoViewIfNeeded(false);
        focusEl.scrollIntoViewIfNeeded(true);
      }, 600);
    }
  } else {
    return false;
  }
}

function onReferenceRequest(request) {
  // make sure pin box is visible
  showVersesBox();

  const input = $("#pin-add-verse");
  input.value = request.payload;
  onReferenceSubmit();
  const focused = getFocusReference();
  if (focused && request.project !== false) {
    openPinReference(focused).then(async ({ match }) => {
      focused.classList.remove("focus");
      if (request.shiftKey && match && match.to) {
        await doSelectVerses(match.to, false, false, false, true);
        if (request.altKey) {
          await bringTabToFront();
        }
      }
    });
  }
}

async function initEvents() {
  await waitElement(appReadySelector, 5000, 200);

  chapterPickerMissing = !chapterPickerArrow();
  if (chapterPickerMissing) {
    console.warn("bible.com chapter picker not found - chapters will be opened by url (page refresh)");
  }

  await cacheBooks();
  refreshPinnedVerses();
  if (booksCache.length === 0) {
    console.info("loading books again");
    setTimeout(async () => {
      await cacheBooks();
      refreshPinnedVerses();
      console.info("second try to read books", booksCache);
    }, 2000);
  }

  watchLocationChange();

  document.addEventListener(
    "click",
    async e => {
      if (e.detail !== 0) {
        document.body.classList.remove("key-focus");
      }
      await selectVersesToProject(e);
    },
    true
  );

  document.addEventListener("contextmenu", e => {
    if (e.target.matches(verseLabelSelectorMatch)) {
      e.preventDefault();
      showVerseContextMenu(e);
    }
  });

  document.addEventListener("keydown", async e => {
    const target = e.target;
    if (e.key === "Tab") {
      document.body.classList.add("key-focus");
    } else if (
      (!target.matches("input,textarea") && !target.isContentEditable) ||
      (target.matches("#pin-add-verse") && !target.value)
    ) {
      // - allow navigation using keys when focus is on input but empty
      const consumed = await selectByKeys(e.key);
      if (consumed === false) {
        if (e.key === "Enter") {
          await selectVersesToProject(e);
        } else if (!(e.ctrlKey || e.metaKey) && !["CapsLock", "Shift", "Control", " "].some(k => k === e.key)) {
          // TODO see how to use it as private var from 'actions'
          const versesBox = $("#verses-text-box");
          if (versesBox && !versesBox.classList.contains("hide-view")) {
            const search = $("#pin-add-verse");
            search.focus();
          }
        }
      }
    }
  });

  window.addEventListener("blur", () => {
    document.body.classList.add("focus-lost");
  });
  window.addEventListener("focus", () => {
    document.body.classList.remove("focus-lost");
  });

  window.addEventListener("resize", debounce(syncParallelLines, 200));

  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    switch (request.action) {
      case "tabkeydown": {
        selectByKeys(request.payload);
        sendResponse({ status: "keydown" });
        break;
      }
      case "windowRemoved": {
        if (!request.payload.keepSelection) {
          deselectAll();
        }
        closeProjectTab(request.payload.index);
        sendResponse({ status: 200 });
        break;
      }
      case "referencerequest": {
        onReferenceRequest(request);
        sendResponse({ status: 200 });
        break;
      }
      case "displayReconnected": {
        showDisplayReconnectedToast();
        sendResponse({ status: 200 });
        break;
      }
      case "profileSuggested": {
        showProfileSuggestedToast(request.payload);
        sendResponse({ status: 200 });
        break;
      }
      case "hideDisplayReconnected": {
        $("#display-reconnected-toast")?.remove();
        sendResponse({ status: 200 });
        break;
      }
      case "externalVerses": {
        onExternalVersesRequest(request.payload).then(sendResponse, error => {
          sendResponse({
            status: 500,
            error: error.message
          });
        });
        return true;
      }
      // case "install": {
      //   showNewVersionBadge();
      //   sendResponse({ status: 200 });
      //   break;
      // }
    }
  });
}

// screen connected / disconnected or resolution changed (views/background.js -> onDisplayChanged): suggest restoring
// the projection windows to the position saved by the user (popup: Save positions)
function showDisplayReconnectedToast() {
  showDisplaysToast({
    text: "🖥 Screens changed — restore the projection windows to their saved position?",
    button: "↺ Restore",
    onAccept: () => chrome.runtime.sendMessage({ action: "restoreWindowPositions" }),
    // not asked again for the same positions (ignoring the message is not a refusal)
    onRefuse: () => chrome.runtime.sendMessage({ action: "dismissRestorePositions" })
  });
}

/**
 * The connected screens are the ones of another profile (views/background.js -> suggestProfile)
 * @param {{id: string, name: string, autoSwitch: boolean}} profile
 */
function showProfileSuggestedToast({ id, name, autoSwitch }) {
  showDisplaysToast({
    text: `🖥 These are the screens of the <strong>${escapeRichHtml(name)}</strong> profile. Switch to it?`,
    option: autoSwitch ? "" : "Switch automatically from now on",
    button: "Switch",
    onAccept: async automatically => {
      if (automatically) {
        await chrome.runtime.sendMessage({ action: "updateProfile", payload: { id, autoSwitch: true } });
      }
      await chrome.runtime.sendMessage({ action: "applyProfile", payload: { id } });
    },
    onRefuse: () => chrome.runtime.sendMessage({ action: "dismissProfileSuggestion", payload: { id } })
  });
}

function showDisplaysToast({ text, option, button, onAccept, onRefuse }) {
  if (document.hidden) {
    return; // only the visible bible.com tab
  }
  $("#display-reconnected-toast")?.remove();
  const toast = document.createElement("div");
  toast.id = "display-reconnected-toast";
  toast.className = "display-reconnected-toast";
  toast.innerHTML = `
    <span class="toast-text">${text}
      ${option ? `<label class="toast-option"><input type="checkbox" /> ${option}</label>` : ""}
    </span>
    <button type="button" class="toast-restore">${button}</button>
    <button type="button" class="toast-close" title="Close">✕</button>`;
  const close = () => toast.remove();
  $(".toast-restore", toast).addEventListener("click", () => {
    const checked = !!$(".toast-option input", toast)?.checked;
    close();
    onAccept(checked);
  });
  $(".toast-close", toast).addEventListener("click", () => {
    close();
    onRefuse();
  });
  document.body.appendChild(toast);
  setTimeout(close, 20000);
}

async function checkProfileSuggestion() {
  if (document.hidden) {
    return;
  }
  const profile = await chrome.runtime.sendMessage({ action: "getPageSuggestion" });
  if (profile) {
    showProfileSuggestedToast(profile);
  }
}

function findBookEl(book) {
  return findByBookName(getBooks(), book, e => e.innerText);
}

async function bookArrowExpandAndCollapse() {
  const dropDownArrow = chapterPickerArrow();
  if (dropDownArrow) {
    document.body.classList.add(hideCls);
    dropDownArrow.click();
    await sleep(100);
    await closeChapterPicker(false);
    document.body.classList.remove(hideCls);
  }
}

/**
 * bible.com switches version/chapter with client side navigation (the url changes without a
 *   page load), so watch the address bar instead of listening on a picker element that gets
 *   re-rendered on every navigation.
 */
function watchLocationChange() {
  let previousHref = window.location.href;
  let previous = getUrlParams();
  setInterval(async () => {
    if (window.location.href === previousHref) {
      return;
    }
    previousHref = window.location.href;
    const current = getUrlParams();
    // books are named in the language of the version, so the cache has to be rebuilt
    const versionChanged =
      !!current && (!previous || current.primary !== previous.primary || current.parallel !== previous.parallel);
    previous = current;
    if (versionChanged) {
      // UI not changed if we don't expand
      await bookArrowExpandAndCollapse();
      await cacheBooks();
      refreshPinnedVerses();
    }
    if (await checkVerseSelectors()) {
      makeVerseFocusable();
    }
    syncParallelLines();
  }, 1000);
}

/**
 * Wait for the chapter of a reference to be opened, then select its verse.
 * @returns {Promise<Boolean>} opened - true when the reference is on the loaded chapter
 *   (and its verse is selected, when it has one)
 */
async function waitAndSelectVerse(match, title, project = true) {
  const verse = match.verse;
  const [chapter] = getChapterTitles();
  // picker missing => polls once (300ms) and gives up (+200ms), ~500ms instead of the full timeout
  const changed = chapter === title || (await waitNewTitles(chapterPickerMissing ? 200 : undefined));
  syncParallelLines();

  if (!changed) {
    // chapter did not change (eg. books/chapters popover not loaded),
    //   also for references without verse, otherwise we stay on the old chapter
    if (project) {
      //console.info(`${chapter} -> ${title} not changed (page refreshed to get new titles)`);
      //console.info("  => match %o", match);
      setAutoSelectVerse(match);
      loadChapter(match, true);
    }
    return false;
  }

  if (!verse || !project) {
    // chapter reference (eg. 'Ps 99') => it is opened, there is no verse to select
    return true;
  }

  const selectedVerses = await doSelectVerses(parseInt(verse), false, false, false);
  if (selectedVerses && selectedVerses.length) {
    await backgroundSleep(100);
    selectedVerses[0].scrollIntoViewIfNeeded(true);
    return true;
  }
  return false;
}

/**
 * Load the chapter of a reference (keeping the versions), so we land on the right chapter
 *   and can select the verse after load (see checkAutoProject).
 * @param {*} match - reference to load
 * @param {Boolean} reload - reload the current page when the chapter url can't be built
 *   (eg. empty books cache) or when it is already the loaded one
 * @returns {Boolean} loading - true when a page load started
 */
function loadChapter(match, reload = false) {
  const url = createMatchUrl(match);
  const otherChapter = url && url !== window.location.href;
  if (!otherChapter && !reload) {
    return false;
  }
  chapterLoading = true;
  // the load was stopped (eg. by the user), this page is still used
  setTimeout(() => (chapterLoading = false), 15000);
  if (otherChapter) {
    //console.info("loading chapter %o", url);
    window.location.assign(url);
  } else {
    window.location.reload();
  }
  return true;
}

/**
 * true when the loaded chapter is the one the reference points to
 * @param {*} match - reference we want to select
 */
function isChapterLoaded(match) {
  const url = createMatchUrl(match);
  if (url) {
    return url === window.location.href;
  }
  // without a book key (empty books cache) compare the reference with the chapter title,
  //   the reference can be a short name (eg. 'Mat 5' -> 'Matei 5')
  const [title] = getChapterTitles();
  const loaded = getVerseInfo(title);
  return !!loaded && loaded.chapter == match.chapter && findBookText(match.book, [loaded.book]) !== undefined;
}

async function checkAutoProject() {
  const match = getAutoSelectVerse();
  if (match) {
    // the page could be loaded on the old chapter, in that case go to the right one (only once)
    if (!isChapterLoaded(match)) {
      if (!match.loaded) {
        setAutoSelectVerse({ ...match, loaded: true });
        if (loadChapter(match)) {
          return;
        }
        getAutoSelectVerse(); // no other chapter url to load => clear it back
      }
      //console.warn("chapter %o is not loaded, selecting the verse on the current chapter", match);
    }
    //console.info("selecting reference after page reload", match);
    const [title] = getChapterTitles();
    // external projectVerses (see external-verses.js): limited to some windows and/or a range of verses
    const selected = await projectInWindows(match.indexes, async () => {
      const opened = await waitAndSelectVerse(match, title);
      if (opened && match.range && match.to) {
        await doSelectVerses(match.to, false, false, false, true);
      }
      return opened;
    });
    if (selected) {
      // select verse in pin box and scroll to it
      const links = $$('#pinned-verses-list a[data-key="open"]');
      const link = links.find(a => {
        const info = getVerseInfo(a.innerText);
        return info && info.book === match.book && info.chapter == match.chapter && info.verse == match.verse;
      });
      if (link) {
        showVersesBox();
        selectPinned(link.closest("tr"));
        link.scrollIntoViewIfNeeded(true);
        link.focus();
      }
    }
  }
}

/**
 * wait until chapter is loaded then select verse
 * @param timeout
 * @returns {Promise<Boolean>} - changed - true, expired - false
 */
function waitNewTitles(timeout = 3000) {
  const oldChapters = getChapterTitles();
  const endTime = Date.now() + timeout;
  return new Promise(resolve => {
    const refreshIntervalId = setInterval(() => {
      const chapters = getChapterTitles();
      const expired = endTime < Date.now();
      if (expired || oldChapters.every((c, i) => c !== chapters[i])) {
        clearInterval(refreshIntervalId);
        setTimeout(() => {
          if (expired) {
            console.info("waitNewTitles.timeout", oldChapters, chapters);
          }
          resolve(!expired);
        }, 200);
      }
    }, 300);
  });
}

// TODO https://www.bible.com/bible/111/GEN.2.NIV
//  select v3 => error if not logged in
//    verses[verses.length - 1].content += " " + verse.content;
//    Cannot read properties of undefined (reading 'content')

// TODO https://www.bible.com/bible/111/GEN.1.NIV
//  can't select verses if not logged in
