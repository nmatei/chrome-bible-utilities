let indexedDBInstance;

export const BIBLE_TABS_URL = [
  "https://www.bible.com/bible*",
  // if we have language in the url...
  "https://www.bible.com/*/bible*"
];

function getCssDefaultProperties() {
  return {
    rootPaddingTop: "5",
    rootPaddingRight: "5",
    rootPaddingBottom: "5",
    rootPaddingLeft: "5",
    pageBackgroundColor: "#000000",
    pageBackgroundImgOpacity: "0",
    referenceColor: "#d3d3d3",
    referenceFontSize: "40",
    referenceFontFamily: "Calibri",
    verseNumberColor: "#d3d3d3",
    verseFontFamily: "Calibri",
    verseColor: "#ffffff",
    parallelVerseNumberColor: "#ededb4",
    parallelVerseColor: "#eded33",
    verseFontWeight: "bold",
    versesDisplay: "inline",
    parallelSeparatorTopHeight: "1",
    parallelSeparatorMiddleHeight: "1",
    parallelSeparatorBottomHeight: "1",
    parallelSeparatorTopColor: "#d3d3d3",
    parallelSeparatorMiddleColor: "#ffffff",
    parallelSeparatorBottomColor: "#d3d3d3"
  };
}

export function getUserSettingsDefaults() {
  return {
    slideName: "Main",
    slideDescription: "Default Slide",
    maxFontSize: "200",
    actionsDisplay: "true",
    clockPosition: "top-right",
    clockFormat: "24h",
    pageBackgroundImage: "none",
    // key of the image in IndexedDB, valid only on the computer where it was selected
    pageBackgroundImageKey: -1,
    // same on all computers (see getImageId), empty for slides saved before 2.26.0
    pageBackgroundImageId: ""
  };
}

export function getDefaults() {
  const cssDefaults = getCssDefaultProperties();
  const defaults = getUserSettingsDefaults();
  return {
    ...cssDefaults,
    ...defaults
  };
}

function mapValue(key, value) {
  if (key.startsWith("rootPadding") || key.endsWith("FontSize") || key.endsWith("Height")) {
    return value + "px";
  }
  return value;
}

const mapPreview = {
  pageBackgroundImgOpacity: value => `${Math.floor(value * 100)}%`
};

export function mapPreviewValue(key, value) {
  return mapPreview[key] ? mapPreview[key](value) : value;
}

export function cleanOptions(slide) {
  const defaults = getDefaults();
  return Object.entries(defaults).reduce((acc, [key]) => {
    if (defaults.hasOwnProperty(key) && slide.hasOwnProperty(key)) {
      acc[key] = slide[key];
    }
    return acc;
  }, {});
}

/**
 * map only css properties from user options
 * @param styles
 * @returns {{}}
 */
function mapStyles(styles) {
  const cssDefaults = getCssDefaultProperties();
  return Object.entries(styles).reduce((acc, [key, value]) => {
    if (cssDefaults.hasOwnProperty(key)) {
      acc[key] = mapValue(key, value);
    }
    return acc;
  }, {});
}

export function applyRootStyles(slide, el) {
  const styles = mapStyles(slide);
  const root = el || $(":root");
  Object.entries(styles).forEach(([key, value]) => {
    root.style.setProperty("--" + key, value);
  });
  (el || $(".page-background-image")).style.backgroundImage = slide.pageBackgroundImage;
  const clockClasses = (el || $(".clock-container")).classList;
  clockClasses.remove("clock-none", "clock-top-right", "clock-bottom-right", "clock-bottom-left");
  clockClasses.add(`clock-${slide.clockPosition}`);
}

/**
 * Initialize the form with the user's option settings
 * @param {Boolean} currentSlide
 * @param {Number} windowIndex - for projector tabs (1 to 5), used to get correct slide
 * @returns {Promise<Object>}
 */
export async function initUserOptions(currentSlide, windowIndex) {
  const options = await applyLoadOptions(getDefaults(), currentSlide, windowIndex);
  if (currentSlide && windowIndex) {
    // For projector tabs, get the slide for the specific window
    return options.slides[await getWindowSlideIndex(options.slides, windowIndex)];
  }
  return currentSlide ? options.slides[0] : options; // Fallback for settings
}

async function getWindowSlideIndex(slides, windowIndex) {
  const win = (await getDisplayWindows()).find(({ index }) => index === windowIndex);
  return getSlideIndex(slides, win && win.slide);
}

async function applyBackgroundImage(options, currentSlide, windowIndex) {
  await openFilesDB();

  if (currentSlide && windowIndex) {
    // For projector tabs, load background image for the specific slide
    const slide = options.slides[await getWindowSlideIndex(options.slides, windowIndex)];
    if (slide) {
      const file = await retrieveSlideFile(slide);
      slide.pageBackgroundImage = file ? `url(${file.data})` : "none";
    }
  } else {
    // For settings window, load all background images
    applySlideImages(options.slides, await retrieveFiles());
  }
}

export function applySlideImages(slides, files) {
  slides.forEach(slide => {
    const file = findSlideFile(slide, files);
    slide.pageBackgroundImage = file ? `url(${file.content.data})` : "none";
  });
}

export async function applyLoadOptions(defaultSlideOptions, currentSlide, windowIndex) {
  const storageData = await chrome.storage.sync.get("options");
  let options = storageData.options;

  // TODO after all clients have the new version of the extension, remove this block
  //    migrate the data to multiple slides
  if (!options || !options.slides) {
    options = {
      selected: [0, 0],
      slides: [
        {
          ...storageData.options
        }
      ]
    };
  }

  // Migrate old settings from number to array (similar to displaySettings migration)
  if (typeof options.selected === "number") {
    const oldSelected = options.selected;
    options.selected = [oldSelected, oldSelected];
    await chrome.storage.sync.set({ options });
  } else if (!Array.isArray(options.selected)) {
    options.selected = [0, 0];
    await chrome.storage.sync.set({ options });
  }

  // options.selected: not used since the windows have their own slide (displayWindows), kept for the older versions
  options.slides = getSlidesWithIds(options.slides).map(slide => ({
    ...defaultSlideOptions,
    ...slide
  }));

  await applyBackgroundImage(options, currentSlide, windowIndex);

  return options;
}

export function initFilesDB() {
  // https://blog.bitsrc.io/different-ways-to-store-data-in-browser-706a2afb4e58#:~:text=IndexedDB%20is%20powerful%20and%20can,has%20a%20limited%20storage%20capacity.
  const openRequest = indexedDB.open("fileDB", 2);
  openRequest.onupgradeneeded = event => {
    const db = event.target.result;
    // version 1: only the store, version 2: index by image id
    const fileStore = db.objectStoreNames.contains("files")
      ? event.target.transaction.objectStore("files")
      : db.createObjectStore("files", { autoIncrement: true });
    fileStore.createIndex("id", "id");
  };

  return new Promise((resolve, reject) => {
    openRequest.onsuccess = event => {
      const db = event.target.result;
      // don't block a newer version of the database
      db.onversionchange = () => {
        db.close();
        indexedDBInstance = null;
      };
      resolve(db);
    };
    openRequest.onerror = () => reject(openRequest.error);
  });
}

async function openFilesDB() {
  if (!indexedDBInstance) {
    indexedDBInstance = await initFilesDB();
    await ensureFileIds();
  }
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Images uploaded before 2.26.0 have no id
 */
async function ensureFileIds() {
  const fileStore = indexedDBInstance.transaction("files", "readonly").objectStore("files");
  const [total, withId] = await Promise.all([
    requestResult(fileStore.count()),
    requestResult(fileStore.index("id").count())
  ]);
  if (total === withId) {
    return;
  }
  const files = (await retrieveFiles()).filter(file => !file.content.id);
  // a transaction doesn't wait for the hash, so all ids are calculated before
  const ids = await Promise.all(files.map(file => getImageId(file.content.data)));
  const writeStore = indexedDBInstance.transaction("files", "readwrite").objectStore("files");
  await Promise.all(files.map(({ key, content }, i) => requestResult(writeStore.put({ ...content, id: ids[i] }, key))));
}

/**
 * Id calculated from the content of the image: the same image has the same id on all computers.
 * Short, because all slides must fit in the 8 KB of a storage.sync key.
 * @param {String} data - data url
 * @returns {Promise<String>}
 */
export async function getImageId(data) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(data));
  return Array.from(new Uint8Array(hash).slice(0, 8), byte => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Find the image of the slide in the files of this computer.
 * When the slide has an image id, the key is ignored: it can be the key of another image on this computer
 * @param slide
 * @param {{key: Number, content: {id: String, data: String, fileName: String}}[]} files
 */
export function findSlideFile(slide, files) {
  const id = slide.pageBackgroundImageId;
  return files.find(file => (id ? file.content.id === id : file.key === slide.pageBackgroundImageKey)) || null;
}

/**
 * Same as findSlideFile, without loading all the images (returns only the content)
 */
async function retrieveSlideFile(slide) {
  const id = slide.pageBackgroundImageId;
  if (!id) {
    return retrieveFile(slide.pageBackgroundImageKey);
  }
  const fileStore = indexedDBInstance.transaction("files", "readonly").objectStore("files");
  return (await requestResult(fileStore.index("id").get(id))) || null;
}

/**
 * Retrieve the file from IndexedDB and display it
 */
export function retrieveFile(fileKey) {
  if (fileKey === -1) {
    return Promise.resolve(null);
  }
  const transaction = indexedDBInstance.transaction("files", "readonly");
  const fileStore = transaction.objectStore("files");
  const getRequest = fileStore.get(fileKey);

  return new Promise(resolve => {
    getRequest.onsuccess = event => {
      const file = event.target.result;
      if (file) {
        resolve(file);
      } else {
        resolve(null);
      }
    };
  });
}

/**
 * Retrieve the file from IndexedDB and display it
 */
export function retrieveFiles() {
  return new Promise(resolve => {
    const transaction = indexedDBInstance.transaction("files", "readonly");
    const fileStore = transaction.objectStore("files");
    const getRequest = fileStore.openCursor();
    const allFiles = [];

    getRequest.onsuccess = event => {
      const cursor = event.target.result;
      if (cursor) {
        allFiles.push({
          key: cursor.key,
          content: cursor.value
        });
        cursor.continue();
      } else {
        // All files have been collected
        //console.log("All files retrieved:", allFiles);
        resolve(allFiles);
      }
    };
  });
}

/**
 * Store the file in IndexedDB, only once: for an image that already exists its key is returned
 * @param {{data: String, fileName: String}} fileObject
 * @returns {Promise<Number>} key of the file
 */
export async function storeFile({ data, fileName }) {
  const id = await getImageId(data);
  const fileStore = indexedDBInstance.transaction("files", "readwrite").objectStore("files");
  const existingKey = await requestResult(fileStore.index("id").getKey(id));
  return existingKey ?? requestResult(fileStore.add({ data, fileName, id }));
}

export function removeFile(fileKey) {
  return new Promise((resolve, reject) => {
    const transaction = indexedDBInstance.transaction("files", "readwrite");
    const fileStore = transaction.objectStore("files");
    const deleteRequest = fileStore.delete(fileKey);

    deleteRequest.onsuccess = () => {
      //console.log("File removed from IndexedDB.");
      resolve();
    };
    deleteRequest.onerror = () => {
      reject("Error removing file from IndexedDB.");
    };
  });
}

/**
 * Content of the exported json
 * @param slides
 * @param files - all images of this computer
 * @param {"all" | "images" | "settings" | "slide"} type - "slide": only the images used by the slides
 */
export function createExportContent(slides, files, type = "all") {
  if (type === "images") {
    return {
      slides: [],
      files: files.map(file => ({
        ...file,
        // to find the slides saved before 2.26.0, without image id
        usedBy: slides.filter(slide => findSlideFile(slide, files) === file).map(slide => slide.slideName)
      }))
    };
  }
  const usedFiles = slides.map(slide => findSlideFile(slide, files));
  return {
    slides: slides.map((slide, i) => {
      const file = usedFiles[i];
      const missingKey = slide.pageBackgroundImageId ? -1 : slide.pageBackgroundImageKey;
      return {
        ...slide,
        // don't store 'files' they will be stored separately
        pageBackgroundImage: "none",
        pageBackgroundImageKey: file ? file.key : missingKey,
        pageBackgroundImageId: file ? file.content.id : slide.pageBackgroundImageId
      };
    }),
    files: type === "settings" ? [] : type === "slide" ? files.filter(file => usedFiles.includes(file)) : files
  };
}

const imageFields = ["pageBackgroundImage", "pageBackgroundImageKey", "pageBackgroundImageId"];

function hasSameSettings(slide1, slide2) {
  return Object.keys(getDefaults())
    .filter(key => !imageFields.includes(key))
    .every(key => String(slide1[key]) === String(slide2[key]));
}

/**
 * Add the imported slides to the existing ones.
 * The slides are synchronized between computers but the images are not, so the imported slide may already exist
 * without its image: then only the image id is added (the key is of another computer, which may still need it).
 *
 * @param slides - existing slides, not changed
 * @param importedSlides
 * @param {{importKey: Number, id: String, key: Number, usedBy?: String[]}[]} importedFiles - `importKey` is from the
 *   imported json, `key` is the one from this computer
 * @param localFiles - images of this computer, before the import
 * @returns {Object[]} existing slides (same order), then the new ones
 */
export function mergeImportedSlides(slides, importedSlides, importedFiles, localFiles) {
  const isMissing = slide =>
    !slide.pageBackgroundImageId && slide.pageBackgroundImageKey !== -1 && !findSlideFile(slide, localFiles);
  const getId = slide => slide.pageBackgroundImageId || findSlideFile(slide, localFiles)?.content.id || "";

  const result = slides.map(slide => {
    const file =
      isMissing(slide) &&
      importedFiles.find(
        ({ importKey, usedBy }) => importKey === slide.pageBackgroundImageKey && usedBy?.includes(slide.slideName)
      );
    return file ? { ...slide, pageBackgroundImageId: file.id } : slide;
  });

  importedSlides.forEach(imported => {
    const importedId = imported.pageBackgroundImageId;
    const file = importedFiles.find(({ id, importKey }) =>
      importedId ? id === importedId : importKey === imported.pageBackgroundImageKey
    );
    const id = file ? file.id : importedId || "";
    const localFile = id && localFiles.find(({ content }) => content.id === id);
    const newSlide = {
      ...getDefaults(),
      ...cleanOptions(imported),
      pageBackgroundImage: "none",
      pageBackgroundImageKey: file ? file.key : localFile ? localFile.key : -1,
      pageBackgroundImageId: id
    };

    const sameName = result.filter(slide => slide.slideName === newSlide.slideName);
    const sameSettings = sameName.filter(slide => hasSameSettings(slide, newSlide));
    if (sameSettings.some(slide => (isMissing(slide) ? !id : getId(slide) === id))) {
      return;
    }
    const withoutImage = sameSettings.find(isMissing);
    if (withoutImage) {
      result[result.indexOf(withoutImage)] = { ...withoutImage, pageBackgroundImageId: id };
      return;
    }
    result.push({
      ...newSlide,
      slideName: sameName.length ? `${newSlide.slideName} (copy)` : newSlide.slideName
    });
  });

  return result;
}
