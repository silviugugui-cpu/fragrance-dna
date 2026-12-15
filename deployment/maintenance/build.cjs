const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const output = path.join(__dirname, "output");
const images = path.join(output, "images");
fs.mkdirSync(images, { recursive: true });
fs.copyFileSync(path.join(__dirname, "index.html"), path.join(output, "index.html"));
fs.copyFileSync(path.join(__dirname, "under-construction.jpg"), path.join(images, "under-construction.jpg"));
fs.writeFileSync(path.join(output, "robots.txt"), "User-agent: *\nDisallow: /\n");
assert.deepEqual(fs.readdirSync(output).sort(), ["images", "index.html", "robots.txt"]);
assert.deepEqual(fs.readdirSync(images), ["under-construction.jpg"]);
