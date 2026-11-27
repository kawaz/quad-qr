// Reader x image matrix for stage 4: for each version and margin, the longest equal-length contents
// (maxEqualLength) rendered with each corner covered, read with every reader.
// Prints the per-image verdict table and a summary of how many of the four frames each reader read.
// Usage: bun scripts/stage4-readers.ts OUT_DIR [minVersion] [maxVersion] [margins]
//   margins: comma separated (default 0,1,2,3)

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { encodePng, rasterize } from "../src/cli/png.ts";
import { decodeMatrix } from "../src/qr/decode.ts";
import { blockLayout } from "../src/qr/tables.ts";
import { maxEqualLength, probeContent } from "../src/quad/capacity.ts";
import { COVERED_CORNER_NAMES, FRAME_COUNT } from "../src/quad/geometry.ts";
import { MIN_COVER_SIZE } from "../src/quad/geometry.ts";
import { coverCorner, frameView } from "../src/quad/model.ts";
import { type Expectation, READER_NAMES, type Verdict, verdictTable, verify } from "../src/cli/readers.ts";

const usage = "usage: bun scripts/stage4-readers.ts OUT_DIR [minVersion] [maxVersion] [margins]";
const out = process.argv[2];
if (out === undefined) throw new Error(usage);
const minVersion = Number(process.argv[3] ?? 4);
const maxVersion = Number(process.argv[4] ?? 10);
const margins = (process.argv[5] ?? "0,1,2,3").split(",").map(Number);
if (![minVersion, maxVersion, ...margins].every((n) => Number.isInteger(n) && n >= 0)) throw new Error(usage);
mkdirSync(out, { recursive: true });

type Case = { version: number; margin: number; length: number; frames: string; expectations: Expectation[] };
const cases: Case[] = [];

for (let version = minVersion; version <= maxVersion; version++) {
  for (const margin of margins) {
    const t0 = performance.now();
    const cap = maxEqualLength(version, { errorPolicy: "max", margin, cover: { size: MIN_COVER_SIZE, fill: "white" } });
    const ms = Math.round(performance.now() - t0);
    const r = cap.result;
    const length = cap.lengths[0] ?? 0;
    console.error(`version ${version} margin ${margin}: length ${length} (${ms} ms)`);
    if (r === undefined) {
      cases.push({ version, margin, length: 0, frames: "no symbol", expectations: [] });
      continue;
    }
    const expectations: Expectation[] = [];
    for (let k = 0; k < FRAME_COUNT; k++) {
      const f = r.frames[k];
      if (f === undefined) continue;
      const d = decodeMatrix(frameView(r.matrix, k, MIN_COVER_SIZE));
      const ecCap = Math.floor(blockLayout(version, f.ec).ecPerBlock / 2);
      const errors = d.ok ? `errors/block ${d.errorsPerBlock.join(",")} of ${ecCap}` : `own decoder: ${d.reason}`;
      const file = join(out, `v${version}-m${margin}-cover-${COVERED_CORNER_NAMES[k]}.png`);
      await Bun.write(file, encodePng(rasterize(coverCorner(r.matrix, k, MIN_COVER_SIZE))));
      expectations.push({
        file,
        label: `v${version} m${margin} cover ${COVERED_CORNER_NAMES[k]} ${f.ec}/mask ${f.mask}/${f.errorCodewords.length} planned/${errors}/info mismatches ${r.infoMismatches[k] ?? "?"}`,
        expected: probeContent(k, length),
      });
    }
    const frames = r.frames.map((f) => `${f.ec}/mask ${f.mask}`).join(", ");
    cases.push({ version, margin, length, frames, expectations });
  }
}

const verdicts = await verify(cases.flatMap((c) => c.expectations));
const byFile = new Map<string, Verdict>(verdicts.map((d) => [d.file, d]));

console.log("| version | margin | bytes per frame | frames (EC/mask) | " + READER_NAMES.join(" | ") + " |");
console.log(`|---|---|---|---|${READER_NAMES.map(() => "---").join("|")}|`);
for (const c of cases) {
  const cells = READER_NAMES.map((n) => {
    if (c.expectations.length === 0) return "-";
    const read = c.expectations.filter((e) => byFile.get(e.file)?.results.get(n)?.ok === true).length;
    return `${read}/${c.expectations.length}`;
  });
  console.log(`| ${c.version} | ${c.margin} | ${c.length} | ${c.frames} | ${cells.join(" | ")} |`);
}
console.log("");
console.log(verdictTable(verdicts));
