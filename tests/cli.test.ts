// Spec of the CLI as a user runs it (a child process): contents to corners, the version, each output format, the
// error messages, and help / completion / parser listing the same options (docs/decisions/DR-0010-interface.md).

import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import * as v from "valibot";
import { OPTION_SCHEMAS } from "../src/cli/main.ts";
import { COMMANDS, completionZsh, helpText } from "../src/cli/spec.ts";

const MAIN = join(import.meta.dir, "..", "src", "cli", "main.ts");

type Run = { code: number; text: string; stderr: string };
async function run(...args: string[]): Promise<Run> {
  const proc = Bun.spawn(["bun", MAIN, ...args], { stdout: "pipe", stderr: "pipe" });
  const [text, stderr, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  return { code, text, stderr };
}

const DocumentSchema = v.strictObject({
  version: v.number(),
  margin: v.number(),
  size: v.number(),
  matrix: v.array(v.pipe(v.string(), v.regex(/^[01]+$/))),
  corners: v.strictObject({ "bottom-right": v.string(), "top-right": v.string(), "top-left": v.string(), "bottom-left": v.string() }),
});
function document(r: Run): v.InferOutput<typeof DocumentSchema> {
  expect(r.code).toBe(0);
  return v.parse(DocumentSchema, JSON.parse(r.text));
}
const contentsOf = (d: v.InferOutput<typeof DocumentSchema>): string[] => [d.corners["bottom-right"], d.corners["top-right"], d.corners["top-left"], d.corners["bottom-left"]];

describe("generate: contents and version", () => {
  test.each([
    [["q"], ["q", "q", "q", "q"]],
    [["a", "b"], ["a", "b", "a", "b"]],
    [["a", "b", "c"], ["a", "b", "c", "a"]],
  ])("%p is given to bottom-right, top-right, top-left, bottom-left cyclically", async (contents, perCorner) => {
    expect(contentsOf(document(await run("generate", ...contents, "--format", "json")))).toEqual(perCorner);
  });
  // Options may follow the contents; after -- a content may look like an option.
  test("options after the contents, -- before a content starting with --", async () => {
    expect(contentsOf(document(await run("generate", "a", "--format", "json", "--", "--b")))).toEqual(["a", "--b", "a", "--b"]);
  });
  test("version 9 by default, the margin on standard error", async () => {
    const r = await run("generate", "https://claude.ai", "https://openai.com", "https://gemini.google.com", "https://x.com", "--format", "json");
    expect(document(r)).toMatchObject({ version: 9, margin: 4, size: 53 });
    expect(r.stderr).toContain("version 9, margin 4\n  cover bottom-right: \"https://claude.ai\" (17 B)\n");
  });
  test("--version sets the version", async () => {
    expect(document(await run("generate", "https://x.com", "--version", "5", "--format", "json"))).toMatchObject({ version: 5, size: 37 });
  });
});

describe("generate: formats", () => {
  test("text is the default: half blocks, two module rows per line", async () => {
    const r = await run("generate", "a");
    expect(r.code).toBe(0);
    const lines = r.text.split("\n").filter((l) => l !== "");
    expect(lines.length).toBe(Math.ceil((53 + 8) / 2));
    expect(lines.every((l) => /^[ ▀▄█]{61}$/.test(l))).toBe(true);
  });
  test("--invert draws the light modules", async () => {
    const r = await run("generate", "a", "--invert");
    expect(r.text.split("\n")[0]).toBe("█".repeat(61));
  });
  test("svg", async () => {
    expect((await run("generate", "a", "--format", "svg")).text.startsWith("<svg ")).toBe(true);
  });
});

describe("errors name the cause and the remedy", () => {
  test.each([
    [["generate", "a", "b", "c", "d", "e"], "quad-qr: give 1 to 4 contents (see quad-qr generate --help)"],
    [["generate", "--format", "json"], "quad-qr: generate needs 1-4 contents (see quad-qr generate --help)"],
    [["generate", "a", "--format", "png"], "quad-qr: --format: must be one of text, svg, json"],
    [["generate", "a", "--version", "4"], "quad-qr: version must be 5-9"],
    [["generate", "a", "--version", "x"], "quad-qr: --version: must be a non-negative integer"],
    [["generate", "x".repeat(40)], "quad-qr: version 9 has no symbol for contents of 40, 40, 40, 40 bytes with margin 2 or more; shorten the contents"],
    [["generate", "a", "--margin", "3"], "quad-qr: unknown option --margin for 'generate' (see quad-qr generate --help)"],
    [["capacity"], "quad-qr: unknown command 'capacity' (see quad-qr --help)"],
  ])("%p", async (args, message) => {
    const r = await run(...args);
    expect(r.code).toBe(2);
    expect(r.stderr.trim()).toBe(message);
    expect(r.text.length).toBe(0);
  });
});

describe("help, completion and parser list the same options", () => {
  for (const cmd of COMMANDS) {
    const listed = cmd.sections.flatMap((s) => s.options.map((o) => o.name));
    test(`${cmd.name}`, () => {
      const help = helpText(cmd);
      const completion = completionZsh();
      for (const name of listed) {
        expect(help).toContain(`--${name}`);
        expect(completion).toContain(`'--${name}[`);
      }
      const schema = cmd.name === "generate" ? OPTION_SCHEMAS[cmd.name] : undefined;
      expect(Object.keys(schema?.entries ?? {}).sort()).toEqual(listed.sort());
    });
  }
  test("the generate help states the corner order and the cyclic rule", () => {
    const help = helpText(COMMANDS.find((c) => c.name === "generate"));
    expect(help).toContain("bottom-right, top-right, top-left, bottom-left in this order and repeated: 1 content -> 1111");
    expect(help).toContain("2 -> 1212");
    expect(help).toContain("3 -> 1231, 4 -> 1234");
  });
  test("--format completes its choices", () => {
    expect(completionZsh()).toContain("'--format[output format (default text)]:FORMAT:(text svg json)'");
  });
});
