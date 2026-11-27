// Module matrix -> SVG document. Pure (no I/O).
//
// The viewBox is in modules (quiet zone included) and every dark run of a row is one rectangle of whole modules on
// a white background, drawn with shape-rendering="crispEdges": scaling never blurs a module boundary or opens a
// hairline between neighbouring modules.

import type { Matrix } from "../qr/encode.ts";
import { checkCount } from "./options.ts";

export type SvgOptions = {
  /** Light border around the symbol, in modules (default 4). */
  quietZone?: number;
  /** Displayed size of one module in px, for the width / height attributes (default 8). */
  scale?: number;
};

export function toSvg(m: Matrix, options: SvgOptions = {}): string {
  const q = checkCount("quietZone", options.quietZone ?? 4, 0);
  const scale = checkCount("scale", options.scale ?? 8, 1);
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
