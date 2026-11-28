// Incremental Gaussian elimination over GF(2) with bit-packed rows.
// A row is sum(x_i for set bits i < nVars) + c = 0, where bit nVars holds c.

export type AddResult = "pivot" | "redundant" | "inconsistent";

export class Gf2System {
  readonly nVars: number;
  readonly words: number;
  private pivots: Array<Uint32Array | undefined>;
  private pivotCols: number[];

  constructor(nVars: number) {
    this.nVars = nVars;
    this.words = (nVars >>> 5) + 1;
    this.pivots = Array.from({ length: nVars });
    this.pivotCols = [];
  }

  newRow(): Uint32Array {
    return new Uint32Array(this.words);
  }

  /** Reduces row in place against stored pivots and stores it if it adds rank. */
  add(row: Uint32Array): AddResult {
    const lastWord = this.nVars >>> 5;
    const varMask = lastVarMask(this.nVars);
    let w = 0;
    for (;;) {
      while (w < this.words) {
        const x = w === lastWord ? (row[w] ?? 0) & varMask : (row[w] ?? 0);
        if (x !== 0) break;
        w++;
      }
      if (w >= this.words) return (((row[lastWord] ?? 0) >>> (this.nVars & 31)) & 1) !== 0 ? "inconsistent" : "redundant";
      const word = w === lastWord ? (row[w] ?? 0) & varMask : (row[w] ?? 0);
      const bit = (w << 5) + (31 - Math.clz32(word & -word));
      const pivot = this.pivots[bit];
      if (pivot === undefined) {
        this.pivots[bit] = row;
        this.pivotCols.push(bit);
        return "pivot";
      }
      for (let i = w; i < this.words; i++) row[i] = (row[i] ?? 0) ^ (pivot[i] ?? 0);
    }
  }

  /** Back-substitution; unconstrained variables take freeValue(index). */
  solve(freeValue: (index: number) => number): Uint8Array {
    const x = new Uint8Array(this.nVars);
    for (let i = 0; i < this.nVars; i++) if (this.pivots[i] === undefined) x[i] = freeValue(i) & 1;
    const cols = this.pivotCols.slice().sort((a, b) => b - a);
    for (const col of cols) {
      const row = this.pivots[col];
      if (row === undefined) continue;
      let acc = ((row[this.nVars >>> 5] ?? 0) >>> (this.nVars & 31)) & 1;
      for (let w = col >>> 5; w < this.words; w++) {
        let word = row[w] ?? 0;
        if (w === this.nVars >>> 5) word &= lastVarMask(this.nVars);
        while (word !== 0) {
          const low = word & -word;
          const j = (w << 5) + (31 - Math.clz32(low));
          if (j !== col) acc ^= x[j] ?? 0;
          word ^= low;
        }
      }
      x[col] = acc;
    }
    return x;
  }
}

function lastVarMask(nVars: number): number {
  const k = nVars & 31;
  return k === 0 ? 0 : 0xffffffff >>> (32 - k);
}

/** Toggles bit i (variable i, or the constant bit when i === nVars). */
export function flipBit(row: Uint32Array, i: number): void {
  row[i >>> 5] = (row[i >>> 5] ?? 0) ^ (1 << (i & 31));
}
