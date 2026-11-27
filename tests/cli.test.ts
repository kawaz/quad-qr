// Spec of the CLI as a user runs it (a child process): contents to corners, the version default, each output format
// and destination, the error messages, and help / completion / parser listing the same options.

import { describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as v from "valibot";
import { OPTION_SCHEMAS } from "../src/cli/main.ts";
import { ManifestSchema } from "../src/cli/output.ts";
import { COMMANDS, completionZsh, helpText } from "../src/cli/spec.ts";

const MAIN = join(import.meta.dir, "..", "src", "cli", "main.ts");

type Run = { code: number; stdout: Uint8Array; text: string; stderr: string };
async function run(...args: string[]): Promise<Run> {
  const proc = Bun.spawn(["bun", MAIN, ...args], { stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([new Response(proc.stdout).bytes(), new Response(proc.stderr).text(), proc.exited]);
  return { code, stdout, text: new TextDecoder().decode(stdout), stderr };
}

const CornerSchema = v.object({ content: v.string(), ec: v.string(), mask: v.number(), plannedErrorCodewords: v.number(), covered: v.optional(v.array(v.string())) });
const DocumentSchema = v.object({
  version: v.number(),
  margin: v.number(),
  coverScale: v.number(),
  size: v.number(),
  matrix: v.array(v.pipe(v.string(), v.regex(/^[01]+$/))),
  corners: v.object({ "bottom-right": CornerSchema, "top-right": CornerSchema, "top-left": CornerSchema, "bottom-left": CornerSchema }),
});
function document(r: Run): v.InferOutput<typeof DocumentSchema> {
  expect(r.code).toBe(0);
  return v.parse(DocumentSchema, JSON.parse(r.text));
}
const contentsOf = (d: v.InferOutput<typeof DocumentSchema>): string[] => [d.corners["bottom-right"].content, d.corners["top-right"].content, d.corners["top-left"].content, d.corners["bottom-left"].content];

function tempDir(): string {
  return mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "quad-qr-cli-"));
}

describe("generate: contents and version", () => {
  test.each([
    [["q"], ["q", "q", "q", "q"]],
    [["a", "b"], ["a", "b", "a", "b"]],
    [["a", "b", "c"], ["a", "b", "c", "a"]],
    [["n", "e", "s", "w"], ["n", "e", "s", "w"]],
  ])("%p is given to bottom-right, top-right, top-left, bottom-left cyclically", async (contents, perCorner) => {
    expect(contentsOf(document(await run("generate", ...contents, "--format", "json")))).toEqual(perCorner);
  });
  // Options may follow the contents; after -- a content may look like an option.
  test("options after the contents, -- before a content starting with --", async () => {
    expect(contentsOf(document(await run("generate", "a", "--format", "json", "--", "--b")))).toEqual(["a", "--b", "a", "--b"]);
  });
  // DR-0007: the smallest version keeping margin 2 (version 5 for one byte per corner: L corrects 13 codewords a
  // block and the default fingertip disc hides 11; versions 2-4 carry a byte only with less or not at all). The
  // diagnostic names the cover in modules, the same at every version.
  test("the version defaults to the smallest that keeps margin 2 and says so", async () => {
    const r = await run("generate", "n", "e", "s", "w", "--format", "json");
    expect(document(r)).toMatchObject({ version: 5, margin: 2, coverScale: 1.3 });
    expect(r.stderr).toContain("version 5 (the smallest keeping margin 2), margin 2, cover scale 1.3 (a disc 12.9 modules across on each corner's finder, 95 modules hidden)");
  });
  // A fixed version keeps the largest margin that fits there; version 4 carries one byte with margin 0 only.
  test("--version fixes the version", async () => {
    const r = await run("generate", "n", "--version", "4", "--format", "json");
    expect(document(r)).toMatchObject({ version: 4, margin: 0, coverScale: 1.3 });
    expect(r.stderr).toContain("version 4, margin 0, cover scale 1.3");
  });
  test("--cover-scale sets the size of the fingertip", async () => {
    const r = await run("generate", "n", "--version", "5", "--cover-scale", "2", "--format", "json");
    expect(document(r)).toMatchObject({ version: 5, coverScale: 2 });
    expect(r.stderr).toContain("cover scale 2 (a disc 19.8 modules across on each corner's finder, 173 modules hidden)");
  });
});

describe("generate: formats and destinations", () => {
  test("text is the default on standard output: half blocks, two module rows per line", async () => {
    const r = await run("generate", "n", "--version", "5");
    expect(r.code).toBe(0);
    const lines = r.text.split("\n").filter((l) => l !== "");
    expect(lines.length).toBe(Math.ceil((37 + 8) / 2));
    expect(lines.every((l) => /^[ ▀▄█]{45}$/.test(l))).toBe(true);
    expect(r.stderr).not.toContain("wrote");
  });
  test("svg and png on standard output", async () => {
    const svg = await run("generate", "n", "--format", "svg");
    expect(svg.text.startsWith("<svg ")).toBe(true);
    const png = await run("generate", "n", "--format", "png");
    expect(Array.from(png.stdout.subarray(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  });
  test("text with --covers labels each of the five views", async () => {
    const r = await run("generate", "a", "b", "--covers");
    const labels = r.text.split("\n").filter((l) => l.startsWith("# ")).map((l) => l.replace(/ \([LMQH], mask \d\)$/, " (EC, mask)"));
    expect(labels).toEqual(["# quad (nothing covered)", "# cover bottom-right (EC, mask)", "# cover top-right (EC, mask)", "# cover top-left (EC, mask)", "# cover bottom-left (EC, mask)"]);
  });
  test("json with --covers carries the covered matrices", async () => {
    const d = document(await run("generate", "a", "--format", "json", "--covers"));
    expect(d.corners["top-left"].covered?.length).toBe(d.size);
  });
  // --out DIR: png by default, one file per view and format, a manifest listing the images with what they read as.
  test("--out writes png by default, the covered views with --covers, and a manifest", async () => {
    const dir = tempDir();
    try {
      const r = await run("generate", "a", "b", "c", "d", "--out", dir, "--covers");
      expect(r.code).toBe(0);
      expect(readdirSync(dir).sort()).toEqual(["cover-bottom-left.png", "cover-bottom-right.png", "cover-top-left.png", "cover-top-right.png", "manifest.json", "quad.png"]);
      const m = v.parse(ManifestSchema, JSON.parse(await Bun.file(join(dir, "manifest.json")).text()));
      expect(m.images.map((i) => [i.file, i.expected])).toEqual([
        ["quad.png", undefined],
        ["cover-bottom-right.png", "a"],
        ["cover-top-right.png", "b"],
        ["cover-top-left.png", "c"],
        ["cover-bottom-left.png", "d"],
      ]);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
  // --cover-style: one PNG per corner and painting of the disc, each listed with the corner's content.
  test("--cover-style paints the covered PNG files", async () => {
    const dir = tempDir();
    try {
      const r = await run("generate", "a", "b", "--version", "5", "--out", dir, "--covers", "--cover-style", "skin,noise");
      expect(r.code).toBe(0);
      const corners = ["bottom-right", "top-right", "top-left", "bottom-left"];
      expect(readdirSync(dir).sort()).toEqual([...corners.flatMap((c) => [`cover-${c}-noise.png`, `cover-${c}-skin.png`]), "manifest.json", "quad.png"].sort());
      const m = v.parse(ManifestSchema, JSON.parse(await Bun.file(join(dir, "manifest.json")).text()));
      expect(m.images.filter((i) => i.file.startsWith("cover-top-right-")).map((i) => [i.file, i.expected])).toEqual([
        ["cover-top-right-skin.png", "b"],
        ["cover-top-right-noise.png", "b"],
      ]);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
  // One content everywhere: the uncovered symbol is expected to read as it too (verify measures whether it does).
  test("several formats into a directory; one content gives the uncovered symbol an expected content", async () => {
    const dir = tempDir();
    try {
      expect((await run("generate", "same", "--out", dir, "--format", "svg,text,json")).code).toBe(0);
      expect(readdirSync(dir).sort()).toEqual(["manifest.json", "quad.json", "quad.svg", "quad.txt"]);
      const m = v.parse(ManifestSchema, JSON.parse(await Bun.file(join(dir, "manifest.json")).text()));
      expect(m.images.map((i) => [i.file, i.format, i.expected])).toEqual([
        ["quad.svg", "svg", "same"],
        ["quad.txt", "text", "same"],
      ]);
      const v2 = await run("verify", dir);
      expect(v2.code).toBe(2);
      expect(v2.stderr).toContain("lists no PNG image with an expected content");
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
});

describe("errors name the cause and the remedy", () => {
  test.each([
    [["generate", "a", "b", "c", "d", "e"], "quad-qr: give 1 to 4 contents, got 5 (see quad-qr generate --help)"],
    [["generate", "--format", "json"], "quad-qr: generate needs 1-4 contents (see quad-qr generate --help)"],
    [["generate", "a", "--format", "text,svg"], "quad-qr: standard output takes one format, got text,svg; give --out DIR to write several"],
    [["generate", "a", "--format", "svg", "--covers"], "quad-qr: --covers writes one svg per view; give --out DIR"],
    [["generate", "a", "--format", "gif"], "quad-qr: --format: must be a comma separated list of text, svg, png, json"],
    [["generate", "a", "--version", "1"], "quad-qr: version must be 2-10 (version 1 has too few free modules for a quad symbol)"],
    [["generate", "a", "--version", "11"], "quad-qr: version must be 2-10"],
    [["generate", "x".repeat(60)], "quad-qr: contents of 60, 60, 60, 60 bytes fit no version (2-10) with any margin and the default cover scale; shorten the contents or give a smaller cover scale (quad-qr capacity --version N shows how many bytes fit)"],
    [["generate", "a", "--cover-scale", "0.9"], "quad-qr: coverScale must be 1 or more (the disc has to hide the whole finder)"],
    [["generate", "a", "--cover-scale", "big"], "quad-qr: --cover-scale: must be a number such as 1.3"],
    [["generate", "a", "--version", "2", "--cover-scale", "2.6"], "quad-qr: coverScale 2.6 is too large for version 2 (at most 2.52: a larger disc reaches the other finders, timing or format information)"],
    [["generate", "a", "--cover-style", "skin"], "quad-qr: --cover-style paints the covered PNG files; add --covers, --format png and --out DIR"],
    [["generate", "a", "--cover-style", "blue"], "quad-qr: --cover-style: must be a comma separated list of white, skin, black, red, noise"],
    [["generate", "a", "--colour", "red"], "quad-qr: unknown option --colour for 'generate' (see quad-qr generate --help)"],
    [["capacity", "--margin", "1"], "quad-qr: capacity needs --version N (see quad-qr capacity --help)"],
    [["encode", "a", "b"], "quad-qr: encode takes one content, got 2 (see quad-qr encode --help)"],
    [["verify", "/nonexistent-quad-qr-dir"], "quad-qr: /nonexistent-quad-qr-dir/manifest.json not found; write the directory with --out /nonexistent-quad-qr-dir --format png"],
  ])("%p", async (args, message) => {
    const r = await run(...args);
    expect(r.code).toBe(2);
    expect(r.stderr.trim()).toBe(message);
    expect(r.stdout.length).toBe(0);
  });
});

describe("capacity and encode", () => {
  test("capacity prints the equal length per corner", async () => {
    const r = await run("capacity", "--version", "5");
    expect(r.code).toBe(0);
    // Measured: 16 bytes per corner at version 5, margin 0, under the default fingertip.
    const n = Number(/version 5, margin 0, cover scale 1.3: (\d+) bytes per corner/.exec(r.text)?.[1]);
    expect(n).toBeGreaterThanOrEqual(16);
  });
  test("encode writes a standard symbol in the same formats", async () => {
    const r = await run("encode", "HELLO", "--format", "json");
    expect(r.code).toBe(0);
    const d = v.parse(v.object({ version: v.number(), ec: v.string(), content: v.string(), matrix: v.array(v.string()) }), JSON.parse(r.text));
    expect(d).toMatchObject({ version: 1, ec: "M", content: "HELLO" });
    expect(d.matrix.length).toBe(21);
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
      const schema = cmd.name === "generate" || cmd.name === "capacity" || cmd.name === "encode" ? OPTION_SCHEMAS[cmd.name] : undefined;
      expect(Object.keys(schema?.entries ?? {}).sort()).toEqual(listed.sort());
    });
  }
  test("the generate help states the corner order and the cyclic rule", () => {
    const help = helpText(COMMANDS.find((c) => c.name === "generate"));
    expect(help).toContain("bottom-right, top-right, top-left, bottom-left in this order and repeated: 1 content -> 1111");
    expect(help).toContain("2 -> 1212");
    expect(help).toContain("3 -> 1231, 4 -> 1234");
  });
  test("--out completes directories", () => {
    expect(completionZsh().match(/'--out\[[^\]]*\]:DIR:_files -\/'/g)?.length).toBe(2);
  });
  test("list options complete each element", () => {
    expect(completionZsh()).toContain("'--format[output formats, comma separated; several need --out (default: text to standard output, png with --out)]:FORMATS:_sequence compadd - text svg png json'");
  });
});
