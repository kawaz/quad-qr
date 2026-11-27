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
import { generateQuad, ManifestSchema } from "./quad/generate.ts";

type OptSpec = { name: string; value?: string; help: string };
type Command = { name: string; summary: string; usage: string; options: OptSpec[] };

const RENDER_OPTS: OptSpec[] = [
  { name: "scale", value: "PX", help: "pixels per module (default 8)" },
  { name: "quiet-zone", value: "MODULES", help: "white border in modules (default 4)" },
];

const COMMANDS: Command[] = [
  {
    name: "generate",
    summary: "generate a quad symbol and its four covered views",
    usage: "quad-qr generate --version N --bottom-right TEXT --top-right TEXT --top-left TEXT --bottom-left TEXT --out DIR [options]",
    options: [
      { name: "version", value: "N", help: "symbol version (4 and up read on most readers; version 1 has no solution)" },
      ...COVERED_CORNER_NAMES.map((c) => ({ name: c, value: "TEXT", help: `content read while the ${c} corner is covered` })),
      { name: "out", value: "DIR", help: "output directory (quad.png, cover-<corner>.png, manifest.json)" },
      { name: "error-policy", value: "POLICY", help: "codewords left to error correction: none | forced-content | forced | max (default max)" },
      { name: "margin", value: "N", help: "codewords per block kept free of planned errors under max (default 0)" },
      { name: "second-copy", value: "MODE", help: "second format copy: exact | near | free (default near)" },
      { name: "seed", value: "N", help: "seed for the unconstrained modules (default 1)" },
      ...RENDER_OPTS,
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
  const fmt = (o: OptSpec): string => `  --${o.name}${o.value ? ` ${o.value}` : ""}`.padEnd(32) + o.help;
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
const GenerateSchema = v.object({
  ...RenderSchema.entries,
  version: v.pipe(IntString, VersionSchema),
  "bottom-right": v.string(),
  "top-right": v.string(),
  "top-left": v.string(),
  "bottom-left": v.string(),
  out: v.string(),
  "error-policy": v.optional(v.picklist(["none", "forced-content", "forced", "max"]), "max"),
  margin: v.optional(IntString, "0"),
  "second-copy": v.optional(v.picklist(["exact", "near", "free"]), "near"),
  seed: v.optional(IntString, "1"),
});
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
    { version: o.version, contents, errorPolicy: o["error-policy"], margin: o.margin, secondCopy: o["second-copy"], seed: o.seed },
    o.out,
    { scale: o.scale, quietZone: o["quiet-zone"] },
  );
  if (!res.search.ok) {
    const top = [...res.search.conflicts].sort((a, b) => b[1] - a[1]).slice(0, 3);
    fail(`no symbol found for version ${o.version}: ${res.search.reason}; most frequent conflicts: ${top.map(([k, n]) => `${k} (${n})`).join(", ")}. Try a higher --version or shorter contents.`);
  }
  res.search.frames.forEach((f, k) => {
    console.log(`cover ${COVERED_CORNER_NAMES[k]}: ec ${f.ec}, mask ${f.mask}, ${f.errorCodewords.length} planned error codewords, content ${f.content.length} bits`);
  });
  console.log(`wrote ${join(o.out, "quad.png")} and 4 covered views (rank ${res.search.rank} of ${res.search.nVars} unknowns)`);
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
    const opts = [...c.options, ...GLOBAL_OPTS].map((o) => `'--${o.name}[${o.help.replaceAll("'", "").replaceAll("[", "(").replaceAll("]", ")")}]${o.value ? `:${o.value}:` : ""}'`).join(" ");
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
    case "completion":
      if ((args.positional[0] ?? "zsh") !== "zsh") fail("only zsh completion is provided");
      process.stdout.write(completionZsh());
      return;
  }
}

if (import.meta.main) await main(process.argv.slice(2));
