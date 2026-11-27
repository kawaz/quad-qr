// Arithmetic in GF(256) with the QR code field polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11D).
// Addition is XOR, so every map built only from additions and multiplications by constants is GF(2)-linear on the bit level.

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);

{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
}

export function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return EXP[LOG[a] + LOG[b]];
}

export function gfDiv(a: number, b: number): number {
  if (b === 0) throw new RangeError("division by zero in GF(256)");
  if (a === 0) return 0;
  return EXP[(LOG[a] + 255 - LOG[b]) % 255];
}

export function gfPow(a: number, e: number): number {
  if (a === 0) return e === 0 ? 1 : 0;
  return EXP[(LOG[a] * e) % 255];
}

export function gfExp(e: number): number {
  return EXP[((e % 255) + 255) % 255];
}

export function gfInv(a: number): number {
  return gfDiv(1, a);
}
