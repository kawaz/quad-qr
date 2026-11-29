// End-to-end subprocess tests for the CLI.

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as v from "valibot";

const MAIN = join(import.meta.dir, "..", "src", "cli", "main.ts");

type Run = { code: number; text: string; stderr: string };
async function run(...args: string[]): Promise<Run> {
  const proc = Bun.spawn(["bun", MAIN, ...args], { stdout: "pipe", stderr: "pipe" });
  const [text, stderr, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  return { code, text, stderr };
}

const Corner = v.strictObject({ content: v.string() });
const JsonDoc = v.strictObject({
  qrVersion: v.number(),
  margin: v.number(),
  mask: v.number(),
  size: v.number(),
  corners: v.strictObject({ tl: Corner, tr: Corner, bl: Corner, br: Corner }),
  matrix: v.array(v.string()),
});
type JsonDoc = v.InferOutput<typeof JsonDoc>;

function parseDoc(r: Run): JsonDoc {
  expect(r.code).toBe(0);
  return v.parse(JsonDoc, JSON.parse(r.text));
}

const contentsOf = (d: JsonDoc): string[] => [
  d.corners.tl.content,
  d.corners.tr.content,
  d.corners.bl.content,
  d.corners.br.content,
];

describe("CLI", () => {
  test.each([
    [["q"], ["q", "q", "q", "q"]],
    [["a", "b"], ["a", "b", "a", "b"]],
    [["a", "b", "c"], ["a", "b", "c", "a"]],
    [["n", "e", "s", "w"], ["n", "e", "s", "w"]],
  ])("%p assigns cyclically", async (contents, perCorner) => {
    expect(contentsOf(parseDoc(await run(...contents, "--format", "json")))).toEqual(perCorner);
  });

  test("json puts the corners in assignment order before the matrix, and stderr lists the corners in the same order", async () => {
    const r = await run("a", "b", "c", "d", "--format", "json");
    const raw = v.parse(v.record(v.string(), v.unknown()), JSON.parse(r.text));
    expect(Object.keys(raw)).toEqual(["qrVersion", "margin", "mask", "size", "corners", "matrix"]);
    expect(Object.keys(parseDoc(r).corners)).toEqual(["tl", "tr", "bl", "br"]);
    expect(r.stderr.split("\n").slice(1, 5)).toEqual([
      '  cover tl: "a" (1 B)',
      '  cover tr: "b" (1 B)',
      '  cover bl: "c" (1 B)',
      '  cover br: "d" (1 B)',
    ]);
  });

  test("options after contents and -- before leading-dash content", async () => {
    expect(contentsOf(parseDoc(await run("a", "--format", "json", "--", "--b")))).toEqual(["a", "--b", "a", "--b"]);
  });

  test("--version prints the package version and exits", async () => {
    const pkg = v.parse(v.object({ version: v.string() }), JSON.parse(readFileSync(join(import.meta.dir, "..", "package.json"), "utf8")));
    for (const args of [["--version"], ["a", "--version"]]) {
      const r = await run(...args);
      expect([r.code, r.text, r.stderr]).toEqual([0, `${pkg.version}\n`, ""]);
    }
  });

  test("the QR version is chosen automatically and reported on stderr", async () => {
    const short = await run("n", "--format", "json");
    expect([parseDoc(short).qrVersion, parseDoc(short).margin, parseDoc(short).size]).toEqual([6, 3, 41]);
    expect(short.stderr).toContain("QR version 6, margin 3");
    const long = parseDoc(await run("https://gemini.google.com", "--format", "json"));
    expect([long.qrVersion, long.margin, long.size]).toEqual([9, 3, 53]);
  });

  test("--qr-version fixes the QR version", async () => {
    for (const args of [["--qr-version", "5"], ["--qr-version=5"]]) {
      const r = await run("n", ...args, "--format", "json");
      const d = parseDoc(r);
      expect([d.qrVersion, d.margin, d.size]).toEqual([5, 2, 37]);
      expect(r.stderr).toContain("QR version 5, margin 2");
    }
    expect(parseDoc(await run("--qr-version", "9", "https://x.com", "--format", "json")).qrVersion).toBe(9);
  });

  test("stdout defaults to text half blocks; svg and json are the other outputs", async () => {
    const txt = await run("n");
    expect(txt.code).toBe(0);
    const lines = txt.text.split("\n").filter((l) => l !== "");
    expect(lines.length).toBe(Math.ceil((41 + 8) / 2));
    expect(lines.every((l) => /^[ ▀▄█]{49}$/.test(l))).toBe(true);
    expect((await run("n", "--format", "text")).text).toBe(txt.text);

    const svg = await run("n", "--format", "svg");
    expect(svg.code).toBe(0);
    expect(svg.text.startsWith(`<svg xmlns="http://www.w3.org/2000/svg" width="392" height="392" viewBox="0 0 49 49"`)).toBe(true);
    expect((await run("n", "--format=svg")).text).toBe(svg.text);
  });

  test("--help lists exactly the options the parser accepts", async () => {
    const r = await run("--help");
    expect(r.code).toBe(0);
    expect(r.text).toContain("Usage: quad-qr [--version] [--qr-version N] [--format text|svg|json] [--help] [--] TEXT...");
    expect(r.text).toContain("one of text, svg, json");
    const listed = [...r.text.matchAll(/^ {2}--([a-z-]+)/gm)].map((m) => m[1]);
    expect(listed).toEqual(["version", "qr-version", "format", "help"]);

    expect((await run()).text).toBe(r.text);
    expect((await run("a", "--help")).text).toBe(r.text);
    expect((await run("a", "--version")).code).toBe(0);
    expect((await run("a", "--qr-version", "7")).code).toBe(0);
    expect((await run("a", "--format", "json")).code).toBe(0);
  });

  test.each([
    [["a", "b", "c", "d", "e"], "give 1 to 4 contents, got 5"],
    [["--format", "json"], "give 1-4 contents"],
    [["--", "a", "b", "c", "d", "e"], "give 1 to 4 contents, got 5"],
    [["a", "--format", "png"], "--format must be one of text, svg, json"],
    [["a", "--format", "text,svg"], "--format must be one of text, svg, json"],
    [["a", "--format"], "--format needs a value"],
    [["a", "--version=9"], "--version takes no value"],
    [["a", "--qr-version"], "--qr-version needs a value"],
    [["a", "--qr-version", "4"], "--qr-version must be an integer 5-9"],
    [["a", "--qr-version", "10"], "--qr-version must be an integer 5-9"],
    [["a", "--qr-version", "abc"], "--qr-version must be an integer 5-9"],
    [["a", "--qr-version", "6.5"], "--qr-version must be an integer 5-9"],
    [["a", "--qr-version="], "--qr-version must be an integer 5-9"],
    [["x".repeat(20), "--qr-version", "5"], "contents are too long to fit QR version 5; shorten them or choose a higher QR version"],
    [["a", "--help=x"], "--help takes no value"],
    [["a", "--invert"], "unknown option --invert"],
    [["a", "--unknown"], "unknown option --unknown"],
    [["a", "--out", "dir"], "unknown option --out"],
    [["a", "--covers"], "unknown option --covers"],
    [["a", "--scale", "4"], "unknown option --scale"],
    [["a", "--padding", "2"], "unknown option --padding"],
    [["x".repeat(60)], "contents are too long to fit; shorten them"],
  ])("error case %p", async (args, expected) => {
    const r = await run(...args);
    expect(r.code).toBe(2);
    expect(r.stderr).toContain(expected);
    expect(r.text).toBe("");
  });
});
