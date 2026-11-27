// generate(): contents -> quad symbol. Assigns the contents to the corners, picks the version (the smallest that
// fits unless one is given) and runs the search of the core.

import * as v from "valibot";
import type { Matrix } from "../qr/encode.ts";
import type { EcLevel } from "../qr/tables.ts";
import { coverCorner } from "../quad/model.ts";
import { type SearchOptions, searchQuad } from "../quad/search.ts";
import { byCorner, CORNERS, type Corner, invalidOption, issueMessage, type Result, SharedOptionsEntries, SUPPORTED_VERSIONS, VersionOptionSchema } from "./common.ts";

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
  /** 2-10; the smallest version that fits when omitted. */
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
  /** Codewords the reader corrects by design (at most the correction capacity minus the margin, per block). */
  plannedErrorCodewords: number;
  /** The symbol with this corner painted white, in the symbol's own orientation. */
  covered: Matrix;
};

/** matrix: row-major modules, 1 = dark, without the quiet zone. */
export type QuadSymbol = { version: number; margin: number; matrix: Matrix; corners: Record<Corner, CornerView> };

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

export function generateTuned(contents: Contents, options: GenerateOptions, tuning: SearchTuning): Result<QuadSymbol> {
  const assigned = assignCorners(contents);
  if (!assigned.ok) return assigned;
  const o = v.safeParse(GenerateOptionsSchema, options);
  if (!o.success) return invalidOption(o.issues);
  const texts = CORNERS.map((c) => assigned.value[c]);
  const margin = o.output.margin ?? 0;
  const versions = o.output.version === undefined ? SUPPORTED_VERSIONS : [o.output.version];
  for (const version of versions) {
    const r = searchQuad({
      ...tuning,
      errorPolicy: tuning.errorPolicy ?? "max",
      version,
      contents: texts,
      margin,
      ...(o.output.ec === undefined ? {} : { ecLevels: o.output.ec }),
      ...(o.output.seed === undefined ? {} : { seed: o.output.seed }),
    });
    if (!r.ok) continue;
    const corners = byCorner((corner, k): CornerView => {
      const f = r.frames[k];
      if (f === undefined) throw new Error(`search returned no frame for ${corner}`);
      return { content: assigned.value[corner], ec: f.ec, mask: f.mask, plannedErrorCodewords: f.errorCodewords.length, covered: coverCorner(r.matrix, k) };
    });
    return { ok: true, value: { version, margin, matrix: r.matrix, corners } };
  }
  const sizes = `${texts.map((t) => new TextEncoder().encode(t).length).join(", ")} bytes`;
  const message =
    o.output.version === undefined
      ? `contents of ${sizes} fit no version from 2 to 10 with margin ${margin}; shorten the contents or lower the margin`
      : `no symbol at version ${o.output.version} carries contents of ${sizes} with margin ${margin}; try a higher version (or omit it), shorter contents or a lower margin`;
  return { ok: false, error: { kind: "no-symbol", message } };
}
