import {
  getDefaults,
  applySlideImages,
  createExportContent,
  findSlideFile,
  getImageId,
  mergeImportedSlides,
  initUserOptions,
  storeFile,
  applyRootStyles,
  mapPreviewValue,
  retrieveFiles,
  removeFile,
  retrieveFile
} from "./common.js";
import { createColorPicker } from "../common/color/picker.js";
// ================================
//    C o n s t a n t s
// ================================

const optionsForm = $("#optionsForm");

let options = await initUserOptions();

// projection windows of this computer (views/common/display-settings.js)
let displayWindows = await getDisplayWindows();

// the slide opened in the form: first the one of the first enabled window
let editedIndex = getSlideIndex(
  options.slides,
  (displayWindows.find(({ display }) => display !== 0) || displayWindows[0]).slide
);

// ================================
//   Helper functions
// ================================

function getSlideSelector(selected = ".selected") {
  return $(`#slides-master-list .background-preview${selected}`);
}

function createColorFields() {
  [
    {
      id: "pageBackgroundColor",
      label: "Background Color"
    },
    {
      id: "referenceColor",
      label: "Reference/Title Color"
    },
    "verseNumberColor",
    "parallelVerseNumberColor",
    "verseColor",
    "parallelVerseColor",
    "parallelSeparatorTopColor",
    "parallelSeparatorMiddleColor",
    "parallelSeparatorBottomColor"
  ].forEach(field => {
    field = typeof field === "string" ? { id: field } : field;
    createColorPicker({
      value: "#000000",
      name: field.id,
      required: true,
      ...field
    });
  });
}

const mapPreviewSelectors = {
  slideName: '.selected [data-preview="slideName"]',
  slideDescription: '.selected [data-preview="slideDescription"]'
};

function updateFormPreviewValues(values) {
  Object.entries(values).forEach(([key, value]) => {
    const preview = $(mapPreviewSelectors[key] || `[data-preview="${key}"]`);
    if (preview) {
      preview.innerText = mapPreviewValue(key, value);
    }
  });
}

function closeTab() {
  return chrome.runtime.sendMessage({
    action: "closeSettingsTab"
  });
}

// Trigger reset event - each tab will load its own current slide based on displayIndex
async function resetRootStyles() {
  return await chrome.runtime.sendMessage({
    action: "resetRootStyles"
  });
}

// only one enabled window: the edited slide is always for it
function getOnlyWindow() {
  const enabled = displayWindows.filter(({ display }) => display !== 0);
  return enabled.length === 1 ? enabled[0] : null;
}

function getSlideWindows(slide) {
  return displayWindows.filter(win => options.slides[getSlideIndex(options.slides, win.slide)] === slide);
}

// apply to the open projector tabs that use this slide
function previewRootStyles(slide) {
  const onlyWindow = getOnlyWindow();
  const windows = (onlyWindow ? [onlyWindow] : getSlideWindows(slide)).map(({ index }) => index);
  return chrome.runtime.sendMessage({
    action: "previewRootStyles",
    payload: { slide, windows }
  });
}

function previewStyles(slide) {
  applyRootStyles(slide, getSlideSelector());
  updateFormPreviewValues(slide);
  return previewRootStyles(slide);
}

function toggleClockFormat(position) {
  const clockFormatEl = optionsForm["clockFormat"];
  if (clockFormatEl) {
    clockFormatEl.style.display = position !== "none" ? "" : "none";
  }
}

function readImageFile(file) {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith("image/")) {
      reject("wrong file type selected");
      return;
    }
    const reader = new FileReader();
    reader.addEventListener(
      "load",
      () => {
        resolve({
          data: reader.result,
          fileName: file.name
        });
      },
      false
    );
    reader.readAsDataURL(file);
  });
}

async function readUploadedFiles(event) {
  const files = Array.from(event.target.files);
  const promises = files.map(file => readImageFile(file));
  const results = await Promise.allSettled(promises);
  return results.filter(r => r.status === "fulfilled").map(r => r.value);
}

/**
 * @returns {Promise<Boolean>} false when the slides could not be saved (the user is informed)
 */
async function saveStyles(options) {
  const saveOptions = {
    ...options,
    slides: options.slides.map(({ pageBackgroundImageId, ...slide }) => ({
      ...slide,
      // don't store 'files'
      pageBackgroundImage: "none",
      // the storage is limited, don't use it for empty ids
      ...(pageBackgroundImageId ? { pageBackgroundImageId } : {})
    }))
  };
  try {
    await chrome.storage.sync.set({ options: saveOptions });
  } catch (error) {
    console.warn("Error saving slides", error);
    await simpleAlert(
      /quota_?bytes/i.test(error.message)
        ? "The slides were not saved: there are too many. Chrome limits the space for synchronized settings, remove some slides and try again."
        : "The slides were not saved, please try again!"
    );
    return false;
  }
  return true;
}

async function displayBackgroundImages(slide) {
  const files = await retrieveFiles();
  // TODO make tiles selectable with keyboard...
  const tiles = [
    `<div class="background-preview" data-image-key="-1" title="No background image">
      <h2>None</h2>
    </div>`,
    ...files.map(
      file => `
      <div class="background-preview file" data-image-key="${file.key}" title="${file.content.fileName}">
        <div class="actions">
          <span data-key="fill" class="fill"></span>
          <button type="button" data-key="remove" class="action-btn" title="Remove">✖</button>
        </div>
      </div>`
    )
  ];
  const list = $("#background-previews");
  list.innerHTML = tiles.join("");

  const targets = $$(`.background-preview.file`, list);
  targets.forEach((target, i) => {
    const file = files[i];
    target.style.backgroundImage = `url(${file.content.data})`;
  });

  selectBackgroundImage(slide, files);
}

function selectBackgroundImage(slide, files) {
  const list = $("#background-previews");

  const preview = $(".selected", list);
  preview && preview.classList.remove("selected");

  const file = findSlideFile(slide, files);
  let selected = file && $(`.background-preview[data-image-key="${file.key}"]`, list);
  if (!selected) {
    selected = $(".background-preview", list);
  }
  selected.classList.add("selected");
  selected.scrollIntoView(true);
}

// make sure we retrieve the current slide
function getCurrentSlide(options) {
  return options.slides[editedIndex];
}

function selectSlide(slideEl) {
  const prevSlideEl = $("#slides-master-list .selected");
  prevSlideEl && prevSlideEl.classList.remove("selected");
  slideEl.classList.add("selected");
  slideEl.scrollIntoView(true);
}

function updateCurrentSlide(options) {
  const slide = getCurrentSlide(options);
  setFormValues(optionsForm, slide);
  toggleClockFormat(slide.clockPosition);
  previewStyles(slide);
  retrieveFiles().then(files => {
    // another slide can be selected until the files are loaded
    if (slide === getCurrentSlide(options)) {
      selectBackgroundImage(slide, files);
      focusFirstInput(); // scroll to top
    }
  });
  return slide;
}

function importFiles(files) {
  return Promise.all(
    files.map(async ({ key, content: { data, fileName }, usedBy }) => ({
      importKey: key,
      id: await getImageId(data),
      key: await storeFile({ data, fileName }),
      usedBy
    }))
  );
}

function readJsonFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener(
      "load",
      async function (event) {
        const optionsStr = event.target.result;
        try {
          const content = JSON.parse(optionsStr);
          if (content.slides && content.files) {
            resolve(content);
          } else {
            reject(new Error("slides or files are missing"));
          }
        } catch (error) {
          reject(error);
        }
      },
      false
    );
    reader.readAsText(file);
  });
}

async function inportSettings(e) {
  const [file] = e.target.files;
  if (!file || !file.type.startsWith("application/json")) {
    return;
  }
  try {
    const content = await readJsonFile(file);
    const localFiles = await retrieveFiles();
    const importedFiles = await importFiles(content.files);
    const slides = mergeImportedSlides(options.slides, content.slides, importedFiles, localFiles).map(slide =>
      slide.id ? slide : { ...slide, id: createSlideId() }
    );

    if (await saveStyles({ ...options, slides })) {
      // keep the same objects, the form edits them
      options.slides.forEach((slide, i) => Object.assign(slide, slides[i]));
      options.slides.push(...slides.slice(options.slides.length));
    }
    applySlideImages(options.slides, await retrieveFiles());

    const slide = getCurrentSlide(options);
    await displayBackgroundImages(slide);
    displaySlides(options);
    previewStyles(slide);
  } catch (e) {
    console.warn("Error parsing imported content", e);
    await simpleAlert("Error parsing imported content!");
  } finally {
    e.target.value = ""; // allow to import the same file again
  }
}

function getFileName(name) {
  return (name || "filename").replace(/\\|\:|\/|\*|\?|\<|\>\|/gi, "_");
}

/**
 * @param slides
 * @param {"all" | "images" | "settings" | "slide"} type
 */
async function exportSettings(slides, type) {
  const content = createExportContent(slides, await retrieveFiles(), type);
  const names = {
    all: "bible-settings.json",
    images: "bible-images.json",
    settings: "bible-settings-only.json",
    slide: `bible-settings-${slides[0].slideName}.json`
  };
  download(JSON.stringify(content, null, 2), getFileName(names[type]), "application/json");
}

function showExportMenu(e) {
  // otherwise the same click closes the menu
  e.stopPropagation();
  const actions = [
    { text: "Export All", type: "all" },
    { text: "Export Images only", type: "images" },
    { text: "Export Settings only", type: "settings" }
  ].map(({ text, type }) => ({
    text,
    icon: icons.export,
    handler: () => exportSettings(options.slides, type)
  }));
  showByCursor(getContextMenu(actions, true), e);
}

// options.selected is used only by the older versions, on other computers with the same account
function updateSlidePositions(getPosition) {
  editedIndex = getPosition(editedIndex);
  options.selected = options.selected.map(getPosition);
}

async function removeSlide(index) {
  let slide = getCurrentSlide(options);
  if (options.slides.length > 1) {
    const answer = await simpleConfirm("Do you want to remove selected Slide?");
    if (answer) {
      options.slides.splice(index, 1);
      updateSlidePositions(sel => (sel === index ? 0 : sel > index ? sel - 1 : sel));
      displaySlides(options);
      slide = updateCurrentSlide(options);
    }
  }
  return slide;
}

function duplicateSlide(slide) {
  options.slides.push({
    ...slide,
    id: createSlideId(),
    slideName: slide.slideName + " (copy)"
  });
  editedIndex = options.slides.length - 1;
  displaySlides(options);
  return updateCurrentSlide(options);
}

function swapSlides(options, index1, index2) {
  swapElements(options.slides, index1, index2);
  updateSlidePositions(sel => (sel === index1 ? index2 : sel === index2 ? index1 : sel));
  displaySlides(options);
}

function showSlidesContextMenu(e, slideEl) {
  const children = Array.from(slideEl.closest("#slides-master-list").children);
  const index = children.indexOf(slideEl);

  const actions = [
    {
      text: "Move Up",
      icon: icons.up,
      disabled: index === 0,
      handler: () => {
        swapSlides(options, index, index - 1);
      }
    },
    {
      text: "Move Down",
      icon: icons.down,
      disabled: index === children.length - 1,
      handler: () => {
        swapSlides(options, index, index + 1);
      }
    },
    "-",
    {
      text: "Copy / Duplicate",
      icon: icons.copy,
      handler: () => {
        const slide = options.slides[index];
        duplicateSlide(slide);
      }
    },
    {
      text: "Export Slide",
      icon: icons.export,
      handler: () => {
        const slide = options.slides[index];
        exportSettings([slide], "slide");
      }
    },
    "-",
    {
      text: "Remove",
      icon: icons.removeSlide,
      cls: "alert-color",
      disabled: options.slides.length === 1,
      handler: async () => {
        await removeSlide(index);
      }
    }
  ];
  const menu = getContextMenu(actions);
  showByCursor(menu, e);
}

function initEvents() {
  let slide = getCurrentSlide(options);

  // only the settings: "id" of the slide would be the id of the form
  Object.keys(getDefaults()).forEach(key => {
    const input = optionsForm[key];
    if (input) {
      input.addEventListener("change", async event => {
        slide = getCurrentSlide(options);
        const input = event.target;
        if (input.type === "file") {
          const images = await readUploadedFiles(event);
          await Promise.allSettled(images.map(file => storeFile(file)));
          previewStyles(slide);
          await displayBackgroundImages(slide);
        } else if (input.checkValidity()) {
          slide[input.name] = input.value;
          if (input.name === "clockPosition") {
            toggleClockFormat(input.value);
          }
          previewStyles(slide);
        }
      });
    }
  });

  optionsForm.addEventListener("submit", async e => {
    e.preventDefault();
    if (!(await saveStyles(options))) {
      return;
    }
    const onlyWindow = getOnlyWindow();
    if (onlyWindow) {
      await saveDisplayWindow(onlyWindow.index, { slide: getCurrentSlide(options).id });
    }
    await resetRootStyles();
    await sleep(1000); // wait until file is saved
    await closeTab();
  });

  chrome.storage.onChanged.addListener(async (changes, area) => {
    if (area === "local" && changes.displayWindows) {
      displayWindows = await getDisplayWindows();
      displaySlideWindows();
    }
  });

  $("#uploadSettings").addEventListener("change", e => {
    inportSettings(e);
  });

  $("#settings-actions").addEventListener("click", async e => {
    const btn = e.target.closest("button.action-btn");
    if (!btn) {
      return;
    }
    const action = btn.getAttribute("data-key");
    switch (action) {
      case "import": {
        $("#uploadSettings").click();
        break;
      }
      case "export": {
        showExportMenu(e);
        break;
      }
      case "defaults": {
        onApplyDefaults(slide);
        break;
      }
      case "cancel": {
        onCancel();
        break;
      }
    }
  });

  $("#slides-master .actions").addEventListener(
    "click",
    debounce(async e => {
      const btn = e.target.closest("button.action-btn");
      if (!btn) {
        return;
      }
      const action = btn.getAttribute("data-key");
      switch (action) {
        case "copy": {
          slide = getCurrentSlide(options);
          slide = duplicateSlide(slide);
          break;
        }
        case "add": {
          const slideEl = addSlideEl("New Slide", "Description");
          selectSlide(slideEl);
          options.slides.push({
            ...getDefaults(),
            id: createSlideId(),
            slideName: "New Slide",
            slideDescription: "Description"
          });
          editedIndex = options.slides.length - 1;
          slide = updateCurrentSlide(options);
          break;
        }
        case "remove": {
          slide = await removeSlide(editedIndex);
          break;
        }
      }
    }, 200)
  );

  $("#slides-master-list").addEventListener("click", function (e) {
    const slideEl = e.target.closest(".background-preview");
    if (slideEl) {
      selectSlide(slideEl);
      editedIndex = Array.from(slideEl.closest("#slides-master-list").children).indexOf(slideEl);
      slide = updateCurrentSlide(options);
    }
  });

  $("#slides-master-list").addEventListener("contextmenu", function (e) {
    const slideEl = e.target.closest(".background-preview");
    if (slideEl) {
      e.preventDefault();
      showSlidesContextMenu(e, slideEl);
    }
  });

  $("#background-previews").addEventListener("click", async function (e) {
    const preview = e.target.closest(".background-preview");
    if (preview) {
      const fileKey = preview.dataset.imageKey * 1;
      if (e.target.closest("button.action-btn")) {
        const action = e.target.getAttribute("data-key");
        switch (action) {
          case "remove": {
            e.preventDefault();
            const files = await retrieveFiles();
            const usedInSlide = options.slides.find(slide => findSlideFile(slide, files)?.key === fileKey);
            if (usedInSlide) {
              await simpleAlert(
                `This image is used in a slide (<code>${usedInSlide.slideName}</code>). You have to replace it first.`
              );
              return;
            }
            const answer = await simpleConfirm("This action can't be reverted. Continue?");
            if (answer) {
              await removeFile(fileKey);
              await displayBackgroundImages(slide);
              if (preview.classList.contains("selected")) {
                slide.pageBackgroundImageKey = -1;
                slide.pageBackgroundImageId = "";
                slide.pageBackgroundImage = "none";
                previewStyles(slide);
              }
            }
            return;
          }
        }
      } else {
        $(".selected", this).classList.remove("selected");
        preview.classList.add("selected");
        const file = await retrieveFile(fileKey);
        slide.pageBackgroundImageKey = fileKey;
        slide.pageBackgroundImageId = file ? file.id : "";
        slide.pageBackgroundImage = file ? `url(${file.data})` : "none";
        previewStyles(slide);
      }
    }
  });
}

function onApplyDefaults(slide) {
  const { slideName, slideDescription, ...defaults } = getDefaults();
  Object.assign(slide, defaults);
  setFormValues(optionsForm, slide);
  toggleClockFormat(slide.clockPosition);
  previewStyles(slide);
  // TODO reselect current background image
}

async function onCancel() {
  await resetRootStyles();
  await closeTab();
}

function addSlideEl(name, description) {
  const slideEl = document.createElement("div");
  slideEl.classList.add("background-preview", "page-background-image", "clock-container", "clock-top-right");
  slideEl.dataset.text = "10:00";
  slideEl.dataset.id = name;
  slideEl.innerHTML = `<h2 class="reference" data-preview="slideName">${name}</h2><p data-preview="slideDescription">${description}</p>`;
  $("#slides-master-list").appendChild(slideEl);
  return slideEl;
}

function displaySlides(options) {
  $("#slides-master-list").innerHTML = "";
  let currentSlideEl;
  options.slides.forEach((slide, index) => {
    const slideEl = addSlideEl(slide.slideName, slide.slideDescription);
    if (index === editedIndex) {
      currentSlideEl = slideEl;
    }
    applyRootStyles(slide, slideEl);
  });
  selectSlide(currentSlideEl);
  displaySlideWindows();
}

// badges on each slide: the windows that use it
function displaySlideWindows() {
  $$("#slides-master-list .background-preview").forEach((slideEl, i) => {
    $(".slide-windows", slideEl)?.remove();
    const badges = document.createElement("div");
    badges.className = "slide-windows";
    getSlideWindows(options.slides[i]).forEach(win => {
      const badge = document.createElement("span");
      badge.textContent = win.index;
      badge.title = `Used by ${getWindowName(win)}`;
      badge.style.background = WINDOW_COLORS[win.index];
      badge.classList.toggle("off", win.display === 0);
      badges.appendChild(badge);
    });
    slideEl.appendChild(badges);
  });
}

function focusFirstInput() {
  const firstInput = $("input", optionsForm);
  firstInput && firstInput.focus();
}

function updateIcons() {
  $$("[data-icon]").forEach(function (el) {
    const icon = icons[el.dataset.icon];
    if (icon) {
      el.innerHTML = icon + " " + el.innerHTML;
    }
  });
}

async function start() {
  updateIcons();
  //console.debug("initial options", options);
  createColorFields();
  const slide = getCurrentSlide(options);
  displaySlides(options);
  setFormValues(optionsForm, slide);
  toggleClockFormat(slide.clockPosition);
  updateFormPreviewValues(slide);
  await displayBackgroundImages(slide);
  focusFirstInput();

  initEvents();
}

// ================================
//   S t a r t
// ================================

await start();
