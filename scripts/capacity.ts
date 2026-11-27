// Bytes per corner each version carries (four contents of equal length, byte mode) and the margin left, measured by
// running generate on probe contents (docs/findings/2026-11-27-diet-readers.md).
// Usage: bun scripts/capacity.ts

import { generate } from "../src/api/generate.ts";
import { MAX_VERSION, MIN_VERSION } from "../src/qr/tables.ts";

/** Lower-case URL-like probe of frame k: byte mode, different on every corner. */
const probe = (k: number, len: number): string => Array.from({ length: len }, (_, i) => "abcdefghijklmnopqrstuvwxyz./:"[(i * 7 + k * 3) % 29] ?? "a").join("");

console.log("| version | bytes per corner | margin at that length | margin at 25 bytes |");
console.log("|---|---|---|---|");
for (let version = MIN_VERSION; version <= MAX_VERSION; version++) {
  const at = (len: number): number | undefined => {
    const r = generate([0, 1, 2, 3].map((k) => probe(k, len)), { version });
    return r.ok ? r.value.margin : undefined;
  };
  // Not strictly monotone in the length (E grows from contradictions), so scan up and stop after two misses.
  let best = 0;
  for (let len = 1, misses = 0; misses < 2; len++) {
    if (at(len) === undefined) misses++;
    else [best, misses] = [len, 0];
  }
  console.log(`| ${version} | ${best} | ${at(best) ?? "-"} | ${at(25) ?? "-"} |`);
}
