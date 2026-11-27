// Incremental Gaussian elimination over GF(2) with bit-packed rows.
//
// A row is an affine equation sum(x_i for set bits i < nVars) + c = 0, where bit nVars holds c.
// Stored pivot rows are never modified after insertion, so clone() only copies the pivot table; this makes
// depth-first search over frame configurations cheap (each branch shares the parent's rows).

export type AddResult = "pivot" | "redundant" | "inconsistent";

export class Gf2System {
  readonly nVars: number;
  readonly words: number;
  private pivots: Array<Uint32Array | undefined>;
  private pivotCols: number[];

  constructor(nVars: number, pivots?: Array<Uint32Array | undefined>, pivotCols?: number[]) {
    this.nVars = nVars;
    this.words = (nVars >>> 5) + 1;
    this.pivots = pivots ?? new Array<Uint32Array | undefined>(nVars).fill(undefined);
    this.pivotCols = pivotCols ?? [];
  }

  get rank(): number {
    return this.pivotCols.length;
  }

  newRow(): Uint32Array {
    return new Uint32Array(this.words);
  }

  clone(): Gf2System {
    return new Gf2System(this.nVars, this.pivots.slice(), this.pivotCols.slice());
  }

  /** Reduces the row against the stored pivots (the row is consumed) and stores it if it adds rank. */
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

  /** One solution; variables without a pivot take freeValue(index). Callers must only call this on a consistent system. */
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

/** Mask of the variable bits inside the word that also holds the constant bit. */
function lastVarMask(nVars: number): number {
  const k = nVars & 31;
  return k === 0 ? 0 : 0xffffffff >>> (32 - k);
}

/** Toggles bit i (adds variable i, or the constant when i === nVars). */
export function flipBit(row: Uint32Array, i: number): void {
  row[i >>> 5] = (row[i >>> 5] ?? 0) ^ (1 << (i & 31));
}
