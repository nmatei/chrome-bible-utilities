const isMac = /(Mac)/i.test(navigator.platform);

let liveBoxForm;
let helpBox;
let settingsBox;
let versesBox;
// Single source of truth for button open/hidden states, kept in sync with
// chrome.storage (including changes made from the popup). Values: -1 hidden,
// 0 closed, 1 open.
let openStates = {};

async function getOpenStates() {
  const storageData = await chrome.storage.sync.get("openStates");
  return storageData.openStates || {};
}

async function setOpenStates(openStates) {
  await chrome.storage.sync.set({
    openStates
  });
}

async function getPreviousVersion() {
  const data = await chrome.storage.sync.get("previousVersion");
  return data ? data.previousVersion : null;
}
async function setPreviousVersion(version) {
  await chrome.storage.sync.set({
    previousVersion: version
  });
}

async function getLiveText() {
  const storageData = await chrome.storage.sync.get("liveText");
  return { title: "", text: "", live: false, html: false, ...storageData.liveText };
}

/**
 * @param {string} title
 * @param {string} text - html (rich text editor content)
 * @param {boolean} live - real-time updates
 */
async function saveLiveText(title, text, live) {
  await chrome.storage.sync.set({
    // html: true - older versions stored Markdown (converted when loaded)
    liveText: { title, text, live, html: true }
  });
}

function addLiveTextBox() {
  const form = document.createElement("form");
  form.className = "info-fixed-box hide-view arrow-left";
  form.id = "live-text-box";
  form.method = "GET";
  form.action = "#";
  form.innerHTML = `
    <h2 class="actions win-title drag-handle">
      <span class="key-code">${icons.liveChat}</span>
      <span class="fill">Live Text</span>
      <button type="button" class="action-btn" data-key="close" title="Close">${icons.close}</button>
    </h2>
    <div class="actions row-actions">
      <label for="realTimeUpdates" title="Live updates">Live
        <input type="checkbox" name="realTimeUpdates" id="realTimeUpdates"/>
      </label>
      <span data-key="fill" class="fill"></span>
      <button type="submit" class="action-btn">
        ${icons.liveChat}
        Project
      </button>
      <button type="button" class="action-btn" data-key="hide" title="Hide text">
        ${icons.lightStop}
      </button>
    </div>
    <div class="form-field form-field-wrapper">
      <input type="text" name="liveTextTitle" id="liveTextTitle" placeholder="Title"/>
    </div>
    <div id="live-text-toolbar"></div>
    <div class="form-field-wrapper">
      <div id="liveTextRich" class="rich-editor" contenteditable="true" role="textbox" aria-multiline="true" data-placeholder="Enter Text to be projected"></div>
    </div>
  `;
  document.body.appendChild(form);
  return form;
}

function addActionsBox() {
  const actions = document.createElement("div");
  actions.id = "project-actions";
  actions.className = "actions";
  // verses possible icons? 📑 📚 📖
  actions.innerHTML = `
    <button data-key="live-text" class="action-btn" title="Live Text">
      ${icons.liveChat}
    </button>
    <button data-key="settings" class="action-btn abp-badge-off" title="Settings">
      ${icons.lightSettings}
    </button>
    <button data-key="help" class="action-btn" title="Help">
      ${icons.question}
    </button>
    <button data-key="verses" class="action-btn" title="List/Pin some verses">
      ${icons.lightFavorite}
    </button>
  `;
  document.body.appendChild(actions);
  watchActionsSize(actions);
  return actions;
}

/**
 * Publish the toolbar size as css variables (--project-actions-width / --project-actions-height),
 *   so the site overrides can move their own buttons out from under it.
 *   It changes when the popup hides/shows Settings or Help.
 */
function watchActionsSize(actions) {
  const rootStyle = document.documentElement.style;
  new ResizeObserver(() => {
    // right/bottom edges (not the size), so an offset toolbar (eg. left: 6px) is covered too
    //   (all 0 when the toolbar is hidden)
    const { right, bottom } = actions.getBoundingClientRect();
    rootStyle.setProperty("--project-actions-width", Math.ceil(right) + "px");
    rootStyle.setProperty("--project-actions-height", Math.ceil(bottom) + "px");
  }).observe(actions);
}

function createLiveTextForm() {
  const liveBoxForm = addLiveTextBox();
  const liveTextTitle = $("#liveTextTitle");
  const richEditor = $("#liveTextRich");
  const realTimeUpdates = $("#realTimeUpdates");
  const toolbar = renderRichToolbar($("#live-text-toolbar", liveBoxForm));

  initRichEditor(richEditor, toolbar);

  const getText = () => getRichEditorHtml(richEditor);
  const save = () => saveLiveText(liveTextTitle.value, getText(), realTimeUpdates.checked);
  const project = (typing = false) => projectLiveText(liveTextTitle.value, getText(), typing);

  // Load saved text and checkbox state when form is created
  getLiveText().then(({ title, text, live, html }) => {
    liveTextTitle.value = title;
    // texts saved by older versions are Markdown
    setRichEditorHtml(richEditor, html ? text : markdownToEditorHtml(text));
    realTimeUpdates.checked = live;
  });

  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    switch (request.action) {
      case "checkboxUpdate": {
        // same order as in projector (tab.js)
        const checkbox = $$('li input[type="checkbox"]', richEditor)[request.index];

        if (checkbox && checkbox.checked !== request.checked) {
          checkbox.checked = request.checked;

          // If real-time updates are enabled, update the projected text
          if (realTimeUpdates.checked) {
            project();
          }

          // Save the updated text
          save();
        }

        sendResponse({ status: "ok" });
        break;
      }
    }
  });

  realTimeUpdates.addEventListener("change", () => {
    save();
    if (realTimeUpdates.checked) {
      project();
    }
  });
  liveBoxForm.addEventListener("submit", e => {
    e.preventDefault();
    project();
    save();
  });
  $('button[data-key="hide"]', liveBoxForm).addEventListener("click", () => {
    projectText("");
  });
  $('button[data-key="close"]', liveBoxForm).addEventListener("click", () => {
    $(`#project-actions button[data-key="live-text"]`).click();
  });
  initDraggableBox(liveBoxForm, "live-text");
  initResizableBox(liveBoxForm, richEditor);
  liveBoxForm.addEventListener("reset", () => {
    projectText("");
  });
  [liveTextTitle, richEditor].forEach(field => {
    field.addEventListener(
      "input",
      debounce(() => {
        if (realTimeUpdates.checked) {
          project(true);
        }
        save();
      }, 200)
    );
    field.addEventListener(
      "keydown",
      debounce(e => {
        if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
          project();
        }
      }, 100)
    );
  });
  richEditor.addEventListener("keydown", e => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      // project only (no new line inside editor)
      e.preventDefault();
    }
  });

  return liveBoxForm;
}

function actionsClick(target) {
  const btn = target.closest(".action-btn");
  if (btn) {
    const action = btn.dataset.key;
    switch (action) {
      case "settings": {
        settingsBox = settingsBox || createSettingsBox();
        showBox(settingsBox, btn);
        break;
      }
      case "live-text": {
        liveBoxForm = liveBoxForm || createLiveTextForm();
        positionBox(liveBoxForm, btn);
        liveBoxForm.classList.toggle("hide-view");
        if (liveBoxForm.classList.contains("hide-view")) {
          btn.classList.remove("active");
        } else {
          btn.classList.add("active");
          getProjectTab().then(() => {
            $("#liveTextRich").focus();
          });
        }
        break;
      }
      case "help": {
        helpBox = helpBox || addHelpBox();
        showBox(helpBox, btn);
        if (btn.classList.contains("abp-badge")) {
          $(".abp-badge", helpBox).scrollIntoView({ behavior: "smooth" });
          setTimeout(hideVersionBadge, 5000);
        }
        break;
      }
      case "verses": {
        versesBox = versesBox || createPinVersesBox();
        showBox(versesBox, btn);
        break;
      }
    }
  }
}

function showVersesBox() {
  const btn = $(`#project-actions button[data-key="verses"]`);
  if (!btn.classList.contains("active")) {
    actionsClick(btn);
  }
}

/**
 *
 */
async function createSettingsActions() {
  openStates = await getOpenStates();
  const actions = addActionsBox();

  actions.addEventListener("click", e => {
    actionsClick(e.target);

    $$(".action-btn", actions).forEach(btn => {
      const action = btn.dataset.key;
      // Preserve a hidden button's -1 — it's controlled from the popup, not by
      // in-page clicks, and its box is never open here anyway.
      if (openStates[action] === -1) {
        return;
      }
      const active = btn.classList.contains("active");
      openStates[action] = active ? 1 : 0;
    });
    setOpenStates(openStates);
  });

  // Hide first so the toolbar layout is final before any box is positioned
  // against a button — otherwise a box opened for a later button would be
  // placed against the pre-hide layout and end up misaligned.
  Object.entries(openStates).forEach(([key, value]) => {
    if (value === -1) {
      const target = $(`button[data-key="${key}"]`, actions);
      if (target) {
        target.classList.add("hide-view");
      }
    }
  });
  Object.entries(openStates).forEach(([key, value]) => {
    if (value === 1) {
      const target = $(`button[data-key="${key}"]`, actions);
      if (target) {
        actionsClick(target);
      }
    }
  });

  const previousVersion = await getPreviousVersion();
  const version = chrome.runtime.getManifest().version;

  //console.info("%o vs %o", previousVersion, version);
  if (previousVersion !== version) {
    setTimeout(() => showNewVersionBadge(version), 2000);
  }
}

async function showNewVersionBadge(version) {
  const helpBtn = $('button[data-key="help"]');
  helpBtn.classList.add("abp-badge");
  helpBtn.title = "Help. Plugin updated... check 📈 Release Notes";

  const result = await simpleConfirm("Would you like to see the Release Notes?", {
    title: `<strong class='abp-badge'>${icons.update}</strong> Plugin has been updated to v.${version}.`,
    ok: "Yes",
    cancel: "No",
    focus: "yes"
  });
  if (result) {
    chrome.runtime.sendMessage({
      action: "showReleaseNotes"
    });
    setTimeout(() => {
      hideVersionBadge();
    }, 5000);
  } else {
    await updateCurrentVersion();
    await simpleAlert(
      `You can always check the <a target='_blank' href='https://nmatei.github.io/chrome-bible-utilities/release-notes'>Release Notes</a> in the <strong>Help</strong> section.`
    );
  }
}

async function updateCurrentVersion() {
  const version = chrome.runtime.getManifest().version;
  await setPreviousVersion(version);
}

async function hideVersionBadge() {
  const helpBtn = $('button[data-key="help"]');
  if (helpBtn) {
    helpBtn.classList.remove("abp-badge");
    helpBtn.title = "Help";
  }
  await updateCurrentVersion();
}

// The open boxes (settings/live-text/help/verses) are absolutely positioned
// against their button's offset (see showBoxBy). Hiding/showing a button
// reflows the toolbar, so re-anchor every currently open box afterwards.
function boxByKey(key) {
  switch (key) {
    case "settings":
      return settingsBox;
    case "live-text":
      return liveBoxForm;
    case "help":
      return helpBox;
    case "verses":
      return versesBox;
  }
}

function repositionOpenBoxes() {
  const actions = $("#project-actions");
  if (!actions) {
    return;
  }
  $$(".action-btn", actions).forEach(btn => {
    if (!btn.classList.contains("active")) {
      return;
    }
    const box = boxByKey(btn.dataset.key);
    if (box && !box.classList.contains("hide-view")) {
      positionBox(box, btn);
    }
  });
}

// Hide (-1) / show (0) toolbar buttons live when the popup changes openStates.
function applyButtonVisibility(key, value) {
  const btn = $(`#project-actions button[data-key="${key}"]`);
  if (!btn) {
    return;
  }
  if (value === -1) {
    if (btn.classList.contains("active")) {
      actionsClick(btn); // close its open box first
    }
    btn.classList.add("hide-view");
  } else {
    btn.classList.remove("hide-view");
  }
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "sync" || !changes.openStates) {
    return;
  }
  // Keep the local source of truth fresh — otherwise a later in-page click
  // would re-persist a stale state (e.g. re-hiding a button the popup just
  // showed).
  openStates = changes.openStates.newValue || {};
  Object.entries(openStates).forEach(([key, value]) => applyButtonVisibility(key, value));
  repositionOpenBoxes();
});

function showBox(box, target) {
  positionBox(box, target);
  box.classList.toggle("hide-view");
  if (box.classList.contains("hide-view")) {
    target.classList.remove("active");
  } else {
    target.classList.add("active");
  }
}

// TODO reuse showBy?
function showBoxBy(el, target) {
  // the boxes are position: fixed => viewport coordinates
  //   (offsetLeft/Top are relative to the fixed #project-actions, wrong when it is not at 0,0)
  const rect = target.getBoundingClientRect();
  if (el.classList.contains("arrow-up")) {
    el.style.top = rect.bottom + 10 + "px";
    el.style.left = rect.left + "px";
  } else {
    // 17 anchor size
    el.style.top = rect.top + rect.height / 2 - 17 + "px";
    el.style.left = rect.right + 10 + "px";
  }
}

/**
 * @param {string} title
 * @param {string} html - rich text editor content
 * @param {boolean} typing - true when called while typing (real-time updates):
 *   iframe urls are projected only on submit / Ctrl+Enter to avoid loading partial urls
 */
function projectLiveText(title, html, typing = false) {
  // "iframe: <url>" (or <iframe> embed code) typed as the only text
  const frameUrl = getLiveTextFrameUrl(getRichPlainText(html));
  if (frameUrl) {
    if (typing) {
      return;
    }
    if (!getSafeFrameUrl(frameUrl)) {
      simpleAlert("Only https:// urls are allowed (eg. iframe: https://example.com)");
      return;
    }
    projectFrame(frameUrl);
    return;
  }
  title = title ? `<h1>${escapeRichHtml(title)}</h1>` : "";
  projectText(title + html);
}
