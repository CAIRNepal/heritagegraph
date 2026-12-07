// Rasterise brand SVGs with sharp and pack favicon.ico (PNG-in-ICO, 16/32/48).
// usage: node genico.mjs <repo> <sharp module path> [preview-out-dir]
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";

const [repo, sharpPath, previewDir] = process.argv.slice(2);
const require = createRequire(import.meta.url);
const sharp = require(sharpPath);

const apps = ["heritage_graph_ui", "heritage_graph_landing"];
const png = (svg, size, bg) =>
  sharp(Buffer.from(svg), { density: 600 })
    .resize(size, size, { fit: "contain", background: bg ?? { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();

function ico(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  const dir = Buffer.alloc(16 * images.length);
  let offset = 6 + dir.length;
  images.forEach(({ size, data }, i) => {
    const o = i * 16;
    dir.writeUInt8(size >= 256 ? 0 : size, o);
    dir.writeUInt8(size >= 256 ? 0 : size, o + 1);
    dir.writeUInt8(0, o + 2);
    dir.writeUInt8(0, o + 3);
    dir.writeUInt16LE(1, o + 4);
    dir.writeUInt16LE(32, o + 6);
    dir.writeUInt32LE(data.length, o + 8);
    dir.writeUInt32LE(offset, o + 12);
    offset += data.length;
  });
  return Buffer.concat([header, dir, ...images.map((x) => x.data)]);
}

const ivory = { r: 247, g: 243, b: 234, alpha: 1 };
for (const app of apps) {
  const pub = join(repo, app, "public");
  const fav = readFileSync(join(pub, "favicon.svg"), "utf8");
  const sym = readFileSync(join(pub, "brand", "hg-symbol.svg"), "utf8");
  const sizes = [16, 32, 48];
  const images = [];
  for (const s of sizes) images.push({ size: s, data: await png(fav, s) });
  const icoBuf = ico(images);
  // The curator app serves favicon.ico from src/app (below); a public/ copy would conflict.
  if (app !== "heritage_graph_ui") writeFileSync(join(pub, "favicon.ico"), icoBuf);
  // Home-screen icons: the detailed symbol on ivory, with breathing room for maskable crops.
  const padded = (s) =>
    sharp(Buffer.from(sym), { density: 600 })
      .resize(Math.round(s * 0.72), Math.round(s * 0.72))
      .extend({ top: Math.round(s * 0.14), bottom: s - Math.round(s * 0.72) - Math.round(s * 0.14), left: Math.round(s * 0.14), right: s - Math.round(s * 0.72) - Math.round(s * 0.14), background: ivory })
      .flatten({ background: ivory })
      .png()
      .toBuffer();
  writeFileSync(join(pub, "apple-touch-icon.png"), await padded(180));
  writeFileSync(join(pub, "brand", "icon-192.png"), await padded(192));
  writeFileSync(join(pub, "brand", "icon-512.png"), await padded(512));
  if (app === "heritage_graph_ui") {
    // Next.js app-dir convention files for the curator app.
    writeFileSync(join(repo, app, "src", "app", "favicon.ico"), icoBuf);
    writeFileSync(join(repo, app, "src", "app", "favicon.svg"), fav);
  }
}

if (previewDir) {
  mkdirSync(previewDir, { recursive: true });
  const pub = join(repo, "heritage_graph_ui", "public");
  const r = (f) => readFileSync(join(pub, f), "utf8");
  await sharp(Buffer.from(r("brand/hg-logo-horizontal.svg")), { density: 200 }).flatten({ background: ivory }).png().toFile(join(previewDir, "horizontal.png"));
  await sharp(Buffer.from(r("brand/hg-logo-horizontal-dark.svg")), { density: 200 }).flatten({ background: "#0C2B31" }).png().toFile(join(previewDir, "horizontal-dark.png"));
  await sharp(Buffer.from(r("brand/hg-symbol-simple.svg")), { density: 300 }).resize(64, 64).flatten({ background: ivory }).png().toFile(join(previewDir, "simple64.png"));
  for (const s of [16, 32, 64]) await png(r("favicon.svg"), s).then((b) => sharp(b).resize(128, 128, { kernel: "nearest" }).png().toFile(join(previewDir, `fav${s}.png`)));
}
console.log("done");
