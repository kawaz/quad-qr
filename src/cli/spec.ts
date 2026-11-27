// The command table of the CLI and everything derived from it: argument parsing, --help text and the zsh
// completion. Keeping the three on one table is what keeps them in step.

import { VERSION_RANGE } from "../api/common.ts";
import { EC_LEVELS } from "../qr/tables.ts";
import { FORMATS } from "./output.ts";
import { COVER_SHAPES, COVER_STYLES } from "./png.ts";

/**
 * choices: values offered by the completion and listed in the help. list: a comma separated list of them.
 * zsh: the completion action when the value is not one of fixed choices (e.g. directories).
 */
export type OptSpec = { name: string; value?: string; help: string; choices?: readonly string[]; list?: true; zsh?: string };
type Section = { title: string; options: OptSpec[] };
/** zsh: the _arguments spec of the positional arguments. */
type Arguments = { name: string; help: string; zsh: string };
export type Command = { name: string; summary: string; usage: string; args?: Arguments; sections: Section[] };

const CORNER_ORDER = "bottom-right, top-right, top-left, bottom-left";

const RENDER_OPTS: OptSpec[] = [
  { name: "format", value: "FORMATS", list: true, choices: FORMATS, help: "output formats, comma separated; several need --out (default: text to standard output, png with --out)" },
  { name: "invert", help: "text: draw the light modules as blocks, for a terminal with a dark background" },
  { name: "scale", value: "PX", help: "svg / png: pixels per module (default 8)" },
  { name: "quiet-zone", value: "MODULES", help: "light border in modules (default 4)" },
];

const SEARCH_SECTION: Section = {
  title: "Search options (for experiments; the defaults are what the measurements in docs/findings/ use)",
  options: [
    { name: "shared-ec", help: "all four frames use the same EC level" },
    { name: "error-policy", value: "POLICY", help: "codewords left to error correction (default max)", choices: ["none", "cover", "max"] },
    { name: "format-copies", value: "MODES", help: "format copy 0,copy 1: exact | near (3 bits off) | free (default exact,near)" },
    { name: "version-copies", value: "MODES", help: "version copy 0,copy 1, version 7 and up (default free,near)" },
    { name: "repair-rounds", value: "N", help: "rounds that move contradicting codewords into the planned errors (default 8)" },
    { name: "cover-fill", value: "FILL", help: "what a reader sees under the cover: any assumes nothing, white lets covered bits that agree with white cost nothing (default any)", choices: ["any", "white"] },
  ],
};

const MARGIN: OptSpec = { name: "margin", value: "N", help: "codewords per block of correction capacity kept free for printing and camera noise (default 0)" };
const MIN_MARGIN: OptSpec = { name: "margin", value: "N", help: "keep at least N codewords per block of correction capacity free for camera noise; the symbol keeps as many as fit (default: aim for 2, else the most that fits)" };
const COVER_SIZE: OptSpec = { name: "cover-size", value: "N", help: "side in modules of the square a finger hides at a corner, 8 or more (default: 30% of the symbol side)" };
const EC: OptSpec = { name: "ec", value: "LEVELS", list: true, choices: EC_LEVELS, help: "EC levels the frames may use, comma separated (default L,M,Q,H; the cheapest that works is taken)" };

export const COMMANDS: Command[] = [
  {
    name: "generate",
    summary: "generate a quad symbol: each covered corner reads as one of the contents",
    usage: "quad-qr generate [options] [--] TEXT...",
    args: {
      name: "TEXT...",
      help: `1-4 contents, given to the covered corners ${CORNER_ORDER} in this order and repeated: 1 content -> 1111 (every corner reads it), 2 -> 1212 (diagonal corners alike), 3 -> 1231, 4 -> 1234. Put -- before a content that starts with --. Contents are packed in the fewest bits but never changed: lower case needs 8 bits a letter, so an URL written in upper case (HTTPS://CLAUDE.AI; scheme and host ignore case) fits more.`,
      zsh: "'*:content: '",
    },
    sections: [
      {
        title: "Options",
        options: [
          { name: "version", value: "N", help: `symbol version ${VERSION_RANGE} (default: the smallest that keeps the margin)` },
          MIN_MARGIN,
          COVER_SIZE,
          EC,
          ...RENDER_OPTS,
          { name: "out", value: "DIR", zsh: "_files -/", help: "write files into DIR instead of standard output: quad.<ext>, cover-<corner>.<ext> with --covers, and manifest.json for verify" },
          { name: "covers", help: "also output the symbol with each corner covered (json: in the document)" },
          { name: "cover-style", value: "STYLES", list: true, choices: COVER_STYLES, help: "png with --covers: how the covers are painted, comma separated; files become cover-<corner>-<style>-<shape>.png (default white)" },
          { name: "cover-shape", value: "SHAPES", list: true, choices: COVER_SHAPES, help: "png with --covers: square, or circle (a quarter disc inside it), comma separated (default square)" },
          { name: "seed", value: "N", help: "seed for the modules no frame constrains (default 1)" },
        ],
      },
      SEARCH_SECTION,
    ],
  },
  {
    name: "capacity",
    summary: "measure how many bytes the four corners carry at a version",
    usage: "quad-qr capacity --version N [options]",
    sections: [
      {
        title: "Options",
        options: [
          { name: "version", value: "N", help: `symbol version ${VERSION_RANGE}` },
          MARGIN,
          COVER_SIZE,
          EC,
          { name: "unequal", help: "also lengthen single corners beyond the equal maximum (largest total; slower)" },
        ],
      },
      SEARCH_SECTION,
    ],
  },
  {
    name: "encode",
    summary: "encode a standard (three-finder) QR code, for comparison",
    usage: "quad-qr encode [options] [--] TEXT",
    args: { name: "TEXT", help: "content", zsh: "'1:content: '" },
    sections: [
      {
        title: "Options",
        options: [
          { name: "ec", value: "LEVEL", choices: EC_LEVELS, help: "error correction level (default M)" },
          { name: "version", value: "N", help: "version 1-20 (default: the smallest that fits)" },
          { name: "mask", value: "N", help: "mask 0-7 (default: lowest penalty)" },
          ...RENDER_OPTS,
          { name: "out", value: "DIR", zsh: "_files -/", help: "write files into DIR instead of standard output: qr.<ext> and manifest.json for verify" },
        ],
      },
    ],
  },
  {
    name: "verify",
    summary: "read the PNG images of an output directory with every reader",
    usage: "quad-qr verify DIR",
    args: { name: "DIR", help: "a directory written with --out DIR --format png (generate also needs --covers)", zsh: "'1:directory:_files -/'" },
    sections: [],
  },
  {
    name: "completion",
    summary: "print the shell completion script",
    usage: "quad-qr completion zsh",
    args: { name: "SHELL", help: "zsh", zsh: "'1:shell:(zsh)'" },
    sections: [],
  },
];

const GLOBAL_OPTS: OptSpec[] = [{ name: "help", help: "show help" }];

function optionLine(o: OptSpec): string {
  const choices = o.choices === undefined ? "" : `; ${o.list === true ? "any of" : "one of"} ${o.choices.join(" | ")}`;
  return `  --${o.name}${o.value === undefined ? "" : ` ${o.value}`}`.padEnd(30) + o.help + choices;
}

export function helpText(cmd?: Command): string {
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
      ...GLOBAL_OPTS.map(optionLine),
      "",
      "Environment: none",
    ].join("\n");
  }
  return [
    `Usage: ${cmd.usage}`,
    "",
    cmd.summary,
    ...(cmd.args === undefined ? [] : ["", "Arguments:", `  ${cmd.args.name.padEnd(28)}${cmd.args.help}`]),
    ...cmd.sections.flatMap((s) => ["", `${s.title}:`, ...s.options.map(optionLine)]),
    "",
    "Global options:",
    ...GLOBAL_OPTS.map(optionLine),
  ].join("\n");
}

export type ParsedArgs = { positional: string[]; options: Map<string, string>; help: boolean };

/** Options may come before or after the positional arguments; everything after -- is positional. */
export function parseArgs(argv: readonly string[], cmd: Command): ParsedArgs | string {
  const known = new Map(cmd.sections.flatMap((s) => s.options).map((o) => [o.name, o]));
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

function zshOption(o: OptSpec): string {
  const help = o.help.replaceAll("'", "").replaceAll("[", "(").replaceAll("]", ")");
  if (o.value === undefined) return `'--${o.name}[${help}]'`;
  const action = o.zsh !== undefined ? o.zsh : o.choices === undefined ? "" : o.list === true ? `_sequence compadd - ${o.choices.join(" ")}` : `(${o.choices.join(" ")})`;
  return `'--${o.name}[${help}]:${o.value}:${action}'`;
}

export function completionZsh(): string {
  const cmdList = COMMANDS.map((c) => `'${c.name}:${c.summary.replaceAll("'", "")}'`).join(" ");
  const cases = COMMANDS.map((c) => {
    const opts = [...c.sections.flatMap((s) => s.options), ...GLOBAL_OPTS].map(zshOption).join(" ");
    return `    ${c.name}) _arguments ${opts}${c.args === undefined ? "" : ` ${c.args.zsh}`} ;;`;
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
