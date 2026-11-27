# quad-qr

> [English](./README.md) | 日本語

4 隅すべてに位置検出パターンを置いた QR コードの生成ツール。どの隅を隠すかで読み取りの向きが変わり、隠した隅ごとに別の内容が読める。

**状態**: [ROADMAP](docs/ROADMAP.md) の段階 1・2。version 4 以上で、生成した 1 枚が隠す隅ごとに別の内容として読める (各 2 文字 @ version 4、4 文字 @ version 5、17 文字 @ version 6)。読めるのは zxing-cpp・zbar・OpenCV の 2 つの detector。jsQR はどれも読めず、version 1 は解が無い。実測は [docs/findings/2026-11-27-stage1-2-reader-matrix.md](docs/findings/2026-11-27-stage1-2-reader-matrix.md)、背景と見積りは [docs/research/2026-11-27-approach.md](docs/research/2026-11-27-approach.md)。

## 使い方

```sh
bun src/cli.ts generate --version 5 --bottom-right N --top-right E --top-left S --bottom-left W --out out/
bun src/cli.ts verify out/
```

`generate` は `quad.png` と、隅を 1 つずつ隠した画像を書く。`--<隅> TEXT` はその隅を隠したときに読める内容。コマンドとオプションの一覧は `bun src/cli.ts --help`。

## 開発

- `just test`、`just check` (tsc + oxlint)、`just example`
- `verify` が使う読み取り器: `zxing-wasm` と `jsqr` (JS パッケージ)、`zbarimg` (`brew install zbar`)、OpenCV (`uv run --script scripts/read_opencv.py`)

## ライセンス

MIT License, Yoshiaki Kawazu (@kawaz)
