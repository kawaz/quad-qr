// Measures what the covered corner does to a frame, for every version and mask:
//   - which codewords of the interleaved stream have bits under the cover (and how many bits)
//   - the bits the cover forces at the start of the message (white module XOR mask), read as a mode indicator
//   - format words compatible with the other frames' timing cells that cross format copy 1
// Usage: bun scripts/probe-cover.ts [maxVersion]

import { streamSlots } from "../src/qr/codewords.ts";
import { bitOf, formatBits } from "../src/qr/info.ts";
import { maskBit } from "../src/qr/mask.ts";
import { blockLayout, EC_LEVELS, MAX_VERSION } from "../src/qr/tables.ts";
import { quadGeometry, squareCover } from "../src/quad/geometry.ts";

/** The finder and its separator (8 x 8), the cover of stages 1-4. */
const FINDER_SQUARE = squareCover(8);

const MODES: Record<string, string> = {
  "0000": "terminator",
  "0001": "numeric",
  "0010": "alphanumeric",
  "0011": "structured-append",
  "0100": "byte",
  "0101": "FNC1-1st",
  "0111": "ECI",
  "1000": "kanji",
  "1001": "FNC1-2nd",
};

const maxVersion = Number(process.argv[2] ?? MAX_VERSION);
for (let version = 1; version <= maxVersion; version++) {
  const geo = quadGeometry(version, FINDER_SQUARE);
  const { size, layout } = geo;
  const coveredBits: number[] = [];
  layout.bitCell.forEach((cell, b) => {
    if (geo.covered[cell] === 1) coveredBits.push(b);
  });
  const perCodeword = new Map<number, number>();
  for (const b of coveredBits) perCodeword.set(b >>> 3, (perCodeword.get(b >>> 3) ?? 0) + 1);
  console.log(`\n## version ${version} (size ${size}): ${coveredBits.length} data bits under the cover`);
  console.log(`covered codewords (stream index: bits) ${[...perCodeword].map(([i, n]) => `${i}:${n}`).join(" ")}`);
  for (const ec of EC_LEVELS) {
    const bl = blockLayout(version, ec);
    const slots = streamSlots(bl);
    const kinds = [...perCodeword.keys()].map((i) => {
      const s = slots[i];
      return s === undefined ? "?" : `${s.kind === "data" ? "D" : "E"}${s.block}.${s.indexInBlock}`;
    });
    const perBlock = new Map<number, number>();
    for (const i of perCodeword.keys()) {
      const s = slots[i];
      if (s !== undefined) perBlock.set(s.block, (perBlock.get(s.block) ?? 0) + 1);
    }
    const cap = Math.floor(bl.ecPerBlock / 2);
    const worst = Math.max(...perBlock.values());
    console.log(`  ${ec}: blocks ${bl.dataPerBlock.length} x (${bl.dataPerBlock.join("/")} data + ${bl.ecPerBlock} ec), covered ${kinds.join(" ")}; max covered per block ${worst} vs capacity ${cap}`);
  }
  const header: string[] = [];
  for (let mask = 0; mask < 8; mask++) {
    let bits = "";
    for (let b = 0; b < 16; b++) {
      const cell = layout.bitCell[b] ?? 0;
      const r = Math.floor(cell / size);
      const c = cell % size;
      bits += geo.covered[cell] === 1 ? String(maskBit(mask, r, c)) : "?";
    }
    header.push(`mask ${mask}: ${bits.slice(0, 4)} ${bits.slice(4)} (${MODES[bits.slice(0, 4)] ?? "invalid"})`);
  }
  console.log(`forced first 16 message bits:\n  ${header.join("\n  ")}`);
  const ok: string[] = [];
  for (const ec of EC_LEVELS) {
    for (let mask = 0; mask < 8; mask++) {
      const w = formatBits(ec, mask);
      // Copy 1 bit 6 sits at (8, size-7) and bit 8 at (size-7, 8): both on the timing lines of other frames (dark).
      if (bitOf(w, 6) === 1 && bitOf(w, 8) === 1) ok.push(`${ec}${mask}`);
    }
  }
  console.log(`format words with copy 1 compatible with timing: ${ok.join(" ")}`);
}
