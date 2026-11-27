// Capacity per cover scale (docs/findings/2026-11-27-cover-disc.md).
// For each version and cover scale, prints one markdown row: the modules and codewords under the cover (count and
// share of the stream), covered codewords per block against the correction capacity of each EC level, and the
// longest equal byte-mode contents for each margin (checked frame by frame with the in-repo decoder under several
// cover paints).
// Usage: bun scripts/cover-capacity.ts VERSIONS SCALES MARGINS
//   VERSIONS, SCALES, MARGINS: comma separated (e.g. 2,3,4 1,1.3,1.6,2 0,1,2,3)

import { blockLayout, EC_LEVELS } from "../src/qr/tables.ts";
import { maxEqualLength } from "../src/quad/capacity.ts";
import { coverScaleLimit, discCover } from "../src/quad/geometry.ts";
import { coverCodewords, coveredPerBlock } from "../src/quad/search.ts";

const list = (arg: string | undefined, fallback: string): number[] => (arg ?? fallback).split(",").map(Number);
const versions = list(process.argv[2], "9");
const scales = list(process.argv[3], "1.3");
const margins = list(process.argv[4], "0");

for (const version of versions) {
  for (const scale of scales) {
    if (scale >= coverScaleLimit(version)) {
      console.log(`| ${version} | ${scale} | beyond the corner (limit ${coverScaleLimit(version).toFixed(2)}) |`);
      continue;
    }
    const area = discCover(scale);
    const total = blockLayout(version, "L").totalCodewords;
    const hidden = coverCodewords(version, area).length;
    const perEc = EC_LEVELS.map((ec) => `${ec} ${coveredPerBlock(version, ec, area)}/${Math.floor(blockLayout(version, ec).ecPerBlock / 2)}`).join(", ");
    const cells = margins.map((margin) => {
      const t0 = performance.now();
      const r = maxEqualLength(version, { errorPolicy: "max", margin, cover: { area, fill: "any" } });
      const len = r.lengths[0] ?? 0;
      const how = r.result === undefined ? "" : ` (${[...new Set(r.result.frames.map((f) => f.ec))].join("")})`;
      return `${len}${how} ${((performance.now() - t0) / 1000).toFixed(1)} s`;
    });
    console.log(`| ${version} | ${scale} | ${area.offsets.length} | ${hidden}/${total} (${((100 * hidden) / total).toFixed(1)}%) | ${perEc} | ${cells.join(" | ")} |`);
  }
}
