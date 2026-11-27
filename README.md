# quad-qr

> English | [日本語](./README-ja.md)

A generator for QR codes with finder patterns in all four corners. Covering one corner changes the orientation a reader detects, so each covered corner reads as a different content.

**Status**: stages 1-4 of the [roadmap](docs/ROADMAP.md). At versions 2-10 one symbol reads as a different content for each covered corner. The four contents together (byte mode, error correction capacity fully used) carry 76 bytes at version 6 and 148 bytes at version 9 (37 bytes x 4: 0.64 of a standard QR code of the same size, 1.28 times the 116 characters of the original article). Keeping a margin for printing and camera noise lowers this (140 bytes at version 9 with margin 1). Version 1 has no solution, and jsQR cannot read version 2 and up by construction. Measurements and the upper bound: [docs/findings/2026-11-27-stage3-4-capacity.md](docs/findings/2026-11-27-stage3-4-capacity.md) (Japanese); reader results are under docs/findings/; background: [docs/research/2026-11-27-approach.md](docs/research/2026-11-27-approach.md).

## CLI

```sh
bun src/cli/main.ts generate "https://example.com/" secret              # print the symbol in the terminal
bun src/cli/main.ts generate "https://example.com/north" east south west --margin 1 --out out/ --covers
bun src/cli/main.ts verify out/                                          # read out/*.png with every reader
bun src/cli/main.ts capacity --version 9 --margin 1                      # how many bytes fit
```

`generate` takes 1-4 contents and gives them to the covered corners in the order bottom-right, top-right, top-left, bottom-left, repeating: the content of a corner is what a reader shows while that corner is covered.

| contents | bottom-right | top-right | top-left | bottom-left |
|---|---|---|---|---|
| `A` | A | A | A | A |
| `A B` | A | B | A | B |
| `A B C` | A | B | C | A |
| `A B C D` | A | B | C | D |

With one content every covered corner reads it; whether the symbol reads with nothing covered depends on the reader (four finders confuse some of them, [findings](docs/findings/2026-11-27-cli-defaults-readers.md)). The lengths may differ per corner; roughly any split works as long as the total stays within `capacity` (`capacity --unequal` prints one).

- **Version**: the smallest of 2-10 that fits, unless `--version N` fixes it. If nothing fits, the error gives the content sizes and what to change
- **Margin**: `--margin N` keeps N codewords per block of correction capacity for printing and camera noise. The default 0 packs the most; for a camera use 2-3 (the version grows with it)
- **Output**: `--format text|svg|png|json`. Without `--out`, one format goes to standard output (default `text`, Unicode half blocks; `--invert` for a dark terminal background). With `--out DIR`, any comma separated list of formats is written into DIR (default `png`) as `quad.<ext>`, plus `cover-<corner>.<ext>` with `--covers` (the symbol with each corner covered), and a `manifest.json` that `verify` reads. `json` describes the result: version, margin, the matrix as rows of 0/1, and per corner the content, EC level and mask
- Diagnostics (chosen version, EC level and mask per corner, files written) go to standard error

`bun src/cli/main.ts --help` lists all commands and options (`generate --help` for one command); `bun src/cli/main.ts completion zsh` prints the zsh completion. `encode` writes a standard three-finder QR code with the same output options, for comparison.

## Library

```ts
import { generate, toSvg, toText } from "quad-qr";

const r = generate(["https://example.com/", "secret"], { margin: 1 }); // or { "bottom-right": ..., "top-right": ..., ... }
if (!r.ok) throw new Error(r.error.message); // kind: invalid-contents | invalid-option | no-symbol
const symbol = r.value; // version, margin, matrix, corners[corner] = { content, ec, mask, plannedErrorCodewords, covered }
const svg = toSvg(symbol.matrix); // quiet zone included, crisp module edges
process.stdout.write(toText(symbol.corners["top-right"].covered));
```

- `generate(contents, options?)`: contents as 1-4 strings (same rule as the CLI) or one string per corner; options `version` (2-10, default the smallest that fits), `margin`, `ec` (levels the frames may use), `seed`. Returns a `Result`: `{ ok: true, value }` or `{ ok: false, error: { kind, message } }`, never throws
- `capacity(version, options?)`: bytes per corner with equal lengths (`unequal: true` also gives the largest total), as a `Result`
- `toText(matrix, { quietZone, invert })`, `toSvg(matrix, { quietZone, scale })`: pure functions without dependencies; an out-of-range option throws `RangeError`
- `CORNERS` (the assignment order) and `SUPPORTED_VERSIONS`

The library entry (`src/index.ts`) reaches no file, image codec or external reader; PNG output and the readers belong to the CLI. Layers: [docs/STRUCTURE.md](docs/STRUCTURE.md) (Japanese).

## Development

- `just test`, `just check` (tsc + oxlint), `just example`
- Readers used by `verify`: `zxing-wasm` and `jsqr` (JS packages), `zbarimg` (`brew install zbar`), OpenCV through `uv run --script scripts/read_opencv.py`

## License

MIT License, Yoshiaki Kawazu (@kawaz)
