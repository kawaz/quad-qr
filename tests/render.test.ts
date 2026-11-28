// Spec of the pure renderers: text and SVG carry the exact module matrix with quiet zone.

import { describe, expect, test } from "bun:test";
import { generate, type Matrix, toSvg, toText } from "../src/index.ts";

const generated = generate(["render"]);
if (!generated.ok) throw new Error(generated.error.message);
const sample: Matrix = generated.value.matrix;

function bordered(m: Matrix, q: number): number[][] {
  const side = m.size + 2 * q;
  return Array.from({ length: side }, (_, r) =>
    Array.from({ length: side }, (_, c) => (r >= q && r < q + m.size && c >= q && c < q + m.size ? (m.modules[(r - q) * m.size + (c - q)] ?? 0) : 0)),
  );
}

function parseText(text: string): number[][] {
  const rows: number[][] = [];
  for (const line of text.split("\n").filter((l) => l !== "")) {
    const top: number[] = [];
    const bottom: number[] = [];
    for (const ch of line) {
      const bits = { " ": 0, "▀": 1, "▄": 2, "█": 3 }[ch];
      if (bits === undefined) throw new Error(`unexpected glyph ${JSON.stringify(ch)}`);
      top.push(bits & 1);
      bottom.push((bits >> 1) & 1);
    }
    rows.push(top, bottom);
  }
  return rows;
}

describe("toText", () => {
  test.each([0, 1, 4])("dark modules as blocks, quiet zone %i", (quietZone) => {
    const rows = parseText(toText(sample, { quietZone }));
    expect(rows.slice(0, sample.size + 2 * quietZone)).toEqual(bordered(sample, quietZone));
    expect(rows.at(-1)?.every((x) => x === 0)).toBe(true);
  });

  test("defaults to quiet zone 4", () => {
    expect(toText(sample)).toBe(toText(sample, { quietZone: 4 }));
  });

  test.each([
    ["{\"quietZone\":-1}", "quietZone must be an integer of at least 0"],
    ["{\"quietZone\":1.5}", "quietZone must be an integer of at least 0"],
    ["{\"quietZone\":\"4\"}", "quietZone must be an integer of at least 0"],
    ["{\"scale\":8}", "text options take only quietZone"],
    ["null", "text options take only quietZone"],
  ])("rejects options %s with RangeError", (json, message) => {
    expect(() => toText(sample, JSON.parse(json))).toThrow(new RangeError(message));
  });
});

describe("toSvg", () => {
  test.each([0, 4])("paths cover exact dark modules, quiet zone %i", (quietZone) => {
    const svg = toSvg(sample, { quietZone, scale: 3 });
    const side = sample.size + 2 * quietZone;
    expect(svg).toContain(`viewBox="0 0 ${side} ${side}"`);
    expect(svg).toContain(`width="${side * 3}" height="${side * 3}"`);
    const canvas = Array.from({ length: side }, () => Array.from({ length: side }, () => 0));
    for (const [, x, y, w] of svg.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) {
      for (let c = Number(x); c < Number(x) + Number(w); c++) {
        const row = canvas[Number(y)];
        if (row !== undefined) row[c] = (row[c] ?? 0) + 1;
      }
    }
    expect(canvas).toEqual(bordered(sample, quietZone));
  });

  test("uses crispEdges and full white background", () => {
    const svg = toSvg(sample);
    expect(svg).toContain('shape-rendering="crispEdges"');
    expect(svg).toContain(`<rect width="${sample.size + 8}" height="${sample.size + 8}" fill="#fff"/>`);
  });

  test("defaults to scale 8 and quiet zone 4", () => {
    expect(toSvg(sample)).toBe(toSvg(sample, { scale: 8, quietZone: 4 }));
  });

  test.each([
    ["{\"scale\":0}", "scale must be an integer of at least 1"],
    ["{\"scale\":2.5}", "scale must be an integer of at least 1"],
    ["{\"quietZone\":-1}", "quietZone must be an integer of at least 0"],
    ["{\"invert\":true}", "svg options take only quietZone and scale"],
    ["null", "svg options take only quietZone and scale"],
  ])("rejects options %s with RangeError", (json, message) => {
    expect(() => toSvg(sample, JSON.parse(json))).toThrow(new RangeError(message));
  });
});
