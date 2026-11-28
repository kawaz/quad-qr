// Pure matrix renderers: SVG (crisp whole-module rectangles) and terminal text (Unicode half blocks).

import type { Matrix } from "./qr/tables.js";

/** Options of {@link toSvg}. Values that are not integers in range throw RangeError. */
export type SvgOptions = {
  /** Blank margin around the symbol, in modules (an integer of at least 0; default 4). */
  readonly padding?: number | undefined;
  /** Pixels per module for the SVG width and height (an integer of at least 1; default 8). */
  readonly scale?: number | undefined;
};

/** Options of {@link toText}. Values that are not integers in range throw RangeError. */
export type TextOptions = {
  /** Blank margin around the symbol, in modules (an integer of at least 0; default 4). */
  readonly padding?: number | undefined;
};

const DEFAULT_PADDING = 4;
const DEFAULT_SCALE = 8;

/** An option that must be an integer of at least `min`; invalid values are a programming error, so they throw RangeError. */
function count(name: string, value: number | undefined, min: number, fallback: number): number {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || value < min) throw new RangeError(`${name} must be an integer of at least ${min}`);
  return value;
}

/** Renders the matrix as an SVG document (white background, one black path, crisp module edges). */
export function toSvg(m: Matrix, options: SvgOptions = {}): string {
  const q = count("padding", options.padding, 0, DEFAULT_PADDING);
  const scale = count("scale", options.scale, 1, DEFAULT_SCALE);
  const side = m.size + 2 * q;
  let d = "";
  for (let r = 0; r < m.size; r++) {
    for (let c = 0; c < m.size; ) {
      if ((m.modules[r * m.size + c] ?? 0) !== 1) {
        c++;
        continue;
      }
      let end = c + 1;
      while (end < m.size && (m.modules[r * m.size + end] ?? 0) === 1) end++;
      d += `M${c + q} ${r + q}h${end - c}v1h-${end - c}z`;
      c = end;
    }
  }
  const px = side * scale;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 ${side} ${side}" shape-rendering="crispEdges">`,
    `<rect width="${side}" height="${side}" fill="#fff"/>`,
    `<path fill="#000" d="${d}"/>`,
    "</svg>",
    "",
  ].join("\n");
}

const GLYPH = [" ", "▀", "▄", "█"] as const;

/** Renders the matrix as text with Unicode half blocks (two module rows per line), for a light background. */
export function toText(m: Matrix, options: TextOptions = {}): string {
  const q = count("padding", options.padding, 0, DEFAULT_PADDING);
  const side = m.size + 2 * q;
  const ink = (r: number, c: number): number => {
    const mr = r - q;
    const mc = c - q;
    return mr >= 0 && mr < m.size && mc >= 0 && mc < m.size && (m.modules[mr * m.size + mc] ?? 0) === 1 ? 1 : 0;
  };
  const lines: string[] = [];
  for (let r = 0; r < side; r += 2) {
    let line = "";
    for (let c = 0; c < side; c++) line += GLYPH[ink(r, c) | (ink(r + 1, c) << 1)] ?? " ";
    lines.push(`${line}\n`);
  }
  return lines.join("");
}
