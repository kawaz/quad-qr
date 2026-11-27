# quad-qr

> [English](./README.md) | 日本語

4 隅すべてに位置検出パターンを置いた QR コードの生成ツール。どの隅を隠すかで読み取りの向きが変わり、隠した隅ごとに別の内容が読める。

**状態**: [ROADMAP](docs/ROADMAP.md) の段階 1-4。version 2-10 で、1 枚が隠す隅ごとに別の内容として読める。4 つの内容の合計 (byte モード、誤り訂正の余裕を使い切った場合) は version 6 で 76 byte、version 9 で 148 byte (37 byte x 4。同じ大きさの通常の QR の 0.64 倍、元記事の 116 文字の 1.28 倍)。印刷・撮影の誤りに余裕を残すと減る (version 9 で margin 1 なら 140 byte)。version 1 は解が無い。jsQR は version 2 以上を構造上読めない。容量の実測と上限は [docs/findings/2026-11-27-stage3-4-capacity.md](docs/findings/2026-11-27-stage3-4-capacity.md)、読み取り器ごとの結果は docs/findings/、背景は [docs/research/2026-11-27-approach.md](docs/research/2026-11-27-approach.md)。

## 使い方

```sh
bun src/cli.ts capacity --version 9 --margin 1          # 4 つの内容に何 byte 入るか (同じ長さの最大)
bun src/cli.ts generate --version 9 --margin 1 \
  --bottom-right "https://example.com/north" --top-right "east" --top-left "south" --bottom-left "west" --out out/
bun src/cli.ts verify out/
```

`generate` は `quad.png` と、隅を 1 つずつ隠した画像を書く。`--<隅> TEXT` はその隅を隠したときに読める内容で、長さは隅ごとに変えてよい (合計が `capacity` の値に収まれば配分はほぼ自由。`capacity --unequal` が配分の一例を出す)。`--margin N` は block ごとに N 符号語分の訂正能力を撮影の誤りのために残す。コマンドとオプションの一覧は `bun src/cli.ts --help`、zsh の補完は `bun src/cli.ts completion zsh`。

## 開発

- `just test`、`just check` (tsc + oxlint)、`just example`
- `verify` が使う読み取り器: `zxing-wasm` と `jsqr` (JS パッケージ)、`zbarimg` (`brew install zbar`)、OpenCV (`uv run --script scripts/read_opencv.py`)

## ライセンス

MIT License, Yoshiaki Kawazu (@kawaz)
