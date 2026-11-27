// generate(): contents -> quad symbol. Assigns the contents to the corners and runs the search of the core
// (docs/decisions/DR-0010-interface.md).

import * as v from "valibot";
import type { Matrix } from "../qr/layout.ts";
import { MAX_VERSION, MIN_VERSION } from "../qr/tables.ts";
import { COVERED_CORNER_NAMES, type CoveredCorner } from "../quad/geometry.ts";
import { MIN_MARGIN, searchQuad } from "../quad/search.ts";

/** A corner of the symbol; the content of a corner is what a reader shows while that corner is covered. */
export type Corner = CoveredCorner;

/** The corners in the order contents are assigned to them (1 content: 1111, 2: 1212, 3: 1231, 4: 1234). */
export const CORNERS: readonly Corner[] = COVERED_CORNER_NAMES;

/**
 * Version used when none is given: it carries URLs of up to about 29 bytes per corner with room for reading
 * (docs/decisions/DR-0009-symbol-construction.md).
 */
export const DEFAULT_VERSION = 9;
export const VERSION_RANGE = `${MIN_VERSION}-${MAX_VERSION}`;

/**
 * Failure of generate.
 * - invalid-contents: contents are not 1-4 strings
 * - invalid-option: an option is out of range
 * - no-symbol: no symbol of the version carries the contents with room for reading
 */
export type QuadError = { kind: "invalid-contents" | "invalid-option" | "no-symbol"; message: string };
export type Result<T> = { ok: true; value: T } | { ok: false; error: QuadError };

const ContentsSchema = v.pipe(v.array(v.string("every content must be a string"), "contents must be an array of 1 to 4 strings"), v.minLength(1, "give 1 to 4 contents"), v.maxLength(CORNERS.length, "give 1 to 4 contents"));

const OptionsSchema = v.object({
  /** 5-9 (default DEFAULT_VERSION). */
  version: v.optional(v.pipe(v.number("version must be a number"), v.integer("version must be an integer"), v.minValue(MIN_VERSION, `version must be ${VERSION_RANGE}`), v.maxValue(MAX_VERSION, `version must be ${VERSION_RANGE}`))),
});
export type GenerateOptions = v.InferInput<typeof OptionsSchema>;

/**
 * matrix: the symbol. margin: correction capacity per block left over after the covered corner, at least 2; the more,
 * the further a finger may be off the finder and the more camera noise a reader absorbs. corners: the content read
 * while each corner is covered.
 */
export type QuadSymbol = { version: number; margin: number; matrix: Matrix; corners: Record<Corner, string> };

const messageOf = (issues: readonly v.BaseIssue<unknown>[]): string => [...new Set(issues.map((i) => i.message))].join("; ");

/** 1-4 contents, assigned to CORNERS in order and repeated (1: all four corners alike, 2: 1212, 3: 1231, 4: 1234). */
export function generate(contents: readonly string[], options: GenerateOptions = {}): Result<QuadSymbol> {
  const c = v.safeParse(ContentsSchema, contents);
  if (!c.success) return { ok: false, error: { kind: "invalid-contents", message: messageOf(c.issues) } };
  const o = v.safeParse(OptionsSchema, options);
  if (!o.success) return { ok: false, error: { kind: "invalid-option", message: messageOf(o.issues) } };
  const texts = CORNERS.map((_, k) => c.output[k % c.output.length] ?? "");
  const version = o.output.version ?? DEFAULT_VERSION;
  const r = searchQuad(version, texts);
  if (!r.ok) {
    const sizes = texts.map((t) => new TextEncoder().encode(t).length).join(", ");
    const higher = version < MAX_VERSION ? `, or a higher version (up to ${MAX_VERSION})` : "";
    return { ok: false, error: { kind: "no-symbol", message: `version ${version} has no symbol for contents of ${sizes} bytes with margin ${MIN_MARGIN} or more; shorten the contents${higher}` } };
  }
  const corners: Record<Corner, string> = { "bottom-right": texts[0] ?? "", "top-right": texts[1] ?? "", "top-left": texts[2] ?? "", "bottom-left": texts[3] ?? "" };
  return { ok: true, value: { version, margin: r.value.margin, matrix: r.value.matrix, corners } };
}
