// Spec of the public library (src/index.ts): how contents reach the corners, how the version is chosen, the failure
// values, and the layer rule that the library reaches no I/O.

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { assignCorners } from "../src/api/generate.ts";
import { capacity, CORNERS, generate, type QuadSymbol, SUPPORTED_VERSIONS } from "../src/index.ts";
import { decodeMatrix } from "../src/qr/decode.ts";
import { coverPaints } from "../src/quad/capacity.ts";
import { coverCells, DEFAULT_COVER_SCALE, discCover, quadGeometry } from "../src/quad/geometry.ts";
import { frameView } from "../src/quad/model.ts";

/**
 * Each corner, covered, decodes (in-repo decoder, reader orientation) to the content the result reports for it,
 * whatever the cover shows (white, dark, random).
 */
function expectCornersRead(s: QuadSymbol, expected: Record<string, string>): void {
  CORNERS.forEach((corner, k) => {
    const view = s.corners[corner];
    expect(view.content).toBe(expected[corner] ?? "");
    for (const paint of coverPaints("any")) {
      const d = decodeMatrix(frameView(s.matrix, k, discCover(s.coverScale), paint));
      expect(d.ok && { text: d.text, ec: d.ec, mask: d.mask }).toEqual({ text: view.content, ec: view.ec, mask: view.mask });
    }
  });
}

describe("contents to corners", () => {
  // The order is part of the contract (README, --help): bottom-right, top-right, top-left, bottom-left, repeated.
  test("corner order", () => expect(CORNERS).toEqual(["bottom-right", "top-right", "top-left", "bottom-left"]));
  test.each([
    [["a"], ["a", "a", "a", "a"]],
    [["a", "b"], ["a", "b", "a", "b"]],
    [["a", "b", "c"], ["a", "b", "c", "a"]],
    [["a", "b", "c", "d"], ["a", "b", "c", "d"]],
  ])("%p is assigned cyclically", (contents, perCorner) => {
    const r = assignCorners(contents);
    expect(r.ok && CORNERS.map((c) => r.value[c])).toEqual(perCorner);
  });
  test.each([[[]], [["a", "b", "c", "d", "e"]]])("%p is not 1-4 contents", (contents) => {
    const r = assignCorners(contents);
    expect(!r.ok && r.error.kind).toBe("invalid-contents");
    expect(!r.ok && r.error.message).toContain("1 to 4");
  });
  // A misspelt corner must not silently become an empty content.
  test("a per-corner object needs exactly the four corner names", () => {
    const r = assignCorners({ "bottom-right": "a", "top-right": "b", "top-left": "c", "bottom-left": "d" });
    expect(r.ok).toBe(true);
    const bad = generate(JSON.parse('{"bottom-right":"a","top-right":"b","top-left":"c","bottomleft":"d"}'));
    expect(!bad.ok && bad.error.kind).toBe("invalid-contents");
  });
});

describe("generate", () => {
  // End to end for every count: each covered corner reads its cyclically assigned content.
  test.each([
    [["q"], { "bottom-right": "q", "top-right": "q", "top-left": "q", "bottom-left": "q" }],
    [["a", "b"], { "bottom-right": "a", "top-right": "b", "top-left": "a", "bottom-left": "b" }],
    [["a", "b", "c"], { "bottom-right": "a", "top-right": "b", "top-left": "c", "bottom-left": "a" }],
    [["n", "e", "s", "w"], { "bottom-right": "n", "top-right": "e", "top-left": "s", "bottom-left": "w" }],
  ])("%p reads cyclically on the covered corners", (contents, expected) => {
    const r = generate(contents);
    expect(r.ok).toBe(true);
    if (r.ok) expectCornersRead(r.value, expected);
  });
  test("per-corner contents", () => {
    const contents = { "bottom-right": "n0", "top-right": "e", "top-left": "", "bottom-left": "w3" };
    const r = generate(contents, { version: 5 });
    expect(r.ok && r.value.version).toBe(5);
    if (r.ok) expectCornersRead(r.value, contents);
  });
  // covered is the symbol with the modules that corner's fingertip disc hides painted white, nothing else changed.
  test("covered views paint only the hidden modules white", () => {
    const r = generate(["x"], { version: 5 });
    if (!r.ok) throw new Error(r.error.message);
    const s = r.value;
    expect(s.coverScale).toBe(DEFAULT_COVER_SCALE);
    CORNERS.forEach((corner, k) => {
      const cover = new Set(coverCells(quadGeometry(5, discCover(s.coverScale)), k));
      expect(cover.size).toBe(95);
      const covered = s.corners[corner].covered;
      for (let m = 0; m < s.matrix.modules.length; m++) expect(covered.modules[m]).toBe(cover.has(m) ? 0 : (s.matrix.modules[m] ?? 0));
    });
  });
  // DR-0007: without a version, the smallest version that keeps margin 2 (the margin is a minimum), then the
  // largest margin that still fits there. One byte per corner keeps margin 2 first at version 5 (L corrects 13 of
  // which the default disc takes 11), and margin 3 does not fit there.
  test("the version defaults to the smallest that keeps margin 2, at the largest margin there", () => {
    const contents = ["n", "e", "s", "w"];
    const r = generate(contents);
    if (!r.ok) throw new Error(r.error.message);
    expect(r.value.margin).toBeGreaterThanOrEqual(2);
    for (const smaller of SUPPORTED_VERSIONS.filter((x) => x < r.value.version)) expect(generate(contents, { version: smaller, margin: 2 }).ok).toBe(false);
    expect(generate(contents, { version: r.value.version, margin: r.value.margin + 1 }).ok).toBe(false);
    expect([r.value.version, r.value.margin, r.value.coverScale]).toEqual([5, 2, DEFAULT_COVER_SCALE]);
  });
  // A fixed version keeps the largest margin that fits; version 5 carries these 16 bytes per corner with margin 1
  // but not 2 (measured: 15 bytes keep 2, 17 only 0).
  test("a fixed version keeps the largest margin that fits", () => {
    const contents = ["n0123456789abcde", "e123456789abcdef", "s23456789abcdefg", "w3456789abcdefgh"];
    const r = generate(contents, { version: 5 });
    expect(r.ok && [r.value.version, r.value.margin]).toEqual([5, 1]);
    // A given margin is a minimum: asking for 2 there has no symbol.
    const tight = generate(contents, { version: 5, margin: 2 });
    expect(!tight.ok && tight.error.kind).toBe("no-symbol");
  });
  // The failure names the cause (sizes, range searched) and what to change.
  test("contents beyond every version fail with the sizes and a remedy", () => {
    const r = generate(["x".repeat(60)]);
    expect(!r.ok && r.error).toEqual({ kind: "no-symbol", message: "contents of 60, 60, 60, 60 bytes fit no version (2-10) with any margin and the default cover scale; shorten the contents or give a smaller cover scale" });
  });
  test("contents beyond a fixed version fail with a remedy", () => {
    const r = generate(["n0123456789abcdefg", "e123456789abcdefgh", "s23456789abcdefghi", "w3456789abcdefghij"], { version: 5, margin: 0 });
    expect(!r.ok && r.error.kind).toBe("no-symbol");
    expect(!r.ok && r.error.message).toBe("no symbol at version 5 carries contents of 18, 18, 18, 18 bytes with margin 0 or more and the default cover scale; try a higher version (or omit it), shorter contents, a lower margin or a smaller cover scale");
  });
  test.each([
    [{ version: 1 }, "version must be 2-10 (version 1 has too few free modules"],
    [{ version: 11 }, "version must be 2-10"],
    [{ coverScale: 0.9 }, "coverScale must be 1 or more (the disc has to hide the whole finder)"],
    [{ coverScale: Number.POSITIVE_INFINITY }, "coverScale must be a finite number"],
    [{ version: 2, coverScale: 2.6 }, "coverScale 2.6 is too large for version 2 (at most 2.52: a larger disc reaches the other finders, timing or format information)"],
    [{ version: 2.5 }, "version must be an integer"],
    [{ margin: -1 }, "margin must be 0 or more"],
    [{ ec: [] }, "ec needs at least one level"],
  ])("option %p is rejected", (options, message) => {
    const r = generate(["a"], options);
    expect(!r.ok && r.error.kind).toBe("invalid-option");
    expect(!r.ok && r.error.message).toContain(message);
  });
});

describe("capacity", () => {
  // Measured (docs/findings/2026-11-27-cover-disc.md): version 5 under the default fingertip carries 13 bytes per
  // corner of byte-mode probe contents at exactly margin 2.
  test("version 5 carries at least 13 bytes per corner with margin 2", () => {
    const r = capacity(5, { margin: 2 });
    expect(r.ok && r.value).toMatchObject({ version: 5, margin: 2, coverScale: DEFAULT_COVER_SCALE });
    expect(r.ok && r.value.equal).toBeGreaterThanOrEqual(13);
  });
  // A larger fingertip than the version allows is the same failure as in generate.
  test("a cover scale beyond the corner is rejected", () => {
    const r = capacity(2, { coverScale: 3 });
    expect(!r.ok && r.error.kind).toBe("invalid-option");
  });
  test("unequal lengths reach at least the equal total", () => {
    const r = capacity(4, { unequal: true });
    if (!r.ok) throw new Error(r.error.message);
    const total = CORNERS.reduce((a, c) => a + (r.value.unequal?.[c] ?? 0), 0);
    expect(total).toBeGreaterThanOrEqual(4 * r.value.equal);
  });
  test("version 1 is rejected", () => {
    const r = capacity(1);
    expect(!r.ok && r.error.kind).toBe("invalid-option");
  });
});

describe("layers", () => {
  const root = join(import.meta.dir, "..");
  /** Import specifiers of a source file, resolved to repo-relative paths for relative imports. */
  function imports(file: string): string[] {
    const text = readFileSync(join(root, file), "utf8");
    return [...text.matchAll(/^(?:import|export)[^;]*?from "([^"]+)"/gm)].map(([, spec]) => (spec?.startsWith(".") ? relative(root, join(root, dirname(file), spec)) : (spec ?? "")));
  }
  function reachable(entry: string): Set<string> {
    const seen = new Set<string>();
    const todo = [entry];
    for (let f = todo.pop(); f !== undefined; f = todo.pop()) {
      if (seen.has(f)) continue;
      seen.add(f);
      if (f.startsWith("src/")) todo.push(...imports(f));
    }
    return seen;
  }
  // The library entry is pure: only its own sources and the schema library, no node:*, image codec or reader.
  test("the library entry reaches no I/O module", () => {
    const external = [...reachable("src/index.ts")].filter((f) => !f.startsWith("src/"));
    expect(external).toEqual(["valibot"]);
  });
  // The core (QR codec, quad model and search) depends on nothing above it.
  test("the core does not import the library, renderers or CLI", () => {
    for (const entry of ["src/quad/search.ts", "src/quad/capacity.ts"]) {
      const above = [...reachable(entry)].filter((f) => /^src\/(api|render|cli)\//.test(f));
      expect(above).toEqual([]);
    }
  });
});
