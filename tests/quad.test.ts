// Spec of the core (GF(2), geometry, solver) and public library API (generate, invalid contents, corners, dependency purity).

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import * as v from "valibot";
import { assignCorners } from "../src/generate.ts";
import { CORNERS, generate, type QuadSymbol } from "../src/index.ts";
import { formatBitsL, layoutFor, Role, versionBits } from "../src/qr/layout.ts";
import { rsEncode } from "../src/qr/rs.ts";
import { alignmentPositions, blockLayout, SUPPORTED_QR_VERSIONS, symbolSize } from "../src/qr/tables.ts";
import { COVER_OFFSETS, coverCells, frameToM, frameView, quadGeometry } from "../src/quad/geometry.ts";
import { flipBit, Gf2System } from "../src/quad/gf2.ts";
import { solveQuad, TARGET_MARGIN } from "../src/quad/solve.ts";
import { decodeMatrix, rsDecode } from "./decode.ts";

const coverPaints: Array<(r: number, c: number) => number> = [
  () => 0,
  () => 1,
  (r, c) => (Math.imul(r * 7919 + c * 104729 + 1, 2654435761) >>> 31) & 1,
  (r, c) => (Math.imul(r * 7919 + c * 104729 + 2, 2654435761) >>> 31) & 1,
];

function expectSymbolReads(s: QuadSymbol, expected: Record<string, string>): void {
  const cap = Math.floor(blockLayout(s.qrVersion).ecPerBlock / 2);
  CORNERS.forEach((corner, k) => {
    expect(s.corners[corner].content).toBe(expected[corner] ?? "");
    for (const paint of coverPaints) {
      const d = decodeMatrix(frameView(s.matrix, k, paint));
      expect(d.ok).toBe(true);
      if (!d.ok) continue;
      expect(d.text).toBe(expected[corner] ?? "");
      expect(d.mask).toBe(s.mask);
      expect(d.formatDistances[0]).toBe(0);
      expect(d.formatDistances[1]).toBeLessThanOrEqual(2);
      expect(Math.max(0, ...d.errorsPerBlock)).toBeLessThanOrEqual(cap - s.margin);
    }
  });
}

describe("QR constants and Reed-Solomon", () => {
  test("ISO Annex C format (L, mask 0) and version 7 words", () => {
    expect(formatBitsL(0)).toBe(0b111011111000100);
    expect(versionBits(7)).toBe(0x07c94);
  });

  test("RS corrects floor(ec/2) errors and rejects one more", () => {
    const data = new Uint8Array([0x40, 0x14, 0x86, 0x56, 0xc6, 0xc6, 0xf0, 0xec, 0x11]);
    const ecLen = 18;
    const block = new Uint8Array([...data, ...rsEncode(data, ecLen)]);
    const bad = block.slice();
    for (const i of [0, 3, 5, 8, 10, 13, 17, 20, 24]) bad[i] = (bad[i] ?? 0) ^ 0x5a;
    const ok = rsDecode(bad, ecLen);
    expect(ok.ok && Array.from(ok.corrected)).toEqual(Array.from(block));
    bad[1] = (bad[1] ?? 0) ^ 0x5a;
    const fail = rsDecode(bad, ecLen);
    expect(fail.ok && Array.from(fail.corrected).join() === Array.from(block).join()).toBe(false);
  });
});

describe("GF(2) elimination", () => {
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

  test("last variable and constant bit share a 32-bit word cleanly", () => {
    const sys = new Gf2System(31);
    const r = sys.newRow();
    flipBit(r, 30);
    flipBit(r, 31);
    expect(sys.add(r)).toBe("pivot");
    expect(sys.solve(() => 0)[30]).toBe(1);
  });
});

describe("geometry and fingertip cover", () => {
  test("frame rotation maps bottom-right to CORNERS in order", () => {
    const n = 37;
    expect([0, 1, 2, 3].map((k) => frameToM(n, k, n - 1, n - 1))).toEqual([(n - 1) * n + (n - 1), n - 1, 0, (n - 1) * n]);
    expect(CORNERS).toEqual(["bottom-right", "top-right", "top-left", "bottom-left"]);
  });

  test("default fingertip disc hides 95 modules including the 8x8 finder+separator", () => {
    expect(COVER_OFFSETS.length).toBe(95);
    const hidden = new Set(COVER_OFFSETS.map(([r, c]) => `${r},${c}`));
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) expect(hidden.has(`${r},${c}`)).toBe(true);
  });

  test.each(SUPPORTED_QR_VERSIONS)("version %i has symmetric alignments and only the corner alignment is left free", (version) => {
    const pos = alignmentPositions(version);
    expect(pos.map((x) => symbolSize(version) - 1 - x).sort((a, b) => a - b)).toEqual([...pos]);

    const geo = quadGeometry(version);
    expect(geo.coverFrameCells.length).toBe(95);
    for (let k = 0; k < 4; k++) expect(new Set(coverCells(geo, k)).size).toBe(95);

    const layout = layoutFor(version);
    const freeAlign = new Set<number>();
    layout.role.forEach((role, f) => {
      if (role !== Role.alignment) return;
      if ((geo.fixed[geo.frameCell[0]?.[f] ?? 0] ?? -1) === -1) freeAlign.add(layout.index[f] ?? -1);
    });
    const cornerAlign = layout.alignmentCenters.findIndex(([r, c]) => r === layout.size - 7 && c === layout.size - 7);
    expect([...freeAlign]).toEqual([cornerAlign]);
  });
});

describe("generate API", () => {
  test.each([
    [["q"], { "bottom-right": "q", "top-right": "q", "top-left": "q", "bottom-left": "q" }],
    [["a", "b"], { "bottom-right": "a", "top-right": "b", "top-left": "a", "bottom-left": "b" }],
    [["a", "b", "c"], { "bottom-right": "a", "top-right": "b", "top-left": "c", "bottom-left": "a" }],
    [["n", "e", "s", "w"], { "bottom-right": "n", "top-right": "e", "top-left": "s", "bottom-left": "w" }],
  ])("%p assigns cyclically and decodes under every cover paint", (contents, expected) => {
    const r = generate(contents);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.margin).toBe(TARGET_MARGIN);
      expectSymbolReads(r.value, expected);
    }
  });

  test("target URLs land on version 9 with full margin 3 and decode cleanly", () => {
    const urls = ["https://claude.ai", "https://openai.com", "https://gemini.google.com", "https://x.com"] as const;
    const r = generate(urls);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.qrVersion).toBe(9);
    expect(r.value.margin).toBe(3);
    expectSymbolReads(r.value, { "bottom-right": urls[0], "top-right": urls[1], "top-left": urls[2], "bottom-left": urls[3] });
  });

  test("per-corner object and UTF-8 contents", () => {
    const contents = { "bottom-right": "https://a.io", "top-right": "こんにちは", "top-left": "", "bottom-left": "w3" };
    const r = generate(contents);
    expect(r.ok).toBe(true);
    if (r.ok) expectSymbolReads(r.value, contents);
  });

  test("short contents pick the smallest version keeping the margin, and covered views paint only the corner's 49 finder modules white", () => {
    const r = generate(["claude.ai", "openai.com", "x.com", "a.io"]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect([r.value.qrVersion, r.value.margin]).toEqual([6, TARGET_MARGIN]);
    expect(solveQuad(5, ["claude.ai", "openai.com", "x.com", "a.io"], TARGET_MARGIN)).toBeUndefined();
    expectSymbolReads(r.value, { "bottom-right": "claude.ai", "top-right": "openai.com", "top-left": "x.com", "bottom-left": "a.io" });
    CORNERS.forEach((corner, k) => {
      const geo = quadGeometry(r.value.qrVersion);
      const map = geo.frameCell[k];
      const finder = new Set<number>();
      for (let dr = 0; dr < 7; dr++) for (let dc = 0; dc < 7; dc++) finder.add(map?.[(geo.size - 1 - dr) * geo.size + (geo.size - 1 - dc)] ?? -1);
      const cover = finder;
      expect(cover.size).toBe(49);
      const covered = r.value.corners[corner].covered;
      for (let m = 0; m < r.value.matrix.modules.length; m++) {
        expect(covered.modules[m]).toBe(cover.has(m) ? 0 : (r.value.matrix.modules[m] ?? 0));
      }
    });
  });

  // Inputs from untyped callers (JSON, JavaScript) reach generate() as whatever JSON.parse returns.
  test.each([
    ["[]", "give 1 to 4 contents, got 0"],
    ['["a","b","c","d","e"]', "give 1 to 4 contents, got 5"],
    ['["a",1]', "every content must be a string"],
    ["[null]", "every content must be a string"],
    ['"a"', "contents must be 1 to 4 strings or an object"],
    ["null", "contents must be 1 to 4 strings or an object"],
    ["4", "contents must be 1 to 4 strings or an object"],
    ['{"bottom-right":"a","top-right":"b","top-left":"c"}', "contents must be 1 to 4 strings or an object"],
    ['{"bottom-right":"a","top-right":"b","top-left":"c","bad":"d"}', "contents must be 1 to 4 strings or an object"],
    ['{"bottom-right":"a","top-right":"b","top-left":"c","bottom-left":"d","extra":"e"}', "contents must be 1 to 4 strings or an object"],
    ['{"bottom-right":"a","top-right":"b","top-left":"c","bottom-left":4}', "every content must be a string"],
  ])("malformed contents %s throw TypeError", (json, message) => {
    expect(() => generate(JSON.parse(json))).toThrow(TypeError);
    expect(() => generate(JSON.parse(json))).toThrow(message);
    expect(() => assignCorners(JSON.parse(json))).toThrow(TypeError);
  });

  test("contents that fit no QR version fail with too-long", () => {
    expect(generate(["x".repeat(60)])).toEqual({ ok: false, error: { kind: "too-long", message: "contents are too long to fit; shorten them" } });
    expect(generate(["x".repeat(29)]).ok).toBe(true);
  });

  test("a fixed qrVersion is used at the highest margin it keeps", () => {
    const contents = ["claude.ai", "openai.com", "x.com", "a.io"];
    for (const qrVersion of SUPPORTED_QR_VERSIONS) {
      const r = generate(contents, { qrVersion });
      expect(r.ok && r.value.qrVersion).toBe(qrVersion);
    }
    const v5 = generate(contents, { qrVersion: 5 });
    expect(v5.ok && v5.value.margin).toBe(2);
    if (v5.ok) expectSymbolReads(v5.value, { "bottom-right": "claude.ai", "top-right": "openai.com", "top-left": "x.com", "bottom-left": "a.io" });
    expect(generate(contents, {})).toEqual(generate(contents));
  });

  test("contents too long for the fixed qrVersion fail with too-long instead of a larger QR version", () => {
    expect(generate(["x".repeat(20)], { qrVersion: 5 })).toEqual({
      ok: false,
      error: { kind: "too-long", message: "contents are too long to fit QR version 5; shorten them or choose a higher QR version" },
    });
    const v9 = generate(["x".repeat(20)], { qrVersion: 9 });
    expect(v9.ok && v9.value.qrVersion).toBe(9);
  });

  // Options from untyped callers reach generate() as whatever JSON.parse returns.
  test.each([
    ['{"qrVersion":1}', "qrVersion must be an integer 5-9"],
    ['{"qrVersion":4}', "qrVersion must be an integer 5-9"],
    ['{"qrVersion":10}', "qrVersion must be an integer 5-9"],
    ['{"qrVersion":6.5}', "qrVersion must be an integer 5-9"],
    ['{"qrVersion":"7"}', "qrVersion must be an integer 5-9"],
    ['{"qrVersion":null}', "qrVersion must be an integer 5-9"],
    ['{"version":7}', "options must be an object whose only key is qrVersion"],
    ['{"margin":3}', "options must be an object whose only key is qrVersion"],
    ["null", "options must be an object whose only key is qrVersion"],
  ])("invalid options %s throw RangeError", (json, message) => {
    expect(() => generate(["a"], JSON.parse(json))).toThrow(new RangeError(message));
  });
});

describe("layer purity", () => {
  const root = join(import.meta.dir, "..");
  function reachable(entry: string): Set<string> {
    const seen = new Set<string>();
    const todo = [entry];
    for (let f = todo.pop(); f !== undefined; f = todo.pop()) {
      if (seen.has(f)) continue;
      seen.add(f);
      if (!f.startsWith("src/")) continue;
      const text = readFileSync(join(root, f), "utf8");
      for (const [, spec] of text.matchAll(/^(?:import|export)[^;]*?from "([^"]+)"/gm)) {
        if (spec === undefined) continue;
        // src names its own modules by the emitted .js file; the source beside it is the .ts file.
        todo.push(spec.startsWith(".") ? relative(root, join(root, dirname(f), spec.replace(/\.js$/, ".ts"))) : spec);
      }
    }
    return seen;
  }

  test("library entry reaches only src/ and the runtime dependencies (no Node I/O)", () => {
    const pkg = v.parse(v.object({ dependencies: v.record(v.string(), v.string()) }), JSON.parse(readFileSync(join(root, "package.json"), "utf8")));
    const external = [...reachable("src/index.ts")].filter((f) => !f.startsWith("src/"));
    expect(external.sort()).toEqual(Object.keys(pkg.dependencies).sort());
    expect(external).toEqual(["valibot"]);
  });

  // tsc keeps import specifiers as written in the emitted .d.ts, so a ".ts" specifier would leave the published types
  // pointing at files that are not in the package.
  test("src imports its own modules by .js specifiers (the files in dist/)", () => {
    const sources = [...new Bun.Glob("src/**/*.ts").scanSync(root)];
    expect(sources.length).toBeGreaterThan(0);
    const offending = sources.flatMap((f) =>
      [...readFileSync(join(root, f), "utf8").matchAll(/^(?:import|export)[^;]*?from "(\.[^"]+)"/gm)]
        .map(([, spec]) => spec ?? "")
        .filter((spec) => !spec.endsWith(".js") && !spec.endsWith(".json"))
        .map((spec) => `${f}: ${spec}`),
    );
    expect(offending).toEqual([]);
  });
});
