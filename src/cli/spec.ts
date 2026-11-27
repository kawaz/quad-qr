// The command table of the CLI and everything derived from it: argument parsing, --help text and the zsh
// completion. Keeping the three on one table is what keeps them in step.

import { DEFAULT_VERSION, VERSION_RANGE } from "../api/generate.ts";

/** text: Unicode half blocks; svg: an image; json: a document describing the result (matrix rows as 0/1). */
export const FORMATS = ["text", "svg", "json"] as const;

/** choices: values offered by the completion and listed in the help. */
export type OptSpec = { name: string; value?: string; help: string; choices?: readonly string[] };
type Section = { title: string; options: OptSpec[] };
/** zsh: the _arguments spec of the positional arguments. */
type Arguments = { name: string; help: string; zsh: string };
export type Command = { name: string; summary: string; usage: string; args?: Arguments; sections: Section[] };

const CORNER_ORDER = "bottom-right, top-right, top-left, bottom-left";

export const COMMANDS: Command[] = [
  {
    name: "generate",
    summary: "generate a quad symbol: each covered corner reads as one of the contents",
    usage: "quad-qr generate [options] [--] TEXT...",
    args: {
      name: "TEXT...",
      help: `1-4 contents, given to the covered corners ${CORNER_ORDER} in this order and repeated: 1 content -> 1111 (every corner reads it), 2 -> 1212 (diagonal corners alike), 3 -> 1231, 4 -> 1234. Up to about 29 bytes each (an URL such as https://gemini.google.com is 25). Put -- before a content that starts with --.`,
      zsh: "'*:content: '",
    },
    sections: [
      {
        title: "Options",
        options: [
          { name: "version", value: "N", help: `symbol version ${VERSION_RANGE} (default ${DEFAULT_VERSION}; a lower version has larger modules and carries less)` },
          { name: "format", value: "FORMAT", choices: FORMATS, help: "output format (default text)" },
          { name: "invert", help: "text: draw the light modules as blocks, for a terminal with a dark background" },
        ],
      },
    ],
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
  const choices = o.choices === undefined ? "" : `; one of ${o.choices.join(" | ")}`;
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
  const action = o.choices === undefined ? "" : `(${o.choices.join(" ")})`;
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
