// External QR readers used as the ground truth of "a reader can read this image".
// Each reader is independent code (zxing-cpp via WASM, jsQR, zbar CLI, OpenCV via uv), so agreement across them
// is evidence that a frame is a valid standard symbol rather than a quirk of one decoder.

import { fileURLToPath } from "node:url";
import jsQR from "jsqr";
import { PNG } from "pngjs";
import * as v from "valibot";
import { readBarcodes } from "zxing-wasm/reader";

export type ReadOutcome = { texts: string[]; error?: string };
export type ReaderName = "zxing-cpp" | "jsqr" | "zbar" | "opencv" | "opencv-aruco";
export const READER_NAMES: readonly ReaderName[] = ["zxing-cpp", "jsqr", "zbar", "opencv", "opencv-aruco"];

export type ReadTable = Map<string, Map<ReaderName, ReadOutcome>>;

async function readZxing(file: string): Promise<ReadOutcome> {
  const bytes = new Uint8Array(await Bun.file(file).arrayBuffer());
  const res = await readBarcodes(bytes, { formats: ["QRCode"], tryHarder: true, maxNumberOfSymbols: 4 });
  const valid = res.filter((r) => r.isValid);
  if (valid.length === 0) return { texts: [], error: res[0]?.error || "not detected" };
  return { texts: valid.map((r) => r.text) };
}

async function readJsqr(file: string): Promise<ReadOutcome> {
  const png = PNG.sync.read(Buffer.from(await Bun.file(file).arrayBuffer()));
  const res = jsQR(new Uint8ClampedArray(png.data), png.width, png.height, { inversionAttempts: "dontInvert" });
  return res === null ? { texts: [], error: "not decoded" } : { texts: [res.data] };
}

async function readZbar(file: string): Promise<ReadOutcome> {
  const proc = Bun.spawn(["zbarimg", "-q", "--raw", "-Sdisable", "-Sqrcode.enable", file], { stdout: "pipe", stderr: "pipe" });
  const out = await new Response(proc.stdout).text();
  const code = await proc.exited;
  // zbarimg exits 4 when no symbol is found.
  if (code !== 0) return { texts: [], error: code === 4 ? "not decoded" : `zbarimg exit ${code}` };
  return { texts: [out.replace(/\n$/, "")] };
}

const OpencvOutcomeSchema = v.object({ texts: v.array(v.string()), error: v.optional(v.string()) });
const OpencvLineSchema = v.object({
  file: v.string(),
  opencv: v.optional(OpencvOutcomeSchema),
  "opencv-aruco": v.optional(OpencvOutcomeSchema),
  error: v.optional(v.string()),
});

const OPENCV_SCRIPT = fileURLToPath(new URL("../../scripts/read_opencv.py", import.meta.url));

function outcomeOf(o: v.InferOutput<typeof OpencvOutcomeSchema> | undefined, fallback: string | undefined): ReadOutcome {
  if (o === undefined) return { texts: [], error: fallback ?? "no result" };
  return o.error === undefined ? { texts: o.texts } : { texts: o.texts, error: o.error };
}

async function readOpencv(files: string[]): Promise<Map<string, { opencv: ReadOutcome; aruco: ReadOutcome }>> {
  const proc = Bun.spawn(["uv", "run", "--quiet", "--script", OPENCV_SCRIPT, ...files], { stdout: "pipe", stderr: "pipe" });
  const out = await new Response(proc.stdout).text();
  const code = await proc.exited;
  const result = new Map<string, { opencv: ReadOutcome; aruco: ReadOutcome }>();
  if (code !== 0) {
    const err = (await new Response(proc.stderr).text()).trim().split("\n").at(-1) ?? `exit ${code}`;
    for (const f of files) result.set(f, { opencv: { texts: [], error: err }, aruco: { texts: [], error: err } });
    return result;
  }
  for (const line of out.split("\n")) {
    if (line.trim() === "") continue;
    let raw: unknown;
    try {
      raw = JSON.parse(line);
    } catch (e) {
      throw new Error(`read_opencv.py printed a non-JSON line: ${e instanceof Error ? e.message : "parse error"}`);
    }
    const parsed = v.safeParse(OpencvLineSchema, raw);
    if (!parsed.success) throw new Error(`read_opencv.py output has an unexpected shape: ${v.summarize(parsed.issues)}`);
    const p = parsed.output;
    result.set(p.file, { opencv: outcomeOf(p.opencv, p.error), aruco: outcomeOf(p["opencv-aruco"], p.error) });
  }
  return result;
}

/** Reads every file with every reader. */
export async function readAll(files: string[]): Promise<ReadTable> {
  const table: ReadTable = new Map();
  const cv = await readOpencv(files);
  for (const f of files) {
    const row = new Map<ReaderName, ReadOutcome>();
    row.set("zxing-cpp", await readZxing(f));
    row.set("jsqr", await readJsqr(f));
    row.set("zbar", await readZbar(f));
    const c = cv.get(f);
    row.set("opencv", c?.opencv ?? { texts: [], error: "no result" });
    row.set("opencv-aruco", c?.aruco ?? { texts: [], error: "no result" });
    table.set(f, row);
  }
  return table;
}

export type Expectation = { file: string; label: string; expected: string };

export type Verdict = { label: string; file: string; expected: string; results: Map<ReaderName, { ok: boolean; got: string }> };

export async function verify(expectations: Expectation[]): Promise<Verdict[]> {
  const table = await readAll(expectations.map((e) => e.file));
  return expectations.map((e) => {
    const row = table.get(e.file);
    const results = new Map<ReaderName, { ok: boolean; got: string }>();
    for (const name of READER_NAMES) {
      const o = row?.get(name) ?? { texts: [], error: "no result" };
      const got = o.texts.length > 0 ? o.texts.join(" | ") : `(${o.error ?? "none"})`;
      results.set(name, { ok: o.texts.length === 1 && o.texts[0] === e.expected, got });
    }
    return { label: e.label, file: e.file, expected: e.expected, results };
  });
}

/** Markdown table: one row per image, one column per reader, OK or what was read instead. */
export function verdictTable(verdicts: Verdict[]): string {
  const head = `| image | expected | ${READER_NAMES.join(" | ")} |`;
  const sep = `|---|---|${READER_NAMES.map(() => "---").join("|")}|`;
  const esc = (s: string): string => s.replaceAll("|", "\\|").replaceAll("\n", " ");
  const rows = verdicts.map((d) => {
    const cells = READER_NAMES.map((n) => {
      const r = d.results.get(n);
      if (r === undefined) return "-";
      return r.ok ? "OK" : `NG ${esc(r.got)}`;
    });
    return `| ${esc(d.label)} | ${esc(d.expected)} | ${cells.join(" | ")} |`;
  });
  return [head, sep, ...rows].join("\n");
}
