# quad-qr

> English | [日本語](./README-ja.md)

A generator for QR codes with finder patterns in all four corners. Covering one corner's finder with a fingertip changes the orientation a reader detects, so each covered corner reads as a different content. Made for play: short URLs such as `https://claude.ai` / `https://openai.com` / `https://gemini.google.com` / `https://x.com`, one per corner, read with a phone camera.

**Status**: the generator works; the symbols are read with zxing-cpp, zbar and OpenCV (Aruco and classic) with the fingertip imitated as a painted disc, also with the finger 0.5-1 module off the finder. Phone cameras are not checked yet. Measurements: [docs/findings/2026-11-27-diet-readers.md](docs/findings/2026-11-27-diet-readers.md) (Japanese); decisions: [docs/decisions/](docs/decisions/INDEX.md).

## CLI

```sh
bun src/cli/main.ts generate https://claude.ai https://openai.com https://gemini.google.com https://x.com              # print the symbol in the terminal
bun src/cli/main.ts generate https://claude.ai https://openai.com --format svg > quad.svg
```

`generate` takes 1-4 contents and gives them to the covered corners bottom-right, top-right, top-left, bottom-left in this order, repeating. A corner's content is what a reader shows while that corner is covered.

| contents | bottom-right | top-right | top-left | bottom-left |
|---|---|---|---|---|
| `A` | A | A | A | A |
| `A B` | A | B | A | B |
| `A B C` | A | B | C | A |
| `A B C D` | A | B | C | D |

- Contents are stored as they are (byte mode), up to about 29 bytes each
- `--format text|svg|json` (default `text`: Unicode half blocks; `--invert` for a dark terminal). `json` describes the result (version, margin, matrix as rows of 0/1, the content of each corner)
- `--version N` (5-9, default 9). A lower version has larger modules and carries less (version 5: 13 bytes per corner)
- The version, the margin (correction capacity per block left over for a finger off the finder and for camera noise, at least 2) and the content of each corner go to standard error

`bun src/cli/main.ts --help` lists the commands and options; `bun src/cli/main.ts completion zsh` prints the zsh completion.

## Library

```ts
import { generate, toSvg, toText } from "quad-qr";

const r = generate(["https://claude.ai", "https://openai.com", "https://gemini.google.com", "https://x.com"]);
if (!r.ok) throw new Error(r.error.message); // kind: invalid-contents | invalid-option | no-symbol
const { version, margin, matrix, corners } = r.value; // corners["top-right"] === "https://openai.com"
const svg = toSvg(matrix); // quiet zone included, crisp module edges
process.stdout.write(toText(matrix, { invert: false }));
```

- `generate(contents, { version? })`: 1-4 strings (the same rule as the CLI). Returns a `Result` and never throws
- `toText(matrix, { invert? })`, `toSvg(matrix)`: pure functions
- `CORNERS` (the assignment order), `DEFAULT_VERSION`

The library depends on valibot only. The layers are described in [docs/STRUCTURE.md](docs/STRUCTURE.md) (Japanese).

## Development

- `just test`, `just check` (tsc + oxlint), `just example` (the four sites, read under a painted fingertip)
- Measurements: `bun scripts/read-covers.ts OUT SYMBOL.json...` (each reader x paint x finger offset, on `generate --format json` output), `bun scripts/capacity.ts` (bytes per corner per version)
- Readers used by the measurements: `zxing-wasm` (dev dependency), `zbarimg` (`brew install zbar`), OpenCV (`uv run --script scripts/read_opencv.py`)

## License

MIT License, Yoshiaki Kawazu (@kawaz)
