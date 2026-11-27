// Spec of the quad model: four 90-degree frames of one module matrix M, each read with one corner covered.
// Measured facts behind the expectations are in docs/findings/2026-11-27-stage1-2-reader-matrix.md.

import { describe, expect, test } from "bun:test";
import { decodeMatrix } from "../src/qr/decode.ts";
import { COVERED_CORNER_NAMES, coverCells, frameToM, quadGeometry } from "../src/quad/geometry.ts";
import { Gf2System, flipBit } from "../src/quad/gf2.ts";
import { blockLayout } from "../src/qr/tables.ts";
import { maxEqualLength } from "../src/quad/capacity.ts";
import { DEFAULT_INFO_COPIES, frameView, QuadModel, wrongInfoCopies } from "../src/quad/model.ts";
import { infoAssignments, type SearchResult, searchQuad } from "../src/quad/search.ts";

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
  // part of the public contract (contents are assigned to CORNERS in this order, frame 0 ... 3).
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
    expect(new QuadModel(1, { info: DEFAULT_INFO_COPIES, errorCodewordBudget: 0 }).varCell.length).toBe(165);
  });
});

/** Every frame decodes (in-repo decoder) to its content, format copy 0 exact, no free copy reading as a wrong word. */
function expectReads(r: SearchResult, contents: readonly string[]): void {
  expect(r.ok).toBe(true);
  if (!r.ok) return;
  for (let k = 0; k < 4; k++) {
    const view = frameView(r.matrix, k);
    const d = decodeMatrix(view);
    expect(d.ok && d.text).toBe(contents[k] ?? "");
    expect(d.ok && d.formatDistance).toBe(0);
    const f = r.frames[k];
    if (f !== undefined) expect(wrongInfoCopies(view, f.ec, f.mask)).toEqual([]);
  }
  expect(Math.max(...r.infoMismatches)).toBeLessThanOrEqual(6);
}

describe("search", () => {
  // Version 1 has no solution under any error policy: even with Reed-Solomon absorbing the full capacity, each
  // frame leaves 8 x ceil(ec / 2) >= 32 parity equations on M (128 for four frames), while M has 165 free cells of
  // which 60 hold the four exact format copies. The solver must report failure rather than a wrong symbol.
  test.each(["none", "cover", "max"] as const)("version 1 is infeasible (policy %s)", (errorPolicy) => {
    const r = searchQuad({ version: 1, contents: ["", "", "", ""], errorPolicy, info: { format: ["exact", "free"], version: ["free", "near"] } });
    expect(r.ok).toBe(false);
  });
  // Without letting RS correct anything, the cover forces the first message codeword to the mask pattern, which is
  // never a byte-mode header; error-free frames are impossible at every version for non-empty content.
  test("error-free policy fails on the content header", () => {
    const r = searchQuad({ version: 5, contents: ["N", "E", "S", "W"], errorPolicy: "none" });
    expect(r.ok).toBe(false);
  });
  // Version copy 0 of frame k+1 lies on 6 cells of frame k's format copy 0. With both drawn exactly, no format word
  // agrees with the version word on those cells at version 7 (docs/findings/2026-11-27-stage3-4-capacity.md), so
  // the info rows alone leave no assignment; the default draws version copy 0 free and copy 1 near.
  test("exact version copy 0 and exact format copy 0 cannot coexist at version 7", () => {
    const model = new QuadModel(7, { info: { format: ["exact", "near"], version: ["exact", "free"] }, errorCodewordBudget: 0 });
    expect(infoAssignments(model, ["L", "M", "Q", "H"], [0, 1, 2, 3, 4, 5, 6, 7], false, 1, new Map())).toEqual([]);
  });
  // Regression for the two gaps of stage 2: version 7 (format / version clash) and version 2-3 with the second
  // format copy near (the content codeword next to the cover sits on the opposite frame's format copy 0 and has to
  // be read wrong). One byte each must now be found and read back.
  test.each([2, 3, 7])("version %i carries one byte per frame", (version) => {
    const contents = ["n", "e", "s", "w"];
    expectReads(searchQuad({ version, contents, errorPolicy: "max" }), contents);
  });
  // The smallest configuration measured to read on every external reader except jsQR (stage 2 findings).
  test("version 5 reads as four different contents", () => {
    const contents = ["N", "E", "S", "W"];
    expectReads(searchQuad({ version: 5, contents, errorPolicy: "max" }), contents);
  });
  // Unequal contents: each frame is searched with its own content length (the CLI takes one text per corner).
  test("version 6 carries unequal contents", () => {
    const contents = ["n0123456789abcdefgh", "e1", "", "w3456789"];
    expectReads(searchQuad({ version: 6, contents, errorPolicy: "max" }), contents);
  });
  // A margin keeps that many codewords per block out of the planned errors; the decoder must see at most
  // capacity - margin errors in every block.
  test("margin leaves correction capacity unused", () => {
    const contents = ["n0123", "e1234", "s2345", "w3456"];
    const r = searchQuad({ version: 6, contents, errorPolicy: "max", margin: 2 });
    expectReads(r, contents);
    if (!r.ok) return;
    for (let k = 0; k < 4; k++) {
      const d = decodeMatrix(frameView(r.matrix, k));
      const cap = Math.floor(blockLayout(6, r.frames[k]?.ec ?? "H").ecPerBlock / 2);
      expect(d.ok && Math.max(...d.errorsPerBlock)).toBeLessThanOrEqual(cap - 2);
    }
  });
});

describe("capacity", () => {
  // Measured lower bound (findings): version 4 carries 10 bytes per frame with equal lengths. The counting bound
  // (free cells - info rank - 4 x EC equations) allows 10, so this pins the search at the bound.
  test("version 4 reaches 10 bytes per frame", () => {
    const r = maxEqualLength(4, { errorPolicy: "max" });
    expect(r.lengths[0] ?? 0).toBeGreaterThanOrEqual(10);
  });
});
