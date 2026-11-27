// Bit stream of the data codewords: mode segments, terminator and padding (ISO/IEC 18004 7.4).

import { charCountBits } from "./tables.ts";

export class BitBuffer {
  readonly bits: number[] = [];

  push(value: number, length: number): void {
    if (length < 0 || length > 31 || value >>> length !== 0) throw new RangeError(`value ${value} does not fit in ${length} bits`);
    for (let i = length - 1; i >= 0; i--) this.bits.push((value >>> i) & 1);
  }

  get length(): number {
    return this.bits.length;
  }
}

export type Mode = "numeric" | "alphanumeric" | "byte";
export type Segment = { mode: Mode; text: string };

const MODE_INDICATOR: Record<Mode, number> = { numeric: 0b0001, alphanumeric: 0b0010, byte: 0b0100 };
const ALNUM = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:";

/** Picks the most compact single mode able to carry the text. */
export function autoSegment(text: string): Segment {
  if (/^[0-9]*$/.test(text)) return { mode: "numeric", text };
  if ([...text].every((ch) => ALNUM.includes(ch))) return { mode: "alphanumeric", text };
  return { mode: "byte", text };
}

export function segmentBitLength(seg: Segment, version: number): number {
  const header = 4 + charCountBits(version, seg.mode);
  switch (seg.mode) {
    case "numeric": {
      const n = seg.text.length;
      return header + 10 * Math.floor(n / 3) + ([0, 4, 7][n % 3] ?? 0);
    }
    case "alphanumeric":
      return header + 11 * Math.floor(seg.text.length / 2) + 6 * (seg.text.length % 2);
    case "byte":
      return header + 8 * new TextEncoder().encode(seg.text).length;
  }
}

export function appendSegment(buf: BitBuffer, seg: Segment, version: number): void {
  const countBits = charCountBits(version, seg.mode);
  switch (seg.mode) {
    case "numeric": {
      buf.push(MODE_INDICATOR.numeric, 4);
      buf.push(seg.text.length, countBits);
      for (let i = 0; i < seg.text.length; i += 3) {
        const chunk = seg.text.slice(i, i + 3);
        buf.push(Number.parseInt(chunk, 10), [0, 4, 7, 10][chunk.length] ?? 0);
      }
      return;
    }
    case "alphanumeric": {
      buf.push(MODE_INDICATOR.alphanumeric, 4);
      buf.push(seg.text.length, countBits);
      for (let i = 0; i < seg.text.length; i += 2) {
        const a = ALNUM.indexOf(seg.text.charAt(i));
        if (i + 1 < seg.text.length) buf.push(a * 45 + ALNUM.indexOf(seg.text.charAt(i + 1)), 11);
        else buf.push(a, 6);
      }
      return;
    }
    case "byte": {
      const bytes = new TextEncoder().encode(seg.text);
      buf.push(MODE_INDICATOR.byte, 4);
      buf.push(bytes.length, countBits);
      for (const b of bytes) buf.push(b, 8);
      return;
    }
  }
}

/**
 * Bits that carry meaning for a reader: the segments followed by the terminator (shortened when capacity runs out).
 * Everything after these bits is padding that readers skip, so the quad solver may leave it free.
 */
export function contentBits(segments: Segment[], version: number, capacityBits: number): number[] | undefined {
  const buf = new BitBuffer();
  for (const seg of segments) appendSegment(buf, seg, version);
  if (buf.length > capacityBits) return undefined;
  buf.push(0, Math.min(4, capacityBits - buf.length));
  return buf.bits;
}

/** Standard data codewords: content bits, zero fill to a byte boundary, then 0xEC 0x11 padding. */
export function dataCodewords(segments: Segment[], version: number, totalData: number): Uint8Array | undefined {
  const bits = contentBits(segments, version, totalData * 8);
  if (bits === undefined) return undefined;
  while (bits.length % 8 !== 0) bits.push(0);
  const out = new Uint8Array(totalData);
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | (bits[i + j] ?? 0);
    out[i / 8] = b;
  }
  for (let i = bits.length / 8, pad = 0; i < totalData; i++, pad ^= 1) out[i] = pad === 0 ? 0xec : 0x11;
  return out;
}

export type ParsedMessage = { ok: true; text: string } | { ok: false; reason: string };

/** Decodes a data codeword stream the way a reader does (numeric / alphanumeric / byte / ECI, stops at terminator). */
export function parseMessage(data: Uint8Array, version: number): ParsedMessage {
  let pos = 0;
  const total = data.length * 8;
  const read = (n: number): number => {
    let v = 0;
    for (let i = 0; i < n; i++, pos++) v = (v << 1) | (((data[pos >>> 3] ?? 0) >>> (7 - (pos & 7))) & 1);
    return v;
  };
  let text = "";
  const bytes: number[] = [];
  const flushBytes = (): void => {
    if (bytes.length > 0) text += new TextDecoder().decode(new Uint8Array(bytes));
    bytes.length = 0;
  };
  while (pos + 4 <= total) {
    const mode = read(4);
    if (mode === 0) break;
    if (mode === 0b0111) {
      const first = read(8);
      if ((first & 0x80) !== 0) read((first & 0x40) === 0 ? 8 : 16);
      continue;
    }
    const m: Mode | undefined = mode === 1 ? "numeric" : mode === 2 ? "alphanumeric" : mode === 4 ? "byte" : undefined;
    if (m === undefined) return { ok: false, reason: `unsupported mode indicator ${mode.toString(2).padStart(4, "0")}` };
    const count = read(charCountBits(version, m));
    if (m === "byte") {
      if (pos + count * 8 > total) return { ok: false, reason: "byte segment overruns the data" };
      for (let i = 0; i < count; i++) bytes.push(read(8));
      continue;
    }
    flushBytes();
    if (m === "numeric") {
      let rest = count;
      while (rest > 0) {
        const digits = Math.min(3, rest);
        const width = [0, 4, 7, 10][digits] ?? 0;
        if (pos + width > total) return { ok: false, reason: "numeric segment overruns the data" };
        text += read(width).toString().padStart(digits, "0");
        rest -= digits;
      }
    } else {
      let rest = count;
      while (rest > 0) {
        if (rest >= 2) {
          if (pos + 11 > total) return { ok: false, reason: "alphanumeric segment overruns the data" };
          const v = read(11);
          text += ALNUM.charAt(Math.floor(v / 45)) + ALNUM.charAt(v % 45);
          rest -= 2;
        } else {
          if (pos + 6 > total) return { ok: false, reason: "alphanumeric segment overruns the data" };
          text += ALNUM.charAt(read(6));
          rest -= 1;
        }
      }
    }
  }
  flushBytes();
  return { ok: true, text };
}
