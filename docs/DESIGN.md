# Design

> English | [日本語](./DESIGN-ja.md)

The goal is simple: someone who knows nothing about the trick scans the code with a phone camera, covers one corner's finder with a fingertip, and reliably reads a different short URL (about 30 bytes at most). Maximizing capacity is not a goal. The choices below are fixed because callers never need to tune them; only the QR version and rendering dimensions are exposed as options.

The symbol `M` is read in four orientations. Frame `k` is `M` rotated clockwise `k` times; its bottom-right corner is covered, so a reader decodes the remaining three finders as a standard QR code. The four frames' constraints on `M` form one GF(2) linear system. Frame numbers follow the rotation (`br` = 0, `tr` = 1, `tl` = 2, `bl` = 3) and are looked up by corner name, whereas contents are assigned in reading order (`tl`, `tr`, `bl`, `br`).

## Symbol parameters

### Fingertip disc (diameter `1.3 × 7√2`)

A fingertip aims at the finder rather than the whole symbol, so the cover disc is sized relative to the 7×7 finder: diameter `1.3 × 7√2` (about 12.9 modules, covering 95 modules at every QR version), centered on the finder. Making it larger than the finder tolerates a finger landing roughly one module off center. Because what appears under the finger (skin, shadow, black, noise) is unknown, no value is assumed for those modules: every codeword the disc touches is left to Reed-Solomon error correction.

### Error correction level `L` only

Every codeword under the disc must fit within each block's correction capacity while leaving as many data codewords as possible for the four contents. Level `L` provides the most data codewords; the target URLs do not solve at higher levels within versions 5–9.

### Versions 5–9 and automatic selection

Versions 1–4 have no room left for contents once the disc's codewords are handed to error correction, and version 10 splits level `L` into 4 blocks, holding less than version 9.

By default, `generate()` searches from the target margin downward and tries versions from smallest to largest, so short contents get the largest modules that still keep the margin. A fixed QR version (`qrVersion` in the library, `--qr-version` in the CLI) is provided for callers that need a fixed size; it fails instead of growing when the contents do not fit, guaranteeing that the requested size is the size produced.

Largest single content (in bytes) repeated on all four corners, per margin:

| version | margin 3 | 2 | 1 | 0 |
|---|---|---|---|---|
| 5 | - | 13 | 15 | 16 |
| 6 | 10 | 12 | 17 | 18 |
| 7 | 10 | 12 | 13 | 21 |
| 8 | 14 | 24 | 26 | 30 |
| 9 | 29 | 33 | 34 | 37 |

At margin 3, version 5 holds nothing and version 7 holds no more than version 6, so automatic selection lands on version 6, 8, or 9; versions 5 and 7 are reached only when the margin has to drop.

### UTF-8 byte mode only

The target payloads are ordinary URLs with lowercase letters and a scheme, where numeric or alphanumeric mode segments almost never occur.

## Solver strategy

### Shared mask in fixed order (`6, 5, 0, 4, 2, 1, 7, 3`)

Neighboring frames' format copies overlap, so sharing one mask word across all four frames fits best. Only some masks solve at all; for the target URLs (4, 2, and 1 distinct contents), the best margin per mask is:

| mask | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
|---|---|---|---|---|---|---|---|---|
| version 8 | 0–1 | - | - | - | 0–1 | - | 2 | - |
| version 9 | 3 | - | 4 | - | - | 3 | 3 | - |

The solver tries masks in the order `6, 5, 0, 4, 2, 1, 7, 3` and returns the first solvable one. Mask 6 comes first because it solves both versions at or near the target margin.

### Target margin 3, falling back to 2, 1, 0

The margin is the number of error-correction codewords per block left free after accounting for the disc and inter-frame clashes; it absorbs camera noise and a finger landing slightly off the finder. With margin 3 at version 9, the four target URLs read under nearly every fingertip color at offset 0 and mostly at offset 1 module (`scripts/verify.ts`: zxing-cpp 18/20, OpenCV Aruco 20/20, zbar 19/20, OpenCV classic 20/20 at offset 0 over white, skin, black, red, and noise on each of 4 corners; zxing-cpp 91/96, OpenCV Aruco 96/96, zbar 70/96, OpenCV classic 64/96 at offset 1 over skin, black, and noise in 8 directions).

### Format and version information

Format copy 0 is written exactly. Format copy 1 and version copy 1 (versions 7–9) overlap other frames' fixed patterns, so they are allowed to differ by at most 2 bits from their BCH words (BCH corrects up to 3 bits, leaving at least 1 bit of margin). Version copy 0 is left free, and candidate solutions are rejected if it lands within 3 bits of another version word.

### Single-pass solve without search

Fixed patterns, information copies, and content bits are written directly. Any content codeword that clashes with an already fixed module is left to error correction, and the remainder of each block's error budget goes to trailing EC codewords. The remaining parity equations are solved once over GF(2) per mask. This keeps the solver small and generates the target URLs in tens of milliseconds.

## API and runtime boundaries

### Minimal public options

`generate()` takes `qrVersion` (named to avoid confusion with the package version printed by the CLI's `--version`), and the renderers take `scale` and `padding`. Margin, EC level, mask, and solver parameters stay internal because they are fixed by the choices above.

### Trusted types and a single `Result` failure

The library targets typed TypeScript callers, has no runtime dependencies, and does not re-check value types (such as strings or unknown keys). At run time it checks only counts and ranges that would otherwise produce a broken symbol: 1–4 contents (`TypeError`), `qrVersion` as an integer 5–9 (`RangeError`), and `scale` / `padding` as integers in range (`RangeError`). These represent caller bugs and are thrown consistently across `generate()` and the renderers.

The only failure a valid caller can encounter is contents that do not fit, so `Result` carries only `too-long` with a message saying what to do. The CLI acts as the boundary for external input: it validates `--format` and `--qr-version` itself and turns any error into a message on `stderr` with exit status 2.

### Browser compatibility

The library entry (`src/index.ts`) reaches nothing outside its own sources (no external dependencies and no Node.js built-ins, verified by `tests/quad.test.ts`), so browser bundlers can include it directly.
