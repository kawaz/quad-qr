// Pure matrix renderers: SVG (crisp whole-module rectangles) and terminal text (Unicode half blocks).

import * as v from "valibot";
import type { Matrix } from "./qr/tables.js";

const count = (name: string, min: number, fallback: number) => {
  const message = `${name} must be an integer of at least ${min}`;
  return v.optional(v.pipe(v.number(message), v.integer(message), v.minValue(min, message)), fallback);
};
const PADDING = count("padding", 0, 4);

const SvgOptionsSchema = v.strictObject(
  { padding: PADDING, scale: count("scale", 1, 8) },
  "svg options take only padding and scale",
);
const TextOptionsSchema = v.strictObject({ padding: PADDING }, "text options take only padding");

/** `padding`: blank margin around the symbol, in modules (default 4); `scale`: pixels per module for width/height (default 8). */
export type SvgOptions = Readonly<v.InferInput<typeof SvgOptionsSchema>>;
/** `padding`: blank margin around the symbol, in modules (default 4). */
export type TextOptions = Readonly<v.InferInput<typeof TextOptionsSchema>>;

/** Parses renderer options; invalid options are a programming error, so they throw RangeError. */
function parseOptions<S extends v.GenericSchema>(schema: S, options: unknown): v.InferOutput<S> {
  const r = v.safeParse(schema, options);
  if (!r.success) throw new RangeError(r.issues[0].message);
  return r.output;
}

export function toSvg(m: Matrix, options: SvgOptions = {}): string {
  const { padding: q, scale } = parseOptions(SvgOptionsSchema, options);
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

export function toText(m: Matrix, options: TextOptions = {}): string {
  const q = parseOptions(TextOptionsSchema, options).padding;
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
