// How much the four frames can carry: the longest byte-mode contents for which the search finds a symbol, checked
// frame by frame with the in-repo decoder.

import { decodeMatrix } from "../qr/decode.ts";
import { blockLayout } from "../qr/tables.ts";
import { FRAME_COUNT } from "./geometry.ts";
import { type CoverFill, frameView } from "./model.ts";
import { type SearchOptions, type SearchResult, searchQuad } from "./search.ts";

export type CapacityOptions = Omit<SearchOptions, "version" | "contents">;
type Ok = Extract<SearchResult, { ok: true }>;
export type CapacityResult = { lengths: number[]; result: Ok | undefined };

const ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyz";

/** Byte-mode probe content of frame k (lower case keeps the segment in byte mode). */
export function probeContent(k: number, len: number): string {
  return Array.from({ length: len }, (_, i) => (i === 0 ? ("nesw"[k] ?? "x") : (ALPHABET[(i + 7 * k) % ALPHABET.length] ?? "0"))).join("");
}

/**
 * Paintings of the covered corner a frame must read through: white only for the "white" cover fill; white, dark and
 * two random patterns for "any" (the worst case is bounded by construction, these check the construction).
 */
export function coverPaints(fill: CoverFill): Array<(r: number, c: number) => number> {
  if (fill === "white") return [() => 0];
  const random = (seed: number) => (r: number, c: number) => (Math.imul(r * 7919 + c * 104729 + seed, 2654435761) >>> 31) & 1;
  return [() => 0, () => 1, random(1), random(2)];
}

/** Every frame decodes to its content with at most (block capacity - margin) errors per block, under every paint. */
export function decodesWithin(r: Ok, version: number, contents: readonly string[], margin: number): boolean {
  return r.frames.every((f, k) => {
    const cap = Math.floor(blockLayout(version, f.ec).ecPerBlock / 2) - margin;
    return coverPaints(r.cover.fill).every((paint) => {
      const d = decodeMatrix(frameView(r.matrix, k, r.cover.area, paint));
      return d.ok && d.text === contents[k] && Math.max(0, ...d.errorsPerBlock) <= cap;
    });
  });
}

function attempt(version: number, opts: CapacityOptions, lengths: readonly number[]): Ok | undefined {
  const contents = lengths.map((l, k) => probeContent(k, l));
  const r = searchQuad({ ...opts, version, contents });
  return r.ok && decodesWithin(r, version, contents, opts.margin ?? 0) ? r : undefined;
}

/**
 * Longest L for which all four frames carry L bytes. Feasibility is not strictly monotone in L (the repair step is
 * a heuristic), so the scan goes upward and stops after two failures in a row.
 */
export function maxEqualLength(version: number, opts: CapacityOptions): CapacityResult {
  let best: CapacityResult = { lengths: [0, 0, 0, 0], result: undefined };
  let misses = 0;
  for (let len = 1; misses < 2; len++) {
    const r = attempt(version, opts, [len, len, len, len]);
    if (r === undefined) {
      misses++;
      continue;
    }
    best = { lengths: [len, len, len, len], result: r };
    misses = 0;
  }
  return best;
}

/** Starting from the equal maximum, lengthens one frame at a time (round robin) while a symbol still exists. */
export function maxTotalLength(version: number, opts: CapacityOptions, start: CapacityResult = maxEqualLength(version, opts)): CapacityResult {
  const lengths = start.lengths.slice();
  let result = start.result;
  for (let grew = true; grew; ) {
    grew = false;
    for (let k = 0; k < FRAME_COUNT; k++) {
      const trial = lengths.slice();
      trial[k] = (trial[k] ?? 0) + 1;
      const r = attempt(version, opts, trial);
      if (r === undefined) continue;
      lengths[k] = trial[k] ?? 0;
      result = r;
      grew = true;
    }
  }
  return { lengths, result };
}
