function getVersionsName() {
  // the reader settings button matches too, but holds only an icon => drop the empty ones
  // in parallel view there is one more button with the primary version, hidden on wide screens (bible.com shows it
  //   only on phones): innerText has its text even when it is not displayed
  return $$(versionsNameSelector)
    .filter(e => e.getClientRects().length)
    .map(e => e.innerText.trim())
    .filter(Boolean)
    .slice(0, 2);
}

function getBooks() {
  return $$(booksSelector());
}

function getChapters() {
  return $$(chaptersSelector());
}

function getTitles() {
  return $$(titlesSelector).map(h => {
    const parallel = !!h.closest(parallelViewSelector);
    // getUrlParams().version
    return {
      version: parallel ? getVersionsName()[1] : getVersionsName()[0],
      content: h.innerHTML.trim(),
      parallel
    };
  });
}

function getChapterTitles() {
  return $$(titlesSelector).map(h => h.innerHTML.trim());
}

// TODO let comments visible in main app,
//  and remove them only in project tab
function cleanUp(parent) {
  // remove all notes
  $$(notesSelector, parent || document).forEach(n => {
    n.innerHTML = "";
    n.className = "";
  });
}

/**
 * A book of the loaded bible.com version, named in the language of that version.
 * @typedef {Object} BibleBook
 * @property {string} [key] - USFM code, the same in all languages (eg. "JHN")
 * @property {string} name - full name (eg. "Ioan", "John", "От Иоанна")
 * @property {string} [abbreviation] - short name from bible.com, can end with "." or be
 *   the same as the name (eg. "Gen.", "Ин."); not used yet
 * @property {number} [chapters] - number of chapters
 *
 * Only `name` is set when the books API fails and the books are read from the page (see cacheBooks).
 */

/**
 * Books of a bible.com version (see booksCacheObj)
 * @param {Number|String} primary - version id
 * @returns {Promise<BibleBook[]>}
 */
async function fetchVersionBooks(primary) {
  const baseUrl = `https://nodejs.bible.com/api/bible/version/3.1?id=${primary}`;
  const response = await fetch(baseUrl);
  const json = await response.json();
  return (json.books || []).map(b => ({
    key: b.usfm,
    name: b.human,
    abbreviation: b.abbreviation,
    chapters: b.chapters.length
  }));
}

async function getChapterFromAPI({ primary, book, chapter }) {
  const baseUrl = "https://nodejs.bible.com/api/bible/chapter/3.1";
  const response = await fetch(`${baseUrl}?id=${primary}&reference=${book}.${chapter}`);
  const json = await response.json();

  if (json) {
    const div = document.createElement("div");
    div.innerHTML = json.content;
    // console.warn("json.content", json.content);
    delete json.content; // memory optimization, we don't need it anymore
    //console.warn('div.querySelectorAll(".note")', div.querySelectorAll(".note"));
    div.querySelectorAll(".note").forEach(n => {
      n.style.display = "none";
      n.innerHTML = "";
    });

    // TODO check if we have to use global selector for '.verse'
    const verses = [...div.querySelectorAll(".verse")];
    // console.warn("verses", verses);
    const versesInfo = getVersesInfo(verses, false, ".label");
    // console.warn("versesInfo", versesInfo);
    div.innerHTML = "";
    return versesInfo;
  } else {
    console.warn("can't load chapter", arguments);
    return undefined;
  }
}
