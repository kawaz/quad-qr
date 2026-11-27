// Vocabulary shared by the public functions: corners, the result / failure values and the option schemas.

import * as v from "valibot";
import { EC_LEVELS } from "../qr/tables.ts";
import { COVERED_CORNER_NAMES, type CoveredCorner, coverScaleLimit, DEFAULT_COVER_SCALE, MIN_COVER_SCALE, QUAD_MAX_VERSION, QUAD_VERSIONS } from "../quad/geometry.ts";

/** A corner of the symbol; the content of a corner is what a reader shows while that corner is covered. */
export type Corner = CoveredCorner;

/** The corners in the order contents are assigned to them (1 content: 1111, 2: 1212, 3: 1231, 4: 1234). */
export const CORNERS: readonly Corner[] = COVERED_CORNER_NAMES;

/** Builds a per-corner record from a function of the corner and its position in CORNERS. */
export function byCorner<T>(f: (corner: Corner, index: number) => T): Record<Corner, T> {
  return { "bottom-right": f("bottom-right", 0), "top-right": f("top-right", 1), "top-left": f("top-left", 2), "bottom-left": f("bottom-left", 3) };
}

/** Versions a quad symbol can have: 2-10. Version 1 has too few free modules. */
export const SUPPORTED_VERSIONS: readonly number[] = QUAD_VERSIONS;

/** "2-10": the supported versions. */
export const VERSION_RANGE = `${QUAD_VERSIONS[0]}-${QUAD_VERSIONS.at(-1)}`;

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
  v.minValue(2, `version must be ${VERSION_RANGE} (version 1 has too few free modules for a quad symbol)`),
  v.maxValue(QUAD_MAX_VERSION, `version must be ${VERSION_RANGE}`),
);

/** Options shared by generate and capacity. */
export const SharedOptionsEntries = {
  /**
   * How large the fingertip is that covers a corner: a disc on the corner's finder whose diameter is coverScale times
   * the finder's diagonal (7 x sqrt 2 modules), the same number of modules at every version. Every module the disc
   * touches is hidden, and nothing is assumed about what the reader sees there. Default 1.3 (12.9 modules across).
   */
  coverScale: v.optional(v.pipe(v.number("coverScale must be a number"), v.finite("coverScale must be a finite number"), v.minValue(MIN_COVER_SCALE, `coverScale must be ${MIN_COVER_SCALE} or more (the disc has to hide the whole finder)`))),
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

/** The cover scale used: the given one or DEFAULT_COVER_SCALE. */
export function coverScaleOf(given: number | undefined): number {
  return given ?? DEFAULT_COVER_SCALE;
}

/** Whether a disc of this scale stays inside the corner at the version (off the frame's other patterns). */
export function coverFits(version: number, scale: number): boolean {
  return scale < coverScaleLimit(version);
}

export function coverScaleRangeMessage(version: number, scale: number): string {
  return `coverScale ${scale} is too large for version ${version} (at most ${Math.floor(coverScaleLimit(version) * 100) / 100}: a larger disc reaches the other finders, timing or format information)`;
}
