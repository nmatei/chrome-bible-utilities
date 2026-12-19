// Rich text editor (contenteditable) + toolbar, used by Live Text.
//   The content is stored / projected as html.

let activeRichEditor = null;
let savedRichRange = null;
// plain text of the last copy / cut made inside editor (to recognize it when pasted back)
let lastRichCopyText = "";

// TOOLBAR specific code

function updateRichToolbarState(toolbar) {
  $$(`[data-action]`, toolbar).forEach(btn => {
    try {
      btn.classList.toggle("active", document.queryCommandState(btn.dataset.action));
    } catch (e) {}
  });
  const headingPicker = $("[name='headingPicker']", toolbar);
  if (headingPicker && document.activeElement !== headingPicker) {
    const block = String(document.queryCommandValue("formatBlock")).toLowerCase();
    headingPicker.value = /^h[1-3]$/.test(block) ? block : "div";
  }
}

function getRichToolbarHTML() {
  const ctrl = /(Mac)/i.test(navigator.platform) ? "⌘" : "Ctrl";
  return `
    <div class="rich-toolbar">
      <button type="button" data-action="bold" title="Bold (${ctrl} + B)"><strong>B</strong></button>
      <button type="button" data-action="italic" title="Italic (${ctrl} + I)"><em>I</em></button>
      <button type="button" data-action="underline" title="Underline (${ctrl} + U)"><u>U</u></button>
      <div class="toolbar-divider"></div>
      <select name="headingPicker" class="toolbar-select" title="Heading (or type # / ## / ### + space)">
        <option value="div">Text</option>
        <option value="h1">H1</option>
        <option value="h2">H2</option>
        <option value="h3">H3</option>
      </select>
      <div class="toolbar-divider"></div>
      <label class="toolbar-color-btn" title="Text color">
        <span class="color-swatch tb-forecolor-swatch">A</span>
        <input type="color" name="foreColorPicker" value="#e74c3c" />
      </label>
      <label class="toolbar-color-btn" title="Text background color">
        <span class="color-swatch tb-bgcolor-swatch bg-swatch">A</span>
        <input type="color" name="bgColorPicker" value="#ffff00" />
      </label>
      <div class="toolbar-divider"></div>
      <button type="button" data-action="insertUnorderedList" title="Bullet list (or type - + space)">&#x2630;</button>
      <button type="button" data-action="insertOrderedList" title="Numbered list (or type 1. + space)">&#x2116;</button>
      <button type="button" data-key="checklist" title="Checklist (or type [ ] / [x] + space)">&#x2611;</button>
      <div class="toolbar-divider"></div>
      <button type="button" data-action="outdent" title="Decrease indent (Shift + Tab)">&#8676;</button>
      <button type="button" data-action="indent" title="Increase indent (Tab)">&#8677;</button>
      <div class="toolbar-divider"></div>
      <button type="button" data-action="removeFormat" class="tb-clear" title="Clear formatting (keeps the text)">
        <span>T</span><s>x</s>
      </button>
    </div>`;
}

function renderRichToolbar(renderTo) {
  const wrapper = typeof renderTo === "string" ? $(renderTo) : renderTo;
  if (!wrapper) return;
  wrapper.innerHTML = getRichToolbarHTML();
  const toolbar = $(".rich-toolbar", wrapper);
  initRichToolbarEvents(toolbar);
  return toolbar;
}

function initRichToolbarEvents(toolbar) {
  const listActions = new Set(["insertUnorderedList", "insertOrderedList"]);

  $$("button[data-action]", toolbar).forEach(btn => {
    const cmd = btn.dataset.action;
    btn.addEventListener("mousedown", e => {
      e.preventDefault();
      if (!activeRichEditor) return;
      restoreRichSelection();
      if (listActions.has(cmd)) {
        expandSelectionToFullBlocks();
      }
      if (cmd === "removeFormat") {
        clearRichFormatting();
      } else {
        document.execCommand(cmd, false, null);
      }
      updateRichToolbarState(toolbar);
      notifyRichEditorChange(activeRichEditor);
    });
  });

  $('button[data-key="checklist"]', toolbar).addEventListener("mousedown", e => {
    e.preventDefault();
    if (!activeRichEditor) return;
    restoreRichSelection();
    toggleRichChecklist();
    updateRichToolbarState(toolbar);
    notifyRichEditorChange(activeRichEditor);
  });

  const headingPicker = $("[name='headingPicker']", toolbar);
  headingPicker.addEventListener("mousedown", () => saveRichSelection());
  headingPicker.addEventListener("change", () => {
    if (!activeRichEditor) return;
    // read it first: focusing the editor syncs the picker with the current line
    const block = headingPicker.value;
    activeRichEditor.focus();
    restoreRichSelection();
    document.execCommand("formatBlock", false, block);
    updateRichToolbarState(toolbar);
    notifyRichEditorChange(activeRichEditor);
  });

  $$(".toolbar-color-btn", toolbar).forEach(label => {
    label.addEventListener("mousedown", () => saveRichSelection());
  });

  const foreColorPicker = $("[name='foreColorPicker']", toolbar);
  foreColorPicker.addEventListener("input", e => {
    if (!activeRichEditor) return;
    restoreRichSelection();
    document.execCommand("foreColor", false, e.target.value);
    $(".tb-forecolor-swatch", toolbar).style.borderBottomColor = e.target.value;
    notifyRichEditorChange(activeRichEditor);
  });

  const bgColorPicker = $("[name='bgColorPicker']", toolbar);
  bgColorPicker.addEventListener("input", e => {
    if (!activeRichEditor) return;
    restoreRichSelection();
    if (!document.execCommand("hiliteColor", false, e.target.value)) {
      document.execCommand("backColor", false, e.target.value);
    }
    $(".tb-bgcolor-swatch", toolbar).style.backgroundColor = e.target.value;
    notifyRichEditorChange(activeRichEditor);
  });

  document.addEventListener("selectionchange", () => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && activeRichEditor) {
      const range = sel.getRangeAt(0);
      if (activeRichEditor.contains(range.commonAncestorContainer)) {
        savedRichRange = range.cloneRange();
        updateRichToolbarState(toolbar);
      }
    }
  });
}

// EDITOR specific code

function notifyRichEditorChange(editor) {
  if (!editor) return;
  editor.dispatchEvent(new Event("input", { bubbles: true }));
}

function escapeRichHtml(text) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function getCleanPasteHTML(clipboardData) {
  const html = clipboardData.getData("text/html");
  if (html) {
    const sanitized = DOMPurify.sanitize(html, {
      ALLOWED_TAGS: [
        "b",
        "strong",
        "i",
        "em",
        "u",
        "s",
        "a",
        "ul",
        "ol",
        "li",
        "p",
        "br",
        "span",
        "div",
        "blockquote",
        "h1",
        "h2",
        "h3",
        "h4",
        "h5",
        "h6",
        "input"
      ],
      ALLOWED_ATTR: ["style", "href", "type", "checked"]
    });
    const tmp = document.createElement("div");
    tmp.innerHTML = sanitized;
    // checklists only
    $$("input", tmp).forEach(input => {
      if (input.type !== "checkbox" || !input.closest("li")) input.remove();
    });
    // colors are kept only for text copied from this editor:
    //   other pages come with their own text colors (eg. black - not visible when projected)
    const internal = lastRichCopyText && clipboardData.getData("text/plain") === lastRichCopyText;
    cleanRichStyles(tmp, internal);
    return tmp.innerHTML;
  }
  return escapeRichHtml(clipboardData.getData("text/plain")).replace(/\n/g, "<br>");
}

// text / background colors of the editor itself (light & dark theme), they are not a "format"
function getRichDefaultColors() {
  const colors = new Set([
    "rgba(0, 0, 0, 0.75)",
    "rgb(249, 250, 251)",
    "rgb(255, 255, 255)",
    "rgb(100, 100, 100)",
    "rgba(0, 0, 0, 0)",
    "transparent",
    "inherit",
    "initial"
  ]);
  if (activeRichEditor) {
    const { color, backgroundColor } = getComputedStyle(activeRichEditor);
    colors.add(color).add(backgroundColor);
  }
  return colors;
}

/**
 * Keep only the styles set by toolbar: colors + blockquote margin (indent).
 *   Browser adds a lot of computed styles (color, font-size, margin...) when content is pasted
 *   or when it merges / splits lines - eg. the editor text color, not visible when projected.
 */
function cleanRichStyles(el, keepColors = true) {
  const defaults = getRichDefaultColors();
  el.querySelectorAll("[style]").forEach(node => {
    const { color, backgroundColor, margin } = node.style;
    const style = node.getAttribute("style");
    node.removeAttribute("style");
    if (keepColors && color && !defaults.has(color)) node.style.color = color;
    if (keepColors && backgroundColor && !defaults.has(backgroundColor)) node.style.backgroundColor = backgroundColor;
    // margin is needed to preserve indentation
    if (margin && node.tagName === "BLOCKQUOTE") node.style.margin = margin;
    if (node.getAttribute("style") === style) return;
    if (node.tagName === "SPAN" && !node.attributes.length) {
      // nothing left to format
      node.replaceWith(...node.childNodes);
    }
  });
  el.querySelectorAll("font[color]").forEach(node => {
    // getComputedStyle is not available for detached nodes, compare the attribute as rgb
    const probe = document.createElement("span");
    probe.style.color = node.getAttribute("color");
    if (!keepColors || defaults.has(probe.style.color)) node.removeAttribute("color");
  });
}

// Clear inline formatting (bold, colors, background…) from selection; without selection, from the entire editor.
function clearRichFormatting() {
  if (!activeRichEditor) return;
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) {
    const range = document.createRange();
    range.selectNodeContents(activeRichEditor);
    sel.removeAllRanges();
    sel.addRange(range);
  }
  document.execCommand("removeFormat", false, null);
  document.execCommand("unlink", false, null);
  // removeFormat sometimes leaves styles on spans; clean them explicitly.
  activeRichEditor.querySelectorAll("[style], font").forEach(node => {
    if (node.tagName === "FONT") {
      const parent = node.parentNode;
      while (node.firstChild) parent.insertBefore(node.firstChild, node);
      parent.removeChild(node);
    } else {
      node.removeAttribute("style");
    }
  });
}

function saveRichSelection() {
  const sel = window.getSelection();
  if (sel && sel.rangeCount > 0 && activeRichEditor?.contains(sel.getRangeAt(0).commonAncestorContainer)) {
    savedRichRange = sel.getRangeAt(0).cloneRange();
  }
}

function restoreRichSelection() {
  if (savedRichRange && activeRichEditor?.contains(savedRichRange.commonAncestorContainer)) {
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(savedRichRange);
  } else if (activeRichEditor) {
    activeRichEditor.focus();
  }
}

function expandSelectionToFullBlocks() {
  if (!activeRichEditor) return;
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return;
  const range = sel.getRangeAt(0);

  function getDirectChild(node) {
    while (node && node.parentNode !== activeRichEditor) {
      node = node.parentNode;
    }
    return node;
  }

  const startBlock = getDirectChild(range.startContainer);
  const endBlock = getDirectChild(range.endContainer);

  if (startBlock) range.setStartBefore(startBlock);
  if (endBlock) range.setEndAfter(endBlock);

  sel.removeAllRanges();
  sel.addRange(range);
}

function initRichEditor(editor, toolbar) {
  activeRichEditor = editor;

  editor.addEventListener("focus", () => {
    activeRichEditor = editor;
    updateRichToolbarState(toolbar);
  });

  ["copy", "cut"].forEach(type => {
    editor.addEventListener(type, () => {
      syncRichCheckboxes(editor);
      lastRichCopyText = window.getSelection().toString();
    });
  });

  editor.addEventListener("paste", e => {
    e.preventDefault();
    document.execCommand("insertHTML", false, getCleanPasteHTML(e.clipboardData));
  });

  editor.addEventListener("keydown", e => {
    if (e.key === "Tab") {
      e.preventDefault();
      document.execCommand(e.shiftKey ? "outdent" : "indent", false, null);
    } else if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
      clearEmptyRichChecklistItem();
    } else if (e.key === "Backspace" && isRichCaretAtHeadingStart()) {
      // back to simple text
      e.preventDefault();
      document.execCommand("formatBlock", false, "div");
      notifyRichEditorChange(editor);
    }
  });

  editor.addEventListener("input", e => {
    if (e.inputType === "insertText" && e.data === " ") {
      autoFormatRichBlock();
    } else if (e.inputType === "insertParagraph") {
      continueRichChecklist();
      clearEmptyRichHeading();
    }
    updateRichToolbarState(toolbar);
  });
}

// CHECKLIST: <ul><li><input type="checkbox"> text</li></ul> (same html as Markdown "- [ ] text")

function getRichSelectionRange() {
  const sel = window.getSelection();
  return sel && sel.rangeCount > 0 ? sel.getRangeAt(0) : null;
}

function getRichListItem(node) {
  const el = node && (node.nodeType === 1 ? node : node.parentElement);
  const item = el && el.closest("li");
  return item && activeRichEditor && activeRichEditor.contains(item) ? item : null;
}

// only its own checkbox (not the ones from nested lists)
function getRichItemCheckbox(item) {
  return Array.from(item.querySelectorAll('input[type="checkbox"]')).find(input => input.closest("li") === item);
}

function setRichCaretAfter(node) {
  const range = document.createRange();
  range.setStartAfter(node);
  range.collapse(true);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
}

/**
 * @returns {Text} the space after checkbox (place the caret after it)
 */
function addRichItemCheckbox(item, checked = false) {
  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.checked = checked;
  const space = document.createTextNode(" ");
  item.prepend(checkbox, space);
  return space;
}

function removeRichItemCheckbox(item) {
  const checkbox = getRichItemCheckbox(item);
  if (!checkbox) return;
  const next = checkbox.nextSibling;
  if (next && next.nodeType === 3) {
    next.nodeValue = next.nodeValue.replace(/^[ \u00a0]/, "");
  }
  checkbox.remove();
}

// toolbar button: add / remove checkboxes for selected list items (creates the list when needed)
function toggleRichChecklist() {
  let range = getRichSelectionRange();
  if (!range || !activeRichEditor.contains(range.commonAncestorContainer)) return;
  const collapsed = range.collapsed;
  const isSelected = item =>
    item === range.startContainer ||
    Array.from(item.childNodes).some(child => !/^(UL|OL)$/.test(child.tagName) && range.intersectsNode(child));
  let items = $$("li", activeRichEditor).filter(isSelected);
  if (!items.length) {
    expandSelectionToFullBlocks();
    document.execCommand("insertUnorderedList", false, null);
    range = getRichSelectionRange();
    items = $$("li", activeRichEditor).filter(isSelected);
  }
  if (items.every(getRichItemCheckbox)) {
    items.forEach(removeRichItemCheckbox);
    return;
  }
  let space;
  items.forEach(item => {
    if (!getRichItemCheckbox(item)) {
      space = addRichItemCheckbox(item);
    }
  });
  if (collapsed && items.length === 1 && space && !items[0].textContent.trim()) {
    setRichCaretAfter(space);
  }
}

function getRichHeading(node) {
  const el = node && (node.nodeType === 1 ? node : node.parentElement);
  const heading = el && el.closest("h1, h2, h3, h4, h5, h6");
  return heading && activeRichEditor && activeRichEditor.contains(heading) ? heading : null;
}

function isRichCaretAtHeadingStart() {
  const range = getRichSelectionRange();
  const heading = range && range.collapsed && getRichHeading(range.startContainer);
  if (!heading) return false;
  const before = document.createRange();
  before.selectNodeContents(heading);
  before.setEnd(range.startContainer, range.startOffset);
  return !before.toString();
}

// Enter at the end of a heading: next line is simple text
function clearEmptyRichHeading() {
  const heading = getRichHeading(getRichSelectionRange()?.startContainer);
  if (heading && !heading.textContent.trim() && !$("img, input", heading)) {
    document.execCommand("formatBlock", false, "div");
  }
}

/**
 * Markdown shortcuts, typed at the beginning of a line (+ space):
 *   "[ ] " / "[x] " (or "- [ ] ") - checklist item
 *   "# " ... "###### " - heading
 *   "- " / "* " - bullet list, "1. " - numbered list
 */
function autoFormatRichBlock() {
  const range = getRichSelectionRange();
  if (!range || !range.collapsed) return;
  const node = range.startContainer;
  if (node.nodeType !== 3 || !activeRichEditor || !activeRichEditor.contains(node)) return;
  const typed = node.nodeValue.slice(0, range.startOffset);
  const checkbox = typed.match(/^\s*(?:[-*]\s)?\[([ \u00a0xX]?)\]\s$/);
  const heading = typed.match(/^\s*(#{1,6})\s$/);
  const list = typed.match(/^\s*(?:([-*])|\d+\.)\s$/);
  if (!checkbox && !heading && !list) return;
  // beginning of the line only
  let prev = node.previousSibling;
  if (prev && prev.nodeType === 1 && prev.matches('input[type="checkbox"]')) return;
  if (prev && !(prev.nodeType === 1 && /^(BR|DIV|P|UL|OL|BLOCKQUOTE|H[1-6])$/.test(prev.tagName))) return;
  if (!/^(DIV|P|LI|BLOCKQUOTE)$/.test(node.parentNode.tagName) && node.parentNode !== activeRichEditor) return;

  let item = getRichListItem(node);
  // headings / new lists are not created inside a list
  if (!checkbox && item) return;

  const parent = node.parentNode;
  // the browser moves the line into the new block and can leave its old (empty) block behind
  const removeEmptyParent = () => {
    if (parent !== activeRichEditor && parent.isConnected && !parent.textContent && !parent.children.length) {
      parent.remove();
    }
  };
  node.deleteData(0, range.startOffset);
  if ((!item || item.firstChild !== node) && !node.nodeValue) {
    // an empty text node is not a place for the caret (and for the new block)
    node.parentNode.insertBefore(document.createElement("br"), node);
  }
  if (heading) {
    document.execCommand("formatBlock", false, "h" + heading[1].length);
    removeEmptyParent();
    return;
  }
  if (list) {
    document.execCommand(list[1] ? "insertUnorderedList" : "insertOrderedList", false, null);
    removeEmptyParent();
    return;
  }
  const checked = /x/i.test(checkbox[1]);
  if (!item || item.firstChild !== node) {
    document.execCommand("insertUnorderedList", false, null);
    removeEmptyParent();
    item = getRichListItem(getRichSelectionRange()?.startContainer);
  }
  if (!item || getRichItemCheckbox(item)) return;
  setRichCaretAfter(addRichItemCheckbox(item, checked));
}

// Enter inside a checklist: the new item has a checkbox too
function continueRichChecklist() {
  const item = getRichListItem(getRichSelectionRange()?.startContainer);
  const prev = item && item.previousElementSibling;
  if (!item || getRichItemCheckbox(item) || !prev || prev.tagName !== "LI" || !getRichItemCheckbox(prev)) return;
  setRichCaretAfter(addRichItemCheckbox(item));
}

// Enter on an empty checklist item: remove checkbox, so the browser ends the list (as for any empty item)
function clearEmptyRichChecklistItem() {
  const item = getRichListItem(getRichSelectionRange()?.startContainer);
  if (!item || !getRichItemCheckbox(item) || item.textContent.trim() || $("ul, ol, img", item)) return;
  item.innerHTML = "<br>";
  const range = document.createRange();
  range.setStart(item, 0);
  range.collapse(true);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
}

// CONTENT

// innerHTML (and clipboard) knows only the attribute, not the current state
function syncRichCheckboxes(editor) {
  $$('input[type="checkbox"]', editor).forEach(checkbox => {
    checkbox.toggleAttribute("checked", checkbox.checked);
  });
}

/**
 * @param {Element} editor
 * @returns {string} html to be stored / projected ("" when there is nothing to project)
 */
function getRichEditorHtml(editor) {
  syncRichCheckboxes(editor);
  cleanRichStyles(editor);
  const empty = !editor.textContent.trim() && !$("img, input, hr, table", editor);
  return empty ? "" : editor.innerHTML;
}

function setRichEditorHtml(editor, html) {
  editor.innerHTML = window.DOMPurify.sanitize(html || "");
  // checkboxes can be checked inside editor (same as in projector)
  $$('input[type="checkbox"]', editor).forEach(checkbox => {
    checkbox.disabled = false;
  });
}

function getRichPlainText(html) {
  return new DOMParser().parseFromString(html || "", "text/html").body.textContent;
}

/**
 * Live texts saved by older versions are Markdown
 * @param {string} markdown
 * @returns {string} html to be edited inside the rich editor
 */
function markdownToEditorHtml(markdown) {
  if (!markdown) {
    return "";
  }
  if (getLiveTextFrameUrl(markdown)) {
    // "iframe: <url>" / <iframe> embed snippets are commands, keep them as plain text
    return escapeRichHtml(markdown);
  }
  // same as projector (tab.js): double spaces are preserved
  return window.marked.parse(markdown).replaceAll("  ", " &nbsp;");
}
