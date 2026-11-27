// Generation pipeline: search a quad symbol, render it and its four covered views, and write a manifest that the
// verifier reads back.

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import * as v from "valibot";
import { DEFAULT_RENDER, encodePng, type RenderOptions, rasterize } from "./png.ts";
import { COVERED_CORNER_NAMES, FRAME_COUNT } from "../quad/geometry.ts";
import { coverCorner } from "../quad/model.ts";
import { type SearchOptions, type SearchResult, searchQuad } from "../quad/search.ts";

export const ManifestSchema = v.object({
  version: v.number(),
  images: v.array(v.object({ file: v.string(), label: v.string(), expected: v.optional(v.string()) })),
});
export type Manifest = v.InferOutput<typeof ManifestSchema>;

export type GenerateResult = { search: SearchResult; manifest?: Manifest };

export async function generateQuad(opts: SearchOptions, outDir: string, render: RenderOptions = DEFAULT_RENDER): Promise<GenerateResult> {
  const search = searchQuad(opts);
  if (!search.ok) return { search };
  mkdirSync(outDir, { recursive: true });
  const images: Manifest["images"] = [{ file: "quad.png", label: "quad (nothing covered)" }];
  await Bun.write(join(outDir, "quad.png"), encodePng(rasterize(search.matrix, render)));
  for (let k = 0; k < FRAME_COUNT; k++) {
    const corner = COVERED_CORNER_NAMES[k] ?? `corner-${k}`;
    const frame = search.frames[k];
    const file = `cover-${corner}.png`;
    await Bun.write(join(outDir, file), encodePng(rasterize(coverCorner(search.matrix, k), render)));
    images.push({ file, label: `cover ${corner} (${frame?.ec ?? "?"}, mask ${frame?.mask ?? "?"})`, expected: opts.contents[k] ?? "" });
  }
  const manifest: Manifest = { version: opts.version, images };
  await Bun.write(join(outDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  return { search, manifest };
}
