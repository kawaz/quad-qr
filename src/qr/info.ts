// Format information (BCH(15,5), XOR mask 0x5412) and version information (BCH(18,6)).

import { EC_FORMAT_BITS, type EcLevel } from "./tables.ts";

/** 15-bit format word; bit i is placed at Layout.formatCells[copy][i]. */
export function formatBits(ec: EcLevel, mask: number): number {
  const data = (EC_FORMAT_BITS[ec] << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return ((data << 10) | rem) ^ 0x5412;
}

/** 18-bit version word; bit i is placed at Layout.versionCells[copy][i]. */
export function versionBits(version: number): number {
  let rem = version;
  for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
  return (version << 12) | rem;
}

export function bitOf(word: number, i: number): number {
  return (word >>> i) & 1;
}
