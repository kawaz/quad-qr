// The eight data mask patterns of ISO/IEC 18004 (row r, column c). A value of 1 inverts the module.

export function maskBit(mask: number, r: number, c: number): number {
  switch (mask) {
    case 0:
      return (r + c) % 2 === 0 ? 1 : 0;
    case 1:
      return r % 2 === 0 ? 1 : 0;
    case 2:
      return c % 3 === 0 ? 1 : 0;
    case 3:
      return (r + c) % 3 === 0 ? 1 : 0;
    case 4:
      return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0 ? 1 : 0;
    case 5:
      return ((r * c) % 2) + ((r * c) % 3) === 0 ? 1 : 0;
    case 6:
      return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0 ? 1 : 0;
    case 7:
      return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0 ? 1 : 0;
    default:
      throw new RangeError(`mask must be 0-7, got ${mask}`);
  }
}
