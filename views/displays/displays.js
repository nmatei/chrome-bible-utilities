// Displays page: the projection windows (name, icon, position on the screens) and the profiles.
// Like the Displays settings of macOS / Windows, but here the projection windows are arranged, not the screens.

const STATES = [
  { state: "fullscreen", label: "Fullscreen" },
  { state: "maximized", label: "Maximized" },
  { state: "normal", label: "Window" }
];

let status = null;
let slides = [];
let selectedIndex = 1;
let dragging = false;
// positions sent to the background, until the windows are really moved
let moving = 0;

const byId = id => document.getElementById(id);

function getSelectedWindow() {
  return status.windows.find(win => win.index === selectedIndex) || status.windows[0];
}

function selectWindow(index) {
  selectedIndex = index;
  render();
}

async function setPosition(win, bounds) {
  win.bounds = bounds; // shown at once, a fullscreen window needs a few seconds to be moved
  render();
  moving++;
  try {
    await sendDisplayAction("setWindowPosition", { index: win.index, bounds });
  } finally {
    moving--;
    await refresh();
  }
}

// ----- map -----

function createWindowEl(win) {
  const el = document.createElement("button");
  el.type = "button";
  el.className = "map-window";
  el.dataset.index = win.index;
  el.classList.toggle("selected", win.index === selectedIndex);
  el.classList.toggle("off", win.display === 0);
  el.style.setProperty("--windowColor", WINDOW_COLORS[win.index]);
  const name = document.createElement("span");
  name.className = "map-window-name";
  name.textContent = getWindowName(win);
  el.append(createWindowIcon(win), name);
  el.title = [
    getWindowName(win),
    win.current ? win.current + (win.open ? "" : " (closed)") : "never opened",
    `Saved: ${win.saved || "no"}`
  ].join("\n");
  return el;
}

function applyPosition(el, { left, top, width, height }) {
  Object.assign(el.style, {
    left: `${left}px`,
    top: `${top}px`,
    width: `${width}px`,
    height: `${height}px`
  });
}

function renderMap() {
  const map = byId("map");
  map.innerHTML = "";
  const { displays } = status;
  const missing = displays.length ? placeMissingScreens(status.missingScreens, displays) : [];
  const waiting = missing.flatMap(({ windows }) => windows.map(({ index }) => index));
  const placed = status.windows.filter(win => isOnConnectedDisplay(win.bounds, displays));
  renderTray(status.windows.filter(win => !placed.includes(win) && !waiting.includes(win.index)));
  if (!displays.length) {
    return;
  }
  const layout = getMapLayout([...displays, ...missing], { width: map.clientWidth, height: map.clientHeight });

  const addScreen = ({ bounds }, text) => {
    const el = document.createElement("div");
    el.className = "map-screen";
    applyPosition(el, toMap(bounds, layout));
    const label = document.createElement("span");
    label.className = "map-screen-name";
    label.textContent = text;
    el.appendChild(label);
    map.appendChild(el);
    return el;
  };
  displays.forEach(display => addScreen(display, `${display.number} · ${display.name}`));

  // more windows can fill the same screen: each one a bit lower, so all can be selected
  const filled = new Map();
  const getPosition = (bounds, screen) => {
    const position = toMap(bounds, layout);
    if (fillsScreen(bounds.state)) {
      const count = filled.get(screen) || 0;
      const shift = 20 + 12 * count;
      filled.set(screen, count + 1);
      position.left += shift - 14;
      position.top += shift;
      position.width -= shift - 8;
      position.height -= shift + 6;
    }
    return position;
  };

  // disabled: the windows only show where they will be when the screen is connected again
  missing.forEach(screen => {
    addScreen(screen, `✕ ${screen.name} · not connected`).classList.add("missing");
    screen.windows.forEach(({ index, bounds }) => {
      const win = status.windows.find(w => w.index === index);
      const el = createWindowEl(win);
      el.classList.add("missing");
      el.title = `${getWindowName(win)}\nSaved: ${formatWindowPosition(bounds, { name: screen.name })}`;
      applyPosition(el, getPosition(bounds, screen));
      el.addEventListener("click", () => selectWindow(index));
      map.appendChild(el);
    });
  });

  placed.forEach(win => {
    const el = createWindowEl(win);
    const position = getPosition(win.bounds, findWindowDisplay(win.bounds, displays));
    if (!fillsScreen(win.bounds.state)) {
      const handle = document.createElement("span");
      handle.className = "resize-handle";
      el.appendChild(handle);
    }
    applyPosition(el, position);
    initDrag(el, win, layout);
    map.appendChild(el);
  });
}

// windows that are not on the map: never opened, or on a screen that is not connected
function renderTray(windows) {
  const tray = byId("tray");
  tray.hidden = !windows.length;
  tray.innerHTML = "";
  windows.forEach(win => {
    const el = createWindowEl(win);
    const place = document.createElement("small");
    const screen = win.savedInfo && win.savedInfo.screen;
    place.textContent = !win.bounds ? "no position yet" : screen ? `✕ ${screen.name}` : "screen not connected";
    el.appendChild(place);
    el.addEventListener("click", () => selectWindow(win.index));
    tray.appendChild(el);
  });
}

function initDrag(el, win, layout) {
  el.addEventListener("click", () => selectWindow(win.index));
  el.addEventListener("pointerdown", e => {
    if (e.button !== 0) {
      return;
    }
    const resize = e.target.matches(".resize-handle");
    const { offsetWidth, offsetHeight } = el;
    let dx = 0;
    let dy = 0;
    const move = event => {
      dx = event.clientX - e.clientX;
      dy = event.clientY - e.clientY;
      if (Math.hypot(dx, dy) > 3) {
        dragging = true;
      }
      if (!dragging) {
        return;
      }
      el.classList.add("dragging");
      if (resize) {
        el.style.width = `${Math.max(20, offsetWidth + dx)}px`;
        el.style.height = `${Math.max(16, offsetHeight + dy)}px`;
      } else {
        el.style.transform = `translate(${dx}px, ${dy}px)`;
      }
    };
    const stop = event => {
      ["pointermove", "pointerup", "pointercancel"].forEach((name, i) => el.removeEventListener(name, i ? stop : move));
      if (!dragging) {
        return; // only a click
      }
      dragging = false;
      if (event.type === "pointercancel") {
        render();
        return;
      }
      selectedIndex = win.index;
      const { displays } = status;
      const [x, y] = [dx / layout.scale, dy / layout.scale];
      setPosition(
        win,
        resize
          ? resizeWindow(win.bounds, x, y, findWindowDisplay(win.bounds, displays))
          : dragWindow(win.bounds, x, y, displays, 8 / layout.scale)
      );
    };
    el.setPointerCapture(e.pointerId);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", stop);
    el.addEventListener("pointercancel", stop);
  });
}

// ----- details of the selected window -----

function createField(label, ...elements) {
  const field = document.createElement("div");
  field.className = "field";
  const title = document.createElement("span");
  title.className = "field-label";
  title.textContent = label;
  field.append(title, ...elements);
  return field;
}

function createNameInput(win) {
  const input = document.createElement("input");
  input.type = "text";
  input.id = "windowName";
  input.maxLength = MAX_WINDOW_NAME;
  input.placeholder = `Window ${win.index}`;
  input.setAttribute("aria-label", "Name");
  input.value = win.name;
  input.addEventListener("change", () => saveDisplayWindow(win.index, { name: input.value.trim() }));
  return input;
}

function createIcons(win) {
  const seg = document.createElement("div");
  seg.className = "seg";
  Object.entries(windowTypes).forEach(([icon, { label, icon: svg }]) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.title = label;
    btn.setAttribute("aria-label", label);
    btn.innerHTML = `<span class="ic">${svg}</span>`;
    btn.classList.toggle("active", win.icon === icon);
    btn.addEventListener("click", () => saveDisplayWindow(win.index, { icon }));
    seg.appendChild(btn);
  });
  return seg;
}

function createPositionFields(win) {
  const { displays } = status;
  const display = findWindowDisplay(win.bounds, displays);
  const state = (win.bounds && win.bounds.state) || "fullscreen";

  const select = document.createElement("select");
  select.className = "slide-select";
  select.setAttribute("aria-label", "Screen");
  if (!display) {
    const { screen } = win.currentInfo || {};
    const option = new Option(screen ? `✕ ${screen.name} (not connected)` : "Select a screen…", "", true, true);
    option.disabled = true;
    select.add(option);
  }
  [...displays]
    .sort((a, b) => a.number - b.number)
    .forEach(({ id, number, name }) => {
      const selected = !!display && display.id === id;
      select.add(new Option(`${number} · ${name}`, id, selected, selected));
    });
  select.addEventListener("change", () => {
    const target = displays.find(({ id }) => id === select.value);
    target && setPosition(win, placeWindow(win.bounds, target, state));
  });

  const seg = document.createElement("div");
  seg.className = "seg";
  STATES.forEach(({ state: value, label }) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = label;
    btn.disabled = !display;
    btn.classList.toggle("active", !!win.bounds && state === value);
    btn.addEventListener("click", () => {
      if (state !== value) {
        setPosition(win, placeWindow(win.bounds, display, value));
      }
    });
    seg.appendChild(btn);
  });
  return [createField("Screen", select), createField("Position", seg)];
}

function renderDetails() {
  const details = byId("details");
  const win = getSelectedWindow();
  // keep what the user is typing
  const typed = document.activeElement && document.activeElement.id === "windowName" ? document.activeElement : null;
  const typing = typed && details.dataset.index === String(win.index) ? typed.value : null;

  details.dataset.index = win.index;
  details.innerHTML = "";
  const title = document.createElement("h2");
  title.append(createWindowIcon(win), getWindowName(win));
  const remove = document.createElement("button");
  remove.type = "button";
  remove.id = "removeWindow";
  remove.className = "pos-btn";
  remove.textContent = "Remove";
  // windows 1 and 2 can't be removed: only invisible, so the page doesn't move when another window is selected
  remove.style.visibility = win.index > 2 ? "" : "hidden";
  remove.addEventListener("click", () => sendDisplayAction("removeDisplayWindow", { index: win.index }));
  title.append(remove);
  const input = createNameInput(win);
  details.append(
    title,
    createField("Name", input),
    createField("Icon", createIcons(win)),
    ...createPositionFields(win),
    createField("Verses", createDisplayModes(win, true)),
    createField("Slide", createSlideSelect(win, slides))
  );
  if (typing !== null) {
    input.value = typing;
    input.focus();
  }
}

// ----- page -----

function render() {
  const profile = status.profiles.find(({ id }) => id === status.profile.id);
  renderProfileBar(byId("profileBar"), status, refresh);
  renderProfileSuggestion(byId("profileSuggestion"), status, refresh);
  byId("autoSwitch").checked = !!profile.autoSwitch;
  byId("deleteProfile").hidden = status.profiles.length < 2;
  byId("addWindow").hidden = !getFreeWindowIndex(status.windows);
  renderMap();
  renderDetails();
}

async function refresh() {
  const [newStatus, newSlides] = await Promise.all([getPositionsStatus(), getSlides()]);
  if (!newStatus || dragging || moving) {
    return; // refreshed when the change ends
  }
  status = newStatus;
  slides = newSlides;
  selectedIndex = getSelectedWindow().index;
  render();
}

async function addWindow() {
  let index;
  await changeDisplayWindows(windows => {
    index = getFreeWindowIndex(windows);
    return index ? [...windows, createDisplayWindow(index, { display: 3, slide: windows[0].slide })] : windows;
  });
  if (index) {
    selectedIndex = index;
    await refresh();
    byId("windowName").focus();
  }
}

async function renameProfile() {
  const { id, name } = status.profile;
  const newName = await askProfileName("Name of the profile", name);
  if (newName) {
    await sendDisplayAction("updateProfile", { id, name: newName });
  }
}

async function deleteProfile() {
  const others = status.profiles.filter(({ id }) => id !== status.profile.id);
  const id = await askOption("Which profile do you want to delete? <small>(not the active one)</small>", [
    ...others.map(profile => ({ value: profile.id, text: `Delete ${profile.name}` })),
    { value: "", text: "Cancel" }
  ]);
  if (id) {
    await sendDisplayAction("deleteProfile", { id });
  }
}

async function initScreenNames() {
  const permission = await getScreenNamesPermission();
  byId("screenNames").hidden = permission === "granted" || permission === "unsupported";
  if (permission === "granted") {
    await refreshScreenLabels();
  }
}

async function allowScreenNames() {
  try {
    await saveScreenLabels();
    byId("message").textContent = "";
  } catch (e) {
    byId("message").textContent =
      "Permission not given. To change it later: chrome://settings/content/windowManagement";
  }
  await initScreenNames();
  await refresh();
}

async function init() {
  byId("addWindow").addEventListener("click", addWindow);
  byId("renameProfile").addEventListener("click", renameProfile);
  byId("deleteProfile").addEventListener("click", deleteProfile);
  byId("identify").addEventListener("click", () => sendDisplayAction("identifyScreens"));
  byId("screenNames").addEventListener("click", allowScreenNames);
  byId("autoSwitch").addEventListener("change", e =>
    sendDisplayAction("updateProfile", { id: status.profile.id, autoSwitch: e.target.checked })
  );

  const refreshLater = debounce(refresh, 100);
  // windows, profiles, positions (local), ids of the open windows (session), slides (sync)
  chrome.storage.onChanged.addListener(refreshLater);
  chrome.system.display.onDisplayChanged.addListener(
    debounce(async () => {
      await refreshScreenLabels();
      await refresh();
    }, 500)
  );
  window.addEventListener("resize", () => status && !dragging && renderMap());

  await initScreenNames();
  await refresh();
}

init();
