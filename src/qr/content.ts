// The bits a reader needs from a content: one byte-mode segment and the terminator. Contents are URLs with a scheme
// in ordinary case, which byte mode carries as they are (docs/decisions/DR-0009-symbol-construction.md).

const BYTE_MODE = 0b0100;
/** Character count bits of byte mode, versions 1-9. */
const COUNT_BITS = 8;

/**
 * Mode indicator, byte count, the UTF-8 bytes and the terminator (shortened when the capacity runs out); undefined
 * when the content does not fit. Padding after these bits is skipped by readers, so the quad solver leaves it free.
 */
export function contentBits(text: string, capacityBits: number): number[] | undefined {
  const bytes = new TextEncoder().encode(text);
  const bits: number[] = [];
  const push = (value: number, width: number): void => {
    for (let i = width - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  push(BYTE_MODE, 4);
  push(bytes.length, COUNT_BITS);
  for (const b of bytes) push(b, 8);
  if (bytes.length >= 1 << COUNT_BITS || bits.length > capacityBits) return undefined;
  push(0, Math.min(4, capacityBits - bits.length));
  return bits;
}
