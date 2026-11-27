// Reader x cover painting matrix (docs/findings/2026-11-27-cover-size.md).
// Searches one symbol per (version, exact margin) for the given contents with the default cover size, paints each
// corner's cover in every style and shape on the PNG, reads every image with every reader and prints a markdown
// row per (version, margin, style, shape): frames read (out of 4) per reader.
// Usage: bun scripts/cover-readers.ts OUT_DIR VERSIONS MARGINS [CONTENT...]
//   VERSIONS / MARGINS: comma separated; CONTENT: 1-4 contents (default: four short site URLs)

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { CORNERS } from "../src/api/common.ts";
import { defaultCoverSize } from "../src/quad/geometry.ts";
import { searchQuad } from "../src/quad/search.ts";
import { COVER_SHAPES, COVER_STYLES, encodePng, paintCover, rasterize } from "../src/cli/png.ts";
import { READER_NAMES, verify } from "../src/cli/readers.ts";

const [out = "tmp.local/cover-readers", versionsArg = "11", marginsArg = "0", ...given] = process.argv.slice(2);
const contents = given.length > 0 ? given : ["https://claude.ai", "https://openai.com", "https://gemini.google.com", "https://x.com"];
const render = { scale: 6, quietZone: 4 };

console.log(`| version | margin | ec | style | shape | ${READER_NAMES.join(" | ")} |`);
console.log(`|---|---|---|---|---|${READER_NAMES.map(() => "---").join("|")}|`);
for (const version of versionsArg.split(",").map(Number)) {
  for (const margin of marginsArg.split(",").map(Number)) {
    const coverSize = defaultCoverSize(version);
    const texts = CORNERS.map((_, k) => contents[k % contents.length] ?? "");
    const r = searchQuad({ version, contents: texts, errorPolicy: "max", margin, cover: { size: coverSize, fill: "any" } });
    if (!r.ok) {
      console.log(`| ${version} | ${margin} | - | no symbol | - | ${READER_NAMES.map(() => "-").join(" | ")} |`);
      continue;
    }
    const dir = join(out, `v${version}-m${margin}`);
    mkdirSync(dir, { recursive: true });
    const base = rasterize(r.matrix, render);
    const targets: Array<{ file: string; label: string; expected: string; key: string }> = [];
    for (const style of COVER_STYLES) {
      for (const shape of COVER_SHAPES) {
        for (const [k, corner] of CORNERS.entries()) {
          const file = join(dir, `cover-${corner}-${style}-${shape}.png`);
          await Bun.write(file, encodePng(paintCover(base, r.matrix.size, render, { corner: k, size: coverSize, style, shape, seed: 1 + k })));
          targets.push({ file, label: corner, expected: texts[k] ?? "", key: `${style}|${shape}` });
        }
      }
    }
    const verdicts = await verify(targets);
    const ec = [...new Set(r.frames.map((f) => f.ec))].join("");
    for (const style of COVER_STYLES) {
      for (const shape of COVER_SHAPES) {
        const rows = verdicts.filter((_, i) => targets[i]?.key === `${style}|${shape}`);
        const cells = READER_NAMES.map((n) => `${rows.filter((d) => d.results.get(n)?.ok === true).length}/4`);
        console.log(`| ${version} | ${margin} | ${ec} | ${style} | ${shape} | ${cells.join(" | ")} |`);
      }
    }
  }
}
