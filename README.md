# quad-qr

> English | [日本語](./README-ja.md)

Four pieces of data in one QR code. Cover a different corner and it reads as something else — a QR code with a trick, and a tool to make your own.

All four corners carry a finder pattern. Cover one with a fingertip and the camera reads the code in the orientation that corner gives. It is meant for short strings such as URLs (up to about 30 bytes each).

Demo: https://kawaz.github.io/quad-qr/

## CLI

```sh
npx @kawaz/quad-qr https://x.com https://claude.ai https://openai.com https://gemini.google.com
```

The QR code is printed right in the terminal. Pass the data read when the top-left, top-right, bottom-left, and bottom-right corner is covered, in that order. See `--help` for SVG or JSON output and the other options.

## Library

```sh
npm install @kawaz/quad-qr
```

```ts
import { generate, toSvg } from "@kawaz/quad-qr";

const r = generate([
  "https://x.com",
  "https://claude.ai",
  "https://openai.com",
  "https://gemini.google.com",
]);
if (!r.ok) throw new Error(r.error.message); // the data is too long to fit

const svg = toSvg(r.value.matrix);
```

- `generate(contents)`: takes the data for the four corners, either as an array (top-left, top-right, bottom-left, bottom-right) or as `{ tl, tr, bl, br }`. Give 1 to 3 items and they repeat to fill the four corners.
- `toSvg(matrix)` / `toText(matrix)`: turn the result into SVG or into text for a terminal.

It runs in Node.js, Bun, and the browser, with no dependencies.

## How it works

A normal QR code has finder patterns in only three corners, and the corner without one is read as the bottom-right. quad-qr puts a pattern in all four corners, so covering one makes the code read in one of four orientations. Error correction fills in the covered part, and one pattern is computed so that every orientation decodes to its own data. The details are in [docs/DESIGN.md](docs/DESIGN.md).

## Development

- `just test`: run the tests
- `just check`: type check and lint
- `just build`: build `dist/` for the npm package
- `just pages`: build the demo page into `pages/dist/`
- `just example`: draw covered images and check that several QR readers read them

The file layout is in [docs/STRUCTURE.md](docs/STRUCTURE.md).

## License

MIT License, Yoshiaki Kawazu (@kawaz)
