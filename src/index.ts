// Public entry of the quad-qr library. Pure: no file, image codec or external reader is reached from here.
//
//   const r = generate(["https://example.com/a", "b"]); // 1212: diagonal corners share a content
//   if (r.ok) process.stdout.write(toText(r.value.matrix));

export { capacity, type Capacity, type CapacityOptions } from "./api/capacity.ts";
export { CORNERS, type Corner, type QuadError, type Result, SUPPORTED_VERSIONS } from "./api/common.ts";
export { type Contents, type CornerView, generate, type GenerateOptions, type QuadSymbol } from "./api/generate.ts";
export type { Matrix } from "./qr/encode.ts";
export type { EcLevel } from "./qr/tables.ts";
export { type SvgOptions, toSvg } from "./render/svg.ts";
export { type TextOptions, toText } from "./render/text.ts";
