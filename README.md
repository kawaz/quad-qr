# quad-qr

> English | [日本語](./README-ja.md)

A generator for QR codes with finder patterns in all four corners. Covering one corner with a finger changes the orientation a reader detects, so each covered corner reads as a different content. Made for play: short URLs such as `claude.ai` / `openai.com` / `gemini.google.com` / `x.com`, one per corner.

**Status**: stages 1-4 of the [roadmap](docs/ROADMAP.md). The reader is assumed to cover one corner's finder with a fingertip, modelled as a disc on the finder's centre whose diameter is 1.3 times the finder's diagonal (95 modules at every version). Whatever shows under it (skin, shadow, black, noise) must not matter, so every codeword the disc touches is left to error correction. Per corner, with equal lengths and margin 2, version 5 carries 13 bytes, version 8 24 and version 9 32. The generated images, painted with the disc at each corner, are read with zxing-cpp, zbar and OpenCV (Aruco), and the conditions under which a corner fails (margin, painting, finger offset) are measured; jsQR cannot read them by construction. The iPhone camera is not checked yet. Measurements: [docs/findings/2026-11-27-cover-disc.md](docs/findings/2026-11-27-cover-disc.md) (Japanese); decisions: [docs/decisions/](docs/decisions/INDEX.md).

## CLI

```sh
bun src/cli/main.ts generate claude.ai openai.com gemini.google.com x.com     # print the symbol in the terminal
bun src/cli/main.ts generate https://claude.ai https://openai.com https://gemini.google.com https://x.com --out out/ --covers
bun src/cli/main.ts verify out/                                               # read the PNG files in out/ with every reader
bun src/cli/main.ts capacity --version 14 --margin 2                          # how many bytes fit
```

`generate` takes 1-4 contents and gives them to the covered corners bottom-right, top-right, top-left, bottom-left in this order, repeating. A corner's content is what a reader shows while that corner is covered.

| contents | bottom-right | top-right | top-left | bottom-left |
|---|---|---|---|---|
| `A` | A | A | A | A |
| `A B` | A | B | A | B |
| `A B C` | A | B | C | A |
| `A B C D` | A | B | C | D |

With one content, every covered corner reads the same. Whether the uncovered symbol reads depends on the reader. Lengths may differ between corners.

- **Cover**: `--cover-scale R` is the size of the fingertip covering a corner: a disc on the corner's finder, R times the finder's diagonal (about 9.9 modules) across (default 1.3, 12.9 modules; 1 or more). Every module the disc touches counts as hidden, and anything may show there. It is a number of modules, so finer versions hide a smaller share
- **Version and margin**: the margin is the correction capacity per block (in codewords) kept free for printing and camera noise. By default the smallest version that keeps margin 2 is taken, with the largest margin that fits there; if no version reaches 2, the largest margin any version reaches. `--margin N` sets the minimum margin, `--version N` fixes the version (2-10). The four site names and the upper-case `HTTPS://` ones land on version 5 with margin 2, the lower-case `https://` ones on version 8 with margin 2 (each in under a second)
- **Packing**: contents are split into numeric / alphanumeric / byte segments with the fewest bits, and never changed. Alphanumeric mode has upper case only, so an URL written in upper case (`HTTPS://CLAUDE.AI`; scheme and host ignore case) takes fewer bits
- **Output**: `--format text|svg|png|json`. Without `--out`, one format goes to standard output (default `text`: Unicode half blocks; `--invert` for a dark terminal). With `--out DIR`, comma separated formats are written into DIR (default `png`): `quad.<ext>`, with `--covers` also `cover-<corner>.<ext>` (each corner covered), and `manifest.json` for `verify`. `json` describes the result (version, margin, cover scale, matrix as rows of 0/1, per corner content / EC / mask)
- **Painted covers**: the `--covers` PNG files paint the cover disc white. `--cover-style white,skin,black,red,noise` writes `cover-<corner>-<style>.png` painted with skin (a shadowed rim), black, red or noise, for `verify` to read
- Diagnostics (chosen version and why, margin, the cover disc and how many modules it hides, per corner EC / mask, files written) go to standard error

`bun src/cli/main.ts --help` lists the commands and options (`generate --help` per command); `bun src/cli/main.ts completion zsh` prints the zsh completion. `encode` writes a standard (three-finder) QR code with the same output options, for comparison.

## Library

```ts
import { generate, toSvg, toText } from "quad-qr";

const r = generate(["claude.ai", "openai.com", "gemini.google.com", "x.com"]); // or { "bottom-right": ..., ... }
if (!r.ok) throw new Error(r.error.message); // kind: invalid-contents | invalid-option | no-symbol
const symbol = r.value; // version, margin, coverScale, matrix, corners[corner] = { content, ec, mask, plannedErrorCodewords, covered }
const svg = toSvg(symbol.matrix); // quiet zone included, crisp module edges
process.stdout.write(toText(symbol.corners["top-right"].covered));
```

- `generate(contents, options?)`: 1-4 strings (the same rule as the CLI) or one per corner. Options: `version`, `margin` (the minimum), `coverScale` (the fingertip disc, default 1.3), `ec` (EC levels the frames may use), `seed`. Version and margin are chosen as in the CLI. Returns a `Result` (`{ ok: true, value }` or `{ ok: false, error: { kind, message } }`) and never throws
- `capacity(version, options?)`: bytes per corner with equal lengths (at exactly the given margin; `unequal: true` adds the split with the largest total). Returns a `Result`
- `toText(matrix, { quietZone, invert })`, `toSvg(matrix, { quietZone, scale })`: pure functions without dependencies; out-of-range options throw `RangeError`
- `CORNERS` (the assignment order) and `SUPPORTED_VERSIONS`

The library entry (`src/index.ts`) reaches no file, image codec or external reader. PNG output and the readers live in the CLI. The layers are described in [docs/STRUCTURE.md](docs/STRUCTURE.md) (Japanese).

## Development

- `just test`, `just check` (tsc + oxlint), `just example`
- Readers used by `verify`: `zxing-wasm` and `jsqr` (JS packages), `zbarimg` (`brew install zbar`), OpenCV (`uv run --script scripts/read_opencv.py`)
- Measurements: `bun scripts/cover-capacity.ts VERSIONS SCALES MARGINS` (capacity per cover scale), `bun scripts/cover-readers.ts OUT VERSIONS MARGINS [CONTENT...]` (reader x painting x finger offset)

## License

MIT License, Yoshiaki Kawazu (@kawaz)
