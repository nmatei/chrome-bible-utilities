// Plays a scene with real mouse and keyboard events and remembers what the pages look like after each step.
// The result is a list of beats, drawn later by stage.js:
//   { images, cursor, from, move, click, keys, caption, duration }

import fs from "node:fs";
import path from "node:path";
import { sleep } from "../../test/integration/helpers/chrome.mjs";

const KEYS = {
  Enter: { code: "Enter", windowsVirtualKeyCode: 13, text: "\r" },
  Escape: { code: "Escape", windowsVirtualKeyCode: 27 },
  ArrowUp: { code: "ArrowUp", windowsVirtualKeyCode: 38 },
  ArrowDown: { code: "ArrowDown", windowsVirtualKeyCode: 40 },
  Shift: { code: "ShiftLeft", windowsVirtualKeyCode: 16 }
};
const MODIFIERS = { ctrl: 2, shift: 8 };
// Ctrl + Click opens the context menu on macOS, there the shortcut is with Cmd
const CTRL_CLICK = process.platform === "darwin" ? 4 : 2;

export function createRecorder(browser, dir) {
  const { send, panes, inPane } = browser;
  const beats = [];
  const stills = {};
  let shown = [];
  let images = {};
  let cursor = null;
  let caption = "";
  let count = 0;

  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });

  const capture = async () => {
    const entries = await Promise.all(
      shown.map(async pane => {
        const { data } = await send("Page.captureScreenshot", { format: "png" }, panes[pane].session);
        const file = path.join(dir, `${String(++count).padStart(3, "0")}-${pane}.png`);
        fs.writeFileSync(file, Buffer.from(data, "base64"));
        return [pane, file];
      })
    );
    images = Object.fromEntries(entries);
  };
  const add = beat => beats.push({ images, cursor, caption, duration: 0, ...beat });

  // in the page, as a part of its size
  const locate = async (pane, target) => {
    const { width, height } = panes[pane].size;
    const point =
      typeof target === "string"
        ? await inPane(
            pane,
            `const el = document.querySelector(${JSON.stringify(target)});
            if (!el) return null;
            el.scrollIntoViewIfNeeded(true);
            const { left, top, width, height } = el.getBoundingClientRect();
            return { x: left + width / 2, y: top + height / 2 };`
          )
        : target;
    if (!point) {
      throw new Error(`"${target}" not found in ${pane}`);
    }
    return { pane, x: point.x, y: point.y, fx: point.x / width, fy: point.y / height };
  };
  const mouse = (pane, type, { x, y }, modifiers = 0, buttons = 0) =>
    send(
      "Input.dispatchMouseEvent",
      { type, x, y, modifiers, buttons, button: type === "mouseMoved" && !buttons ? "none" : "left", clickCount: 1 },
      panes[pane].session
    );
  const moveTo = async (pane, target, move) => {
    const from = cursor;
    cursor = await locate(pane, target);
    await capture(); // the page may have been scrolled
    add({ from, move: from ? move : 0, duration: from ? move : 0 });
  };

  const recorder = {
    beats,
    stills,
    /** panes of the scene, the first one is the big one */
    async show(...names) {
      shown = names;
      cursor = { pane: names[0], fx: 0.6, fy: 0.85 };
      await capture();
    },
    caption(text) {
      caption = text;
    },
    hold(duration) {
      add({ duration });
    },
    /** the images of a step that was not made with the mouse or the keyboard */
    async refresh(duration = 0) {
      await capture();
      add({ duration });
    },
    async click(pane, target, { modifier, keys = "", hold = 1200, settle = 700, move = 650 } = {}) {
      await moveTo(pane, target, move);
      const modifiers = modifier === "ctrl" ? CTRL_CLICK : MODIFIERS[modifier] || 0;
      await mouse(pane, "mouseMoved", cursor, modifiers);
      await mouse(pane, "mousePressed", cursor, modifiers, 1);
      await mouse(pane, "mouseReleased", cursor, modifiers);
      add({ click: true, keys, duration: 180 });
      await sleep(settle);
      await capture();
      add({ keys, duration: hold });
    },
    async drag(pane, source, target, { hold = 1200, settle = 1500 } = {}) {
      await moveTo(pane, source, 650);
      const start = cursor;
      const end = await locate(pane, target);
      await mouse(pane, "mouseMoved", start);
      await mouse(pane, "mousePressed", start, 0, 1);
      const steps = 14;
      for (let i = 1; i <= steps; i++) {
        const part = i / steps;
        const point = { x: start.x + (end.x - start.x) * part, y: start.y + (end.y - start.y) * part };
        await mouse(pane, "mouseMoved", point, 0, 1);
        cursor = await locate(pane, point);
        await capture();
        add({ pressed: true, duration: 60 });
      }
      await mouse(pane, "mouseReleased", end);
      await sleep(settle);
      await capture();
      add({ duration: hold });
    },
    async key(pane, key, { modifier, keys = key, hold = 1200, settle = 700 } = {}) {
      const { session } = panes[pane];
      const event = { key, ...KEYS[key], modifiers: MODIFIERS[modifier] || 0 };
      if (modifier === "ctrl") {
        delete event.text;
      }
      add({ keys, duration: 350 });
      if (modifier === "shift") {
        // the extension follows the Shift key itself
        await send(
          "Input.dispatchKeyEvent",
          { type: "rawKeyDown", key: "Shift", ...KEYS.Shift, modifiers: 8 },
          session
        );
      }
      await send("Input.dispatchKeyEvent", { type: event.text ? "keyDown" : "rawKeyDown", ...event }, session);
      await send("Input.dispatchKeyEvent", { type: "keyUp", ...event, text: undefined }, session);
      await sleep(settle);
      if (modifier === "shift") {
        await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Shift", ...KEYS.Shift }, session);
      }
      await capture();
      add({ keys, duration: hold });
    },
    async type(pane, text, { hold = 400, every = 2, speed = 65 } = {}) {
      for (let i = 0; i < text.length; i++) {
        await send("Input.insertText", { text: text[i] }, panes[pane].session);
        if (i % every === every - 1 || i === text.length - 1) {
          await sleep(20);
          await capture();
          add({ duration: speed * every });
        }
      }
      await sleep(250);
      await capture();
      add({ duration: hold });
    },
    /** keeps what is shown now for an image (see IMAGES in index.mjs) */
    still(name) {
      stills[name] = { images };
    }
  };
  return recorder;
}
