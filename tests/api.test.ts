// Spec of the library: contents to corners, the version, failures as values, and the direction of the layers
// (docs/decisions/DR-0010-interface.md).

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { CORNERS, DEFAULT_VERSION, generate } from "../src/index.ts";
import { frameView } from "../src/quad/model.ts";
import { decodeMatrix } from "../scripts/lib/decode.ts";

/** Content each frame decodes to with the fingertip painted dark (frame k = CORNERS[k] covered). */
function readCorners(matrix: Parameters<typeof frameView>[0]): string[] {
  return CORNERS.map((_, k) => {
    const d = decodeMatrix(frameView(matrix, k, () => 1));
    return d.ok ? d.text : `(${d.reason})`;
  });
}

describe("contents to corners", () => {
  // The order is the frame order of the core; with 2 contents the diagonal corners share one.
  test("corner order", () => expect(CORNERS).toEqual(["bottom-right", "top-right", "top-left", "bottom-left"]));
  test.each([
    [["https://a.jp"], ["https://a.jp", "https://a.jp", "https://a.jp", "https://a.jp"]],
    [["https://a.jp", "https://b.jp"], ["https://a.jp", "https://b.jp", "https://a.jp", "https://b.jp"]],
    [["https://a.jp", "https://b.jp", "https://c.jp"], ["https://a.jp", "https://b.jp", "https://c.jp", "https://a.jp"]],
    [["https://a.jp", "https://b.jp", "https://c.jp", "https://d.jp"], ["https://a.jp", "https://b.jp", "https://c.jp", "https://d.jp"]],
  ])("%p is assigned cyclically and read back", (contents, expected) => {
    const r = generate(contents);
    if (!r.ok) throw new Error(r.error.message);
    expect(CORNERS.map((c) => r.value.corners[c])).toEqual(expected);
    expect(readCorners(r.value.matrix)).toEqual(expected);
  });
  test.each([[[]], [["a", "b", "c", "d", "e"]]])("%p is not 1-4 contents", (contents) => {
    expect(generate(contents)).toEqual({ ok: false, error: { kind: "invalid-contents", message: "give 1 to 4 contents" } });
  });
});

describe("version", () => {
  test("the default is version 9", () => {
    const r = generate(["https://claude.ai", "https://openai.com", "https://gemini.google.com", "https://x.com"]);
    if (!r.ok) throw new Error(r.error.message);
    expect(r.value.version).toBe(DEFAULT_VERSION);
    expect(r.value.matrix.size).toBe(53);
    expect(r.value.margin).toBe(4);
  });
  // A lower version has larger modules for a short content.
  test("a given version is used", () => {
    const r = generate(["https://x.com"], { version: 5 });
    if (!r.ok) throw new Error(r.error.message);
    expect(r.value.matrix.size).toBe(37);
    expect(readCorners(r.value.matrix)).toEqual(Array(4).fill("https://x.com"));
  });
  test.each([4, 10, 8.5])("version %p is out of range", (version) => {
    const r = generate(["a"], { version });
    expect(r.ok === false && r.error.kind).toBe("invalid-option");
  });
  test("contents beyond the version fail with the sizes and a remedy", () => {
    expect(generate(["x".repeat(40)])).toEqual({ ok: false, error: { kind: "no-symbol", message: "version 9 has no symbol for contents of 40, 40, 40, 40 bytes with margin 2 or more; shorten the contents" } });
    const low = generate(["https://gemini.google.com"], { version: 5 });
    expect(low.ok === false && low.error.message).toBe("version 5 has no symbol for contents of 25, 25, 25, 25 bytes with margin 2 or more; shorten the contents, or a higher version (up to 9)");
  });
});

describe("layers", () => {
  const root = join(import.meta.dir, "..");
  /** Import specifiers of a source file, resolved to repo-relative paths for relative imports. */
  function imports(file: string): string[] {
    const text = readFileSync(join(root, file), "utf8");
    return [...text.matchAll(/^(?:import|export)[^;]*?from "([^"]+)"/gm)].map(([, spec]) => (spec?.startsWith(".") ? relative(root, join(root, dirname(file), spec)) : (spec ?? "")));
  }
  function reachable(entry: string): Set<string> {
    const seen = new Set<string>();
    const todo = [entry];
    for (let f = todo.pop(); f !== undefined; f = todo.pop()) {
      if (seen.has(f)) continue;
      seen.add(f);
      if (f.startsWith("src/")) todo.push(...imports(f));
    }
    return seen;
  }
  // The library entry is pure: only its own sources and the schema library, no node:*, image codec or reader.
  test("the library entry reaches no I/O module", () => {
    expect([...reachable("src/index.ts")].filter((f) => !f.startsWith("src/"))).toEqual(["valibot"]);
  });
  // The core (QR parts, quad model and search) depends on nothing above it, and src/ never reaches the measurement
  // tools in scripts/.
  test("the core does not import the library, renderers or CLI; src does not import scripts", () => {
    expect([...reachable("src/quad/search.ts")].filter((f) => /^src\/(api|render|cli)\//.test(f))).toEqual([]);
    expect([...reachable("src/cli/main.ts")].filter((f) => f.startsWith("scripts/"))).toEqual([]);
  });
});
