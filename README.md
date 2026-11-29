# quad-qr

> English | [日本語](./README-ja.md)

A generator for QR codes with finder patterns at all four corners. Covering one corner with a fingertip changes the orientation a phone camera detects, so each covered corner reads as a different content.

Built for short everyday strings such as `https://claude.ai`, `https://openai.com`, `https://gemini.google.com`, and `https://x.com` (normal case, with scheme). Pure TypeScript with no runtime dependency.

Demo page: https://kawaz.github.io/quad-qr/

## Install

```sh
npm install @kawaz/quad-qr
```

The package ships ESM (`.js`) with type declarations (`.d.ts`), so it can be imported from Node, Bun, and browser bundlers such as Vite. The CLI is installed as `quad-qr` (or run it with `npx @kawaz/quad-qr` / `bunx @kawaz/quad-qr`).

## CLI

```sh
quad-qr [options] [--] DATA1 [DATA2] [DATA3] [DATA4]
```

```sh
quad-qr https://claude.ai https://openai.com https://gemini.google.com https://x.com
quad-qr --format svg https://claude.ai https://openai.com https://gemini.google.com https://x.com > quad.svg
quad-qr --qr-version 9 https://x.com
```

Pass 1–4 contents; they are assigned cyclically, in reading order, to the covered corners `tl` (top-left), `tr` (top-right), `bl` (bottom-left), `br` (bottom-right):

| contents | `tl` | `tr` | `bl` | `br` |
|---|---|---|---|---|
| `A` | A | A | A | A |
| `A B` | A | B | A | B |
| `A B C` | A | B | C | A |
| `A B C D` | A | B | C | D |

Options:

- `--version`: show the quad-qr version
- `--qr-version N`: fix the QR version (`5`–`9`); fails if the contents do not fit it instead of picking a larger one
- `--format FORMAT`: one of `text` (default; Unicode half blocks for a light background), `svg` (8 px per module), `json` (`qrVersion`, `margin`, `mask`, `size`, `corners` with the content of each corner in `tl`, `tr`, `bl`, `br` order, and `matrix` as `0`/`1` rows last)
- `--help`: show the usage

By default the QR version (`5`–`9`) is chosen automatically: the smallest that keeps the full reader margin, so short contents get larger modules. Output goes to `stdout` with a 4-module padding around it; redirect it to save a file. QR version, margin, mask, and each corner's content (in `tl`, `tr`, `bl`, `br` order) go to `stderr`. Invalid arguments exit with status `2` and a message on `stderr`.

## Library

```ts
import { generate, toSvg, toText } from "@kawaz/quad-qr";

const r = generate([
  "https://claude.ai",
  "https://openai.com",
  "https://gemini.google.com",
  "https://x.com",
]);
if (!r.ok) throw new Error(r.error.message);

const svg = toSvg(r.value.matrix);
process.stdout.write(toText(r.value.corners.tr.covered));
```

- `generate(contents, { qrVersion? })`: takes 1–4 strings (assigned cyclically to `tl`, `tr`, `bl`, `br`) or an object `{ tl, tr, bl, br }` with one string per corner. `qrVersion` (an integer `5`–`9`) fixes the QR version; when omitted, the smallest QR version that keeps the full reader margin is picked. Returns `{ ok: true, value }`, or `{ ok: false, error }` with `error.kind` `too-long` when the contents do not fit (any QR version, or the fixed one) and a message saying what to do. A contents list that is not 1–4 long throws `TypeError` and a `qrVersion` out of range throws `RangeError` (caller bugs, like the renderers' options). The arguments are trusted to have the declared types; only these counts and ranges are checked at run time.
- `value` has `qrVersion`, `margin`, `mask`, `corners[corner]` = `{ content, covered }`, and `matrix`, where `covered` is the matrix with that corner's finder painted white.
- `toSvg(matrix, { scale?, padding? })` (default 8 px per module, padding of 4 modules) and `toText(matrix, { padding? })` (default 4): pure renderers. Options that are not integers in range (`scale` at least 1, `padding` at least 0) throw `RangeError`.
- `CORNERS` (the corner names in assignment order, `["tl", "tr", "bl", "br"]`) and `SUPPORTED_QR_VERSIONS` (`[5, 6, 7, 8, 9]`).

## How it is built

Each corner hides a closed disc of diameter `1.3 × 7√2` (about 12.9 modules, 95 modules at every QR version) centred on its finder, and every codeword the disc touches is left to Reed-Solomon error correction. Contents are UTF-8 byte mode at EC level `L` with one mask shared by the four frames, and the generator aims to keep 3 free error-correction codewords per block. The reasons for these choices are in [docs/DESIGN.md](docs/DESIGN.md); the file layout is in [docs/STRUCTURE.md](docs/STRUCTURE.md).

## Development

- `just test`: run the unit tests (`bun test`)
- `just check`: type-check (`tsc`) and lint (`oxlint`)
- `just build`: build `dist/` (ESM `.js` and `.d.ts`) for the npm package; `prepublishOnly` runs `just check`, `just test`, and `just build`
- `bun src/cli/main.ts ARGS...`: run the CLI from the sources
- `bun scripts/verify.ts [TEXT...]`: rasterize covered PNGs in a temporary directory (several fingertip colours, offsets of 0 and 1 module) and read them with `zxing-cpp`, `zbarimg`, and OpenCV (`scripts/read_opencv.py`, run with `uv`)

## License

MIT License, Yoshiaki Kawazu (@kawaz)
