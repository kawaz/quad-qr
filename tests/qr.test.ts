// Spec of the self-made standard QR encoder. It is the foundation of the quad model, so its output must be a
// standard symbol: these tests pin the ISO constants and round-trip every supported version and EC level through
// the independent decoder model (src/qr/decode.ts). Reading by external readers is covered by scripts/, not here.

import { describe, expect, test } from "bun:test";
import { decodeMatrix } from "../src/qr/decode.ts";
import { encode } from "../src/qr/encode.ts";
import { formatBits, versionBits } from "../src/qr/info.ts";
import { rsDecode, rsEncode } from "../src/qr/rs.ts";
import { autoSegment, optimalSegments, parseMessage } from "../src/qr/segments.ts";
import { blockLayout, EC_LEVELS, MAX_VERSION } from "../src/qr/tables.ts";

describe("format and version information", () => {
  // ISO/IEC 18004 Annex C example values: (L, mask 0) -> 111011111000100, version 7 -> 000111110010010100.
  // A wrong BCH generator or XOR mask would make every symbol unreadable, so the exact words are fixed here.
  test("format word of (L, mask 0) is 0x77C4", () => expect(formatBits("L", 0)).toBe(0b111011111000100));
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

describe("encoder round trip", () => {
  // Every (version, EC level) row of the table is exercised: the block split / interleave / placement must agree
  // with the decoder for multi-block rows (versions 3+) and version information (7+).
  for (let version = 1; version <= MAX_VERSION; version++) {
    for (const ec of EC_LEVELS) {
      test(`version ${version}-${ec}`, () => {
        const capacity = blockLayout(version, ec).totalData;
        const text = "q".repeat(Math.max(1, capacity - 3));
        const r = encode([autoSegment(text)], { ec, version });
        const d = decodeMatrix(r.matrix);
        expect(d.ok && { text: d.text, ec: d.ec, mask: d.mask }).toEqual({ text, ec, mask: r.mask });
      });
    }
  }
  // Numeric and alphanumeric modes have their own bit packing (10 bits per 3 digits, 11 bits per 2 characters).
  test.each(["0123456789", "12", "HELLO WORLD $%*+-./:", "A"])("mode packing of %p", (text) => {
    const d = decodeMatrix(encode([autoSegment(text)], { ec: "M" }).matrix);
    expect(d.ok && d.text).toBe(text);
  });
});

describe("message parser", () => {
  // Readers stop at the terminator; bits after it are padding and must not be read as content.
  test("stops at the terminator even when non-zero bits follow", () => {
    expect(parseMessage(new Uint8Array([0x40, 0x14, 0x10, 0xff, 0xff]), 1)).toEqual({ ok: true, text: "A" });
  });
  // An undefined mode indicator (here 1100) is a decode failure, which is what the cover-forced header produces.
  test("rejects an undefined mode indicator", () => {
    expect(parseMessage(new Uint8Array([0xc0, 0x00]), 1).ok).toBe(false);
  });
});

describe("segments", () => {
  // The fewest bits, without changing the text: upper-case letters, digits and " $%*+-./:" pack 2 in 11 bits,
  // digits 3 in 10; lower case needs byte mode. A short run inside another mode is not worth a header.
  test.each([
    ["claude.ai", [["byte", "claude.ai"]]],
    ["CLAUDE.AI", [["alphanumeric", "CLAUDE.AI"]]],
    ["HTTPS://CLAUDE.AI/abc", [["alphanumeric", "HTTPS://CLAUDE.AI/"], ["byte", "abc"]]],
    ["x.com/1234567890123", [["byte", "x.com/"], ["numeric", "1234567890123"]]],
    ["a12b", [["byte", "a12b"]]],
    ["", [["numeric", ""]]],
  ])("%p", (text, expected) => {
    expect(optimalSegments(text, 9).map((s) => [s.mode, s.text])).toEqual(expected);
  });
});

describe("mixed segments", () => {
  // A split stream (alphanumeric then byte, byte then numeric) decodes back to the same text.
  test.each(["HTTPS://CLAUDE.AI/abc", "x.com/1234567890123"])("%p round-trips", (text) => {
    const d = decodeMatrix(encode(optimalSegments(text, 2), { ec: "M", version: 2 }).matrix);
    expect(d.ok && d.text).toBe(text);
  });
});
