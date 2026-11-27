// capacity(): how many bytes the four corners carry at a version, measured by running the search (and reading the
// result back with the in-repo decoder) on byte-mode probe contents.

import * as v from "valibot";
import { maxEqualLength, maxTotalLength } from "../quad/capacity.ts";
import { byCorner, type Corner, coverSizeAt, coverSizeRangeMessage, invalidOption, type Result, SharedOptionsEntries, VersionOptionSchema } from "./common.ts";
import type { SearchTuning } from "./generate.ts";

const CapacityOptionsSchema = v.object({
  ...SharedOptionsEntries,
  /** Also lengthen single corners beyond the equal maximum, for the largest total (slower). */
  unequal: v.optional(v.boolean("unequal must be true or false")),
});
export type CapacityOptions = v.InferInput<typeof CapacityOptionsSchema>;

/**
 * equal: bytes every corner carries when all four contents have the same length.
 * unequal (with options.unequal): bytes per corner of the largest total found by lengthening one corner at a time.
 * Byte-mode contents; digits-only or upper-case contents pack tighter.
 */
export type Capacity = { version: number; margin: number; coverSize: number; equal: number; unequal?: Record<Corner, number> };

export function capacity(version: number, options: CapacityOptions = {}): Result<Capacity> {
  return capacityTuned(version, options, {});
}

export function capacityTuned(version: number, options: CapacityOptions, tuning: SearchTuning): Result<Capacity> {
  const ver = v.safeParse(VersionOptionSchema, version);
  if (!ver.success) return invalidOption(ver.issues);
  const o = v.safeParse(CapacityOptionsSchema, options);
  if (!o.success) return invalidOption(o.issues);
  const margin = o.output.margin ?? 0;
  const coverSize = coverSizeAt(version, o.output.coverSize);
  if (coverSize === undefined) return { ok: false, error: { kind: "invalid-option", message: coverSizeRangeMessage(version, o.output.coverSize ?? 0) } };
  const { coverFill, ...rest } = tuning;
  const search = { ...rest, errorPolicy: rest.errorPolicy ?? "max", margin, cover: { size: coverSize, fill: coverFill ?? "any" }, ...(o.output.ec === undefined ? {} : { ecLevels: o.output.ec }) };
  const equal = maxEqualLength(version, search);
  const value: Capacity = { version, margin, coverSize, equal: equal.lengths[0] ?? 0 };
  if (o.output.unequal === true) {
    const lengths = maxTotalLength(version, search, equal).lengths;
    value.unequal = byCorner((_, k) => lengths[k] ?? 0);
  }
  return { ok: true, value };
}
