// Matrix -> PNG (8-bit grayscale, or RGB once a cover is painted on it), with a quiet zone and integer scaling.

import { deflateSync } from "node:zlib";
import type { Matrix } from "../qr/encode.ts";
import { discRadius } from "../quad/geometry.ts";

export type RenderOptions = { scale: number; quietZone: number };
export const DEFAULT_RENDER: RenderOptions = { scale: 8, quietZone: 4 };

/** channels 1: gray (0 = black, 255 = white); channels 3: RGB. Pixels row-major, channels interleaved. */
export type Raster = { width: number; height: number; channels: 1 | 3; data: Uint8Array };

export function rasterize(m: Matrix, opts: RenderOptions = DEFAULT_RENDER): Raster {
  const side = (m.size + 2 * opts.quietZone) * opts.scale;
  const data = new Uint8Array(side * side).fill(255);
  for (let r = 0; r < m.size; r++) {
    for (let c = 0; c < m.size; c++) {
      if ((m.modules[r * m.size + c] ?? 0) === 0) continue;
      const y0 = (r + opts.quietZone) * opts.scale;
      const x0 = (c + opts.quietZone) * opts.scale;
      for (let y = y0; y < y0 + opts.scale; y++) data.fill(0, y * side + x0, y * side + x0 + opts.scale);
    }
  }
  return { width: side, height: side, channels: 1, data };
}

/**
 * How a fingertip is imitated over a corner: a disc on the corner's finder (the cover of src/quad/geometry.ts,
 * diameter scale x the finder's diagonal), painted as white paper, skin with a shadowed rim, a dark or a red object,
 * or random gray noise. The disc reaches into the quiet zone beyond the corner, as a finger does.
 */
export const COVER_STYLES = ["white", "skin", "black", "red", "noise"] as const;
export type CoverStyle = (typeof COVER_STYLES)[number];
/**
 * corner: 0 bottom-right, 1 top-right, 2 top-left, 3 bottom-left (the order of the covered corners).
 * shift: [down, right] in modules, the disc's centre moved away from the finder's centre (a finger off its aim).
 */
export type CoverPaint = { corner: number; scale: number; style: CoverStyle; seed: number; shift?: readonly [number, number] };

function rgb(img: Raster): Raster {
  if (img.channels === 3) return img;
  const data = new Uint8Array(img.width * img.height * 3);
  img.data.forEach((g, i) => data.fill(g, i * 3, i * 3 + 3));
  return { width: img.width, height: img.height, channels: 3, data };
}

/** Paints the cover over a rasterized symbol of `size` modules (rendered with opts); returns an RGB raster. */
export function paintCover(img: Raster, size: number, opts: RenderOptions, p: CoverPaint): Raster {
  const out = rgb(img);
  const s = opts.scale;
  // Centre of the corner's finder (3.5 modules from the symbol's edges), in pixels, then the shift.
  const right = p.corner === 0 || p.corner === 1;
  const bottom = p.corner === 0 || p.corner === 3;
  const [down, across] = p.shift ?? [0, 0];
  const cx = (opts.quietZone + (right ? size - 3.5 : 3.5) + across) * s;
  const cy = (opts.quietZone + (bottom ? size - 3.5 : 3.5) + down) * s;
  const radius = discRadius(p.scale) * s;
  let state = p.seed >>> 0 || 1;
  const rand = (): number => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
  const block = Math.max(1, Math.floor(s / 2));
  const noise = new Map<number, number>();
  const y0 = Math.max(0, Math.floor(cy - radius));
  const y1 = Math.min(out.height, Math.ceil(cy + radius));
  const x0 = Math.max(0, Math.floor(cx - radius));
  const x1 = Math.min(out.width, Math.ceil(cx + radius));
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      if (d >= radius) continue;
      const color = colorAt(p.style, (radius - d) / s, () => {
        const key = Math.floor(y / block) * out.width + Math.floor(x / block);
        const g = noise.get(key) ?? Math.floor(rand() * 256);
        noise.set(key, g);
        return g;
      }, rand);
      out.data.set(color, (y * out.width + x) * 3);
    }
  }
  return out;
}

/** edge: distance to the cover's boundary in modules. */
function colorAt(style: CoverStyle, edge: number, noise: () => number, rand: () => number): [number, number, number] {
  switch (style) {
    case "white":
      return [255, 255, 255];
    case "black":
      return [25, 25, 25];
    case "red":
      return [200, 30, 40];
    case "noise": {
      const g = noise();
      return [g, g, g];
    }
    case "skin": {
      // Shadowed rim one module wide, lighter skin inside, a little sensor noise.
      const j = Math.floor(rand() * 24) - 12;
      return edge < 1 ? [120 + j, 85 + j, 75 + j] : [224 + Math.min(j, 0), 172 + j, 150 + j];
    }
  }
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

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = (CRC_TABLE[(c ^ b) & 0xff] ?? 0) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(new TextEncoder().encode(type), 4);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

export function encodePng(img: Raster): Uint8Array {
  const stride = img.width * img.channels;
  const raw = new Uint8Array(img.height * (stride + 1));
  for (let y = 0; y < img.height; y++) raw.set(img.data.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, img.width);
  v.setUint32(4, img.height);
  // bit depth 8, grayscale (0) or RGB (2), deflate, filter 0, no interlace
  ihdr.set([8, img.channels === 3 ? 2 : 0, 0, 0, 0], 8);
  const parts = [
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", new Uint8Array(deflateSync(raw))),
    chunk("IEND", new Uint8Array(0)),
  ];
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}
