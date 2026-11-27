// generate(): contents -> quad symbol. Assigns the contents to the corners, picks the version (the smallest that
// fits unless one is given) and runs the search of the core.

import * as v from "valibot";
import type { Matrix } from "../qr/encode.ts";
import type { EcLevel } from "../qr/tables.ts";
import { discCover } from "../quad/geometry.ts";
import { coverCorner } from "../quad/model.ts";
import { type SearchOptions, searchQuad } from "../quad/search.ts";
import { byCorner, CORNERS, type Corner, coverFits, coverScaleOf, coverScaleRangeMessage, invalidOption, issueMessage, type Result, SharedOptionsEntries, SUPPORTED_VERSIONS, VERSION_RANGE, VersionOptionSchema } from "./common.ts";

const CornerContentsSchema = v.strictObject({
  "bottom-right": v.string(),
  "top-right": v.string(),
  "top-left": v.string(),
  "bottom-left": v.string(),
} satisfies Record<Corner, v.StringSchema<undefined>>);

const ContentsSchema = v.union([v.array(v.string()), CornerContentsSchema], "contents must be 1 to 4 strings or an object with one string per corner (bottom-right, top-right, top-left, bottom-left)");

/**
 * 1-4 strings, assigned to CORNERS in order and repeated (1: all four corners alike, 2: 1212, 3: 1231, 4: 1234),
 * or one string per corner.
 */
export type Contents = v.InferInput<typeof ContentsSchema>;

const GenerateOptionsSchema = v.object({
  /** 2-10; when omitted, chosen as in generateTuned. */
  version: v.optional(VersionOptionSchema),
  ...SharedOptionsEntries,
  /** Seed for the modules no frame constrains (default 1). */
  seed: v.optional(v.pipe(v.number("seed must be a number"), v.integer("seed must be an integer"))),
});
export type GenerateOptions = v.InferInput<typeof GenerateOptionsSchema>;

/** What a reader gets while one corner is covered. */
export type CornerView = {
  content: string;
  ec: EcLevel;
  mask: number;
  /**
   * Codewords the reader corrects by design (at most the correction capacity minus the margin, per block): every
   * codeword under the cover, and those where the frames' requirements collide.
   */
  plannedErrorCodewords: number;
  /** The symbol with the modules this corner's cover hides painted white, in the symbol's own orientation. */
  covered: Matrix;
};

/**
 * matrix: row-major modules, 1 = dark, without the quiet zone. coverScale: size of the fingertip each corner may be
 * covered with (GenerateOptions.coverScale).
 */
export type QuadSymbol = { version: number; margin: number; coverScale: number; matrix: Matrix; corners: Record<Corner, CornerView> };

/** Search settings outside the public options (CLI experiments). */
export type SearchTuning = Partial<Pick<SearchOptions, "errorPolicy" | "errorOrder" | "sharedEc" | "info" | "repairRounds">>;

/** Contents of each corner, or the failure explaining why the input is not 1-4 strings / one per corner. */
export function assignCorners(contents: Contents): Result<Record<Corner, string>> {
  const parsed = v.safeParse(ContentsSchema, contents);
  if (!parsed.success) return { ok: false, error: { kind: "invalid-contents", message: issueMessage(parsed.issues) } };
  const c = parsed.output;
  if (!Array.isArray(c)) return { ok: true, value: c };
  if (c.length < 1 || c.length > CORNERS.length) return { ok: false, error: { kind: "invalid-contents", message: `give 1 to 4 contents, got ${c.length}` } };
  return { ok: true, value: byCorner((_, k) => c[k % c.length] ?? "") };
}

export function generate(contents: Contents, options: GenerateOptions = {}): Result<QuadSymbol> {
  return generateTuned(contents, options, {});
}

/**
 * Margin aimed for when none is given: 2 codewords per block left for camera noise
 * (docs/decisions/DR-0007-robust-defaults.md).
 */
export const DEFAULT_MARGIN_TARGET = 2;

/**
 * Picks the symbol (docs/decisions/DR-0007-robust-defaults.md):
 * 1. the smallest version that carries the contents with at least the target margin (the given margin, else
 *    DEFAULT_MARGIN_TARGET), keeping the largest margin that still fits there
 * 2. with no margin given and no version reaching the target: the largest margin any version reaches, at the
 *    smallest such version
 * A fixed version only takes step 1 (and 2 for the margin).
 */
export function generateTuned(contents: Contents, options: GenerateOptions, tuning: SearchTuning): Result<QuadSymbol> {
  const assigned = assignCorners(contents);
  if (!assigned.ok) return assigned;
  const o = v.safeParse(GenerateOptionsSchema, options);
  if (!o.success) return invalidOption(o.issues);
  const texts = CORNERS.map((c) => assigned.value[c]);
  const fixed = o.output.version;
  const coverScale = coverScaleOf(o.output.coverScale);
  if (fixed !== undefined && !coverFits(fixed, coverScale)) return { ok: false, error: { kind: "invalid-option", message: coverScaleRangeMessage(fixed, coverScale) } };
  const area = discCover(coverScale);
  // A cover scale too large for a small version skips that version.
  const versions = (fixed === undefined ? SUPPORTED_VERSIONS : [fixed]).filter((version) => coverFits(version, coverScale));
  const attempt = (version: number, margin: number): QuadSymbol | undefined => {
    const r = searchQuad({
      ...tuning,
      errorPolicy: tuning.errorPolicy ?? "max",
      version,
      contents: texts,
      margin,
      cover: { area, fill: "any" },
      ...(o.output.ec === undefined ? {} : { ecLevels: o.output.ec }),
      ...(o.output.seed === undefined ? {} : { seed: o.output.seed }),
    });
    if (!r.ok) return undefined;
    const corners = byCorner((corner, k): CornerView => {
      const f = r.frames[k];
      if (f === undefined) throw new Error(`search returned no frame for ${corner}`);
      return { content: assigned.value[corner], ec: f.ec, mask: f.mask, plannedErrorCodewords: f.errorCodewords.length, covered: coverCorner(r.matrix, k, area) };
    });
    return { version, margin, coverScale, matrix: r.matrix, corners };
  };
  // At a version where `found` fits, raise the margin while a symbol still exists.
  const widen = (found: QuadSymbol): QuadSymbol => {
    let best = found;
    for (let next = attempt(best.version, best.margin + 1); next !== undefined; next = attempt(best.version, best.margin + 1)) best = next;
    return best;
  };
  const target = o.output.margin ?? DEFAULT_MARGIN_TARGET;
  for (const version of versions) {
    const found = attempt(version, target);
    if (found !== undefined) return { ok: true, value: widen(found) };
  }
  if (o.output.margin === undefined) {
    for (let margin = target - 1; margin >= 0; margin--) {
      for (const version of versions) {
        const found = attempt(version, margin);
        if (found !== undefined) return { ok: true, value: found };
      }
    }
  }
  const sizes = `${texts.map((t) => new TextEncoder().encode(t).length).join(", ")} bytes`;
  const cover = o.output.coverScale === undefined ? "the default cover scale" : `cover scale ${coverScale}`;
  const margin = o.output.margin === undefined ? "any margin" : `margin ${target} or more`;
  const message =
    fixed === undefined
      ? `contents of ${sizes} fit no version (${VERSION_RANGE}) with ${margin} and ${cover}; shorten the contents${o.output.margin === undefined ? "" : ", lower the margin"} or give a smaller cover scale`
      : `no symbol at version ${fixed} carries contents of ${sizes} with ${margin} and ${cover}; try a higher version (or omit it), shorter contents${o.output.margin === undefined ? "" : ", a lower margin"} or a smaller cover scale`;
  return { ok: false, error: { kind: "no-symbol", message } };
}
