#!/usr/bin/env bun
// quad-qr command line, on top of the library. Option values are parsed with valibot schemas at this boundary; the
// rest of the code only sees typed values. Diagnostics go to standard error, so standard output carries nothing but
// the requested output.

import * as v from "valibot";
import { CORNERS, generate } from "../api/generate.ts";
import type { Matrix } from "../qr/layout.ts";
import { toSvg } from "../render/svg.ts";
import { toText } from "../render/text.ts";
import { COMMANDS, completionZsh, FORMATS, helpText, type ParsedArgs, parseArgs } from "./spec.ts";

const IntString = v.pipe(v.string(), v.regex(/^\d+$/, "must be a non-negative integer"), v.transform(Number));
const Flag = v.pipe(v.optional(v.literal("true")), v.transform((x) => x === "true"));

const GenerateSchema = v.object({
  version: v.optional(IntString),
  format: v.optional(v.picklist(FORMATS, `must be one of ${FORMATS.join(", ")}`), "text"),
  invert: Flag,
});

/** Option schema of each command that takes options; its keys are exactly the options listed in spec.ts. */
export const OPTION_SCHEMAS = { generate: GenerateSchema };

function fail(message: string): never {
  console.error(`quad-qr: ${message}`);
  process.exit(2);
}

function parseWith<S extends v.GenericSchema>(schema: S, args: ParsedArgs): v.InferOutput<S> {
  const r = v.safeParse(schema, Object.fromEntries(args.options));
  if (!r.success) {
    const lines = r.issues.map((i) => {
      const option = v.getDotPath(i)?.split(".")[0];
      return option === undefined ? i.message : `--${option}: ${i.message}`;
    });
    fail([...new Set(lines)].join("; "));
  }
  return r.output;
}

/** Matrix rows as strings of 0 (light) and 1 (dark). */
function rows(m: Matrix): string[] {
  return Array.from({ length: m.size }, (_, r) => Array.from(m.modules.subarray(r * m.size, (r + 1) * m.size)).join(""));
}

function runGenerate(args: ParsedArgs): void {
  const o = parseWith(GenerateSchema, args);
  if (args.positional.length === 0) fail("generate needs 1-4 contents (see quad-qr generate --help)");
  const r = generate(args.positional, o.version === undefined ? {} : { version: o.version });
  if (!r.ok) fail(r.error.kind === "invalid-contents" ? `${r.error.message} (see quad-qr generate --help)` : r.error.message);
  const s = r.value;
  console.error(`version ${s.version}, margin ${s.margin}`);
  for (const c of CORNERS) console.error(`  cover ${c}: ${JSON.stringify(s.corners[c])} (${new TextEncoder().encode(s.corners[c]).length} B)`);
  switch (o.format) {
    case "text":
      process.stdout.write(toText(s.matrix, { invert: o.invert === true }));
      return;
    case "svg":
      process.stdout.write(toSvg(s.matrix));
      return;
    case "json":
      process.stdout.write(`${JSON.stringify({ version: s.version, margin: s.margin, size: s.matrix.size, matrix: rows(s.matrix), corners: s.corners }, null, 2)}\n`);
      return;
  }
}

export function main(argv: string[]): void {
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
    case "completion":
      if ((args.positional[0] ?? "zsh") !== "zsh") fail("only zsh completion is provided");
      process.stdout.write(completionZsh());
      return;
  }
}

if (import.meta.main) main(process.argv.slice(2));
