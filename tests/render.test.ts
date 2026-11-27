// Spec of the renderers: text and SVG must carry exactly the module matrix (quiet zone included), so each test
// parses the output back into modules and compares with the input. PNG (CLI side) is checked the same way through
// an independent PNG decoder.

import { describe, expect, test } from "bun:test";
import { PNG } from "pngjs";
import { encodePng, paintCover, rasterize } from "../src/cli/png.ts";
import { discCover } from "../src/quad/geometry.ts";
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
  // Version 1 (21 modules) with a 4-module quiet zone, 4 pixels per module: the disc of scale 1.3 (radius 6.4) stays
  // inside the picture at every corner.
  const opts = { scale: 4, quietZone: 4 };
  const side = sample.size + 2 * opts.quietZone;
  /** Per module of the bordered picture: how many of its pixels are painted red (decoded independently). */
  function redPixels(p: { corner: number; scale: number; shift?: readonly [number, number] }): number[][] {
    const img = paintCover(rasterize(sample, opts), sample.size, opts, { ...p, style: "red", seed: 1 });
    const png = PNG.sync.read(Buffer.from(encodePng(img)));
    const counts = Array.from({ length: side }, () => new Array<number>(side).fill(0));
    for (let y = 0; y < png.height; y++) {
      for (let x = 0; x < png.width; x++) {
        const i = (y * png.width + x) * 4;
        if (png.data[i] === 200 && png.data[i + 1] === 30) {
          const row = counts[Math.floor(y / opts.scale)];
          if (row !== undefined) row[Math.floor(x / opts.scale)] = (row[Math.floor(x / opts.scale)] ?? 0) + 1;
        }
      }
    }
    return counts;
  }
  /** Module (r, c) of the bordered picture as [rows up, columns left] from corner k's corner module (may be < 0). */
  function offsetOf(k: number, r: number, c: number): [number, number] {
    const q = opts.quietZone;
    const last = q + sample.size - 1;
    const bottom = k === 0 || k === 3;
    const right = k === 0 || k === 1;
    return [bottom ? last - r : r - q, right ? last - c : c - q];
  }
  // The paint is the disc the model hides: every symbol module with a painted pixel is in discCover (the model hides
  // every module the disc touches), so a symbol built for the disc stands its painting. The disc also reaches into
  // the quiet zone beyond the corner, as a finger does.
  test.each([0, 1, 2, 3])("the disc of corner %i paints only modules the cover hides", (corner) => {
    const hidden = new Set(discCover(1.3).offsets.map(([r, c]) => `${r},${c}`));
    const red = redPixels({ corner, scale: 1.3 });
    let inQuietZone = 0;
    red.forEach((row, r) =>
      row.forEach((n, c) => {
        if (n === 0) return;
        const [dr, dc] = offsetOf(corner, r, c);
        if (dr < 0 || dc < 0) inQuietZone++;
        else expect([dr, dc, hidden.has(`${dr},${dc}`)]).toEqual([dr, dc, true]);
      }),
    );
    expect(inQuietZone).toBeGreaterThan(0);
  });
  // The finder is painted entirely at scale 1.3, pixel by pixel.
  test("the finder is painted whole", () => {
    const red = redPixels({ corner: 2, scale: 1.3 });
    for (let r = 0; r < 7; r++) for (let c = 0; c < 7; c++) expect(red[opts.quietZone + r]?.[opts.quietZone + c]).toBe(opts.scale * opts.scale);
  });
  // A shift moves the disc's centre by whole modules ([down, right]) and changes nothing else.
  test("shift moves the disc", () => {
    const still = redPixels({ corner: 0, scale: 1.3 });
    const moved = redPixels({ corner: 0, scale: 1.3, shift: [-2, 1] });
    for (let r = 0; r < side; r++) for (let c = 0; c < side; c++) {
      const from = still[r + 2]?.[c - 1];
      if (from !== undefined) expect([r, c, moved[r]?.[c]]).toEqual([r, c, from]);
    }
  });
});
