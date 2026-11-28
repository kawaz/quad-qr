#!/usr/bin/env bun
// quad-qr CLI: generates a four-finder QR code whose covered corner selects one of 1-4 contents.
// Writes one format (text, svg, json) to stdout; diagnostics go to stderr. Saving is left to shell redirection.

import * as v from "valibot";
import pkg from "../../package.json" with { type: "json" };
import { CORNERS, generate, type Matrix, SUPPORTED_QR_VERSIONS, toSvg, toText } from "../index.ts";

const FORMATS = ["text", "svg", "json"] as const;
const FormatSchema = v.picklist(FORMATS, `--format must be one of ${FORMATS.join(", ")}`);
const MIN_QR_VERSION = Math.min(...SUPPORTED_QR_VERSIONS);
const MAX_QR_VERSION = Math.max(...SUPPORTED_QR_VERSIONS);
const QR_VERSION_MESSAGE = `--qr-version must be an integer ${MIN_QR_VERSION}-${MAX_QR_VERSION}`;
const QrVersionSchema = v.pipe(
  v.string(),
  v.digits(QR_VERSION_MESSAGE),
  v.toNumber(),
  v.minValue(MIN_QR_VERSION, QR_VERSION_MESSAGE),
  v.maxValue(MAX_QR_VERSION, QR_VERSION_MESSAGE),
);

const HELP = `quad-qr - QR code with finders in all four corners; covering one corner with a finger reads a different content

Usage: quad-qr [--version] [--qr-version N] [--format ${FORMATS.join("|")}] [--help] [--] TEXT...

Arguments:
  TEXT...           1-4 contents assigned cyclically to ${CORNERS.join(", ")}
                    (1 -> 1111, 2 -> 1212, 3 -> 1231, 4 -> 1234). Use -- before text starting with --.

Options:
  --version         show the quad-qr version
  --qr-version N    fix the QR version ${MIN_QR_VERSION}-${MAX_QR_VERSION}; fails if the contents do not fit it
                    (default: the smallest QR version that keeps the full reader margin)
  --format FORMAT   one of ${FORMATS.join(", ")} (default: text, Unicode half blocks for a light background)
  --help            show this help

Output goes to stdout (svg: 8 px per module, quiet zone 4 modules); redirect it to save a file.`;

function fail(message: string): never {
  console.error(`quad-qr: ${message}`);
  process.exit(2);
}

function parseArg<S extends v.GenericSchema<string, unknown>>(schema: S, raw: string): v.InferOutput<S> {
  const r = v.safeParse(schema, raw);
  if (!r.success) fail(r.issues[0].message);
  return r.output;
}

function matrixRows(m: Matrix): string[] {
  return Array.from({ length: m.size }, (_, r) => Array.from(m.modules.subarray(r * m.size, (r + 1) * m.size)).join(""));
}

function main(argv: readonly string[]): void {
  const contents: string[] = [];
  let format: v.InferOutput<typeof FormatSchema> = "text";
  let qrVersion: number | undefined;

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] ?? "";
    if (a === "--") {
      contents.push(...argv.slice(i + 1));
      break;
    }
    if (!a.startsWith("--")) {
      contents.push(a);
      continue;
    }
    const eq = a.indexOf("=");
    const name = a.slice(2, eq === -1 ? undefined : eq);
    const inline = eq === -1 ? undefined : a.slice(eq + 1);
    if ((name === "help" || name === "version") && inline !== undefined) fail(`--${name} takes no value`);
    if (name === "help") {
      console.log(HELP);
      return;
    } else if (name === "version") {
      console.log(pkg.version);
      return;
    } else if (name === "format" || name === "qr-version") {
      const val = inline ?? argv[++i];
      if (val === undefined) fail(`--${name} needs a value`);
      if (name === "format") format = parseArg(FormatSchema, val);
      else qrVersion = parseArg(QrVersionSchema, val);
    } else {
      fail(`unknown option --${name} (see quad-qr --help)`);
    }
  }

  if (contents.length === 0) {
    if (argv.length === 0) {
      console.log(HELP);
      return;
    }
    fail("give 1-4 contents (see quad-qr --help)");
  }

  let result: ReturnType<typeof generate>;
  try {
    result = generate(contents, qrVersion === undefined ? {} : { qrVersion });
  } catch (e) {
    fail(e instanceof Error ? e.message : "invalid contents");
  }
  if (!result.ok) fail(result.error.message);
  const sym = result.value;

  console.error(`QR version ${sym.qrVersion}, margin ${sym.margin}, mask ${sym.mask}`);
  for (const c of CORNERS) {
    const content = sym.corners[c].content;
    console.error(`  cover ${c}: ${JSON.stringify(content)} (${new TextEncoder().encode(content).length} B)`);
  }

  if (format === "svg") {
    process.stdout.write(toSvg(sym.matrix));
  } else if (format === "json") {
    const doc = {
      qrVersion: sym.qrVersion,
      margin: sym.margin,
      mask: sym.mask,
      size: sym.matrix.size,
      matrix: matrixRows(sym.matrix),
      corners: Object.fromEntries(CORNERS.map((c) => [c, { content: sym.corners[c].content }])),
    };
    process.stdout.write(`${JSON.stringify(doc, null, 2)}\n`);
  } else {
    process.stdout.write(toText(sym.matrix));
  }
}

if (import.meta.main) main(process.argv.slice(2));
