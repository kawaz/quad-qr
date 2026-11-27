// Spec of the standard QR parts the quad model is built from: the ISO constants, Reed-Solomon, the version tables
// against the layout, and the content bits. Reading by external readers is measured by scripts/, not here.

import { describe, expect, test } from "bun:test";
import { contentBits } from "../src/qr/content.ts";
import { formatBits, versionBits } from "../src/qr/info.ts";
import { layoutFor } from "../src/qr/layout.ts";
import { rsEncode } from "../src/qr/rs.ts";
import { blockLayout, MAX_VERSION, MIN_VERSION } from "../src/qr/tables.ts";
import { rsDecode } from "../scripts/lib/decode.ts";

describe("format and version information", () => {
  // ISO/IEC 18004 Annex C example values: (L, mask 0) -> 111011111000100, version 7 -> 000111110010010100.
  // A wrong BCH generator or XOR mask would make every symbol unreadable, so the exact words are fixed here.
  test("format word of (L, mask 0) is 0x77C4", () => expect(formatBits(0)).toBe(0b111011111000100));
  test("version word of version 7 is 0x07C94", () => expect(versionBits(7)).toBe(0x07c94));
});

describe("Reed-Solomon", () => {
  // The decoder corrects up to floor(ec / 2) codeword errors; one more must be reported, not miscorrected into
  // the original (the quad search relies on the capacity being exactly floor(ec / 2)).
  const data = new Uint8Array([0x40, 0x14, 0x86, 0x56, 0xc6, 0xc6, 0xf0, 0xec, 0x11]);
  const ecLen = 17;
  const block = new Uint8Array([...data, ...rsEncode(data, ecLen)]);
  test("a clean block has no errors", () => {
    const r = rsDecode(block, ecLen);
    expect(r.ok && r.errorPositions.length).toBe(0);
  });
  test("corrects exactly floor(ec / 2) = 8 errors anywhere in the block", () => {
    const bad = block.slice();
    for (const i of [0, 3, 5, 9, 12, 17, 20, 25]) bad[i] = (bad[i] ?? 0) ^ 0x5a;
    const r = rsDecode(bad, ecLen);
    expect(r.ok && Array.from(r.corrected)).toEqual(Array.from(block));
  });
  test("9 errors exceed the capacity and do not return the original", () => {
    const bad = block.slice();
    for (const i of [0, 3, 5, 9, 12, 17, 20, 25, 1]) bad[i] = (bad[i] ?? 0) ^ 0x5a;
    const r = rsDecode(bad, ecLen);
    expect(r.ok && Array.from(r.corrected).join() === Array.from(block).join()).toBe(false);
  });
});

describe("version tables", () => {
  // The table rows (ISO/IEC 18004 Table 9, level L) must match the codeword count of the layout: a wrong row would
  // place codewords on cells that do not exist or leave data cells unused.
  test.each(Array.from({ length: MAX_VERSION - MIN_VERSION + 1 }, (_, i) => i + MIN_VERSION))("version %i", (version) => {
    expect(layoutFor(version).bitCell.length).toBe(blockLayout(version).totalCodewords * 8);
  });
});

describe("content bits", () => {
  // Byte mode 0100, an 8-bit count, the UTF-8 bytes, then the 4-bit terminator.
  test("one byte segment and the terminator", () => {
    expect(contentBits("A", 100)?.join("")).toBe(`0100${"00000001"}${"01000001"}0000`);
  });
  test("the terminator is shortened at the capacity, and a content beyond it does not fit", () => {
    expect(contentBits("A", 22)?.length).toBe(22);
    expect(contentBits("AB", 27)).toBeUndefined();
  });
  // URLs are stored as they are: lower case and the scheme cost 8 bits a character, nothing is rewritten.
  test("UTF-8 bytes, unchanged", () => {
    expect(contentBits("https://x.com", 1000)?.length).toBe(12 + 13 * 8 + 4);
    expect(contentBits("é", 1000)?.length).toBe(12 + 2 * 8 + 4);
  });
});
