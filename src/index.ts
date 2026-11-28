// Public entry of quad-qr. Pure: no file I/O, image codecs, or external readers; valibot is the only dependency (input parsing).

export { type Contents, type CornerView, generate, type GenerateOptions, type QuadError, type QuadSymbol, type Result } from "./generate.ts";
export { type Matrix, SUPPORTED_QR_VERSIONS } from "./qr/tables.ts";
export { type Corner, CORNERS } from "./quad/geometry.ts";
export { type SvgOptions, toSvg, type TextOptions, toText } from "./render.ts";
