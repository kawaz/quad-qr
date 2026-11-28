// Public generation API: cyclic corner assignment, automatic QR version selection, and typed Result failures.

import * as v from "valibot";
import { type Matrix, MAX_QR_VERSION, MIN_QR_VERSION, SUPPORTED_QR_VERSIONS } from "./qr/tables.js";
import { type Corner, CORNERS, coverCorner } from "./quad/geometry.js";
import { solveQuad, TARGET_MARGIN } from "./quad/solve.js";

function byCorner<T>(f: (corner: Corner, index: number) => T): Record<Corner, T> {
  return {
    "bottom-right": f("bottom-right", 0),
    "top-right": f("top-right", 1),
    "top-left": f("top-left", 2),
    "bottom-left": f("bottom-left", 3),
  };
}

const ContentString = v.string("every content must be a string");

const ContentsList = v.pipe(
  v.array(ContentString),
  v.minLength(1, (issue) => `give 1 to ${CORNERS.length} contents, got ${issue.received}`),
  v.maxLength(CORNERS.length, (issue) => `give 1 to ${CORNERS.length} contents, got ${issue.received}`),
  v.transform((list): Record<Corner, string> => byCorner((_, k) => list[k % list.length] ?? "")),
);

const ContentsByCorner = v.strictObject(
  {
    "bottom-right": ContentString,
    "top-right": ContentString,
    "top-left": ContentString,
    "bottom-left": ContentString,
  } satisfies Record<Corner, typeof ContentString>,
  `contents must be 1 to ${CORNERS.length} strings or an object with exactly the keys ${CORNERS.join(", ")}`,
);

const QR_VERSION_MESSAGE = `qrVersion must be an integer ${MIN_QR_VERSION}-${MAX_QR_VERSION}`;
const OptionsSchema = v.strictObject(
  { qrVersion: v.optional(v.pipe(v.number(QR_VERSION_MESSAGE), v.integer(QR_VERSION_MESSAGE), v.minValue(MIN_QR_VERSION, QR_VERSION_MESSAGE), v.maxValue(MAX_QR_VERSION, QR_VERSION_MESSAGE))) },
  "options must be an object whose only key is qrVersion",
);

/** `qrVersion` (5-9) fixes the QR version; when omitted, generate() picks it. */
export type GenerateOptions = Readonly<v.InferInput<typeof OptionsSchema>>;

/** 1-4 strings (assigned cyclically to CORNERS: 1111, 1212, 1231, 1234) or one string per corner. */
export type Contents = Readonly<v.InferInput<typeof ContentsList> | v.InferInput<typeof ContentsByCorner>>;

export type CornerView = {
  content: string;
  /** The symbol with this corner's finder painted white, in the symbol's own orientation. */
  covered: Matrix;
};

export type QuadSymbol = {
  qrVersion: number;
  margin: number;
  mask: number;
  matrix: Matrix;
  corners: Record<Corner, CornerView>;
};

/** The only failure a correct caller can meet: the contents do not fit (any QR version, or the fixed one). */
export type QuadError = { kind: "too-long"; message: string };
export type Result<T> = { ok: true; value: T } | { ok: false; error: QuadError };

/** Parses contents (the generate() boundary) and assigns them to corners; malformed contents throw TypeError. */
export function assignCorners(contents: Contents): Record<Corner, string> {
  // Design rationale: dispatching on the array check instead of v.union keeps the specific issue
  // ("got 5", "must be a string") in the message; a union reports only that no branch matched.
  const r = v.safeParse(Array.isArray(contents) ? ContentsList : ContentsByCorner, contents);
  if (!r.success) throw new TypeError(r.issues[0].message);
  return r.output;
}

/**
 * Without `qrVersion`, picks the smallest QR version (5-9) that keeps TARGET_MARGIN, lowering the margin only when no
 * QR version keeps it. With `qrVersion`, uses that QR version at the highest margin it can keep (never a larger one).
 *
 * Contents that do not fit are the only `Result` failure (`too-long`). Malformed contents throw TypeError and invalid
 * options throw RangeError, as the renderers do: those are bugs in the caller, not outcomes to handle.
 */
export function generate(contents: Contents, options: GenerateOptions = {}): Result<QuadSymbol> {
  const assigned = assignCorners(contents);
  const parsed = v.safeParse(OptionsSchema, options);
  if (!parsed.success) throw new RangeError(parsed.issues[0].message);
  const fixed = parsed.output.qrVersion;

  const texts = CORNERS.map((c) => assigned[c]);
  const qrVersions: readonly number[] = fixed === undefined ? SUPPORTED_QR_VERSIONS : [fixed];
  for (let margin = TARGET_MARGIN; margin >= 0; margin--) {
    for (const qrVersion of qrVersions) {
      const solved = solveQuad(qrVersion, texts, margin);
      if (solved !== undefined) {
        const corners = byCorner((corner, k): CornerView => ({
          content: assigned[corner],
          covered: coverCorner(solved.matrix, k),
        }));
        return { ok: true, value: { qrVersion, margin, mask: solved.mask, matrix: solved.matrix, corners } };
      }
    }
  }

  const message =
    fixed === undefined
      ? "contents are too long to fit; shorten them"
      : `contents are too long to fit QR version ${fixed}; shorten them or choose a higher QR version`;
  return { ok: false, error: { kind: "too-long", message } };
}
