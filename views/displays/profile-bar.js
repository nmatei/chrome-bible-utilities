// Display profiles: select, Save, Restore. Shared by the toolbar popup and the Displays page,
// `status` is the answer of views/background.js -> getPositionsStatus

async function getPositionsStatus() {
  try {
    const status = await chrome.runtime.sendMessage({ action: "getPositionsStatus" });
    return status && status.windows ? status : null;
  } catch (e) {
    return null;
  }
}

async function sendDisplayAction(action, payload) {
  const response = await chrome.runtime.sendMessage({ action, payload });
  if (!response || response.status !== 200) {
    console.warn("action failed", action, response);
  }
}

function escapeText(text) {
  const el = document.createElement("span");
  el.textContent = text;
  return el.innerHTML;
}

/**
 * @param {string} message - html
 * @param {{value: string, text: string}[]} options
 * @returns {Promise<string>} value of the clicked button
 */
function askOption(message, options) {
  return new Promise(resolve => {
    const buttons = options.map(
      ({ value, text }) => `<button class="action-btn" type="submit" value="${value}">${escapeText(text)}</button>`
    );
    const el = createPromptEl(message, buttons);
    el.classList.add("options-prompt");
    document.body.appendChild(el);
    $("button", el).focus();
    $("form", el).addEventListener("submit", e => {
      e.preventDefault();
      el.remove();
      resolve(e.submitter.value);
    });
  });
}

function askProfileName(message, name = "") {
  return simplePrompt(message, name, "eg. Home, Church", { cancel: "Cancel", maxLength: 40 }).then(
    answer => answer && answer.trim()
  );
}

async function saveAsNewProfile() {
  const name = await askProfileName("Name of the new profile");
  if (name) {
    await sendDisplayAction("saveProfile", { name });
  }
}

async function saveActiveProfile(status) {
  if (status.otherScreens) {
    const name = escapeText(status.profile.name);
    const answer = await askOption(
      `<strong>${name}</strong> was saved for other screens than the ones connected now.`,
      [
        { value: "new", text: "Save as a new profile" },
        { value: "update", text: `Update ${status.profile.name}` },
        { value: "cancel", text: "Cancel" }
      ]
    );
    if (answer !== "update") {
      return answer === "new" ? saveAsNewProfile() : undefined;
    }
  }
  await sendDisplayAction("saveProfile");
}

async function selectProfile(status, id) {
  if (status.settingsChanged) {
    const answer = await askOption(
      `The changes of the windows are not saved in <strong>${escapeText(status.profile.name)}</strong> and will be lost.`,
      [
        { value: "switch", text: "Switch anyway" },
        { value: "cancel", text: "Cancel" }
      ]
    );
    if (answer !== "switch") {
      return;
    }
  }
  await sendDisplayAction("applyProfile", { id });
}

// eg. "Projector: fullscreen on Screen 3 – DELL S2721QS (2)"
function windowsLines(windows, field) {
  return windows
    .map(win => {
      const text = win[field] || (field === "saved" ? "not saved" : "never opened");
      return `${getWindowName(win)}: ${text}` + (field === "current" && win.current && !win.open ? " (closed)" : "");
    })
    .join("\n");
}

function getSaveTitle(status) {
  if (status.modified) {
    return `Save the windows and their positions in this profile:\n${windowsLines(status.windows, "current")}\n\nSaved now:\n${windowsLines(status.windows, "saved")}`;
  }
  return status.canSave
    ? "Save the profile for the screens connected now"
    : `Nothing to save, the windows are as in the profile:\n${windowsLines(status.windows, "saved")}`;
}

function getRestoreTitle(status) {
  const saved = windowsLines(status.windows, "saved");
  const current = windowsLines(status.windows, "current");
  if (status.canRestore || status.settingsChanged) {
    return `Back to the saved windows and positions:\n${saved}\n\nNow:\n${current}`;
  }
  return status.modified
    ? `The saved screen is not connected:\n${saved}\n\nNow:\n${current}`
    : `Nothing to restore, the windows are as in the profile:\n${saved}`;
}

/**
 * @param {HTMLElement} container
 * @param {Object} status
 * @param {function(): Promise} refresh - called after each action
 */
function renderProfileBar(container, status, refresh) {
  container.innerHTML = `
    <select class="profile-select" aria-label="Profile"></select>
    <button type="button" class="pos-btn" data-key="save"><span class="emoji">💾</span> Save</button>
    <button type="button" class="pos-btn" data-key="restore"><span class="emoji">↺</span> Restore</button>`;

  const select = $("select", container);
  status.profiles.forEach(({ id, name, matches }) => {
    const active = id === status.profile.id;
    const option = new Option(
      name + (active && status.modified ? " • modified" : matches ? " ✓" : ""),
      id,
      active,
      active
    );
    select.add(option);
  });
  select.add(new Option("＋ Save as new profile…", ""));
  select.title = "Profile: the windows, their slides and positions\n✓ saved for the screens connected now";

  const buttons = [
    ["save", status.canSave, getSaveTitle(status), () => saveActiveProfile(status)],
    [
      "restore",
      status.canRestore || status.settingsChanged,
      getRestoreTitle(status),
      () => sendDisplayAction("applyProfile", { id: status.profile.id })
    ]
  ];

  const run = async action => {
    container.inert = true;
    try {
      await action();
    } finally {
      container.inert = false;
      await refresh();
    }
  };

  buttons.forEach(([key, enabled, title, action]) => {
    const btn = $(`[data-key="${key}"]`, container);
    // aria-disabled (not disabled): a disabled button shows no tooltip
    btn.setAttribute("aria-disabled", String(!enabled));
    btn.title = title;
    btn.addEventListener("click", () => enabled && run(action));
  });
  $('[data-key="restore"]', container).classList.toggle("highlight", status.reconnected);

  select.addEventListener("change", () =>
    run(() => (select.value ? selectProfile(status, select.value) : saveAsNewProfile()))
  );
}

// the connected screens are the ones of another profile
function renderProfileSuggestion(container, status, refresh) {
  const { suggestion } = status;
  container.hidden = !suggestion;
  container.innerHTML = "";
  if (suggestion) {
    const text = document.createElement("span");
    const name = document.createElement("strong");
    name.textContent = suggestion.name;
    text.append("These are the screens of ", name);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pos-btn highlight";
    btn.textContent = "Switch";
    btn.addEventListener("click", async () => {
      await selectProfile(status, suggestion.id);
      await refresh();
    });
    container.append(text, btn);
  }
}

// Display states (views/common/display-settings.js)
const DISPLAY_MODES = [
  { state: 0, label: "Off" },
  { state: 2, label: "Primary" },
  { state: 1, label: "Parallel" },
  { state: 3, label: "Both" }
];

function createDisplayModes(win, withLabels) {
  const seg = document.createElement("div");
  seg.className = "seg";
  DISPLAY_MODES.forEach(({ state, label }) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.title = label === "Both" ? "Primary & Parallel verses" : label === "Off" ? "Off" : `${label} verses only`;
    btn.setAttribute("aria-label", label);
    btn.setAttribute("aria-pressed", String(win.display === state));
    btn.innerHTML = `<span class="ic screen-source" data-state="${state}">${icons.screenSources}</span>`;
    if (withLabels) {
      btn.append(label);
    }
    btn.classList.toggle("active", win.display === state);
    btn.addEventListener("click", () => saveDisplayWindow(win.index, { display: state }));
    seg.appendChild(btn);
  });
  return seg;
}

function createSlideSelect(win, slides) {
  const select = document.createElement("select");
  select.className = "slide-select";
  select.title = "Slide for this window";
  const selected = getSlideIndex(slides, win.slide);
  slides.forEach(({ id, slideName }, i) => select.add(new Option(slideName, id, i === selected, i === selected)));
  select.addEventListener("change", () => saveDisplayWindow(win.index, { slide: select.value }));
  return select;
}

// icon of the window (projector, tv...) with its number
function createWindowIcon(win) {
  const icon = document.createElement("span");
  icon.className = "ic window-type";
  icon.innerHTML = (windowTypes[win.icon] || windowTypes.projector).icon;
  const number = document.createElement("b");
  number.textContent = win.index;
  number.style.background = WINDOW_COLORS[win.index];
  icon.appendChild(number);
  return icon;
}
