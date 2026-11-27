# quad-qr

> English | [日本語](./README-ja.md)

A generator for QR codes with finder patterns in all four corners. Covering one corner changes the orientation a reader detects, so each covered corner reads as a different content.

**Status**: stages 1-4 of the [roadmap](docs/ROADMAP.md). At versions 2-10 one symbol reads as a different content for each covered corner. The four contents together (byte mode, error correction capacity fully used) carry 76 bytes at version 6 and 148 bytes at version 9 (37 bytes x 4: 0.64 of a standard QR code of the same size, 1.28 times the 116 characters of the original article). Keeping a margin for printing and camera noise lowers this (140 bytes at version 9 with margin 1). Version 1 has no solution, and jsQR cannot read version 2 and up by construction. Measurements and the upper bound: [docs/findings/2026-11-27-stage3-4-capacity.md](docs/findings/2026-11-27-stage3-4-capacity.md) (Japanese); reader results are under docs/findings/; background: [docs/research/2026-11-27-approach.md](docs/research/2026-11-27-approach.md).

## Usage

```sh
bun src/cli.ts capacity --version 9 --margin 1          # how many bytes fit (equal lengths)
bun src/cli.ts generate --version 9 --margin 1 \
  --bottom-right "https://example.com/north" --top-right "east" --top-left "south" --bottom-left "west" --out out/
bun src/cli.ts verify out/
```

`generate` writes `quad.png` and one image per covered corner; `--<corner> TEXT` is what a reader shows while that corner is covered, and the lengths may differ per corner (any split works roughly as long as the total stays within `capacity`; `capacity --unequal` prints one). `--margin N` keeps N codewords per block of correction capacity for camera noise. `bun src/cli.ts --help` lists all commands and options; `bun src/cli.ts completion zsh` prints the zsh completion.

## Development

- `just test`, `just check` (tsc + oxlint), `just example`
- Readers used by `verify`: `zxing-wasm` and `jsqr` (JS packages), `zbarimg` (`brew install zbar`), OpenCV through `uv run --script scripts/read_opencv.py`

## License

MIT License, Yoshiaki Kawazu (@kawaz)
