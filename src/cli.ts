#!/usr/bin/env bun
// quad-qr command line. Option values are parsed with valibot schemas at this boundary; the rest of the code only
// sees typed values.

import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import * as v from "valibot";
import { encodePng, rasterize } from "./image.ts";
import { encode } from "./qr/encode.ts";
import { autoSegment } from "./qr/segments.ts";
import { EcLevelSchema, MaskSchema, VersionSchema } from "./qr/tables.ts";
import { COVERED_CORNER_NAMES } from "./quad/geometry.ts";
import { type CapacityOptions, type CapacityResult, maxEqualLength, maxTotalLength } from "./quad/capacity.ts";
import { generateQuad, ManifestSchema } from "./quad/generate.ts";
import { CopyPairSchema } from "./quad/model.ts";

/** choices: values offered by the completion (and listed in the help text). */
type OptSpec = { name: string; value?: string; help: string; choices?: readonly string[] };
type Command = { name: string; summary: string; usage: string; options: OptSpec[] };

const RENDER_OPTS: OptSpec[] = [
  { name: "scale", value: "PX", help: "pixels per module (default 8)" },
  { name: "quiet-zone", value: "MODULES", help: "white border in modules (default 4)" },
];

const SEARCH_OPTS: OptSpec[] = [
  { name: "error-policy", value: "POLICY", help: "codewords left to error correction (default max)", choices: ["none", "cover", "max"] },
  { name: "margin", value: "N", help: "codewords per block kept free of planned errors, for printing and camera noise (default 0)" },
  { name: "ec", value: "LEVELS", help: "EC levels the frames may use, comma separated (default L,M,Q,H)" },
  { name: "shared-ec", help: "all four frames use the same EC level" },
  { name: "format-copies", value: "MODES", help: "format copy 0,copy 1: exact | near (3 bits off) | free (default exact,near)" },
  { name: "version-copies", value: "MODES", help: "version copy 0,copy 1, version 7 and up (default free,near)" },
  { name: "repair-rounds", value: "N", help: "rounds that move contradicting codewords into the planned errors (default 8)" },
];

const COMMANDS: Command[] = [
  {
    name: "generate",
    summary: "generate a quad symbol and its four covered views",
    usage: "quad-qr generate --version N --bottom-right TEXT --top-right TEXT --top-left TEXT --bottom-left TEXT --out DIR [options]",
    options: [
      { name: "version", value: "N", help: "symbol version 2-10 (version 1 has no solution; see quad-qr capacity)" },
      ...COVERED_CORNER_NAMES.map((c) => ({ name: c, value: "TEXT", help: `content read while the ${c} corner is covered` })),
      { name: "out", value: "DIR", help: "output directory (quad.png, cover-<corner>.png, manifest.json)" },
      ...SEARCH_OPTS,
      { name: "seed", value: "N", help: "seed for the unconstrained modules (default 1)" },
      ...RENDER_OPTS,
    ],
  },
  {
    name: "capacity",
    summary: "measure how many bytes the four frames can carry at a version",
    usage: "quad-qr capacity --version N [options]",
    options: [
      { name: "version", value: "N", help: "symbol version 1-10" },
      { name: "unequal", help: "also lengthen single frames beyond the equal maximum (largest total)" },
      ...SEARCH_OPTS,
    ],
  },
  {
    name: "encode",
    summary: "encode a standard (three-finder) QR code",
    usage: "quad-qr encode --text TEXT --out FILE [--ec L|M|Q|H] [--version N] [--mask N] [options]",
    options: [
      { name: "text", value: "TEXT", help: "content" },
      { name: "out", value: "FILE", help: "output PNG" },
      { name: "ec", value: "LEVEL", help: "error correction level (default M)" },
      { name: "version", value: "N", help: "version (default: smallest that fits)" },
      { name: "mask", value: "N", help: "mask 0-7 (default: lowest penalty)" },
      ...RENDER_OPTS,
    ],
  },
  {
    name: "verify",
    summary: "read the images of a generate output directory with every reader",
    usage: "quad-qr verify DIR",
    options: [],
  },
  {
    name: "completion",
    summary: "print the shell completion script",
    usage: "quad-qr completion zsh",
    options: [],
  },
];

const GLOBAL_OPTS: OptSpec[] = [{ name: "help", help: "show help" }];

function helpText(cmd?: Command): string {
  const fmt = (o: OptSpec): string => `  --${o.name}${o.value ? ` ${o.value}` : ""}`.padEnd(32) + o.help + (o.choices ? `; one of ${o.choices.join(" | ")}` : "");
  if (cmd === undefined) {
    return [
      "quad-qr - QR codes with finders in all four corners; each covered corner reads as a different content",
      "",
      "Usage: quad-qr <command> [options]",
      "",
      "Commands:",
      ...COMMANDS.map((c) => `  ${c.name.padEnd(12)}${c.summary}`),
      "",
      "Global options:",
      ...GLOBAL_OPTS.map(fmt),
      "",
      "Environment: none",
    ].join("\n");
  }
  return [`Usage: ${cmd.usage}`, "", cmd.summary, ...(cmd.options.length > 0 ? ["", "Options:", ...cmd.options.map(fmt)] : []), "", "Global options:", ...GLOBAL_OPTS.map(fmt)].join("\n");
}

type ParsedArgs = { positional: string[]; options: Map<string, string>; help: boolean };

function parseArgs(argv: string[], cmd: Command): ParsedArgs | string {
  const known = new Map(cmd.options.map((o) => [o.name, o]));
  const out: ParsedArgs = { positional: [], options: new Map(), help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] ?? "";
    if (a === "--") {
      out.positional.push(...argv.slice(i + 1));
      break;
    }
    if (!a.startsWith("--")) {
      out.positional.push(a);
      continue;
    }
    const eq = a.indexOf("=");
    const name = a.slice(2, eq === -1 ? undefined : eq);
    if (name === "help") {
      out.help = true;
      continue;
    }
    const spec = known.get(name);
    if (spec === undefined) return `unknown option --${name} for '${cmd.name}' (see quad-qr ${cmd.name} --help)`;
    let value: string | undefined = eq === -1 ? undefined : a.slice(eq + 1);
    if (spec.value === undefined) {
      if (value !== undefined) return `--${name} takes no value`;
      out.options.set(name, "true");
      continue;
    }
    if (value === undefined) {
      value = argv[i + 1];
      i++;
    }
    if (value === undefined) return `--${name} needs a value`;
    out.options.set(name, value);
  }
  return out;
}

const IntString = v.pipe(v.string(), v.regex(/^\d+$/, "must be a non-negative integer"), v.transform(Number));
const RenderSchema = v.object({
  scale: v.optional(v.pipe(IntString, v.minValue(1)), "8"),
  "quiet-zone": v.optional(IntString, "4"),
});
const Flag = v.pipe(v.optional(v.literal("true")), v.transform((x) => x === "true"));
const CopyPairString = v.pipe(v.string(), v.transform((x) => x.split(",")), CopyPairSchema);
const SearchSchema = v.object({
  version: v.pipe(IntString, VersionSchema),
  "error-policy": v.optional(v.picklist(["none", "cover", "max"]), "max"),
  margin: v.optional(IntString, "0"),
  ec: v.optional(v.pipe(v.string(), v.transform((x) => x.split(",")), v.array(EcLevelSchema), v.minLength(1)), "L,M,Q,H"),
  "shared-ec": Flag,
  "format-copies": v.optional(CopyPairString, "exact,near"),
  "version-copies": v.optional(CopyPairString, "free,near"),
  "repair-rounds": v.optional(IntString, "8"),
});
const GenerateSchema = v.object({
  ...RenderSchema.entries,
  ...SearchSchema.entries,
  "bottom-right": v.string(),
  "top-right": v.string(),
  "top-left": v.string(),
  "bottom-left": v.string(),
  out: v.string(),
  seed: v.optional(IntString, "1"),
});
const CapacitySchema = v.object({ ...SearchSchema.entries, unequal: Flag });

function searchOptions(o: v.InferOutput<typeof SearchSchema>): CapacityOptions {
  return {
    errorPolicy: o["error-policy"],
    margin: o.margin,
    ecLevels: o.ec,
    sharedEc: o["shared-ec"] === true,
    info: { format: o["format-copies"], version: o["version-copies"] },
    repairRounds: o["repair-rounds"],
  };
}
const EncodeSchema = v.object({
  ...RenderSchema.entries,
  text: v.string(),
  out: v.string(),
  ec: v.optional(EcLevelSchema, "M"),
  version: v.optional(v.pipe(IntString, VersionSchema)),
  mask: v.optional(v.pipe(IntString, MaskSchema)),
});

function fail(message: string): never {
  console.error(`quad-qr: ${message}`);
  process.exit(2);
}

function parseWith<S extends v.GenericSchema>(schema: S, args: ParsedArgs): v.InferOutput<S> {
  const r = v.safeParse(schema, Object.fromEntries(args.options));
  if (!r.success) fail(v.summarize(r.issues));
  return r.output;
}

async function runGenerate(args: ParsedArgs): Promise<void> {
  const o = parseWith(GenerateSchema, args);
  const contents = COVERED_CORNER_NAMES.map((c) => o[c]);
  const res = await generateQuad(
    { ...searchOptions(o), version: o.version, contents, seed: o.seed },
    o.out,
    { scale: o.scale, quietZone: o["quiet-zone"] },
  );
  if (!res.search.ok) {
    const top = [...res.search.conflicts].sort((a, b) => b[1] - a[1]).slice(0, 3);
    fail(`no symbol found for version ${o.version}: ${res.search.reason}; most frequent conflicts: ${top.map(([k, n]) => `${k} (${n})`).join(", ")}. Try a higher --version or shorter contents (quad-qr capacity --version N shows what fits).`);
  }
  res.search.frames.forEach((f, k) => {
    console.log(`cover ${COVERED_CORNER_NAMES[k]}: ec ${f.ec}, mask ${f.mask}, ${f.errorCodewords.length} planned error codewords, content ${new TextEncoder().encode(contents[k] ?? "").length} B (${f.content.length} bits with header and terminator)`);
  });
  console.log(`wrote ${join(o.out, "quad.png")} and 4 covered views (rank ${res.search.rank} of ${res.search.nVars} unknowns)`);
}

async function runCapacity(args: ParsedArgs): Promise<void> {
  const o = parseWith(CapacitySchema, args);
  const opts = searchOptions(o);
  const describe = (r: CapacityResult): string => {
    const total = r.lengths.reduce((a, b) => a + b, 0);
    const frames = r.result?.frames.map((f) => `${f.ec}/mask ${f.mask}/${f.errorCodewords.length} planned errors`).join(", ") ?? "no symbol";
    return `${r.lengths.join(" + ")} = ${total} bytes (${frames})`;
  };
  const equal = maxEqualLength(o.version, opts);
  console.log(`version ${o.version}, margin ${o.margin}: equal lengths ${describe(equal)}`);
  if (o.unequal === true) console.log(`version ${o.version}, margin ${o.margin}: largest total ${describe(maxTotalLength(o.version, opts, equal))}`);
  console.log("lengths are byte-mode contents, in the order bottom-right, top-right, top-left, bottom-left covered");
}

async function runEncode(args: ParsedArgs): Promise<void> {
  const o = parseWith(EncodeSchema, args);
  const r = encode([autoSegment(o.text)], { ec: o.ec, ...(o.version === undefined ? {} : { version: o.version }), ...(o.mask === undefined ? {} : { mask: o.mask }) });
  mkdirSync(dirname(o.out), { recursive: true });
  await Bun.write(o.out, encodePng(rasterize(r.matrix, { scale: o.scale, quietZone: o["quiet-zone"] })));
  console.log(`wrote ${o.out}: version ${r.version}-${r.ec}, mask ${r.mask}`);
}

async function runVerify(args: ParsedArgs): Promise<void> {
  const dir = args.positional[0];
  if (dir === undefined) fail("verify needs a directory (see quad-qr verify --help)");
  const text = await Bun.file(join(dir, "manifest.json")).text();
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    fail(`${join(dir, "manifest.json")} is not JSON: ${e instanceof Error ? e.message : "parse error"}`);
  }
  const m = v.safeParse(ManifestSchema, raw);
  if (!m.success) fail(`${join(dir, "manifest.json")} has an unexpected shape: ${v.summarize(m.issues)}`);
  const { verify, verdictTable } = await import("./verify/readers.ts");
  const verdicts = await verify(m.output.images.filter((i) => i.expected !== undefined).map((i) => ({ file: join(dir, i.file), label: i.label, expected: i.expected ?? "" })));
  console.log(verdictTable(verdicts));
}

function completionZsh(): string {
  const cmdList = COMMANDS.map((c) => `'${c.name}:${c.summary}'`).join(" ");
  const cases = COMMANDS.map((c) => {
    const opts = [...c.options, ...GLOBAL_OPTS]
      .map((o) => `'--${o.name}[${o.help.replaceAll("'", "").replaceAll("[", "(").replaceAll("]", ")")}]${o.value ? `:${o.value}:${o.choices ? `(${o.choices.join(" ")})` : ""}` : ""}'`)
      .join(" ");
    const extra = c.name === "verify" ? " '1:directory:_files -/'" : c.name === "completion" ? " '1:shell:(zsh)'" : "";
    return `    ${c.name}) _arguments ${opts}${extra} ;;`;
  }).join("\n");
  return `#compdef quad-qr
_quad_qr() {
  local -a cmds
  cmds=(${cmdList})
  if (( CURRENT == 2 )); then
    _describe 'command' cmds
    return
  fi
  shift words
  (( CURRENT-- ))
  case $words[1] in
${cases}
  esac
}
compdef _quad_qr quad-qr
`;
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
