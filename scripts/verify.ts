// Dev verification script: generates a quad-qr symbol, rasterizes covered PNGs in memory/tempdir with disc covers
// across colors and 0-1 module offsets, and reads them with zxing-cpp, zbar, OpenCV classic, and OpenCV Aruco.
// PNG writing lives ONLY here (not in the library or CLI).
//
// Usage: bun scripts/verify.ts [TEXT...]
//   Default TEXT: https://x.com https://claude.ai https://openai.com https://gemini.google.com

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";
import * as v from "valibot";
import { readBarcodes } from "zxing-wasm/reader";
import { CORNERS, generate, type Matrix } from "../src/index.ts";
import { FRAME_OF_CORNER } from "../src/quad/geometry.ts";
import { COVER_RADIUS } from "../src/quad/geometry.ts";

type Raster = { width: number; height: number; channels: 1 | 3; data: Uint8Array };
type CoverStyle = "white" | "skin" | "black" | "red" | "noise";
type ReaderName = "zxing-cpp" | "zbar" | "opencv" | "opencv-aruco";

const STYLES: readonly CoverStyle[] = ["white", "skin", "black", "red", "noise"];
const READERS: readonly ReaderName[] = ["zxing-cpp", "zbar", "opencv", "opencv-aruco"];
const DIRECTIONS: ReadonlyArray<readonly [string, number, number]> = [
  ["in", 1, 1],
  ["out", -1, -1],
  ["in-v", 1, 0],
  ["in-h", 0, 1],
  ["out-v", -1, 0],
  ["out-h", 0, -1],
  ["in-v/out-h", 1, -1],
  ["out-v/in-h", -1, 1],
];

const SCALE = 6;
const QUIET = 4;

function rasterize(m: Matrix): Raster {
  const side = (m.size + 2 * QUIET) * SCALE;
  const data = new Uint8Array(side * side).fill(255);
  for (let r = 0; r < m.size; r++) {
    for (let c = 0; c < m.size; c++) {
      if ((m.modules[r * m.size + c] ?? 0) === 0) continue;
      const y0 = (r + QUIET) * SCALE;
      const x0 = (c + QUIET) * SCALE;
      for (let y = y0; y < y0 + SCALE; y++) data.fill(0, y * side + x0, y * side + x0 + SCALE);
    }
  }
  return { width: side, height: side, channels: 1, data };
}

function paintCover(img: Raster, size: number, corner: number, style: CoverStyle, seed: number, shift: readonly [number, number]): Raster {
  const data = new Uint8Array(img.width * img.height * 3);
  img.data.forEach((g, i) => data.fill(g, i * 3, i * 3 + 3));
  const out: Raster = { width: img.width, height: img.height, channels: 3, data };
  const right = corner === 0 || corner === 1;
  const bottom = corner === 0 || corner === 3;
  const [down, across] = shift;
  const cx = (QUIET + (right ? size - 3.5 : 3.5) + across) * SCALE;
  const cy = (QUIET + (bottom ? size - 3.5 : 3.5) + down) * SCALE;
  const radius = COVER_RADIUS * SCALE;
  let state = seed >>> 0 || 1;
  const rand = (): number => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
  const block = Math.max(1, Math.floor(SCALE / 2));
  const noise = new Map<number, number>();
  const y0 = Math.max(0, Math.floor(cy - radius));
  const y1 = Math.min(out.height, Math.ceil(cy + radius));
  const x0 = Math.max(0, Math.floor(cx - radius));
  const x1 = Math.min(out.width, Math.ceil(cx + radius));
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      if (d >= radius) continue;
      let color: [number, number, number];
      switch (style) {
        case "white":
          color = [255, 255, 255];
          break;
        case "black":
          color = [25, 25, 25];
          break;
        case "red":
          color = [200, 30, 40];
          break;
        case "noise": {
          const key = Math.floor(y / block) * out.width + Math.floor(x / block);
          const g = noise.get(key) ?? Math.floor(rand() * 256);
          noise.set(key, g);
          color = [g, g, g];
          break;
        }
        case "skin": {
          const j = Math.floor(rand() * 24) - 12;
          color = (radius - d) / SCALE < 1 ? [120 + j, 85 + j, 75 + j] : [224 + Math.min(j, 0), 172 + j, 150 + j];
          break;
        }
      }
      out.data.set(color, (y * out.width + x) * 3);
    }
  }
  return out;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(new TextEncoder().encode(type), 4);
  out.set(data, 8);
  let c = 0xffffffff;
  for (const b of out.subarray(4, 8 + data.length)) c = (CRC_TABLE[(c ^ b) & 0xff] ?? 0) ^ (c >>> 8);
  view.setUint32(8 + data.length, (c ^ 0xffffffff) >>> 0);
  return out;
}

function encodePng(img: Raster): Uint8Array {
  const stride = img.width * img.channels;
  const raw = new Uint8Array(img.height * (stride + 1));
  for (let y = 0; y < img.height; y++) raw.set(img.data.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  const ihdr = new Uint8Array(13);
  const view = new DataView(ihdr.buffer);
  view.setUint32(0, img.width);
  view.setUint32(4, img.height);
  ihdr.set([8, img.channels === 3 ? 2 : 0, 0, 0, 0], 8);
  const parts = [
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", new Uint8Array(deflateSync(raw))),
    pngChunk("IEND", new Uint8Array(0)),
  ];
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

async function readZxing(file: string): Promise<string[]> {
  const bytes = new Uint8Array(await Bun.file(file).arrayBuffer());
  const res = await readBarcodes(bytes, { formats: ["QRCode"], tryHarder: true, maxNumberOfSymbols: 4 });
  return res.filter((r) => r.isValid).map((r) => r.text);
}

async function readZbar(file: string): Promise<string[]> {
  const proc = Bun.spawn(["zbarimg", "-q", "--raw", "-Sdisable", "-Sqrcode.enable", file], { stdout: "pipe", stderr: "pipe" });
  const out = await new Response(proc.stdout).text();
  return (await proc.exited) === 0 ? [out.replace(/\n$/, "")] : [];
}

const OPENCV_SCRIPT = fileURLToPath(new URL("./read_opencv.py", import.meta.url));

const OpencvTexts = v.optional(v.object({ texts: v.array(v.string()) }));
const OpencvRow = v.object({ file: v.string(), opencv: OpencvTexts, "opencv-aruco": OpencvTexts });

async function readOpencv(files: string[]): Promise<Map<string, { opencv: string[]; aruco: string[] }>> {
  const proc = Bun.spawn(["uv", "run", "--quiet", "--script", OPENCV_SCRIPT, ...files], { stdout: "pipe", stderr: "pipe" });
  const out = await new Response(proc.stdout).text();
  const map = new Map<string, { opencv: string[]; aruco: string[] }>();
  if ((await proc.exited) !== 0) return map;
  for (const line of out.split("\n")) {
    if (line.trim() === "") continue;
    const row = v.parse(OpencvRow, JSON.parse(line));
    map.set(row.file, { opencv: row.opencv?.texts ?? [], aruco: row["opencv-aruco"]?.texts ?? [] });
  }
  return map;
}

const argv = process.argv.slice(2);
const contents = argv.length > 0 ? argv : ["https://x.com", "https://claude.ai", "https://openai.com", "https://gemini.google.com"];

const t0 = performance.now();
const r = generate(contents);
const dt = (performance.now() - t0).toFixed(1);
if (!r.ok) {
  console.error(`generate failed: ${r.error.message}`);
  process.exit(1);
}
const sym = r.value;
console.log(`Generated QR version ${sym.qrVersion}, margin ${sym.margin}, mask ${sym.mask} in ${dt} ms`);
for (const c of CORNERS) console.log(`  ${c}: ${sym.corners[c].content}`);
console.log("");

const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "quad-qr-verify-"));
try {
  const base = rasterize(sym.matrix);
  type Job = { file: string; group: string; expected: string };
  const jobs: Job[] = [];

  // Offset 0: all 5 styles x 4 corners
  for (const style of STYLES) {
    for (const corner of CORNERS) {
      const k = FRAME_OF_CORNER[corner];
      const file = join(dir, `s0-${style}-${corner}.png`);
      await Bun.write(file, encodePng(paintCover(base, sym.matrix.size, k, style, 1 + k, [0, 0])));
      jobs.push({ file, group: `offset 0 / ${style}`, expected: sym.corners[corner].content });
    }
  }
  // Offset 1 module (all 8 directions): skin, black, noise x 4 corners
  for (const style of ["skin", "black", "noise"] as const) {
    for (const [dname, dv, dh] of DIRECTIONS) {
      for (const corner of CORNERS) {
        const k = FRAME_OF_CORNER[corner];
        const bottom = corner === "bl" || corner === "br";
        const right = corner === "tr" || corner === "br";
        const shift: [number, number] = [bottom ? -dv : dv, right ? -dh : dh];
        const file = join(dir, `s1-${style}-${dname.replaceAll("/", "_")}-${corner}.png`);
        await Bun.write(file, encodePng(paintCover(base, sym.matrix.size, k, style, 1 + k, shift)));
        jobs.push({ file, group: `offset 1 / ${style} (8 dirs)`, expected: sym.corners[corner].content });
      }
    }
  }

  const cv = await readOpencv(jobs.map((j) => j.file));
  const counts = new Map<string, { total: number; ok: Record<ReaderName, number> }>();
  for (const job of jobs) {
    const entry = counts.get(job.group) ?? { total: 0, ok: { "zxing-cpp": 0, zbar: 0, opencv: 0, "opencv-aruco": 0 } };
    counts.set(job.group, entry);
    entry.total++;
    const match = (got: string[]): boolean => got.length === 1 && got[0] === job.expected;
    if (match(await readZxing(job.file))) entry.ok["zxing-cpp"]++;
    if (match(await readZbar(job.file))) entry.ok.zbar++;
    const c = cv.get(job.file);
    if (match(c?.opencv ?? [])) entry.ok.opencv++;
    if (match(c?.aruco ?? [])) entry.ok["opencv-aruco"]++;
  }

  console.log(`| case | n | ${READERS.join(" | ")} |`);
  console.log(`|---|---|${READERS.map(() => "---").join("|")}|`);
  for (const [group, { total, ok }] of counts) {
    console.log(`| ${group} | ${total} | ${READERS.map((rn) => `${ok[rn]}/${total}`).join(" | ")} |`);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
