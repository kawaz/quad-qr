# quad-qr

> English | [日本語](./README-ja.md)

A zero-dependency TypeScript library (with a CLI) for generating QR codes with finder patterns at all four corners. Covering one corner with a fingertip changes the orientation a phone camera detects, so each covered corner reads as a different content.

Demo: https://kawaz.github.io/quad-qr/

## Install

```sh
npm install @kawaz/quad-qr
```

The package ships ESM (`.js`) and type declarations (`.d.ts`) with no runtime dependencies, so it can be imported from Node.js, Bun, and browser bundlers such as Vite.

## Usage

```ts
import { generate, toSvg, toText } from "@kawaz/quad-qr";

const result = generate([
  "https://claude.ai",
  "https://openai.com",
  "https://gemini.google.com",
  "https://x.com",
]);
if (!result.ok) throw new Error(result.error.message);

const svg = toSvg(result.value.matrix);
process.stdout.write(toText(result.value.corners.tr.covered));
```

### API

- `generate(contents, options?)`: generates the QR code for short strings such as URLs (see [docs/DESIGN.md](docs/DESIGN.md) for capacity limits).
  - `contents`: either 1–4 strings assigned cyclically in reading order to `tl` (top-left), `tr` (top-right), `bl` (bottom-left), and `br` (bottom-right) (`[A]` → `A, A, A, A`; `[A, B]` → `A, B, A, B`; `[A, B, C]` → `A, B, C, A`; `[A, B, C, D]` → `A, B, C, D`), or an object `{ tl, tr, bl, br }`.
  - `options.qrVersion`: optional integer `5`–`9` that fixes the QR version (fails rather than growing if the contents do not fit). When omitted, picks the smallest QR version that keeps the target reader margin.
  - Returns `{ ok: true, value }` or `{ ok: false, error }`.
    - `value`: `{ qrVersion, margin, mask, corners, matrix }`, where `corners[corner]` is `{ content, covered }` (`covered` is `matrix` with that corner's 7×7 finder painted white) and `matrix` is `{ size, modules }`.
    - `error`: `{ kind: "too-long", message }` when the contents do not fit.
  - Throws `TypeError` when `contents` is an array whose length is not 1–4, and `RangeError` when `qrVersion` is not an integer in `5`–`9`.
- `toSvg(matrix, options?)`: pure SVG renderer. Accepts `{ scale?, padding? }` where `scale` is pixels per module (integer `>= 1`, default `8`) and `padding` is the quiet zone in modules (integer `>= 0`, default `4`). Throws `RangeError` for invalid options.
- `toText(matrix, options?)`: pure text renderer using Unicode half blocks for a light background. Accepts `{ padding? }` (integer `>= 0`, default `4`). Throws `RangeError` for invalid options.
- `CORNERS`: `["tl", "tr", "bl", "br"]`, the corner names in assignment order.
- `SUPPORTED_QR_VERSIONS`: `[5, 6, 7, 8, 9]`.

## CLI

A `quad-qr` CLI is also included and can be run directly with `npx` or `bunx`:

```sh
npx @kawaz/quad-qr https://claude.ai https://openai.com https://gemini.google.com https://x.com
quad-qr --format svg https://claude.ai https://openai.com https://gemini.google.com https://x.com > quad.svg
```

Run `quad-qr --help` for options and output formats (`text`, `svg`, `json`).

## How it works

Covering one of the four corners leaves three finder patterns visible, so a standard QR reader decodes the symbol in one of four 90° orientations depending on which corner is hidden. The generator encodes each corner's UTF-8 byte-mode payload at error-correction level `L` with a shared mask, leaves every codeword touched by the fingertip cover to Reed-Solomon error correction, and solves all four orientations simultaneously as a single GF(2) linear system.

See [docs/DESIGN.md](docs/DESIGN.md) for the design rationale and capacity tables, and [docs/STRUCTURE.md](docs/STRUCTURE.md) for the repository layout.

## Development

- `just test`: run unit tests (`bun test`)
- `just check`: type-check (`tsc`) and lint (`oxlint`)
- `just build`: build `dist/` (ESM `.js` and `.d.ts`) for npm publishing (`prepublishOnly` runs `just check`, `just test`, and `just build`)
- `just pages`: build the demo page into `pages/dist/` (`bun pages/build.ts`)
- `just example` (or `bun scripts/verify.ts [TEXT...]`): rasterize covered PNGs in a temporary directory and read them with `zxing-cpp`, `zbarimg`, and OpenCV (`scripts/read_opencv.py`, run with `uv`)
- `bun src/cli/main.ts ARGS...`: run the CLI directly from source

## License

[MIT License](./LICENSE) — Yoshiaki Kawazu (@kawaz)
