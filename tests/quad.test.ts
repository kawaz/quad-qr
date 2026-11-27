// Spec of the quad model: four 90-degree frames of one module matrix M, each read with one corner hidden under a
// fingertip, and the search that makes every frame read as its content (docs/decisions/DR-0009-symbol-construction.md).

import { describe, expect, test } from "bun:test";
import { layoutFor, Role } from "../src/qr/layout.ts";
import { blockLayout, MAX_VERSION, MIN_VERSION } from "../src/qr/tables.ts";
import { COVER_OFFSETS, COVERED_CORNER_NAMES, frameToM, quadGeometry } from "../src/quad/geometry.ts";
import { flipBit, Gf2System } from "../src/quad/gf2.ts";
import { frameView, QuadModel } from "../src/quad/model.ts";
import { coveredCodewords, MIN_MARGIN, searchQuad } from "../src/quad/search.ts";
import { decodeMatrix } from "../scripts/lib/decode.ts";

const VERSIONS = Array.from({ length: MAX_VERSION - MIN_VERSION + 1 }, (_, i) => i + MIN_VERSION);
const SITES = ["https://claude.ai", "https://openai.com", "https://gemini.google.com", "https://x.com"];

/**
 * What a reader may see under the fingertip: paper, a dark finger, and two noise patterns. Nothing is assumed there, so
 * every paint must decode; these four check the construction.
 */
const PAINTS: Array<(r: number, c: number) => number> = [() => 0, () => 1, (r, c) => (Math.imul(r * 7919 + c * 104729 + 1, 2654435761) >>> 31) & 1, (r, c) => (Math.imul(r * 7919 + c * 104729 + 2, 2654435761) >>> 31) & 1];

describe("GF(2) elimination", () => {
  // x0 + x1 = 1, x1 = 1  ->  x0 = 0; then x0 = 1 contradicts and must be reported (the search grows E on it).
  test("solves, detects redundancy and inconsistency", () => {
    const sys = new Gf2System(2);
    const row = (vars: number[], c: number): Uint32Array => {
      const r = sys.newRow();
      for (const i of vars) flipBit(r, i);
      if (c) flipBit(r, 2);
      return r;
    };
    expect(sys.add(row([0, 1], 1))).toBe("pivot");
    expect(sys.add(row([1], 1))).toBe("pivot");
    expect(sys.add(row([0], 0))).toBe("redundant");
    expect(Array.from(sys.solve(() => 1))).toEqual([0, 1]);
    expect(sys.add(row([0], 1))).toBe("inconsistent");
  });
  // Variable 31 shares the word with the constant bit when nVars = 31; an off-by-one in the mask would turn the
  // constant into a variable (or the reverse).
  test("the last variable and the constant bit share a word correctly", () => {
    const sys = new Gf2System(31);
    const r = sys.newRow();
    flipBit(r, 30);
    flipBit(r, 31);
    expect(sys.add(r)).toBe("pivot");
    expect(sys.solve(() => 0)[30]).toBe(1);
  });
});

describe("geometry", () => {
  // Frame k is M rotated clockwise k times; the covered corner is the frame's bottom-right. The corner order is part
  // of the public contract (contents are assigned to CORNERS in this order, frame 0 ... 3).
  test("covered corner of each frame", () => {
    const n = 37;
    expect([0, 1, 2, 3].map((k) => frameToM(n, k, n - 1, n - 1))).toEqual([(n - 1) * n + (n - 1), n - 1, 0, (n - 1) * n]);
    expect(COVERED_CORNER_NAMES).toEqual(["bottom-right", "top-right", "top-left", "bottom-left"]);
  });
  // The disc (1.3 x the finder's diagonal) touches 95 modules: the finder, its separator and the corner's alignment
  // pattern, whatever the version.
  test("the fingertip hides 95 modules including the finder and its separator", () => {
    expect(COVER_OFFSETS.length).toBe(95);
    const hidden = new Set(COVER_OFFSETS.map(([r, c]) => `${r},${c}`));
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) expect(hidden.has(`${r},${c}`)).toBe(true);
  });
  // A frame must still see its own three finders, its timing and its information copies. In the frame's own layout
  // the bottom-right corner has no finder (M's fourth finder sits there), so the disc may only hide data, remainder
  // bits and the alignment pattern next to the corner.
  test.each(VERSIONS)("version %i: the fingertip stays off the frame's other patterns", (version) => {
    const layout = layoutFor(version);
    const allowed = new Set<number>([Role.data, Role.remainder, Role.alignment]);
    quadGeometry(version).covered.forEach((x, f) => {
      if (x === 1) expect(allowed.has(layout.role[f] ?? 0)).toBe(true);
    });
  });
  // Up to version 9 the alignment positions p and size - 1 - p pair up, so the four frames' alignment patterns land
  // on the same cells of M and agree (quadGeometry throws otherwise).
  test.each(VERSIONS)("version %i: the four frames agree on every fixed module", (version) => {
    expect(() => quadGeometry(version)).not.toThrow();
  });
});

describe("search", () => {
  // The construction: every frame decodes to its content under any paint of the hidden corner, with at most
  // capacity - margin errors per block (the margin is room left for the reader).
  function expectReadable(version: number, contents: string[]): number {
    const r = searchQuad(version, contents);
    if (!r.ok) throw new Error(`no symbol: ${r.reason}`);
    const cap = Math.floor(blockLayout(version).ecPerBlock / 2);
    expect(r.value.margin).toBeGreaterThanOrEqual(MIN_MARGIN);
    contents.forEach((content, k) => {
      for (const paint of PAINTS) {
        const d = decodeMatrix(frameView(r.value.matrix, k, paint));
        if (!d.ok) throw new Error(`frame ${k}: ${d.reason}`);
        expect(d.text).toBe(content);
        expect(Math.max(...d.errorsPerBlock)).toBeLessThanOrEqual(cap - r.value.margin);
      }
    });
    return r.value.margin;
  }
  // The four site URLs with scheme are the contents the tool is made for; version 9 keeps margin 4 for them
  // (docs/findings/2026-11-27-diet-readers.md).
  test("version 9 carries the four site URLs with margin 4", () => {
    expect(expectReadable(9, SITES)).toBe(4);
  });
  // The longest site URL on all four corners: identical contents on the same stream positions of every frame.
  test("version 9 carries one 25-byte URL on every corner with margin 4", () => {
    expect(expectReadable(9, Array(4).fill("https://gemini.google.com"))).toBe(4);
  });
  test("version 5 carries a 13-byte URL", () => {
    expectReadable(5, Array(4).fill("https://x.com"));
  });
  // Every codeword touched by the fingertip is a planned error of every frame.
  test("the planned errors include every covered codeword", () => {
    const r = searchQuad(9, SITES);
    if (!r.ok) throw new Error(r.reason);
    const covered = coveredCodewords(new QuadModel(9));
    expect(covered.length).toBe(12);
    for (const e of r.value.errorCodewords) expect(e).toEqual(expect.arrayContaining(covered));
  });
  test("contents beyond the margin fail", () => {
    expect(searchQuad(9, Array(4).fill("x".repeat(40)))).toEqual({ ok: false, reason: "no-solution" });
    expect(searchQuad(5, Array(4).fill("x".repeat(200)))).toEqual({ ok: false, reason: "too-long" });
  });
});
