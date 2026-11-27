// Vocabulary shared by the public functions: corners, the result / failure values and the option schemas.

import * as v from "valibot";
import { EC_LEVELS, MAX_VERSION } from "../qr/tables.ts";
import { COVERED_CORNER_NAMES, type CoveredCorner, defaultCoverSize, MIN_COVER_SIZE, maxCoverSize, QUAD_VERSIONS } from "../quad/geometry.ts";

/** A corner of the symbol; the content of a corner is what a reader shows while that corner is covered. */
export type Corner = CoveredCorner;

/** The corners in the order contents are assigned to them (1 content: 1111, 2: 1212, 3: 1231, 4: 1234). */
export const CORNERS: readonly Corner[] = COVERED_CORNER_NAMES;

/** Builds a per-corner record from a function of the corner and its position in CORNERS. */
export function byCorner<T>(f: (corner: Corner, index: number) => T): Record<Corner, T> {
  return { "bottom-right": f("bottom-right", 0), "top-right": f("top-right", 1), "top-left": f("top-left", 2), "bottom-left": f("bottom-left", 3) };
}

/**
 * Versions a quad symbol can have: 2-20 except those where the four frames' alignment patterns do not land on the
 * same modules (15, 16, 18, 19). Version 1 has too few free modules; the tables stop at 20.
 */
export const SUPPORTED_VERSIONS: readonly number[] = QUAD_VERSIONS;

/** "2-14, 17, 20": the supported versions as runs. */
export const VERSION_RANGE = QUAD_VERSIONS.reduce<number[][]>((runs, x) => {
  const last = runs.at(-1);
  if (last !== undefined && last.at(-1) === x - 1) last.push(x);
  else runs.push([x]);
  return runs;
}, [])
  .map((run) => (run.length > 1 ? `${run[0]}-${run.at(-1)}` : `${run[0]}`))
  .join(", ");

/**
 * Failure of generate / capacity.
 * - invalid-contents: contents are not 1-4 strings or one string per corner
 * - invalid-option: an option is out of range
 * - no-symbol: no symbol carries the contents (at the given version, or at any supported version)
 */
export type QuadError = { kind: "invalid-contents" | "invalid-option" | "no-symbol"; message: string };
export type Result<T> = { ok: true; value: T } | { ok: false; error: QuadError };

export const VersionOptionSchema = v.pipe(
  v.number("version must be a number"),
  v.integer("version must be an integer"),
  v.minValue(2, `version must be one of ${VERSION_RANGE} (version 1 has too few free modules for a quad symbol)`),
  v.maxValue(MAX_VERSION, `version must be one of ${VERSION_RANGE} (the tables stop at version ${MAX_VERSION})`),
  v.check((x) => x < 2 || x > MAX_VERSION || QUAD_VERSIONS.includes(x), `version must be one of ${VERSION_RANGE} (at the others the four frames' alignment patterns do not line up)`),
);

/** Options shared by generate and capacity. */
export const SharedOptionsEntries = {
  /**
   * Side in modules of the square a finger covers at a corner (default: 30% of the symbol's side, at least 8).
   * Nothing is assumed about what the reader sees there.
   */
  coverSize: v.optional(v.pipe(v.number("coverSize must be a number"), v.integer("coverSize must be an integer"), v.minValue(MIN_COVER_SIZE, `coverSize must be ${MIN_COVER_SIZE} or more (the finder and its separator)`))),
  /** Codewords per block of correction capacity kept free for printing and camera noise (default 0). */
  margin: v.optional(v.pipe(v.number("margin must be a number"), v.integer("margin must be an integer"), v.minValue(0, "margin must be 0 or more"))),
  /** EC levels the frames may use (default all; the search takes the cheapest that works). */
  ec: v.optional(v.pipe(v.array(v.picklist(EC_LEVELS, "ec levels are L, M, Q and H"), "ec must be an array of levels"), v.minLength(1, "ec needs at least one level"))),
};

/** The issue messages, each once (the schemas above carry messages that name the option). */
export function issueMessage(issues: readonly v.BaseIssue<unknown>[]): string {
  return [...new Set(issues.map((i) => i.message))].join("; ");
}

export function invalidOption(issues: readonly v.BaseIssue<unknown>[]): { ok: false; error: QuadError } {
  return { ok: false, error: { kind: "invalid-option", message: issueMessage(issues) } };
}

/**
 * The cover size used at a version: the given one, or the default of the version. Undefined when the given size
 * hides more than the corner (it would reach the frame's other finders, timing or info copies).
 */
export function coverSizeAt(version: number, given: number | undefined): number | undefined {
  if (given === undefined) return defaultCoverSize(version);
  return given <= maxCoverSize(version) ? given : undefined;
}

export function coverSizeRangeMessage(version: number, given: number): string {
  return `coverSize ${given} is too large for version ${version} (at most ${maxCoverSize(version)}: a larger square reaches the other finders, timing or format information)`;
}
