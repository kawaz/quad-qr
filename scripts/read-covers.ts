// Reads generated symbols the way a player does: one corner covered by a fingertip, imitated as a disc on the
// corner's finder (diameter 1.3 x the finder's diagonal) painted white, skin, black or red, with its centre where
// the finder's centre is or moved 0.5 / 1 module in 8 directions. Every image is read with every reader.
// Usage: bun scripts/read-covers.ts OUT_DIR SYMBOL.json...
//   SYMBOL.json: the output of `quad-qr generate --format json` (matrix rows and the content of each corner)
// Prints one markdown table per symbol (corners read per style and offset) and the totals per reader.

import { mkdirSync } from "node:fs";
import { basename, join } from "node:path";
import * as v from "valibot";
import { CORNERS } from "../src/api/generate.ts";
import type { Matrix } from "../src/qr/layout.ts";
import { type CoverStyle, COVER_STYLES, encodePng, paintCover, rasterize } from "./lib/png.ts";
import { READER_NAMES, verify } from "./lib/readers.ts";

const SymbolSchema = v.object({
  matrix: v.array(v.string()),
  corners: v.object({ "bottom-right": v.string(), "top-right": v.string(), "top-left": v.string(), "bottom-left": v.string() }),
});

const render = { scale: 6, quietZone: 4 };
/** [inward vertically, inward horizontally]; inward = towards the symbol's centre. */
const DIRECTIONS: ReadonlyArray<readonly [number, number]> = [
  [1, 1],
  [-1, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
  [1, -1],
  [-1, 1],
];
const OFFSETS: ReadonlyArray<{ name: string; shifts: ReadonlyArray<readonly [number, number]> }> = [
  { name: "0", shifts: [[0, 0]] },
  { name: "0.5", shifts: DIRECTIONS.map(([a, b]) => [a * 0.5, b * 0.5] as const) },
  { name: "1", shifts: DIRECTIONS.map(([a, b]) => [a, b] as const) },
];

const [out = "tmp.local/read-covers", ...files] = process.argv.slice(2);
if (files.length === 0) {
  console.error("usage: bun scripts/read-covers.ts OUT_DIR SYMBOL.json...");
  process.exit(2);
}

const totals = new Map<string, { ok: number; all: number }>();
const add = (key: string, ok: boolean): void => {
  const t = totals.get(key) ?? { ok: 0, all: 0 };
  totals.set(key, { ok: t.ok + (ok ? 1 : 0), all: t.all + 1 });
};

for (const file of files) {
  const parsed = v.safeParse(SymbolSchema, await Bun.file(file).json());
  if (!parsed.success) throw new Error(`${file}: ${v.summarize(parsed.issues)}`);
  const s = parsed.output;
  const size = s.matrix.length;
  const matrix: Matrix = { size, modules: Uint8Array.from(s.matrix.join(""), (ch) => (ch === "1" ? 1 : 0)) };
  const dir = join(out, basename(file, ".json"));
  mkdirSync(dir, { recursive: true });
  const base = rasterize(matrix, render);
  const targets: Array<{ file: string; label: string; expected: string; style: CoverStyle; offset: string }> = [];
  for (const style of COVER_STYLES) {
    for (const o of OFFSETS) {
      for (const [d, [dv, dh]] of o.shifts.entries()) {
        for (const [k, corner] of CORNERS.entries()) {
          // [down, right] in the picture: inward is up at the bottom corners and left at the right ones.
          const bottom = k === 0 || k === 3;
          const right = k === 0 || k === 1;
          const shift: [number, number] = [bottom ? -dv : dv, right ? -dh : dh];
          const name = join(dir, `${corner}-${style}-${o.name}-${d}.png`);
          await Bun.write(name, encodePng(paintCover(base, size, render, { corner: k, style, seed: 1 + k, shift })));
          targets.push({ file: name, label: corner, expected: s.corners[corner], style, offset: o.name });
        }
      }
    }
  }
  const verdicts = await verify(targets);
  console.log(`\n${basename(file)} (version ${(size - 17) / 4})\n`);
  console.log(`| style | offset | ${READER_NAMES.join(" | ")} |`);
  console.log(`|---|---|${READER_NAMES.map(() => "---").join("|")}|`);
  for (const style of COVER_STYLES) {
    for (const o of OFFSETS) {
      const rows = verdicts.filter((_, i) => targets[i]?.style === style && targets[i]?.offset === o.name);
      const cells = READER_NAMES.map((n) => {
        const ok = rows.filter((r) => r.results.get(n)?.ok === true).length;
        for (const r of rows) add(`${n}|${o.name}`, r.results.get(n)?.ok === true);
        return `${ok}/${rows.length}`;
      });
      console.log(`| ${style} | ${o.name} | ${cells.join(" | ")} |`);
    }
  }
}

console.log("\ntotal (all symbols and styles)\n");
console.log(`| offset | ${READER_NAMES.join(" | ")} |`);
console.log(`|---|${READER_NAMES.map(() => "---").join("|")}|`);
for (const o of OFFSETS) {
  const cells = READER_NAMES.map((n) => {
    const t = totals.get(`${n}|${o.name}`) ?? { ok: 0, all: 0 };
    return `${t.ok}/${t.all} (${Math.round((100 * t.ok) / Math.max(1, t.all))}%)`;
  });
  console.log(`| ${o.name} | ${cells.join(" | ")} |`);
}
