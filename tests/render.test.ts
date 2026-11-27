// Spec of the renderers: text and SVG must carry exactly the module matrix (quiet zone of 4 included), so each test
// parses the output back into modules and compares with the input. The PNG writer and the fingertip painting of the
// measurement tools (scripts/lib/png.ts) are checked the same way.

import { describe, expect, test } from "bun:test";
import { inflateSync } from "node:zlib";
import type { Matrix } from "../src/qr/layout.ts";
import { COVER_OFFSETS } from "../src/quad/geometry.ts";
import { toSvg } from "../src/render/svg.ts";
import { toText } from "../src/render/text.ts";
import { encodePng, paintCover, rasterize } from "../scripts/lib/png.ts";

/** A 37-module matrix with an irregular pattern (the renderers do not care what the modules mean). */
const sample: Matrix = { size: 37, modules: Uint8Array.from({ length: 37 * 37 }, (_, i) => (Math.imul(i, 2654435761) >>> 30) & 1) };
const Q = 4;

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
  test("dark modules as blocks", () => {
    const rows = parseText(toText(sample), false);
    expect(rows.slice(0, sample.size + 2 * Q)).toEqual(bordered(sample, Q));
    expect(rows.at(-1)?.every((x) => x === 0)).toBe(true);
  });
  // invert draws the light modules, border included, as blocks (for dark terminal backgrounds).
  test("invert swaps ink and paper, border included", () => {
    const text = toText(sample, { invert: true });
    expect(parseText(text, true).slice(0, sample.size + 8)).toEqual(bordered(sample, 4));
    expect(text.split("\n")[0]).toBe("█".repeat(sample.size + 8));
  });
});

describe("svg", () => {
  // Every dark run is "M x y h w v1 h-w z" in module units; painting them onto a light canvas must give back the
  // bordered matrix.
  test("paths cover exactly the dark modules", () => {
    const svg = toSvg(sample);
    const side = sample.size + 2 * Q;
    expect(svg).toContain(`viewBox="0 0 ${side} ${side}"`);
    expect(svg).toContain(`width="${side * 8}" height="${side * 8}"`);
    const canvas = Array.from({ length: side }, () => new Array<number>(side).fill(0));
    for (const [, x, y, w] of svg.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) {
      for (let c = Number(x); c < Number(x) + Number(w); c++) {
        const row = canvas[Number(y)];
        if (row !== undefined) row[c] = (row[c] ?? 0) + 1;
      }
    }
    expect(canvas).toEqual(bordered(sample, Q));
  });
  // Module edges stay sharp when the SVG is scaled (no anti-aliased seams between neighbouring modules).
  test("crisp edges and a light background over the whole viewBox", () => {
    const svg = toSvg(sample);
    expect(svg).toContain('shape-rendering="crispEdges"');
    expect(svg).toContain(`<rect width="${sample.size + 8}" height="${sample.size + 8}" fill="#fff"/>`);
  });
});

describe("png (measurement tools)", () => {
  // An independent reading of the file: the IHDR size and the inflated rows (filter byte 0, then the pixels).
  test("the file carries the raster", () => {
    const img = rasterize(sample, { scale: 2, quietZone: 3 });
    const png = encodePng(img);
    const view = new DataView(png.buffer);
    expect([view.getUint32(16), view.getUint32(20)]).toEqual([img.width, img.height]);
    const idatLength = view.getUint32(33);
    const raw = inflateSync(png.subarray(41, 41 + idatLength));
    const rows = Array.from({ length: img.height }, (_, y) => Array.from(raw.subarray(y * (img.width + 1) + 1, (y + 1) * (img.width + 1))));
    expect(rows.flat()).toEqual(Array.from(img.data));
    const px = (r: number, c: number): number => (img.data[(r * 2) * img.width + c * 2] === 0 ? 1 : 0);
    expect(Array.from({ length: sample.size + 6 }, (_, r) => Array.from({ length: sample.size + 6 }, (_, c) => px(r, c)))).toEqual(bordered(sample, 3));
  });
});

describe("painted fingertip (measurement tools)", () => {
  // 37 modules with a 4-module quiet zone, 4 pixels per module.
  const opts = { scale: 4, quietZone: 4 };
  const side = sample.size + 2 * opts.quietZone;
  /** Per module of the bordered picture: how many of its pixels are painted red (decoded independently). */
  function redPixels(p: { corner: number; shift?: readonly [number, number] }): number[][] {
    const img = paintCover(rasterize(sample, opts), sample.size, opts, { ...p, style: "red", seed: 1 });
    const counts = Array.from({ length: side }, () => new Array<number>(side).fill(0));
    for (let y = 0; y < img.height; y++) {
      for (let x = 0; x < img.width; x++) {
        const i = (y * img.width + x) * 3;
        if (img.data[i] === 200 && img.data[i + 1] === 30) {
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
  // The paint is the disc the model hides: every symbol module with a painted pixel is in COVER_OFFSETS (the model hides
  // every module the disc touches), so a symbol built for the disc stands its painting. The disc also reaches into
  // the quiet zone beyond the corner, as a finger does.
  test.each([0, 1, 2, 3])("the disc of corner %i paints only modules the cover hides", (corner) => {
    const hidden = new Set(COVER_OFFSETS.map(([r, c]) => `${r},${c}`));
    const red = redPixels({ corner });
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
  // The finder is painted entirely, pixel by pixel.
  test("the finder is painted whole", () => {
    const red = redPixels({ corner: 2 });
    for (let r = 0; r < 7; r++) for (let c = 0; c < 7; c++) expect(red[opts.quietZone + r]?.[opts.quietZone + c]).toBe(opts.scale * opts.scale);
  });
  // A shift moves the disc's centre by whole modules ([down, right]) and changes nothing else.
  test("shift moves the disc", () => {
    const still = redPixels({ corner: 0 });
    const moved = redPixels({ corner: 0, shift: [-2, 1] });
    for (let r = 0; r < side; r++) for (let c = 0; c < side; c++) {
      const from = still[r + 2]?.[c - 1];
      if (from !== undefined) expect([r, c, moved[r]?.[c]]).toEqual([r, c, from]);
    }
  });
});
