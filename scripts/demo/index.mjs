#!/usr/bin/env node
/**
 * Generates the images and the GIFs from docs/screens/ and the video for YouTube (docs/demo/demo.mp4), with the real
 * extension: the scenes are in scenes.mjs.
 *
 *   npm run demo                       # everything
 *   npm run demo -- images             # or: gifs, video
 *   npm run demo -- pins               # image and GIF of one scene (more names are allowed)
 *   npm run demo -- draw video         # from the last recording, when only the drawing was changed
 *
 * Needs Chrome, ffmpeg, internet (bible.com) and the page saved by `npm run capture-pages` (parallel view).
 * A Chrome window is opened, don't use it until it is closed.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openDemoBrowser } from "./browser.mjs";
import { checkFfmpeg, encodeGif, encodeVideo } from "./encode.mjs";
import { createRecorder } from "./recorder.mjs";
import { getMoments, openStage } from "./render.mjs";
import { IMAGES, INTRO, OUTRO, SCENES } from "./scenes.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const OUTPUT = path.join(ROOT, "docs/screens");
// "Graphic assets" of the Chrome Web Store
const STORE = path.join(OUTPUT, "store");
const VIDEO_OUTPUT = path.join(ROOT, "docs/demo");
// recordings and frames, not in git
const BUILD = path.join(ROOT, "build/demo");
const TYPES = ["images", "gifs", "video"];

const STAGE = { width: 1120, height: 630 };
const GIF = { ...STAGE, scale: 0.8, format: "png", fps: 12 };
const VIDEO = { ...STAGE, scale: 1920 / STAGE.width, format: "jpeg", quality: 95, fps: 30 };
// scenes that are only an image in README
const WITHOUT_GIF = ["settings"];

function readArgs() {
  const args = process.argv.slice(2).filter(arg => arg !== "draw");
  const unknown = args.filter(arg => !TYPES.includes(arg) && !SCENES.some(({ name }) => name === arg));
  if (unknown.length) {
    console.error(`unknown: ${unknown.join(", ")}. Use: ${[...TYPES, ...SCENES.map(s => s.name)].join(", ")}`);
    process.exit(1);
  }
  const names = args.filter(arg => !TYPES.includes(arg));
  const types = args.filter(arg => TYPES.includes(arg));
  return {
    // the video has all the scenes
    types: types.length ? types : names.length ? ["images", "gifs"] : TYPES,
    onlyDraw: process.argv.includes("draw"),
    isSelected: name => !names.length || names.includes(name)
  };
}

const getRecordingFile = name => path.join(BUILD, name, "recording.json");

function readRecordings(scenes) {
  const read = ({ name }) => [name, JSON.parse(fs.readFileSync(getRecordingFile(name), "utf8"))];
  return Object.fromEntries(scenes.map(read));
}

async function record(scenes) {
  const browser = await openDemoBrowser();
  const recordings = {};
  try {
    for (const scene of scenes) {
      console.log(`recording ${scene.name}`);
      await scene.setup(browser);
      const recorder = createRecorder(browser, path.join(BUILD, scene.name));
      await scene.play(recorder, browser);
      recordings[scene.name] = { beats: recorder.beats, stills: recorder.stills, url: scene.url, titles: scene.titles };
      fs.writeFileSync(getRecordingFile(scene.name), JSON.stringify(recordings[scene.name]));
    }
  } finally {
    await browser.close();
  }
  return recordings;
}

function emptyDir(name) {
  const dir = path.join(BUILD, name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

const getFrameFile =
  (dir, { format }) =>
  i =>
    path.join(dir, `${String(i).padStart(5, "0")}.${format === "jpeg" ? "jpg" : "png"}`);

async function createImage(
  stage,
  { name, scene, still = name, width, height, caption, only, left, overlap, card },
  recordings
) {
  const { stills, url, titles } = recordings[scene];
  const all = stills[still].images;
  const images = only ? Object.fromEntries(only.map(pane => [pane, all[pane]])) : all;
  const layout = { hasHeadline: !!caption, left: left ? width * left : 0, overlap };
  const file = path.join(STORE, `${name}.jpg`);
  // jpeg: the store doesn't accept images with alpha
  const size = { width, height, scale: 1, format: "jpeg", quality: 92 };
  await stage.render([{ state: { images, url, titles, caption, layout, card } }], size, () => file);
  console.log(`   ${path.relative(ROOT, file)}`);
}

async function createGif(stage, name, recording) {
  const dir = emptyDir(`${name}-gif`);
  const frames = await stage.render(getMoments(recording, GIF.fps, false), GIF, getFrameFile(dir, GIF));
  const file = path.join(OUTPUT, `${name}.gif`);
  await encodeGif(frames, path.join(dir, "frames.txt"), file, GIF.fps);
  console.log(`   ${path.relative(ROOT, file)} (${(fs.statSync(file).size / 1e6).toFixed(1)} MB)`);
}

async function createVideo(stage, recordings) {
  const dir = emptyDir("video");
  const getCard = (card, duration) => getMoments({ beats: [{ card, duration }] }, VIDEO.fps, true);
  const moments = [
    ...getCard(INTRO, 2500),
    ...SCENES.flatMap(({ name }) => getMoments(recordings[name], VIDEO.fps, true)).map(({ state, duration }) => ({
      state,
      // shorter pauses than in the GIFs
      duration: duration > 300 ? duration * 0.8 : duration
    })),
    ...getCard(OUTRO, 3500)
  ];
  const frames = await stage.render(moments, VIDEO, getFrameFile(dir, VIDEO));
  fs.mkdirSync(VIDEO_OUTPUT, { recursive: true });
  const file = path.join(VIDEO_OUTPUT, "demo.mp4");
  await encodeVideo(frames, path.join(dir, "frames.txt"), file, VIDEO.fps);
  const seconds = Math.round(moments.reduce((sum, { duration }) => sum + duration, 0) / 1000);
  console.log(`   ${path.relative(ROOT, file)} (${seconds}s)`);
}

const { types, isSelected, onlyDraw } = readArgs();
let stage;
try {
  checkFfmpeg();
  const withVideo = types.includes("video");
  const images = types.includes("images")
    ? IMAGES.filter(({ name, scene }) => isSelected(scene) || isSelected(name))
    : [];
  const gifs = types.includes("gifs")
    ? SCENES.filter(({ name }) => isSelected(name) && !WITHOUT_GIF.includes(name)).map(({ name }) => name)
    : [];
  const needed = SCENES.filter(
    ({ name }) => withVideo || gifs.includes(name) || images.some(({ scene }) => scene === name)
  );
  const recordings = onlyDraw ? readRecordings(needed) : await record(needed);

  console.log("drawing");
  stage = await openStage();
  for (const image of images) {
    await createImage(stage, image, recordings);
  }
  for (const name of gifs) {
    await createGif(stage, name, recordings[name]);
  }
  if (withVideo) {
    await createVideo(stage, recordings);
  }
} catch (e) {
  console.error("\ndemo failed:", e.message);
  process.exitCode = 1;
} finally {
  await stage?.close();
}
process.exit();
