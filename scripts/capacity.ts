// Capacity measurements for stages 3-4 (docs/findings/2026-11-27-stage3-4-capacity.md).
// For one version, prints one markdown row per configuration: the longest equal byte-mode contents (and, for
// "unequal", the largest total), each symbol checked frame by frame with the in-repo decoder.
// Usage: bun scripts/capacity.ts VERSION [config...]
//   configs: cover max shared tail-0 pressure-0 tail-8 margin-1 margin-2 margin-3 format-near version-near unequal

import { type CapacityOptions, type CapacityResult, maxEqualLength, maxTotalLength } from "../src/quad/capacity.ts";
import { MIN_COVER_SIZE } from "../src/quad/geometry.ts";
import type { CoverModel } from "../src/quad/model.ts";

/** These measurements cover the finder square only and read it as white (docs/findings/2026-11-27-cover-size.md has the finger-sized cover). */
const cover: CoverModel = { size: MIN_COVER_SIZE, fill: "white" };

const version = Number(process.argv[2]);
const BASE: Record<string, CapacityOptions> = {
  cover: { errorPolicy: "cover", sharedEc: true },
  max: { errorPolicy: "max" },
  shared: { errorPolicy: "max", sharedEc: true },
  "tail-0": { errorPolicy: "max", errorOrder: "tail", repairRounds: 0 },
  "pressure-0": { errorPolicy: "max", errorOrder: "pressure", repairRounds: 0 },
  "tail-8": { errorPolicy: "max", errorOrder: "tail", repairRounds: 8 },
  "margin-1": { errorPolicy: "max", margin: 1 },
  "margin-2": { errorPolicy: "max", margin: 2 },
  "margin-3": { errorPolicy: "max", margin: 3 },
  "format-near": { errorPolicy: "max", info: { format: ["near", "near"], version: ["free", "near"] } },
  "version-near": { errorPolicy: "max", info: { format: ["exact", "near"], version: ["near", "near"] } },
};
const CONFIGS: Record<string, CapacityOptions> = Object.fromEntries(Object.entries(BASE).map(([k, o]) => [k, { ...o, cover }]));

const describe = (r: CapacityResult): string => r.result?.frames.map((f) => `${f.ec}${f.mask}/E${f.errorCodewords.length}`).join(" ") ?? "-";
for (const name of process.argv.slice(3)) {
  const t0 = performance.now();
  const r = name === "unequal" ? maxTotalLength(version, { errorPolicy: "max", cover }) : maxEqualLength(version, CONFIGS[name] ?? { errorPolicy: "max", cover });
  if (name !== "unequal" && CONFIGS[name] === undefined) throw new Error(`unknown config ${name}`);
  const total = r.lengths.reduce((a, b) => a + b, 0);
  console.log(`| ${version} | ${name} | ${r.lengths.join("+")} = ${total} | ${describe(r)} | ${r.result?.repairRounds ?? "-"} | ${Math.round((performance.now() - t0) / 1000)} s |`);
}
