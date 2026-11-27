// Where and how the CLI writes a result: one file per view and format into a directory (with a manifest that
// verify reads back), or one format to standard output.

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import * as v from "valibot";
import type { Matrix } from "../qr/encode.ts";
import { toSvg } from "../render/svg.ts";
import { toText } from "../render/text.ts";
import { type CoverPaint, encodePng, paintCover, rasterize } from "./png.ts";

/** text: Unicode half blocks; svg / png: images; json: a document describing the result (matrix rows as 0/1). */
export const FORMATS = ["text", "svg", "png", "json"] as const;
export type Format = (typeof FORMATS)[number];
const IMAGE_FORMATS = ["text", "svg", "png"] as const;
type ImageFormat = (typeof IMAGE_FORMATS)[number];
const EXT: Record<Format, string> = { text: "txt", svg: "svg", png: "png", json: "json" };

export const ManifestSchema = v.object({
  version: v.number(),
  images: v.array(v.object({ file: v.string(), format: v.picklist(IMAGE_FORMATS), label: v.string(), expected: v.optional(v.string()) })),
});
export type Manifest = v.InferOutput<typeof ManifestSchema>;

export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

/**
 * One picture of the result. stem: file name without extension. expected: what a reader should show, if defined.
 * cover: for a covered corner, the uncovered symbol and the paintings of the cover drawn on the PNG (one file per
 * painting, stem + suffix); the other formats draw matrix (the cover square in white).
 */
export type View = { stem: string; label: string; matrix: Matrix; expected?: string; cover?: { symbol: Matrix; paints: Array<{ suffix: string; label: string; paint: CoverPaint }> } };
export type Rendering = { scale: number; quietZone: number; invert: boolean };
/** formats: in the order given; dir: undefined for standard output. */
export type Target = { formats: Format[]; dir: string | undefined; views: "symbol" | "all" };

/** Matrix rows as strings of 0 (light) and 1 (dark). */
export function rows(m: Matrix): string[] {
  return Array.from({ length: m.size }, (_, r) => Array.from(m.modules.subarray(r * m.size, (r + 1) * m.size)).join(""));
}

/**
 * Checks the requested output before any work is done. formats undefined: text to standard output, png into a
 * directory. Returns the problem as a message when the combination cannot be written.
 */
export function planTarget(formats: Format[] | undefined, dir: string | undefined, covers: boolean, stdoutIsTerminal: boolean): Target | string {
  const list = formats ?? [dir === undefined ? "text" : "png"];
  const views = covers ? "all" : "symbol";
  if (dir !== undefined) return { formats: list, dir, views };
  const [only, ...rest] = list;
  if (only === undefined || rest.length > 0) return `standard output takes one format, got ${list.join(",")}; give --out DIR to write several`;
  if (only === "png" && stdoutIsTerminal) return "refusing to write PNG to a terminal; redirect the output to a file or give --out DIR";
  if (covers && (only === "png" || only === "svg")) return `--covers writes one ${only} per view; give --out DIR`;
  return { formats: list, dir, views };
}

function render(format: ImageFormat, m: Matrix, r: Rendering): string | Uint8Array {
  switch (format) {
    case "text":
      return toText(m, { quietZone: r.quietZone, invert: r.invert });
    case "svg":
      return toSvg(m, { quietZone: r.quietZone, scale: r.scale });
    case "png":
      return encodePng(rasterize(m, { quietZone: r.quietZone, scale: r.scale }));
  }
}

/**
 * Writes the views (the first one alone unless target.views is "all") in every format, and the JSON document.
 * Returns the names of the files written into target.dir (none for standard output).
 */
export async function writeOutput(target: Target, version: number, allViews: readonly View[], document: Json, r: Rendering): Promise<string[]> {
  const views = target.views === "all" ? allViews : allViews.slice(0, 1);
  const { dir } = target;
  if (dir === undefined) {
    const format = target.formats[0] ?? "text";
    if (format === "json") process.stdout.write(`${JSON.stringify(document, null, 2)}\n`);
    else if (format === "text" && views.length > 1) process.stdout.write(views.map((view) => `# ${view.label}\n${toText(view.matrix, { quietZone: r.quietZone, invert: r.invert })}`).join("\n"));
    else for (const view of views) process.stdout.write(render(format, view.matrix, r));
    return [];
  }
  mkdirSync(dir, { recursive: true });
  const written: string[] = [];
  const images: Manifest["images"] = [];
  for (const format of target.formats) {
    if (format === "json") {
      const file = `${allViews[0]?.stem ?? "result"}.json`;
      await Bun.write(join(dir, file), `${JSON.stringify(document, null, 2)}\n`);
      written.push(file);
      continue;
    }
    for (const view of views) {
      const expected = view.expected === undefined ? {} : { expected: view.expected };
      if (format === "png" && view.cover !== undefined) {
        const opts = { quietZone: r.quietZone, scale: r.scale };
        const base = rasterize(view.cover.symbol, opts);
        for (const p of view.cover.paints) {
          const file = `${view.stem}${p.suffix}.png`;
          await Bun.write(join(dir, file), encodePng(paintCover(base, view.cover.symbol.size, opts, p.paint)));
          written.push(file);
          images.push({ file, format, label: `${view.label}${p.label}`, ...expected });
        }
        continue;
      }
      const file = `${view.stem}.${EXT[format]}`;
      await Bun.write(join(dir, file), render(format, view.matrix, r));
      written.push(file);
      images.push({ file, format, label: view.label, ...expected });
    }
  }
  const manifest: Manifest = { version, images };
  await Bun.write(join(dir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  written.push("manifest.json");
  return written;
}
