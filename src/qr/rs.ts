// GF(256) arithmetic (QR polynomial 0x11D), Reed-Solomon parity encoding, and the bit-level GF(2) parity matrix.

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
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255] ?? 0;
}

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return EXP[(LOG[a] ?? 0) + (LOG[b] ?? 0)] ?? 0;
}

const generatorCache = new Map<number, Uint8Array>();

function rsGenerator(degree: number): Uint8Array {
  const cached = generatorCache.get(degree);
  if (cached !== undefined) return cached;
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const root = EXP[i] ?? 1;
    for (let j = 0; j < poly.length; j++) {
      next[j] = (next[j] ?? 0) ^ (poly[j] ?? 0);
      next[j + 1] = (next[j + 1] ?? 0) ^ gfMul(poly[j] ?? 0, root);
    }
    poly = next;
  }
  generatorCache.set(degree, poly);
  return poly;
}

export function rsEncode(data: Uint8Array, ecLength: number): Uint8Array {
  const gen = rsGenerator(ecLength);
  const rem = new Uint8Array(ecLength);
  for (const byte of data) {
    const factor = byte ^ (rem[0] ?? 0);
    rem.copyWithin(0, 1);
    rem[ecLength - 1] = 0;
    if (factor !== 0) {
      for (let i = 0; i < ecLength; i++) rem[i] = (rem[i] ?? 0) ^ gfMul(gen[i + 1] ?? 0, factor);
    }
  }
  return rem;
}

const parityCache = new Map<string, number[][]>();

/** parity[e] = data bit indices (MSB first within codewords) whose XOR gives EC bit e of a block. */
export function parityMatrix(dataLen: number, ecLen: number): number[][] {
  const key = `${dataLen}/${ecLen}`;
  const cached = parityCache.get(key);
  if (cached !== undefined) return cached;
  const parity: number[][] = Array.from({ length: ecLen * 8 }, () => []);
  const unit = new Uint8Array(dataLen);
  for (let q = 0; q < dataLen * 8; q++) {
    unit.fill(0);
    unit[q >>> 3] = 1 << (7 - (q & 7));
    const ec = rsEncode(unit, ecLen);
    for (let e = 0; e < ecLen * 8; e++) {
      if ((((ec[e >>> 3] ?? 0) >>> (7 - (e & 7))) & 1) === 1) parity[e]?.push(q);
    }
  }
  parityCache.set(key, parity);
  return parity;
}
