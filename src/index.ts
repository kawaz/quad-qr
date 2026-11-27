// Public entry of the quad-qr library. Pure: no file, image codec or external reader is reached from here.
//
//   const r = generate(["https://claude.ai", "https://openai.com"]); // 1212: diagonal corners share a content
//   if (r.ok) process.stdout.write(toText(r.value.matrix));

export { CORNERS, type Corner, DEFAULT_VERSION, generate, type GenerateOptions, type QuadError, type QuadSymbol, type Result } from "./api/generate.ts";
export type { Matrix } from "./qr/layout.ts";
export { toSvg } from "./render/svg.ts";
export { type TextOptions, toText } from "./render/text.ts";
