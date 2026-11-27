// Module matrix -> text for a terminal: Unicode half blocks, two module rows per line, so modules come out roughly
// square in a monospace font. Pure (no I/O).

import type { Matrix } from "../qr/encode.ts";
import { checkCount } from "./options.ts";

export type TextOptions = {
  /** Light border around the symbol, in modules (default 4, the minimum readers expect). */
  quietZone?: number;
  /**
   * Draw the light modules (border included) as blocks instead of the dark ones. Blocks show in the terminal's text
   * colour, so the default suits a light background and invert suits a dark one.
   */
  invert?: boolean;
};

const GLYPH = [" ", "▀", "▄", "█"] as const; // none, upper half, lower half, full

/** One line per two module rows; every line ends with a newline. */
export function toText(m: Matrix, options: TextOptions = {}): string {
  const q = checkCount("quietZone", options.quietZone ?? 4, 0);
  const invert = options.invert ?? false;
  const side = m.size + 2 * q;
  // Ink at (r, c) of the bordered symbol; rows past the bottom edge count as light.
  const ink = (r: number, c: number): number => {
    const mr = r - q;
    const mc = c - q;
    const dark = mr >= 0 && mr < m.size && mc >= 0 && mc < m.size && (m.modules[mr * m.size + mc] ?? 0) === 1;
    return dark !== invert ? 1 : 0;
  };
  const lines: string[] = [];
  for (let r = 0; r < side; r += 2) {
    let line = "";
    for (let c = 0; c < side; c++) line += GLYPH[ink(r, c) | (ink(r + 1, c) << 1)] ?? " ";
    lines.push(`${line}\n`);
  }
  return lines.join("");
}
