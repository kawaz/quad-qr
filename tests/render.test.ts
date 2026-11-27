// Spec of the renderers: text and SVG must carry exactly the module matrix (quiet zone included), so each test
// parses the output back into modules and compares with the input. PNG (CLI side) is checked the same way through
// an independent PNG decoder.

import { describe, expect, test } from "bun:test";
import { PNG } from "pngjs";
import { encodePng, paintCover, rasterize } from "../src/cli/png.ts";
import type { Matrix } from "../src/qr/encode.ts";
import { encode } from "../src/qr/encode.ts";
import { autoSegment } from "../src/qr/segments.ts";
import { toSvg } from "../src/render/svg.ts";
import { toText } from "../src/render/text.ts";

const sample: Matrix = encode([autoSegment("render")], { ec: "M", version: 1 }).matrix;

/** The matrix padded with q light modules on every side. */
function bordered(m: Matrix, q: number): number[][] {
  const side = m.size + 2 * q;
  return Array.from({ length: side }, (_, r) => Array.from({ length: side }, (_, c) => (r >= q && r < q + m.size && c >= q && c < q + m.size ? (m.modules[(r - q) * m.size + (c - q)] ?? 0) : 0)));
}

/** Inverse of toText: upper / lower half of each glyph. */
function parseText(text: string, invert: boolean): number[][] {
  const rows: number[][] = [];
  for (const line of text.split("\n").filter((l) => l !== "")) {
    const top: number[] = [];
    const bottom: number[] = [];
    for (const ch of line) {
      const bits = { " ": 0, "▀": 1, "▄": 2, "█": 3 }[ch];
      if (bits === undefined) throw new Error(`unexpected glyph ${JSON.stringify(ch)}`);
      top.push((bits & 1) ^ (invert ? 1 : 0));
      bottom.push(((bits >> 1) & 1) ^ (invert ? 1 : 0));
    }
    rows.push(top, bottom);
  }
  return rows;
}

describe("text", () => {
  // Two module rows per line; the size of a symbol plus border is odd, so the last line's lower half is past the
  // edge (drawn light) and is dropped before comparing.
  test.each([0, 1, 4])("dark modules as blocks, quiet zone %i", (quietZone) => {
    const rows = parseText(toText(sample, { quietZone }), false);
    expect(rows.slice(0, sample.size + 2 * quietZone)).toEqual(bordered(sample, quietZone));
    expect(rows.at(-1)?.every((x) => x === 0)).toBe(true);
  });
  // invert draws the light modules, border included, as blocks (for dark terminal backgrounds).
  test("invert swaps ink and paper, border included", () => {
    const text = toText(sample, { invert: true });
    expect(parseText(text, true).slice(0, sample.size + 8)).toEqual(bordered(sample, 4));
    expect(text.split("\n")[0]).toBe("█".repeat(sample.size + 8));
  });
  test("a quiet zone below 0 is rejected", () => {
    expect(() => toText(sample, { quietZone: -1 })).toThrow(RangeError);
  });
});

describe("svg", () => {
  // Every dark run is "M x y h w v1 h-w z" in module units; painting them onto a light canvas must give back the
  // bordered matrix.
  test.each([0, 4])("paths cover exactly the dark modules, quiet zone %i", (quietZone) => {
    const svg = toSvg(sample, { quietZone, scale: 3 });
    const side = sample.size + 2 * quietZone;
    expect(svg).toContain(`viewBox="0 0 ${side} ${side}"`);
    expect(svg).toContain(`width="${side * 3}" height="${side * 3}"`);
    const canvas = Array.from({ length: side }, () => new Array<number>(side).fill(0));
    for (const [, x, y, w] of svg.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) {
      for (let c = Number(x); c < Number(x) + Number(w); c++) {
        const row = canvas[Number(y)];
        if (row !== undefined) row[c] = (row[c] ?? 0) + 1;
      }
    }
    expect(canvas).toEqual(bordered(sample, quietZone));
  });
  // Module edges stay sharp when the SVG is scaled (no anti-aliased seams between neighbouring modules).
  test("crisp edges and a light background over the whole viewBox", () => {
    const svg = toSvg(sample);
    expect(svg).toContain('shape-rendering="crispEdges"');
    expect(svg).toContain(`<rect width="${sample.size + 8}" height="${sample.size + 8}" fill="#fff"/>`);
  });
  test("a scale below 1 is rejected", () => {
    expect(() => toSvg(sample, { scale: 0 })).toThrow(RangeError);
  });
});

describe("png (CLI)", () => {
  test("pixels match the modules at the given scale and quiet zone", () => {
    const scale = 2;
    const q = 3;
    const png = PNG.sync.read(Buffer.from(encodePng(rasterize(sample, { scale, quietZone: q }))));
    const side = sample.size + 2 * q;
    expect(png.width).toBe(side * scale);
    const got = Array.from({ length: side }, (_, r) => Array.from({ length: side }, (_, c): number => ((png.data[((r * scale + 1) * png.width + c * scale + 1) * 4] ?? 255) === 0 ? 1 : 0)));
    expect(got).toEqual(bordered(sample, q));
  });
});

describe("painted covers (CLI, for verify)", () => {
  const opts = { scale: 2, quietZone: 3 };
  /** Whether module (r, c) of the bordered picture is painted red (decoded independently). */
  function redModules(corner: number, size: number, shape: "square" | "circle"): boolean[][] {
    const img = paintCover(rasterize(sample, opts), sample.size, opts, { corner, size, style: "red", shape, seed: 1 });
    const png = PNG.sync.read(Buffer.from(encodePng(img)));
    const side = sample.size + 2 * opts.quietZone;
    return Array.from({ length: side }, (_, r) => Array.from({ length: side }, (_, c) => (png.data[((r * opts.scale) * png.width + c * opts.scale) * 4] ?? 0) === 200));
  }
  // The square is N modules from the symbol's corner inwards and the whole quiet zone beyond it (a finger does not
  // stop at the symbol's edge); nothing else changes.
  test.each([0, 1, 2, 3])("the square of corner %i covers N modules and the quiet zone beyond", (corner) => {
    const n = 9;
    const q = opts.quietZone;
    const last = q + sample.size - 1;
    const red = redModules(corner, n, "square");
    const right = corner === 0 || corner === 1;
    const bottom = corner === 0 || corner === 3;
    red.forEach((row, r) =>
      row.forEach((painted, c) => {
        const inRows = bottom ? r > last - n : r < q + n;
        const inCols = right ? c > last - n : c < q + n;
        expect([r, c, painted]).toEqual([r, c, inRows && inCols]);
      }),
    );
  });
  // The quarter disc is inside the square, so a symbol generated for the square also stands the disc.
  test("the circle paints a subset of the square", () => {
    const square = redModules(0, 9, "square");
    const circle = redModules(0, 9, "circle");
    expect(circle.flat().filter((x) => x).length).toBeGreaterThan(0);
    circle.forEach((row, r) => row.forEach((painted, c) => expect(!painted || square[r]?.[c] === true).toBe(true)));
  });
});
