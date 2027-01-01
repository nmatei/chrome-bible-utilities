// frames (images with a duration) -> gif / mp4, with the installed ffmpeg

import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";

export function checkFfmpeg() {
  if (spawnSync("ffmpeg", ["-version"]).status !== 0) {
    throw new Error("ffmpeg not found, install it (eg. brew install ffmpeg)");
  }
}

function ffmpeg(args) {
  return new Promise((resolve, reject) => {
    const process = spawn("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", ...args], {
      stdio: ["ignore", "inherit", "inherit"]
    });
    process.on("error", reject);
    process.on("close", code => (code ? reject(new Error(`ffmpeg failed (${code})`)) : resolve()));
  });
}

function writeList(frames, file) {
  const entry = name => `file '${name}'\n`;
  const lines = frames.map(({ file, duration }) => `${entry(file)}duration ${(duration / 1000).toFixed(4)}\n`);
  // the concat demuxer ignores the duration of the last one, unless it is repeated
  fs.writeFileSync(file, `ffconcat version 1.0\n${lines.join("")}${entry(frames.at(-1).file)}`);
}

export async function encodeGif(frames, listFile, output, fps) {
  writeList(frames, listFile);
  const filter = `fps=${fps},split[a][b];[a]palettegen=stats_mode=full[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`;
  await ffmpeg(["-f", "concat", "-safe", "0", "-i", listFile, "-filter_complex", filter, "-loop", "0", output]);
}

export async function encodeVideo(frames, listFile, output, fps) {
  writeList(frames, listFile);
  const format = [
    "-vf",
    `fps=${fps},scale=in_range=full:out_range=tv,format=yuv420p`,
    "-c:v",
    "libx264",
    "-preset",
    "medium",
    "-crf",
    "18"
  ];
  // no audio track
  await ffmpeg(["-f", "concat", "-safe", "0", "-i", listFile, ...format, "-an", "-movflags", "+faststart", output]);
}
