// Reader x cover painting x finger offset (docs/findings/2026-11-27-cover-disc.md).
// Searches one symbol per (version, exact margin) for the given contents with the default cover (a disc of scale
// 1.3 on each corner's finder), paints each corner's disc on the PNG in every style, and, for the styles in
// SHIFT_STYLES, with its centre moved off the finder's centre by 1-3 modules in 8 directions. Reads every image
// with every reader and prints a markdown row per (version, margin, style, offset): frames read (out of 4) per
// reader.
// Usage: bun scripts/cover-readers.ts OUT_DIR VERSIONS MARGINS [CONTENT...]
//   VERSIONS / MARGINS: comma separated; CONTENT: 1-4 contents (default: four short site names)

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { CORNERS } from "../src/api/common.ts";
import { COVER_STYLES, type CoverStyle, encodePng, paintCover, rasterize } from "../src/cli/png.ts";
import { READER_NAMES, verify } from "../src/cli/readers.ts";
import { DEFAULT_COVER_SCALE, discCover } from "../src/quad/geometry.ts";
import { searchQuad } from "../src/quad/search.ts";

const [out = "tmp.local/cover-readers", versionsArg = "5", marginsArg = "2", ...given] = process.argv.slice(2);
const contents = given.length > 0 ? given : ["claude.ai", "openai.com", "gemini.google.com", "x.com"];
const render = { scale: 6, quietZone: 4 };
const SHIFT_STYLES: readonly CoverStyle[] = ["skin", "black", "noise"];
const MAGNITUDES = [1, 2, 3];
/**
 * Directions relative to the covered corner: [inward vertically, inward horizontally] (inward = towards the
 * symbol's centre). "in" moves the disc into the symbol (off the finder's outer corner), "out" past the corner.
 */
const DIRECTIONS: ReadonlyArray<readonly [string, number, number]> = [
  ["in", 1, 1],
  ["out", -1, -1],
  ["in-v", 1, 0],
  ["in-h", 0, 1],
  ["out-v", -1, 0],
  ["out-h", 0, -1],
  ["in-v out-h", 1, -1],
  ["out-v in-h", -1, 1],
];

type Paint = { key: string; style: CoverStyle; offset: string; dv: number; dh: number };
const paints: Paint[] = [
  ...COVER_STYLES.map((style) => ({ key: `${style}|0`, style, offset: "0", dv: 0, dh: 0 })),
  ...SHIFT_STYLES.flatMap((style) => MAGNITUDES.flatMap((d) => DIRECTIONS.map(([name, v, h]) => ({ key: `${style}|${d} ${name}`, style, offset: `${d} ${name}`, dv: d * v, dh: d * h })))),
];

console.log(`| version | margin | ec | style | offset | ${READER_NAMES.join(" | ")} |`);
console.log(`|---|---|---|---|---|${READER_NAMES.map(() => "---").join("|")}|`);
for (const version of versionsArg.split(",").map(Number)) {
  for (const margin of marginsArg.split(",").map(Number)) {
    const texts = CORNERS.map((_, k) => contents[k % contents.length] ?? "");
    const r = searchQuad({ version, contents: texts, errorPolicy: "max", margin, cover: { area: discCover(DEFAULT_COVER_SCALE), fill: "any" } });
    if (!r.ok) {
      console.log(`| ${version} | ${margin} | - | no symbol | - | ${READER_NAMES.map(() => "-").join(" | ")} |`);
      continue;
    }
    const dir = join(out, `v${version}-m${margin}`);
    mkdirSync(dir, { recursive: true });
    const base = rasterize(r.matrix, render);
    const targets: Array<{ file: string; label: string; expected: string; key: string }> = [];
    for (const p of paints) {
      for (const [k, corner] of CORNERS.entries()) {
        // [down, right] in the picture: inward is up at the bottom corners and left at the right ones.
        const bottom = k === 0 || k === 3;
        const right = k === 0 || k === 1;
        const shift: [number, number] = [bottom ? -p.dv : p.dv, right ? -p.dh : p.dh];
        const file = join(dir, `cover-${corner}-${p.style}-${p.offset.replaceAll(" ", "_")}.png`);
        await Bun.write(file, encodePng(paintCover(base, r.matrix.size, render, { corner: k, scale: DEFAULT_COVER_SCALE, style: p.style, seed: 1 + k, shift })));
        targets.push({ file, label: corner, expected: texts[k] ?? "", key: p.key });
      }
    }
    const verdicts = await verify(targets);
    const ec = [...new Set(r.frames.map((f) => f.ec))].join("");
    for (const p of paints) {
      const rows = verdicts.filter((_, i) => targets[i]?.key === p.key);
      const cells = READER_NAMES.map((n) => `${rows.filter((d) => d.results.get(n)?.ok === true).length}`);
      console.log(`| ${version} | ${margin} | ${ec} | ${p.style} | ${p.offset} | ${cells.join(" | ")} |`);
    }
  }
}
