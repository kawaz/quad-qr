// Spec of the quad model: four 90-degree frames of one module matrix M, each read with one corner covered.
// Measured facts behind the expectations are in docs/findings/2026-11-27-stage1-2-quad-v1.md.

import { describe, expect, test } from "bun:test";
import { decodeMatrix } from "../src/qr/decode.ts";
import { COVERED_CORNER_NAMES, coverCells, frameToM, quadGeometry } from "../src/quad/geometry.ts";
import { Gf2System, flipBit } from "../src/quad/gf2.ts";
import { frameView, QuadModel } from "../src/quad/model.ts";
import { searchQuad } from "../src/quad/search.ts";

describe("GF(2) elimination", () => {
  // x0 + x1 = 1, x1 = 1  ->  x0 = 0; then x0 = 1 contradicts and must be reported (the search prunes on it).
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
  // Frame k is M rotated clockwise k times; the covered corner is the frame's bottom-right. The corner order is
  // part of the CLI contract (--bottom-right ... maps to frame 0 ... 3).
  test("covered corner of each frame", () => {
    const n = 21;
    const corners = [0, 1, 2, 3].map((k) => frameToM(n, k, n - 1, n - 1));
    expect(corners).toEqual([(n - 1) * n + (n - 1), n - 1, 0, (n - 1) * n]);
    expect(COVERED_CORNER_NAMES).toEqual(["bottom-right", "top-right", "top-left", "bottom-left"]);
  });
  // The covered square of frame k is exactly M's finder + separator at that corner, which M keeps fixed because
  // the three other frames see that finder.
  test.each([1, 2, 5, 7])("covered squares are M's fixed finder squares (version %i)", (version) => {
    const geo = quadGeometry(version);
    for (let k = 0; k < 4; k++) for (const m of coverCells(geo.size, k)) expect(geo.fixed[m]).not.toBe(-1);
  });
  // 441 cells - 4 x 64 finder squares - 4 x 5 timing cells = 165 free cells in version 1.
  test("version 1 has 165 free cells", () => {
    expect(new QuadModel(1, { secondCopy: "free", errorCodewordBudget: 0 }).varCell.length).toBe(165);
  });
});

describe("search", () => {
  // Version 1 has no solution under any error policy: even with Reed-Solomon absorbing the full capacity, each
  // frame leaves 8 x ceil(ec / 2) >= 32 parity equations on M (128 for four frames), while M has 165 free cells of
  // which 60 hold the four exact format copies. The solver must report failure rather than a wrong symbol.
  test.each(["none", "forced", "max"] as const)("version 1 is infeasible (policy %s)", (errorPolicy) => {
    const r = searchQuad({ version: 1, contents: ["", "", "", ""], errorPolicy, secondCopy: "free" });
    expect(r.ok).toBe(false);
  });
  // Without letting RS correct anything, the cover forces the first message codeword to the mask pattern, which is
  // never a byte-mode header; error-free frames are impossible at every version for non-empty content.
  test("error-free policy fails on the content header", () => {
    const r = searchQuad({ version: 5, contents: ["N", "E", "S", "W"], errorPolicy: "none", secondCopy: "free" });
    expect(r.ok).toBe(false);
  });
  // The smallest configuration measured to read on every external reader except jsQR (see findings): version 5,
  // planned errors up to the RS capacity, second format copy within 3 bits. Each frame must decode to its own
  // content with every block inside its correction capacity. The search space is narrowed to the measured
  // solution (M, mask 0 for every frame): the full 32^4 walk takes minutes (docs/issue/2026-11-27-search-speed.md).
  test("version 5 reads as four different contents", () => {
    const contents = ["N", "E", "S", "W"];
    const r = searchQuad({ version: 5, contents, errorPolicy: "max", secondCopy: "near", ecLevels: ["M"], masks: [0] });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    for (let k = 0; k < 4; k++) {
      const d = decodeMatrix(frameView(r.matrix, k));
      expect(d.ok && d.text).toBe(contents[k] ?? "");
      expect(d.ok && d.formatDistance).toBe(0);
    }
    expect(Math.max(...r.secondCopyMismatches)).toBeLessThanOrEqual(3);
  });
});
