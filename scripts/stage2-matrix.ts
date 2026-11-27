// Reader x image matrix for stages 1-2 (docs/findings/2026-11-27-stage1-2-reader-matrix.md).
//   1. standard symbols from the self-made encoder (reader sanity check)
//   2. for each version, the longest equal-length contents the search finds, rendered with each corner covered
// Usage: bun scripts/stage2-matrix.ts OUT_DIR [minVersion] [maxVersion]

import { join } from "node:path";
import { encodePng, rasterize } from "../src/cli/png.ts";
import { encode } from "../src/qr/encode.ts";
import { autoSegment } from "../src/qr/segments.ts";
import { COVERED_CORNER_NAMES } from "../src/quad/geometry.ts";
import { MIN_COVER_SIZE } from "../src/quad/geometry.ts";
import { coverCorner } from "../src/quad/model.ts";
import { type SearchResult, searchQuad } from "../src/quad/search.ts";
import { type Expectation, verdictTable, verify } from "../src/cli/readers.ts";

const out = process.argv[2];
if (out === undefined) throw new Error("usage: bun scripts/stage2-matrix.ts OUT_DIR [minVersion] [maxVersion]");
const minVersion = Number(process.argv[3] ?? 2);
const maxVersion = Number(process.argv[4] ?? 7);

const expectations: Expectation[] = [];
for (const [text, ec, version] of [
  ["HELLO WORLD", "Q", 1],
  ["quad-qr sanity", "L", 2],
  ["The quick brown fox jumps over the lazy dog", "M", 7],
] as const) {
  const r = encode([autoSegment(text)], { ec, version });
  const file = join(out, `standard-v${version}.png`);
  await Bun.write(file, encodePng(rasterize(r.matrix)));
  expectations.push({ file, label: `standard v${version}-${ec} mask ${r.mask}`, expected: text });
}

// Contents differ per corner and use lower case so that byte mode is exercised.
const contentsOf = (len: number): string[] => ["n", "e", "s", "w"].map((c, i) => (c + "0123456789abcdefghijklmnopqrstuvwxyz".slice(i)).slice(0, len));

const summary: string[] = [];
for (let version = minVersion; version <= maxVersion; version++) {
  let best: { len: number; r: Extract<SearchResult, { ok: true }> } | undefined;
  for (let len = 1; len <= 40; len++) {
    const t0 = performance.now();
    const r = searchQuad({ version, contents: contentsOf(len), errorPolicy: "max", cover: { size: MIN_COVER_SIZE, fill: "white" } });
    const ms = Math.round(performance.now() - t0);
    if (!r.ok) {
      summary.push(`| ${version} | ${best?.len ?? 0} | ${len} | ${r.assignmentsTried} | ${ms} |`);
      break;
    }
    best = { len, r };
  }
  if (best === undefined) continue;
  const contents = contentsOf(best.len);
  for (let k = 0; k < 4; k++) {
    const f = best.r.frames[k];
    const file = join(out, `quad-v${version}-cover-${COVERED_CORNER_NAMES[k]}.png`);
    await Bun.write(file, encodePng(rasterize(coverCorner(best.r.matrix, k, MIN_COVER_SIZE))));
    expectations.push({ file, label: `quad v${version} cover ${COVERED_CORNER_NAMES[k]} ${f?.ec}/mask ${f?.mask}/${f?.errorCodewords.length} planned errors/info mismatches ${best.r.infoMismatches[k]}`, expected: contents[k] ?? "" });
  }
}

console.log("| version | longest length found | first failing length | assignments tried at failure | ms |");
console.log("|---|---|---|---|---|");
console.log(summary.join("\n"));
console.log("");
console.log(verdictTable(await verify(expectations)));
