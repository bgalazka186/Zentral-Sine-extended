"use strict";
/* The Video source, as the tests see it. Mirrors `read-notes-source.cjs` so a future split into chunks changes one
 * helper instead of every suite. */
const fs = require("node:fs");
const path = require("node:path");

const VIDEO_DIR = path.resolve(__dirname, "..", "..", "additional", "video");
const MAIN = path.join(VIDEO_DIR, "ZentralVideoPreview.uc.js");

function videoSourceFiles(dir = VIDEO_DIR) {
  const main = path.join(dir, "ZentralVideoPreview.uc.js");
  const manifest = path.join(dir, "chunks.json");
  if (!fs.existsSync(manifest)) return [main];
  const chunks = JSON.parse(fs.readFileSync(manifest, "utf8"));
  if (!Array.isArray(chunks) || !chunks.every((name) => typeof name === "string"))
    throw new Error("additional/video/chunks.json must be an array of file names");
  return [main, ...chunks.map((name) => path.join(dir, name))];
}
function readVideoSource(dir = VIDEO_DIR) {
  return videoSourceFiles(dir).map((file) => fs.readFileSync(file, "utf8")).join("\n");
}
module.exports = { readVideoSource, videoSourceFiles, VIDEO_MAIN: MAIN };
