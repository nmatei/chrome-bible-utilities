/**
 * see views/common/display-settings.js
 * @type {{index: number, name: string, icon: string, display: number, slide: string}[]}
 */
let displayWindows = normalizeDisplayWindows([{ index: 1, display: 3 }]);

/**
 * what each window displays, by position (index - 1)
 * @type {number[]}
 */
let displaySettings = getWindowsDisplays(displayWindows);

function getDisplayWindow(index) {
  return displayWindows.find(win => win.index === index);
}

// eg. "Projector" + badge with the number, "Window" + badge when the user gave no name
function getWindowBadge(index) {
  const { name } = getDisplayWindow(index);
  return `<span class="screen-badge" data-display="${index}">${escapeRichHtml(name || "Window")}</span>`;
}

async function getSlideMenuText(windowIndex) {
  const slides = await getSlides();
  const { slideName, slideDescription } = slides[getSlideIndex(slides, getDisplayWindow(windowIndex).slide)];
  return `Slide: <strong title='${slideDescription}'>${slideName}</strong>`;
}

async function showSlideSelectionMenu(windowIndex) {
  const slides = await getSlides();
  const currentSelectedIndex = getSlideIndex(slides, getDisplayWindow(windowIndex).slide);

  return slides.map((slide, index) => ({
    text: `<strong>${slide.slideName}</strong><br /><small>${slide.slideDescription}</small>`,
    icon: index === currentSelectedIndex ? icons.checked : icons.unchecked,
    active: index === currentSelectedIndex,
    // the projection window hears the change
    handler: () => saveDisplayWindow(windowIndex, { slide: slide.id })
  }));
}

function setDisplayWindows(windows) {
  displayWindows = windows;
  displaySettings = getWindowsDisplays(windows);
  updateDisplaySettingsButtons();
}

async function loadDisplaySettings() {
  setDisplayWindows(await getDisplayWindows());
}

async function showScreenSourcesActions(e, btn) {
  e.stopPropagation();
  e.preventDefault();
  const state = btn.dataset.state * 1;
  const windowIndex = parseInt(btn.dataset.display);
  async function handler(el, item) {
    // the buttons are updated and the verses projected again when the change is heard (views/main/index.js)
    await saveDisplayWindow(windowIndex, { display: item.data.state });
  }

  const slideMenuText = await getSlideMenuText(windowIndex);

  const actions = [
    `${getWindowBadge(windowIndex)} - Display Settings: <span class="secondary-color">${btn.dataset.state === "0" ? "Off" : "On"}`,
    "-",
    {
      text: "Don't display verses on this window",
      cls: "screen-source",
      icon: icons.screenSources,
      data: { state: 0 },
      active: state === 0,
      handler
    },
    {
      text: "<strong>Primary</strong> verses only",
      cls: "screen-source",
      icon: icons.screenSources,
      data: { state: 2 },
      active: state === 2,
      handler
    },
    {
      text: "<strong>Parallel</strong> verses only",
      cls: "screen-source",
      icon: icons.screenSources,
      data: { state: 1 },
      active: state === 1,
      handler
    },
    {
      text: "<strong>Primary</strong> & <strong>Parallel</strong> verses",
      cls: "screen-source",
      icon: icons.screenSources,
      data: { state: 3 },
      active: state === 3,
      handler
    },
    "-",
    {
      text: slideMenuText,
      icon: icons.settings,
      rightIcon: icons.rightArrow,
      handler: async () => {
        const slideActions = await showSlideSelectionMenu(windowIndex);
        const menu = getContextMenu(
          [`${icons.rightArrow} Select Slide for ${getWindowBadge(windowIndex)}`, "-", ...slideActions],
          true
        );
        showBy(menu, btn);
      }
    }
  ];
  const menu = getContextMenu(actions, true);
  showBy(menu, btn);
}

/**
 *
 * @returns {HTMLDivElement}
 */
function createSettingsBox() {
  const box = addSettingsBox();
  box.addEventListener("click", async e => {
    const btn = e.target.closest(".screen-source");
    if (btn) {
      await showScreenSourcesActions(e, btn);
    }
  });
  $('[data-key="settings"]', box).addEventListener("click", () => {
    createSettingsWindow();
  });
  $('[data-key="displays"]', box).addEventListener("click", () => {
    createDisplaysWindow();
  });
  updateDisplaySettingsButtons();
  return box;
}

function addSettingsBox() {
  const box = document.createElement("div");
  box.className = "info-fixed-box hide-view arrow-left";
  box.id = "display-settings-box";
  box.innerHTML = `
    <div class="actions row-actions">
      <div class="display-windows"></div>
      <span data-key="fill" class="fill"></span>
      <button class="action-btn" data-key="displays" title="Displays: names, positions and profiles of the projection windows">
        ${icons.displays}
      </button>
      <button class="action-btn" data-key="settings" title="Projector Screen Settings (Advanced)">
        ${icons.lightSettings}
      </button>
    </div>      
  `;
  document.body.appendChild(box);
  return box;
}

function updateDisplaySettingsButtons() {
  const container = $("#display-settings-box .display-windows");
  if (container) {
    container.innerHTML = displayWindows
      .map(
        win => `
        <button class="action-btn screen-source scale-large" data-display="${win.index}" data-state="${win.display}">
          <span class="screen-badge" data-display="${win.index}">${icons.screenSources}</span>
          <span class="window-name"></span>
        </button>`
      )
      .join("");
    $$(".screen-source", container).forEach((btn, i) => {
      btn.title = `${getWindowName(displayWindows[i])} [${displayWindows[i].index}]`;
      $(".window-name", btn).textContent = displayWindows[i].name;
    });
  }
  updateProjectorBadge(displaySettings);
}

function updateProjectorBadge(settings) {
  const btn = $("#project-actions [data-key='settings']");
  if (!btn) {
    return;
  }
  btn.classList.toggle(
    "abp-badge",
    settings.every(s => s === 0)
  );
}
