# quad-qr

> English | [日本語](./README-ja.md)

A generator for QR codes with finder patterns in all four corners. Covering one corner changes the orientation a reader detects, so each covered corner reads as a different content.

**Status**: stages 1-2 of the [roadmap](docs/ROADMAP.md). From version 4 up, a generated symbol reads as four different contents (2 characters each at version 4, 4 at version 5, 17 at version 6) on zxing-cpp, zbar and both OpenCV detectors. jsQR cannot read any of them, and version 1 has no solution; the measurements are in [docs/findings/2026-11-27-stage1-2-reader-matrix.md](docs/findings/2026-11-27-stage1-2-reader-matrix.md) (Japanese). Background and estimates: [docs/research/2026-11-27-approach.md](docs/research/2026-11-27-approach.md).

## Usage

```sh
bun src/cli.ts generate --version 5 --bottom-right N --top-right E --top-left S --bottom-left W --out out/
bun src/cli.ts verify out/
```

`generate` writes `quad.png` and one image per covered corner; `--<corner> TEXT` is what a reader shows while that corner is covered. `bun src/cli.ts --help` lists all commands and options.

## Development

- `just test`, `just check` (tsc + oxlint), `just example`
- Readers used by `verify`: `zxing-wasm` and `jsqr` (JS packages), `zbarimg` (`brew install zbar`), OpenCV through `uv run --script scripts/read_opencv.py`

## License

MIT License, Yoshiaki Kawazu (@kawaz)
