// Draws the recorded scenes with stage.html, in a second (headless) Chrome

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { startChrome } from "../../test/integration/helpers/chrome.mjs";

const STAGE = pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), "stage.html")).href;
const WORKERS = 4;
const FADE = 250;

/**
 * Beats to moments: a beat that moves the cursor has one for every frame, the others only one
 * @returns {{ state: Object, duration: number }[]}
 */
export function getMoments({ beats, url, titles }, fps, withFade) {
  const frame = 1000 / fps;
  const toState = ({ duration, move, ...beat }) => ({ ...beat, url, titles });
  const toStill = beat => ({ ...toState(beat), progress: 1, from: null });
  const fadeFrames = Math.round(FADE / frame);
  const fadeIn = Array.from({ length: withFade ? fadeFrames : 0 }, (_, i) => ({
    state: { ...toStill(beats[0]), fade: 1 - (i + 1) / (fadeFrames + 1) },
    duration: frame
  }));
  const fadeOut = fadeIn.map((_, i) => ({
    state: { ...toStill(beats.at(-1)), fade: (i + 1) / (fadeFrames + 1) },
    duration: frame
  }));
  const moments = beats.flatMap(beat => {
    if (!beat.move) {
      return beat.duration ? [{ state: toStill(beat), duration: beat.duration }] : [];
    }
    const count = Math.max(1, Math.round(beat.move / frame));
    return Array.from({ length: count }, (_, i) => ({
      state: { ...toState(beat), progress: (i + 1) / count },
      duration: frame
    }));
  });
  return [...fadeIn, ...moments, ...fadeOut];
}

export async function openStage() {
  const chrome = await startChrome("demo-stage", {
    args: [
      "--headless=new",
      "--allow-file-access-from-files",
      "--disable-backgrounding-occluded-windows",
      "--disable-renderer-backgrounding",
      "--disable-background-timer-throttling"
    ]
  });
  const sessions = [];
  for (let i = 0; i < WORKERS; i++) {
    // own window: nothing is drawn in a tab that is not the visible one
    const { targetId } = await chrome.send("Target.createTarget", { url: STAGE, newWindow: true });
    sessions.push(await chrome.attach(targetId));
  }

  return {
    close: chrome.close,
    /**
     * @param {{ state: Object, duration: number }[]} moments
     * @param {{ width: number, height: number, scale: number, format: "png" | "jpeg", quality?: number }} size
     * @param {(index: number) => string} getFile
     */
    async render(moments, { width, height, scale, format, quality }, getFile) {
      const frames = moments.map(({ duration }, i) => ({ file: getFile(i), duration }));
      let next = 0;
      await Promise.all(
        sessions.map(async session => {
          const metrics = { width, height, deviceScaleFactor: scale, mobile: false };
          await chrome.send("Emulation.setDeviceMetricsOverride", metrics, session);
          while (next < moments.length) {
            const i = next++;
            await chrome.evaluate(`await draw(${JSON.stringify(moments[i].state)});`, session);
            const { data } = await chrome.send("Page.captureScreenshot", { format, quality }, session);
            fs.writeFileSync(frames[i].file, Buffer.from(data, "base64"));
          }
        })
      );
      return frames;
    }
  };
}
