// Matrix -> grayscale PNG (8-bit, one byte per pixel), with a quiet zone and integer scaling.

import { deflateSync } from "node:zlib";
import type { Matrix } from "../qr/encode.ts";

export type RenderOptions = { scale: number; quietZone: number };
export const DEFAULT_RENDER: RenderOptions = { scale: 8, quietZone: 4 };

export type Raster = { width: number; height: number; /** 0 = black, 255 = white */ gray: Uint8Array };

export function rasterize(m: Matrix, opts: RenderOptions = DEFAULT_RENDER): Raster {
  const side = (m.size + 2 * opts.quietZone) * opts.scale;
  const gray = new Uint8Array(side * side).fill(255);
  for (let r = 0; r < m.size; r++) {
    for (let c = 0; c < m.size; c++) {
      if ((m.modules[r * m.size + c] ?? 0) === 0) continue;
      const y0 = (r + opts.quietZone) * opts.scale;
      const x0 = (c + opts.quietZone) * opts.scale;
      for (let y = y0; y < y0 + opts.scale; y++) gray.fill(0, y * side + x0, y * side + x0 + opts.scale);
    }
  }
  return { width: side, height: side, gray };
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
  const raw = new Uint8Array(img.height * (img.width + 1));
  for (let y = 0; y < img.height; y++) raw.set(img.gray.subarray(y * img.width, (y + 1) * img.width), y * (img.width + 1) + 1);
  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, img.width);
  v.setUint32(4, img.height);
  ihdr.set([8, 0, 0, 0, 0], 8); // bit depth 8, grayscale, deflate, filter 0, no interlace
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
