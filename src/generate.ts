// Public generation API: cyclic corner assignment, automatic QR version selection, and typed Result failures.

import { type Matrix, MAX_QR_VERSION, MIN_QR_VERSION, SUPPORTED_QR_VERSIONS } from "./qr/tables.js";
import { type Corner, CORNERS, coverCorner, FRAME_COUNT, FRAME_OF_CORNER } from "./quad/geometry.js";
import { solveQuad, TARGET_MARGIN } from "./quad/solve.js";

/** Builds a per-corner record in CORNERS order; `index` is the corner's position in CORNERS (the assignment order). */
function byCorner<T>(f: (corner: Corner, index: number) => T): Record<Corner, T> {
  return { tl: f("tl", 0), tr: f("tr", 1), bl: f("bl", 2), br: f("br", 3) };
}

/** Options of {@link generate}. A qrVersion out of range throws RangeError. */
export type GenerateOptions = {
  /** Fixes the QR version (an integer 5-9); when omitted, generate() picks the smallest that keeps the full margin. */
  readonly qrVersion?: number | undefined;
};

/**
 * What each covered corner reads: 1-4 strings, assigned cyclically to CORNERS `tl, tr, bl, br` (1 -> 1111,
 * 2 -> 1212, 3 -> 1231, 4 -> 1234), or an object with one string per corner. A list that is not 1-4 long throws TypeError.
 */
export type Contents =
  | readonly string[]
  | {
      /** Read when the top-left corner is covered. */
      readonly tl: string;
      /** Read when the top-right corner is covered. */
      readonly tr: string;
      /** Read when the bottom-left corner is covered. */
      readonly bl: string;
      /** Read when the bottom-right corner is covered. */
      readonly br: string;
    };

export type CornerView = {
  content: string;
  /** The symbol with this corner's finder painted white, in the symbol's own orientation. */
  covered: Matrix;
};

export type QuadSymbol = {
  qrVersion: number;
  margin: number;
  mask: number;
  /** Per covered corner (`tl` = top-left, `tr` = top-right, `bl` = bottom-left, `br` = bottom-right), in CORNERS order. */
  corners: Record<Corner, CornerView>;
  matrix: Matrix;
};

/** The only failure a correct caller can meet: the contents do not fit (any QR version, or the fixed one). */
export type QuadError = { kind: "too-long"; message: string };
export type Result<T> = { ok: true; value: T } | { ok: false; error: QuadError };

/** Assigns contents to corners; a list that is not 1-4 long throws TypeError. */
export function assignCorners(contents: Contents): Record<Corner, string> {
  // The object form has the corner keys and a list never does; `in` narrows the union where Array.isArray (any[]) does not.
  if ("br" in contents) return byCorner((corner) => contents[corner]);
  const list = contents;
  if (list.length < 1 || list.length > CORNERS.length) throw new TypeError(`give 1 to ${CORNERS.length} contents, got ${list.length}`);
  return byCorner((_, k) => list[k % list.length] ?? "");
}

/**
 * Without `qrVersion`, picks the smallest QR version (5-9) that keeps TARGET_MARGIN, lowering the margin only when no
 * QR version keeps it. With `qrVersion`, uses that QR version at the highest margin it can keep (never a larger one).
 *
 * Contents that do not fit are the only `Result` failure (`too-long`). A contents list that is not 1-4 long throws
 * TypeError and a qrVersion out of range throws RangeError, as the renderers do: those are bugs in the caller, not
 * outcomes to handle.
 */
export function generate(contents: Contents, options: GenerateOptions = {}): Result<QuadSymbol> {
  const assigned = assignCorners(contents);
  const fixed = options.qrVersion;
  if (fixed !== undefined && !(Number.isInteger(fixed) && fixed >= MIN_QR_VERSION && fixed <= MAX_QR_VERSION)) {
    throw new RangeError(`qrVersion must be an integer ${MIN_QR_VERSION}-${MAX_QR_VERSION}`);
  }

  // solveQuad takes one text per frame, indexed by frame number.
  const texts = Array.from({ length: FRAME_COUNT }, () => "");
  for (const corner of CORNERS) texts[FRAME_OF_CORNER[corner]] = assigned[corner];
  const qrVersions: readonly number[] = fixed === undefined ? SUPPORTED_QR_VERSIONS : [fixed];
  for (let margin = TARGET_MARGIN; margin >= 0; margin--) {
    for (const qrVersion of qrVersions) {
      const solved = solveQuad(qrVersion, texts, margin);
      if (solved !== undefined) {
        const corners = byCorner((corner): CornerView => ({
          content: assigned[corner],
          covered: coverCorner(solved.matrix, corner),
        }));
        return { ok: true, value: { qrVersion, margin, mask: solved.mask, corners, matrix: solved.matrix } };
      }
    }
  }

  const message =
    fixed === undefined
      ? "contents are too long to fit; shorten them"
      : `contents are too long to fit QR version ${fixed}; shorten them or choose a higher QR version`;
  return { ok: false, error: { kind: "too-long", message } };
}
