// Capacity per cover size (docs/findings/2026-11-27-cover-size.md).
// For one version, prints one markdown row per cover size: the codewords under the cover (count and share of the
// stream), covered codewords per block against the correction capacity of each EC level, and the longest equal
// byte-mode contents for each margin (checked frame by frame with the in-repo decoder under several cover paints).
// Usage: bun scripts/cover-capacity.ts VERSION SIZES MARGINS [white]
//   SIZES: comma separated cover sizes, "default" for defaultCoverSize(VERSION); MARGINS: e.g. 0,1,2,3
//   white: assume the covered cells read white (the default assumes nothing about them)

import { blockLayout, EC_LEVELS } from "../src/qr/tables.ts";
import { maxEqualLength } from "../src/quad/capacity.ts";
import { defaultCoverSize } from "../src/quad/geometry.ts";
import type { CoverFill } from "../src/quad/model.ts";
import { coverCodewords, coveredPerBlock } from "../src/quad/search.ts";

const version = Number(process.argv[2]);
const sizes = (process.argv[3] ?? "default").split(",").map((s) => (s === "default" ? defaultCoverSize(version) : Number(s)));
const margins = (process.argv[4] ?? "0").split(",").map(Number);
const fill: CoverFill = process.argv[5] === "white" ? "white" : "any";

for (const size of sizes) {
  const total = blockLayout(version, "L").totalCodewords;
  const hidden = coverCodewords(version, size).length;
  const perEc = EC_LEVELS.map((ec) => `${ec} ${coveredPerBlock(version, ec, size)}/${Math.floor(blockLayout(version, ec).ecPerBlock / 2)}`).join(", ");
  const cells = margins.map((margin) => {
    const t0 = performance.now();
    const r = maxEqualLength(version, { errorPolicy: "max", margin, cover: { size, fill } });
    const len = r.lengths[0] ?? 0;
    const how = r.result === undefined ? "" : ` ${[...new Set(r.result.frames.map((f) => f.ec))].join("")}`;
    return `${len} x 4 = ${4 * len}${how} (${Math.round((performance.now() - t0) / 1000)} s)`;
  });
  console.log(`| ${version} | ${size}${size === defaultCoverSize(version) ? " (default)" : ""}${fill === "white" ? " white" : ""} | ${hidden}/${total} (${((100 * hidden) / total).toFixed(1)}%) | ${perEc} | ${cells.join(" | ")} |`);
}
