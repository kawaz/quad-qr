# Design

The goal: someone who knows nothing about the trick reads the code with a phone camera, covers one corner's finder with a fingertip, and reliably reads a different short URL (about 30 bytes at most). Maximising capacity is not a goal. The choices below are fixed because a user never tunes them; only the QR version and the rendering size are options.

The symbol M is read in four orientations. Frame k is M rotated clockwise k times; its bottom-right corner is covered, and a reader decodes the remaining three finders as a standard QR code. The four frames' requirements on M form one GF(2) linear system. Frame numbers follow the rotation (`br` = 0, `tr` = 1, `tl` = 2, `bl` = 3) and are looked up by corner name; contents are assigned in reading order `tl`, `tr`, `bl`, `br`, which is a separate order.

## Choices and reasons

- **Fingertip disc, diameter `1.3 × 7√2`** (about 12.9 modules, 95 modules at every version): a fingertip aims at the finder, so the cover is sized relative to the finder, not the symbol, and is larger than the finder so the finger may land about a module off centre. What appears under the finger (skin, shadow, black, noise) is unknown, so no value is assumed for those modules: every codeword the disc touches is left to Reed-Solomon error correction.
- **EC level `L` only**: the codewords under the disc must fit in each block's correction capacity, and the contents need as many data codewords as possible next to them. `L` gives the most data codewords; the target URLs do not solve at a higher level within versions 5–9.
- **Versions 5–9, chosen automatically**: versions 1–4 have no room left for contents once the disc's codewords are given to error correction; version 10 splits `L` into 4 blocks and holds less than version 9. `generate()` tries the target margin first and then the versions from the smallest, so short contents get the largest modules that still keep the margin; a fixed QR version (`qrVersion` in the library, `--qr-version` in the CLI) is for callers who want a fixed size, and it fails rather than growing when the contents do not fit, so the size asked for is the size produced. Largest single content repeated on all four corners, per margin:

  | version | margin 3 | 2 | 1 | 0 |
  |---|---|---|---|---|
  | 5 | - | 13 | 15 | 16 |
  | 6 | 10 | 12 | 17 | 18 |
  | 7 | 10 | 12 | 13 | 21 |
  | 8 | 14 | 24 | 26 | 30 |
  | 9 | 29 | 33 | 34 | 37 |

  At margin 3, version 5 holds nothing and version 7 holds no more than version 6, so the automatic choice lands on 6, 8, or 9; versions 5 and 7 are reached only when the margin has to drop.
- **One mask shared by the four frames, first solvable in the order `6, 5, 0, 4, 2, 1, 7, 3`**: neighbouring frames' format copies overlap, so a common mask word fits best. Only some masks solve at all; with the target URLs (4, 2, and 1 distinct contents) the best margin per mask is:

  | mask | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
  |---|---|---|---|---|---|---|---|---|
  | version 8 | 0–1 | - | - | - | 0–1 | - | 2 | - |
  | version 9 | 3 | - | 4 | - | - | 3 | 3 | - |

  Mask 6 comes first because it solves both versions with the target margin or close to it.
- **Margin target 3, falling back to 2, 1, 0**: the margin is the number of correction codewords per block left free after the disc and clashes; it absorbs camera noise and a finger landing off the finder. With margin 3 at version 9, the four target URLs read under every fingertip colour at offset 0 and mostly at offset 1 module (`scripts/verify.ts`: zxing-cpp 93/96, OpenCV Aruco 96/96, zbar 65/96, OpenCV classic 68/96 over skin, black, and noise in 8 directions).
- **Format and version information**: format copy 0 is exact, format copy 1 and version copy 1 (versions 7–9) may differ by at most 2 bits from their BCH words (BCH corrects 3, leaving a bit of margin) because they overlap other frames' fixed patterns. Version copy 0 is left free and rejected if it lands within 3 bits of another version word.
- **Single pass, no search**: fixed patterns, information copies, and content bits are written directly; a content codeword that clashes with an already fixed module is left to error correction, and the rest of each block's budget goes to trailing EC codewords. The remaining parity equations are solved once over GF(2) per mask. This keeps the solver small and generates the target URLs in tens of milliseconds.
- **UTF-8 byte mode only**: the contents are ordinary URLs with lower case and a scheme, where numeric or alphanumeric segments almost never occur.
- **Public options are what a caller can reason about**: `generate()` takes `qrVersion` (named so it is not confused with the package version, which the CLI's `--version` shows), and the renderers take `scale` and `padding`. Margin, EC level, mask, and the solver's parameters stay internal because they are the fixed choices above.
- **The library trusts its types, one `Result` failure**: the library takes typed arguments from TypeScript callers, so it has no runtime dependency and does not re-check the kinds of values (strings, unknown keys). At run time it checks only what would otherwise produce a broken symbol: 1–4 contents (`TypeError`), `qrVersion` an integer 5–9, and `scale` / `padding` integers in range (`RangeError`); these are bugs in the caller and are thrown, the same rule for `generate()` and the renderers. The only failure a correct caller can meet is contents that do not fit, so `Result` carries just `too-long`, with a message saying what to do. The CLI is the boundary with external input: it checks `--format` and `--qr-version` itself and turns any of these into a message and exit status 2.
- **Runs in the browser**: the library entry reaches nothing but its own sources (no dependency and no Node built-in, checked by `tests/quad.test.ts`), so a browser bundler can include it as it is.
