// Search for a quad symbol whose four frames read as the requested contents.
//
// 1. (EC level, mask) per frame: the format / version rows depend on nothing else, so a depth-first walk over the
//    four frames with those rows alone lists the assignments whose information words fit together.
// 2. For each assignment, the error codewords E of every frame are chosen greedily (see errorCodewordsFor) and the
//    content and EC rows of all frames are added on top. Rows that contradict the system are recorded against the
//    codeword they belong to; the repair step moves those codewords into E (exchanging them for unrequested members
//    of the same block when the block is full) and solves again.

import { blockDataOffsets, type StreamSlot, streamSlots } from "../qr/codewords.ts";
import type { Matrix } from "../qr/encode.ts";
import { contentBits, optimalSegments, type Segment } from "../qr/segments.ts";
import { blockLayout, EC_LEVELS, type EcLevel } from "../qr/tables.ts";
import { defaultCoverSize, FRAME_COUNT, inCover, quadGeometry } from "./geometry.ts";
import type { Gf2System } from "./gf2.ts";
import { type CoverModel, DEFAULT_INFO_COPIES, type FrameConfig, frameView, type InfoCopies, type InfoEquations, type Labeled, NEAR_COPY_MISMATCHES, QuadModel, wrongInfoCopies } from "./model.ts";

/**
 * Which codewords a frame lets Reed-Solomon correct instead of satisfying them exactly.
 * - none: every codeword must read exactly (the error-free formulation; never holds with the "any" cover fill)
 * - cover: the codewords with bits under the covered corner (all of them with the "any" fill, those carrying
 *   content first with "white"), as far as the block capacity allows; every other codeword reads exactly
 * - max: up to the block capacity minus the margin, chosen by ErrorOrder, then improved by the repair step
 */
export type ErrorPolicy = "none" | "cover" | "max";

/**
 * How max fills E after the mandatory codewords (content codewords with a contested bit, see codewordPressure).
 * - tail: codewords with constant bits, then EC codewords from the end of each block
 * - pressure: codewords by the number of bits other frames also constrain, then EC codewords from the end
 */
export type ErrorOrder = "tail" | "pressure";

export type SearchOptions = {
  version: number;
  contents: readonly string[];
  ecLevels?: readonly EcLevel[];
  masks?: readonly number[];
  /** All four frames use one EC level (their masks may still differ). */
  sharedEc?: boolean;
  errorPolicy: ErrorPolicy;
  errorOrder?: ErrorOrder;
  /** Codewords per block kept out of E under max (reader margin for printing and camera noise). */
  margin?: number;
  /** The covered corner (default: defaultCoverSize(version), fill any). */
  cover?: CoverModel;
  info?: InfoCopies;
  /** Repair rounds per assignment under max (0 keeps the greedy E). */
  repairRounds?: number;
  /** Assignments (EC level and mask of the four frames) tried, cheapest first. */
  maxAssignments?: number;
  /** Seed for the free variables of the solution. */
  seed?: number;
  /** Called after every solve attempt (for measurements). */
  onAttempt?: (attempt: AttemptTrace) => void;
};

/** contradictingCodewords[k]: stream codeword of frame k -> contradicting rows charged to it. */
export type AttemptTrace = { assignment: Assignment; round: number; contradictions: number; labels: Map<string, number>; errorCodewords: number[][]; contradictingCodewords: Array<Map<number, number>> };

export type FrameChoice = FrameConfig & { segments: Segment[] };
export type Assignment = ReadonlyArray<{ ec: EcLevel; mask: number }>;

export type SearchResult =
  | {
      ok: true;
      matrix: Matrix;
      cover: CoverModel;
      frames: FrameChoice[];
      rank: number;
      nVars: number;
      assignmentsTried: number;
      repairRounds: number;
      /** Dropped rows of each near copy, per frame (all copies of the frame summed). */
      infoMismatches: number[];
    }
  | { ok: false; reason: string; assignmentsTried: number; conflicts: Map<string, number> };

/** Stream codewords of the version that have at least one bit under the frame's covered corner. */
export function coverCodewords(version: number, coverSize: number): number[] {
  const { size, layout } = quadGeometry(version, coverSize);
  const set = new Set<number>();
  layout.bitCell.forEach((cell, b) => {
    if (inCover(size, coverSize, Math.floor(cell / size), cell % size)) set.add(b >>> 3);
  });
  return [...set].sort((a, b) => a - b);
}

/** Largest number of covered codewords in one block of the EC level. */
export function coveredPerBlock(version: number, ec: EcLevel, coverSize: number): number {
  const slots = streamSlots(blockLayout(version, ec));
  const per = new Map<number, number>();
  for (const i of coverCodewords(version, coverSize)) {
    const b = slots[i]?.block ?? -1;
    per.set(b, (per.get(b) ?? 0) + 1);
  }
  return Math.max(0, ...per.values());
}

/**
 * Per stream codeword of frame k: bits read as constants, content bits that disagree with those constants
 * (QuadModel.constantMismatches), and bits on cells other frames constrain.
 */
export type CodewordPressure = { constant: number[]; mismatched: number[]; contested: number[] };

/**
 * constant: bits the frame reads as a constant (covered corner, or a cell M fixes for another frame's timing).
 * contested: bits on a cell that another frame constrains on its own: a cell of one of its (exact or near) info
 * copies, or a cell that carries one of its first contentBitsOf[j] message bits.
 */
export function codewordPressure(model: QuadModel, k: number, ecOf: readonly EcLevel[], mask: number, contents: ReadonlyArray<readonly number[]>): CodewordPressure {
  const contentBitsOf = contents.map((c) => c.length);
  const { size, layout, fixed, frameCell } = model.geo;
  const n2 = size * size;
  const claimed = new Uint8Array(n2);
  const copies: Array<[readonly [string, string], [number[], number[]]]> = [[model.options.info.format, layout.formatCells]];
  if (model.version >= 7) copies.push([model.options.info.version, layout.versionCells]);
  for (let j = 0; j < FRAME_COUNT; j++) {
    if (j === k) continue;
    const map = frameCell[j];
    if (map === undefined) continue;
    for (const [modes, cells] of copies) {
      modes.forEach((mode, c) => {
        if (mode !== "free") for (const f of cells[c] ?? []) claimed[map[f] ?? 0] = 1;
      });
    }
    const ecj = ecOf[j];
    const stream = ecj === undefined ? [] : messageToStream(blockLayout(model.version, ecj));
    const len = Math.min(contentBitsOf[j] ?? 0, stream.length * 8);
    for (let q = 0; q < len; q++) {
      const i = stream[q >>> 3] ?? 0;
      claimed[map[layout.bitCell[i * 8 + (q & 7)] ?? 0] ?? 0] = 1;
    }
  }
  const ec = ecOf[k];
  if (ec === undefined) throw new RangeError(`frame ${k} has no EC level`);
  const total = blockLayout(model.version, ec).totalCodewords;
  const constant = new Array<number>(total).fill(0);
  const contested = new Array<number>(total).fill(0);
  const map = frameCell[k];
  layout.bitCell.forEach((f, b) => {
    const i = b >>> 3;
    if (i >= total) return;
    const m = map?.[f] ?? 0;
    if (model.covered(f) || (fixed[m] ?? -1) !== -1) constant[i] = (constant[i] ?? 0) + 1;
    else if (claimed[m] === 1) contested[i] = (contested[i] ?? 0) + 1;
  });
  return { constant, mismatched: model.constantMismatches(k, ec, mask, contents[k] ?? []), contested };
}

/** Stream index of each message codeword (data codewords in block order). */
function messageToStream(bl: ReturnType<typeof blockLayout>): number[] {
  const offsets = blockDataOffsets(bl);
  const out = new Array<number>(bl.totalData).fill(0);
  streamSlots(bl).forEach((s, i) => {
    if (s.kind === "data") out[(offsets[s.block] ?? 0) + s.indexInBlock] = i;
  });
  return out;
}

function carriesContent(slot: StreamSlot | undefined, offsets: readonly number[], contentLength: number): boolean {
  if (slot === undefined || slot.kind !== "data") return false;
  return ((offsets[slot.block] ?? 0) + slot.indexInBlock) * 8 < contentLength;
}

/**
 * E of one frame before repair, and its mandatory part (content codewords whose bits disagree with constants the
 * frame reads: the repair step never gives them up). Undefined when a mandatory codeword does not fit the block
 * capacity.
 */
export function errorCodewordsFor(
  version: number,
  ec: EcLevel,
  contentLength: number,
  policy: ErrorPolicy,
  margin: number,
  pressure: CodewordPressure,
  order: ErrorOrder,
  cover: CoverModel,
): { codewords: number[]; mandatory: number[] } | undefined {
  const covered = coverCodewords(version, cover.size);
  if (policy === "none") return cover.fill === "any" && covered.length > 0 ? undefined : { codewords: [], mandatory: [] };
  const bl = blockLayout(version, ec);
  const slots = streamSlots(bl);
  const offsets = blockDataOffsets(bl);
  const cap = Math.floor(bl.ecPerBlock / 2) - (policy === "max" ? margin : 0);
  const used = new Array<number>(bl.dataPerBlock.length).fill(0);
  const chosen: number[] = [];
  const take = (i: number): boolean => {
    const s = slots[i];
    if (s === undefined || (used[s.block] ?? 0) >= cap || chosen.includes(i)) return false;
    used[s.block] = (used[s.block] ?? 0) + 1;
    chosen.push(i);
    return true;
  };
  const content = (i: number): boolean => carriesContent(slots[i], offsets, contentLength);
  // With the "any" fill every covered codeword must be corrected; with "white" only those whose content disagrees.
  if (cover.fill === "any") for (const i of covered) if (!take(i)) return undefined;
  if (policy === "cover") {
    for (const i of covered.filter(content)) if (!chosen.includes(i) && !take(i)) return undefined;
    const mandatory = chosen.slice();
    for (const i of covered) take(i);
    return { codewords: chosen, mandatory };
  }
  const all = slots.map((_, i) => i);
  const hit = (i: number): number => (pressure.constant[i] ?? 0) + (pressure.contested[i] ?? 0);
  for (const i of all.filter((i) => (pressure.mismatched[i] ?? 0) > 0)) if (!chosen.includes(i) && !take(i)) return undefined;
  const mandatory = chosen.slice();
  const ecFromEnd = all.filter((i) => slots[i]?.kind === "ec").reverse();
  if (order === "tail") {
    for (const i of all.filter((i) => (pressure.constant[i] ?? 0) > 0)) take(i);
  } else {
    const ranked = all.filter((i) => hit(i) > 0).sort((a, b) => hit(b) - hit(a) || b - a);
    for (const i of ranked) take(i);
  }
  for (const i of ecFromEnd) take(i);
  return { codewords: chosen, mandatory };
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Number of equations a frame leaves on M for its EC rows: 8 per EC-protected codeword not in E. */
export function ecEquationCount(version: number, ec: EcLevel, margin: number): number {
  const bl = blockLayout(version, ec);
  return 8 * bl.dataPerBlock.length * (bl.ecPerBlock - Math.max(0, Math.floor(bl.ecPerBlock / 2) - margin));
}

/** Adds the soft rows of the given frames to a clone; undefined when some copy needs more than the tolerance. */
function addSoft(sys: Gf2System, infos: readonly InfoEquations[]): { sys: Gf2System; mismatches: number[] } | undefined {
  const branch = sys.clone();
  const mismatches: number[] = [];
  for (const info of infos) {
    let total = 0;
    for (const copy of info.soft) {
      let miss = 0;
      for (const eq of copy) if (branch.add(eq.row.slice()) === "inconsistent") miss++;
      if (miss > NEAR_COPY_MISMATCHES) return undefined;
      total += miss;
    }
    mismatches.push(total);
  }
  return { sys: branch, mismatches };
}

type InfoCandidate = { ec: EcLevel; mask: number; info: InfoEquations };
export type InfoSolution = { assignment: InfoCandidate[]; sys: Gf2System; mismatches: number[] };

/**
 * Assignments whose exact info rows are consistent and whose near copies stay within tolerance. Frames 1-3 try
 * frame 0's (EC, mask) first: neighbouring frames overlay each other's format copies, so equal words fit best.
 */
export function infoAssignments(model: QuadModel, ecLevels: readonly EcLevel[], masks: readonly number[], sharedEc: boolean, limit: number, conflicts: Map<string, number>): InfoSolution[] {
  const perFrame: InfoCandidate[][] = [];
  for (let k = 0; k < FRAME_COUNT; k++) perFrame.push(ecLevels.flatMap((ec) => masks.map((mask) => ({ ec, mask, info: model.infoEquations(k, ec, mask) }))));
  const out: InfoSolution[] = [];
  const chosen: InfoCandidate[] = [];
  let visits = 0;
  const walk = (sys: Gf2System, k: number): void => {
    if (out.length >= limit || visits > 200_000) return;
    if (k === FRAME_COUNT) {
      const soft = addSoft(sys, chosen.map((c) => c.info));
      if (soft !== undefined) out.push({ assignment: chosen.slice(), sys: soft.sys, mismatches: soft.mismatches });
      return;
    }
    const first = chosen[0];
    const list = (perFrame[k] ?? []).filter((c) => !sharedEc || first === undefined || c.ec === first.ec);
    const ordered = first === undefined ? list : [...list.filter((c) => c.ec === first.ec && c.mask === first.mask), ...list.filter((c) => c.ec !== first.ec || c.mask !== first.mask)];
    for (const cand of ordered) {
      visits++;
      const branch = sys.clone();
      const bad = cand.info.exact.find((eq) => branch.add(eq.row.slice()) === "inconsistent");
      if (bad !== undefined) {
        const key = bad.label.replace(/^frame \d+ /, "").replace(/bit \d+$/, "bit *");
        conflicts.set(key, (conflicts.get(key) ?? 0) + 1);
        continue;
      }
      chosen[k] = cand;
      if (addSoft(branch, chosen.slice(0, k + 1).map((c) => c.info)) === undefined) {
        conflicts.set("near copy beyond tolerance", (conflicts.get("near copy beyond tolerance") ?? 0) + 1);
        continue;
      }
      walk(branch, k + 1);
      if (out.length >= limit) return;
    }
    chosen.length = k;
  };
  walk(model.newSystem(), 0);
  return out;
}

/** A content bit of one frame that contradicts a content bit another frame put on the same cell of M. */
type Collision = { frame: number; owner: number; other: { frame: number; owner: number } };
type DataAttempt =
  | { ok: true; sys: Gf2System }
  | { ok: false; conflicts: Array<Map<number, number>>; collisions: Collision[]; labels: Map<string, number>; count: number };

/** The only variable of a row, or -1 when the row has none or several. */
function singleVar(row: Uint32Array, nVars: number): number {
  let found = -1;
  for (let w = 0; w <= nVars >>> 5; w++) {
    let word = row[w] ?? 0;
    if (w === nVars >>> 5) word &= (1 << (nVars & 31)) - 1;
    while (word !== 0) {
      const low = word & -word;
      if (found !== -1) return -1;
      found = (w << 5) + (31 - Math.clz32(low));
      word ^= low;
    }
  }
  return found;
}

/**
 * Adds content rows of all frames, then EC rows of all frames, starting each part at frame `first`. A content row
 * that contradicts another frame's content bit on the same cell is reported as a collision (either frame may give
 * its codeword up to RS); any other contradicting row is charged to its own codeword.
 */
function addData(base: Gf2System, rows: ReadonlyArray<{ content: Labeled[]; ec: Labeled[] }>, first: number): DataAttempt {
  const sys = base.clone();
  const conflicts = rows.map(() => new Map<number, number>());
  const collisions: Collision[] = [];
  const claims = new Map<number, { frame: number; owner: number }>();
  const labels = new Map<string, number>();
  let count = 0;
  for (const part of ["content", "ec"] as const) {
    rows.forEach((_, j) => {
      const k = (j + first) % rows.length;
      const r = rows[k];
      if (r === undefined) return;
      for (const eq of r[part]) {
        const v = part === "content" ? singleVar(eq.row, sys.nVars) : -1;
        if (sys.add(eq.row.slice()) !== "inconsistent") {
          if (v >= 0 && !claims.has(v)) claims.set(v, { frame: k, owner: eq.owner });
          continue;
        }
        count++;
        const key = eq.label.replace(/^frame \d+ /, "").replace(/bit \d+$/, "bit *").replace(/codeword \d+/, "codeword *");
        labels.set(key, (labels.get(key) ?? 0) + 1);
        const other = v >= 0 ? claims.get(v) : undefined;
        if (other !== undefined && other.frame !== k) {
          collisions.push({ frame: k, owner: eq.owner, other });
          continue;
        }
        const m = conflicts[k];
        m?.set(eq.owner, (m.get(eq.owner) ?? 0) + 1);
      }
    });
  }
  return count === 0 ? { ok: true, sys } : { ok: false, conflicts, collisions, labels, count };
}

/**
 * Charges each collision to the side whose block has more room left (capacity minus pinned members), so a
 * cell two frames fight over costs one error codeword instead of two.
 */
function chargeCollisions(version: number, ecOf: readonly EcLevel[], margin: number, attempt: Extract<DataAttempt, { ok: false }>, pinned: ReadonlyArray<ReadonlySet<number>>): void {
  const room = (frame: number, owner: number): number => {
    const ec = ecOf[frame];
    if (ec === undefined) return -1;
    const bl = blockLayout(version, ec);
    const slots = streamSlots(bl);
    const block = slots[owner]?.block;
    const charged = [...(pinned[frame] ?? []), ...(attempt.conflicts[frame]?.keys() ?? [])].filter((i) => slots[i]?.block === block);
    return Math.floor(bl.ecPerBlock / 2) - margin - new Set(charged).size;
  };
  for (const c of attempt.collisions) {
    const mine = attempt.conflicts[c.frame];
    const theirs = attempt.conflicts[c.other.frame];
    if (mine?.has(c.owner) || theirs?.has(c.other.owner)) continue;
    const side = room(c.frame, c.owner) >= room(c.other.frame, c.other.owner) ? { m: mine, owner: c.owner } : { m: theirs, owner: c.other.owner };
    side.m?.set(side.owner, (side.m.get(side.owner) ?? 0) + 1);
  }
}

const COUNT_SLACK = 64;

export function searchQuad(opts: SearchOptions): SearchResult {
  if (opts.contents.length !== FRAME_COUNT) throw new RangeError(`need ${FRAME_COUNT} contents, got ${opts.contents.length}`);
  const margin = opts.margin ?? 0;
  const order = opts.errorOrder ?? "pressure";
  const repairRounds = opts.errorPolicy === "max" ? (opts.repairRounds ?? 8) : 0;
  const masks = opts.masks ?? [0, 1, 2, 3, 4, 5, 6, 7];
  const segments = opts.contents.map((c) => optimalSegments(c, opts.version));
  const cover = opts.cover ?? { size: defaultCoverSize(opts.version), fill: "any" };
  const conflicts = new Map<string, number>();
  // An EC level whose blocks cannot correct every covered codeword (any fill) has no solution at all.
  const coverFits = (ec: EcLevel): boolean => cover.fill !== "any" || coveredPerBlock(opts.version, ec, cover.size) <= Math.floor(blockLayout(opts.version, ec).ecPerBlock / 2) - margin;
  // Cheapest EC level first: fewest equations left on M per frame.
  const ecLevels = [...(opts.ecLevels ?? EC_LEVELS)]
    .filter((ec) => segments.every((s) => contentBits(s, opts.version, blockLayout(opts.version, ec).totalData * 8) !== undefined))
    .filter((ec) => coverFits(ec) || (conflicts.set(`${ec}: covered codewords over block capacity`, 1), false))
    .sort((a, b) => ecEquationCount(opts.version, a, margin) - ecEquationCount(opts.version, b, margin));
  if (ecLevels.length === 0) return { ok: false, reason: conflicts.size > 0 ? "covered codewords exceed the correction capacity of every EC level" : "content too long for every EC level", assignmentsTried: 0, conflicts };
  // Counting bound per level, before any elimination: one frame at this level and three at the cheapest leave
  // their EC equations and content bits on M's free cells. A level beyond it cannot be used by any frame; dropping
  // it also keeps its error-codeword variables out of the system (the high levels have the most).
  const geo = quadGeometry(opts.version, cover.size);
  const freeCells = geo.fixed.reduce((n, x) => n + (x === -1 ? 1 : 0), 0);
  const contentTotal = segments.reduce((n, s) => n + (contentBits(s, opts.version, Number.MAX_SAFE_INTEGER)?.length ?? 0), 0);
  const cheapest = ecLevels[0] ?? "L";
  const usable = ecLevels.filter((ec) => ecEquationCount(opts.version, ec, margin) + (FRAME_COUNT - 1) * ecEquationCount(opts.version, cheapest, margin) + contentTotal <= freeCells + COUNT_SLACK);
  if (usable.length === 0) return { ok: false, reason: "over the counting bound at every EC level", assignmentsTried: 0, conflicts };
  ecLevels.splice(0, ecLevels.length, ...usable);
  const budget = Math.max(0, ...ecLevels.map((ec) => blockLayout(opts.version, ec).dataPerBlock.length * Math.floor(blockLayout(opts.version, ec).ecPerBlock / 2)));
  const model = new QuadModel(opts.version, { info: opts.info ?? DEFAULT_INFO_COPIES, cover, errorCodewordBudget: budget });

  const infos = infoAssignments(model, ecLevels, masks, opts.sharedEc ?? false, opts.maxAssignments ?? 16, conflicts);
  infos.sort((a, b) => cost(a) - cost(b));
  function cost(s: InfoSolution): number {
    return s.assignment.reduce((acc, c) => acc + ecEquationCount(opts.version, c.ec, margin), 0) * 4 + s.mismatches.reduce((x, y) => x + y, 0);
  }
  if (infos.length === 0) return { ok: false, reason: "no (EC level, mask) assignment fits the format / version copies", assignmentsTried: 0, conflicts };

  let tried = 0;
  for (const sol of infos) {
    tried++;
    const content = sol.assignment.map((c, k) => contentBits(segments[k] ?? [], opts.version, blockLayout(opts.version, c.ec).totalData * 8) ?? []);
    const lengths = content.map((c) => c.length);
    const ecOf = sol.assignment.map((c) => c.ec);
    const pressure = sol.assignment.map((c, k) => codewordPressure(model, k, ecOf, c.mask, content));
    const errors = sol.assignment.map((c, k) => errorCodewordsFor(opts.version, c.ec, lengths[k] ?? 0, opts.errorPolicy, margin, pressure[k] ?? { constant: [], mismatched: [], contested: [] }, order, cover));
    if (errors.some((e) => e === undefined)) {
      conflicts.set("mandatory error codewords over block capacity", (conflicts.get("mandatory error codewords over block capacity") ?? 0) + 1);
      continue;
    }
    const sets = errors.map((e) => e?.codewords ?? []);
    // Counting bound: every frame leaves 8 equations per EC-protected codeword outside E plus its content bits on
    // M, and M has nVars cells beyond what the info rows took. COUNT_SLACK covers content bits that land on
    // constants and happen to agree (measured: up to 16 bits over at version 9).
    const needed = sol.assignment.reduce((acc, c, k) => {
      const bl = blockLayout(opts.version, c.ec);
      return acc + 8 * (bl.dataPerBlock.length * bl.ecPerBlock - (sets[k]?.length ?? 0)) + (lengths[k] ?? 0);
    }, 0);
    if (needed > model.varCell.length - sol.sys.rank + COUNT_SLACK) {
      conflicts.set("over the counting bound", (conflicts.get("over the counting bound") ?? 0) + 1);
      continue;
    }
    const mandatory = errors.map((e) => new Set(e?.mandatory ?? []));
    let best = Number.POSITIVE_INFINITY;
    let stale = 0;
    for (let round = 0; round <= repairRounds; round++) {
      const frames: FrameChoice[] = sol.assignment.map((c, k) => ({ ec: c.ec, mask: c.mask, errorCodewords: sets[k] ?? [], content: content[k] ?? [], segments: segments[k] ?? [] }));
      const attempt = addData(sol.sys, frames.map((f, k) => model.dataEquations(k, f)), round % FRAME_COUNT);
      opts.onAttempt?.({ assignment: sol.assignment, round, contradictions: attempt.ok ? 0 : attempt.count, labels: attempt.ok ? new Map() : attempt.labels, errorCodewords: sets.map((e) => e.slice()), contradictingCodewords: attempt.ok ? [] : attempt.conflicts });
      if (attempt.ok) {
        // A free info copy is whatever the other frames leave there; redraw the unconstrained cells until no copy
        // reads as a wrong word.
        for (let s = 0; s < 16; s++) {
          const rand = mulberry32((opts.seed ?? 1) + s);
          const matrix = model.materialize(attempt.sys.solve(() => (rand() < 0.5 ? 0 : 1)));
          if (frames.some((f, k) => wrongInfoCopies(frameView(matrix, k, cover.size), f.ec, f.mask).length > 0)) continue;
          return { ok: true, matrix, cover, frames, rank: attempt.sys.rank, nVars: model.nVars, assignmentsTried: tried, repairRounds: round, infoMismatches: sol.mismatches };
        }
        conflicts.set("free info copy reads as a wrong word", (conflicts.get("free info copy reads as a wrong word") ?? 0) + 1);
        break;
      }
      if (round === repairRounds) {
        for (const [key, n] of attempt.labels) conflicts.set(key, (conflicts.get(key) ?? 0) + n);
        break;
      }
      if (attempt.count < best) {
        best = attempt.count;
        stale = 0;
      } else if (++stale >= 2) {
        for (const [key, n] of attempt.labels) conflicts.set(key, (conflicts.get(key) ?? 0) + n);
        break;
      }
      chargeCollisions(opts.version, ecOf, margin, attempt, mandatory);
      // Codewords that once contradicted stay pinned in E, so the exchange never cycles back to them.
      attempt.conflicts.forEach((m, k) => {
        for (const cw of m.keys()) mandatory[k]?.add(cw);
      });
      const changed = sol.assignment.map((c, k) => repair(opts.version, c.ec, margin, sets[k] ?? [], attempt.conflicts[k] ?? new Map(), mandatory[k] ?? new Set(), pressure[k]));
      if (!changed.some((x) => x)) {
        for (const [key, n] of attempt.labels) conflicts.set(key, (conflicts.get(key) ?? 0) + n);
        break;
      }
    }
  }
  return { ok: false, reason: "no assignment is consistent with the contents", assignmentsTried: tried, conflicts };
}

/**
 * Moves the codewords that produced contradicting rows into E (in place). A full block gives up its member with the
 * fewest pressured bits that neither produced a contradiction nor is mandatory. Returns whether E changed.
 */
function repair(version: number, ec: EcLevel, margin: number, set: number[], hits: Map<number, number>, mandatory: ReadonlySet<number>, pressure: CodewordPressure | undefined): boolean {
  const bl = blockLayout(version, ec);
  const slots = streamSlots(bl);
  const cap = Math.floor(bl.ecPerBlock / 2) - margin;
  const score = (i: number): number => (pressure?.constant[i] ?? 0) + (pressure?.contested[i] ?? 0);
  let changed = false;
  for (const [cw] of [...hits].sort((a, b) => b[1] - a[1])) {
    if (cw < 0 || set.includes(cw)) continue;
    // cw itself is pinned in `mandatory` by the caller; the member given up must be neither pinned nor cw.
    const block = slots[cw]?.block;
    if (block === undefined) continue;
    const members = set.filter((i) => slots[i]?.block === block);
    if (members.length >= cap) {
      const removable = members.filter((i) => !mandatory.has(i) && !hits.has(i)).sort((a, b) => score(a) - score(b));
      const out = removable[0];
      if (out === undefined) continue;
      set.splice(set.indexOf(out), 1);
    }
    set.push(cw);
    changed = true;
  }
  return changed;
}
