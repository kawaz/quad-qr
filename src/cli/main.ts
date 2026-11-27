#!/usr/bin/env bun
// quad-qr command line, on top of the library (src/api). Option values are parsed with valibot schemas at this
// boundary; the rest of the code only sees typed values. Diagnostics go to standard error, so standard output
// carries nothing but the requested output.

import { join } from "node:path";
import * as v from "valibot";
import { capacityTuned } from "../api/capacity.ts";
import { CORNERS } from "../api/common.ts";
import { DEFAULT_MARGIN_TARGET, generateTuned, type SearchTuning } from "../api/generate.ts";
import { encode } from "../qr/encode.ts";
import { autoSegment } from "../qr/segments.ts";
import { EC_LEVELS, EcLevelSchema, MaskSchema, VersionSchema } from "../qr/tables.ts";
import { discCover, discRadius } from "../quad/geometry.ts";
import { CopyPairSchema, DEFAULT_INFO_COPIES } from "../quad/model.ts";
import { FORMATS, type Json, ManifestSchema, planTarget, type Rendering, rows, type Target, type View, writeOutput } from "./output.ts";
import { COVER_STYLES } from "./png.ts";
import { COMMANDS, completionZsh, helpText, type ParsedArgs, parseArgs } from "./spec.ts";

const IntString = v.pipe(v.string(), v.regex(/^\d+$/, "must be a non-negative integer"), v.transform(Number));
const DecimalString = v.pipe(v.string(), v.regex(/^\d+(\.\d+)?$/, "must be a number such as 1.3"), v.transform(Number));
const Flag = v.pipe(v.optional(v.literal("true")), v.transform((x) => x === "true"));
const ListOf = <T extends string>(choices: readonly T[]) =>
  v.pipe(
    v.string(),
    v.transform((x) => [...new Set(x.split(","))]),
    v.array(v.picklist(choices, `must be a comma separated list of ${choices.join(", ")}`)),
  );
const CopyPairString = v.pipe(v.string(), v.transform((x) => x.split(",")), CopyPairSchema);

const RenderSchema = v.object({
  format: v.optional(ListOf(FORMATS)),
  invert: Flag,
  scale: v.optional(v.pipe(IntString, v.minValue(1, "must be 1 or more")), "8"),
  "quiet-zone": v.optional(IntString, "4"),
  out: v.optional(v.string()),
});
const SearchSchema = v.object({
  margin: v.optional(IntString),
  "cover-scale": v.optional(DecimalString),
  ec: v.optional(v.pipe(ListOf(EC_LEVELS), v.minLength(1))),
  "shared-ec": Flag,
  "error-policy": v.optional(v.picklist(["none", "cover", "max"], "must be none, cover or max")),
  "format-copies": v.optional(CopyPairString),
  "version-copies": v.optional(CopyPairString),
  "repair-rounds": v.optional(IntString),
});
const GenerateSchema = v.object({
  ...RenderSchema.entries,
  ...SearchSchema.entries,
  version: v.optional(IntString),
  covers: Flag,
  "cover-style": v.optional(ListOf(COVER_STYLES)),
  seed: v.optional(IntString),
});
const CapacitySchema = v.object({ ...SearchSchema.entries, version: v.optional(IntString), unequal: Flag });
const EncodeSchema = v.object({
  ...RenderSchema.entries,
  ec: v.optional(EcLevelSchema, "M"),
  version: v.optional(v.pipe(IntString, VersionSchema)),
  mask: v.optional(v.pipe(IntString, MaskSchema)),
});

/** Option schema of each command that takes options; its keys are exactly the options listed in spec.ts. */
export const OPTION_SCHEMAS = { generate: GenerateSchema, capacity: CapacitySchema, encode: EncodeSchema };

function tuning(o: v.InferOutput<typeof SearchSchema>): SearchTuning {
  return {
    sharedEc: o["shared-ec"] === true,
    ...(o["error-policy"] === undefined ? {} : { errorPolicy: o["error-policy"] }),
    ...(o["repair-rounds"] === undefined ? {} : { repairRounds: o["repair-rounds"] }),
    ...(o["format-copies"] === undefined && o["version-copies"] === undefined
      ? {}
      : { info: { format: o["format-copies"] ?? DEFAULT_INFO_COPIES.format, version: o["version-copies"] ?? DEFAULT_INFO_COPIES.version } }),
  };
}

function rendering(o: v.InferOutput<typeof RenderSchema>): Rendering {
  return { scale: o.scale, quietZone: o["quiet-zone"], invert: o.invert === true };
}

function fail(message: string): never {
  console.error(`quad-qr: ${message}`);
  process.exit(2);
}

function parseWith<S extends v.GenericSchema>(schema: S, args: ParsedArgs): v.InferOutput<S> {
  const r = v.safeParse(schema, Object.fromEntries(args.options));
  if (!r.success) {
    // The option name only (not the index inside a list option), each message once.
    const lines = r.issues.map((i) => {
      const option = v.getDotPath(i)?.split(".")[0];
      return option === undefined ? i.message : `--${option}: ${i.message}`;
    });
    fail([...new Set(lines)].join("; "));
  }
  return r.output;
}

function target(o: v.InferOutput<typeof RenderSchema>, covers: boolean): Target {
  const t = planTarget(o.format, o.out, covers, process.stdout.isTTY === true);
  if (typeof t === "string") fail(t);
  return t;
}

const byteLength = (s: string): number => new TextEncoder().encode(s).length;

/** "cover scale 1.3 (a disc 12.9 modules across on each corner's finder, 95 modules hidden)". */
function coverDescription(scale: number): string {
  return `cover scale ${scale} (a disc ${(2 * discRadius(scale)).toFixed(1)} modules across on each corner's finder, ${discCover(scale).offsets.length} modules hidden)`;
}

async function runGenerate(args: ParsedArgs): Promise<void> {
  const o = parseWith(GenerateSchema, args);
  const to = target(o, o.covers === true);
  if (args.positional.length === 0) fail("generate needs 1-4 contents (see quad-qr generate --help)");
  const styled = o["cover-style"] !== undefined;
  if (styled && (o.covers !== true || !to.formats.includes("png") || to.dir === undefined)) fail("--cover-style paints the covered PNG files; add --covers, --format png and --out DIR");
  const r = generateTuned(args.positional, { version: o.version, margin: o.margin, coverScale: o["cover-scale"], ec: o.ec, seed: o.seed }, tuning(o));
  if (!r.ok) {
    const hint = r.error.kind === "no-symbol" ? " (quad-qr capacity --version N shows how many bytes fit)" : r.error.kind === "invalid-contents" ? " (see quad-qr generate --help)" : "";
    fail(`${r.error.message}${hint}`);
  }
  const s = r.value;
  const aim = o.margin ?? DEFAULT_MARGIN_TARGET;
  const chosen = s.margin >= aim ? `the smallest keeping margin ${aim}` : `no version keeps margin ${aim}; the largest margin found`;
  console.error(`version ${s.version}${o.version === undefined ? ` (${chosen})` : ""}, margin ${s.margin}, ${coverDescription(s.coverScale)}`);
  for (const c of CORNERS) {
    const f = s.corners[c];
    console.error(`  cover ${c}: ${JSON.stringify(f.content)} (${byteLength(f.content)} B), ec ${f.ec}, mask ${f.mask}, ${f.plannedErrorCodewords} planned error codewords`);
  }
  const texts = CORNERS.map((c) => s.corners[c].content);
  const same = texts.every((t) => t === texts[0]);
  const views: View[] = [
    // With one content everywhere, a reader that copes with the fourth finder reads it uncovered too.
    { stem: "quad", label: "quad (nothing covered)", matrix: s.matrix, ...(same ? { expected: texts[0] ?? "" } : {}) },
    ...CORNERS.map((c, k) => ({
      stem: `cover-${c}`,
      label: `cover ${c} (${s.corners[c].ec}, mask ${s.corners[c].mask})`,
      matrix: s.corners[c].covered,
      expected: s.corners[c].content,
      cover: {
        symbol: s.matrix,
        paints: (o["cover-style"] ?? ["white"]).map((style) => ({
          suffix: styled ? `-${style}` : "",
          label: styled ? ` ${style}` : "",
          paint: { corner: k, scale: s.coverScale, style, seed: (o.seed ?? 1) + k },
        })),
      },
    })),
  ];
  const document: Json = {
    version: s.version,
    margin: s.margin,
    coverScale: s.coverScale,
    size: s.matrix.size,
    matrix: rows(s.matrix),
    corners: Object.fromEntries(
      CORNERS.map((c) => {
        const f = s.corners[c];
        const entry: Json = { content: f.content, ec: f.ec, mask: f.mask, plannedErrorCodewords: f.plannedErrorCodewords, ...(o.covers === true ? { covered: rows(f.covered) } : {}) };
        return [c, entry];
      }),
    ),
  };
  const written = await writeOutput(to, s.version, views, document, rendering(o));
  if (to.dir !== undefined) console.error(`wrote into ${to.dir}: ${written.join(", ")}`);
}

async function runCapacity(args: ParsedArgs): Promise<void> {
  const o = parseWith(CapacitySchema, args);
  if (o.version === undefined) fail("capacity needs --version N (see quad-qr capacity --help)");
  const r = capacityTuned(o.version, { margin: o.margin, coverScale: o["cover-scale"], ec: o.ec, unequal: o.unequal === true }, tuning(o));
  if (!r.ok) fail(r.error.message);
  const c = r.value;
  console.log(`version ${c.version}, margin ${c.margin}, cover scale ${c.coverScale}: ${c.equal} bytes per corner with equal lengths (${4 * c.equal} in total)`);
  const unequal = c.unequal;
  if (unequal !== undefined) {
    const total = CORNERS.reduce((a, k) => a + unequal[k], 0);
    console.log(`version ${c.version}, margin ${c.margin}, cover scale ${c.coverScale}: largest total ${total} bytes (${CORNERS.map((k) => `${k} ${unequal[k]}`).join(", ")})`);
  }
  console.log("lengths are byte-mode contents; digits-only or upper-case contents pack tighter");
}

async function runEncode(args: ParsedArgs): Promise<void> {
  const o = parseWith(EncodeSchema, args);
  const to = target(o, false);
  const [text, ...extra] = args.positional;
  if (text === undefined || extra.length > 0) fail(`encode takes one content, got ${args.positional.length} (see quad-qr encode --help)`);
  let encoded: ReturnType<typeof encode>;
  try {
    encoded = encode([autoSegment(text)], { ec: o.ec, ...(o.version === undefined ? {} : { version: o.version }), ...(o.mask === undefined ? {} : { mask: o.mask }) });
  } catch (e) {
    if (e instanceof RangeError) fail(`${e.message}; shorten the content, lower --ec or omit --version`);
    throw e;
  }
  console.error(`version ${encoded.version}-${encoded.ec}, mask ${encoded.mask}`);
  const document: Json = { version: encoded.version, ec: encoded.ec, mask: encoded.mask, size: encoded.matrix.size, content: text, matrix: rows(encoded.matrix) };
  const written = await writeOutput(to, encoded.version, [{ stem: "qr", label: `standard ${encoded.version}-${encoded.ec}, mask ${encoded.mask}`, matrix: encoded.matrix, expected: text }], document, rendering(o));
  if (to.dir !== undefined) console.error(`wrote into ${to.dir}: ${written.join(", ")}`);
}

async function runVerify(args: ParsedArgs): Promise<void> {
  const dir = args.positional[0];
  if (dir === undefined) fail("verify needs a directory (see quad-qr verify --help)");
  const path = join(dir, "manifest.json");
  const file = Bun.file(path);
  if (!(await file.exists())) fail(`${path} not found; write the directory with --out ${dir} --format png`);
  let raw: unknown;
  try {
    raw = JSON.parse(await file.text());
  } catch (e) {
    fail(`${path} is not JSON: ${e instanceof Error ? e.message : "parse error"}`);
  }
  const m = v.safeParse(ManifestSchema, raw);
  if (!m.success) fail(`${path} has an unexpected shape (written by another version?): ${v.summarize(m.issues)}`);
  const targets = m.output.images.flatMap((i) => (i.format === "png" && i.expected !== undefined ? [{ file: join(dir, i.file), label: i.label, expected: i.expected }] : []));
  if (targets.length === 0) fail(`${path} lists no PNG image with an expected content; write the directory with --format png (generate: also --covers)`);
  const { verify, verdictTable } = await import("./readers.ts");
  console.log(verdictTable(await verify(targets)));
}

export async function main(argv: string[]): Promise<void> {
  const [name, ...rest] = argv;
  if (name === undefined || name === "--help" || name === "help") {
    console.log(helpText());
    return;
  }
  const cmd = COMMANDS.find((c) => c.name === name);
  if (cmd === undefined) fail(`unknown command '${name}' (see quad-qr --help)`);
  if (rest.length === 0 && cmd.name !== "completion") {
    console.log(helpText(cmd));
    return;
  }
  const args = parseArgs(rest, cmd);
  if (typeof args === "string") fail(args);
  if (args.help) {
    console.log(helpText(cmd));
    return;
  }
  switch (cmd.name) {
    case "generate":
      return runGenerate(args);
    case "encode":
      return runEncode(args);
    case "verify":
      return runVerify(args);
    case "capacity":
      return runCapacity(args);
    case "completion":
      if ((args.positional[0] ?? "zsh") !== "zsh") fail("only zsh completion is provided");
      process.stdout.write(completionZsh());
      return;
  }
}

if (import.meta.main) await main(process.argv.slice(2));
