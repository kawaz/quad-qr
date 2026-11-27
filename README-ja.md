# quad-qr

> [English](./README.md) | 日本語

4 隅すべてに位置検出パターンを置いた QR コードの生成ツール。どの隅を隠すかで読み取りの向きが変わり、隠した隅ごとに別の内容が読める。

**状態**: [ROADMAP](docs/ROADMAP.md) の段階 1-4。version 2-10 で、1 枚が隠す隅ごとに別の内容として読める。4 つの内容の合計 (byte モード、誤り訂正の余裕を使い切った場合) は version 6 で 76 byte、version 9 で 148 byte (37 byte x 4。同じ大きさの通常の QR の 0.64 倍、元記事の 116 文字の 1.28 倍)。印刷・撮影の誤りに余裕を残すと減る (version 9 で margin 1 なら 140 byte)。version 1 は解が無い。jsQR は version 2 以上を構造上読めない。容量の実測と上限は [docs/findings/2026-11-27-stage3-4-capacity.md](docs/findings/2026-11-27-stage3-4-capacity.md)、読み取り器ごとの結果は docs/findings/、背景は [docs/research/2026-11-27-approach.md](docs/research/2026-11-27-approach.md)。

## CLI

```sh
bun src/cli/main.ts generate "https://example.com/" secret              # 端末に表示する
bun src/cli/main.ts generate "https://example.com/north" east south west --margin 1 --out out/ --covers
bun src/cli/main.ts verify out/                                          # out/ の PNG を全読み取り器で読む
bun src/cli/main.ts capacity --version 9 --margin 1                      # 何 byte 入るか
```

`generate` は内容を 1-4 個受け、隠す隅 bottom-right (右下)、top-right (右上)、top-left (左上)、bottom-left (左下) の順に繰り返して割り当てる。隅の内容は、その隅を隠したときに読める内容。

| 内容 | bottom-right | top-right | top-left | bottom-left |
|---|---|---|---|---|
| `A` | A | A | A | A |
| `A B` | A | B | A | B |
| `A B C` | A | B | C | A |
| `A B C D` | A | B | C | D |

内容が 1 個なら、どの隅を隠しても同じ内容が読める。何も隠さずに読めるかは読み取り器による (finder が 4 つあると迷う読み取り器がある。[findings](docs/findings/2026-11-27-cli-defaults-readers.md))。長さは隅ごとに変えてよく、合計が `capacity` の値に収まれば配分はほぼ自由 (`capacity --unequal` が配分の一例を出す)。

- **version**: `--version N` で固定しなければ、2-10 のうち入りきる最小の version。どれにも入らなければ、内容の byte 数と対処をエラーに出す
- **margin**: `--margin N` は block ごとに N 符号語分の訂正能力を印刷・撮影の誤りのために残す。既定の 0 が一番多く入る。カメラで読ませるなら 2-3 (version もそれに合わせて上がる)
- **出力**: `--format text|svg|png|json`。`--out` が無ければ 1 形式を標準出力に出す (既定は `text`。Unicode の半ブロックで、背景が暗い端末なら `--invert`)。`--out DIR` ならカンマ区切りで複数の形式を DIR に書く (既定は `png`)。ファイルは `quad.<ext>`、`--covers` で隅を 1 つずつ隠した `cover-<corner>.<ext>`、`verify` が読む `manifest.json`。`json` は結果の記述 (version、margin、0/1 の行で表した行列、隅ごとの内容・EC・mask)
- 診断 (選んだ version、隅ごとの EC・mask、書いたファイル) は標準エラーに出す

コマンドとオプションの一覧は `bun src/cli/main.ts --help` (コマンドごとは `generate --help`)、zsh の補完は `bun src/cli/main.ts completion zsh`。`encode` は比較用の通常の (finder 3 つの) QR を同じ出力の option で書く。

## ライブラリ

```ts
import { generate, toSvg, toText } from "quad-qr";

const r = generate(["https://example.com/", "secret"], { margin: 1 }); // { "bottom-right": ..., "top-right": ..., ... } でもよい
if (!r.ok) throw new Error(r.error.message); // kind: invalid-contents | invalid-option | no-symbol
const symbol = r.value; // version, margin, matrix, corners[隅] = { content, ec, mask, plannedErrorCodewords, covered }
const svg = toSvg(symbol.matrix); // quiet zone 込み、module の境界がにじまない
process.stdout.write(toText(symbol.corners["top-right"].covered));
```

- `generate(contents, options?)`: 内容は 1-4 個の文字列 (CLI と同じ規則) か隅ごとの指定。option は `version` (2-10、既定は入りきる最小)、`margin`、`ec` (frame が使ってよい EC レベル)、`seed`。結果は `Result` (`{ ok: true, value }` か `{ ok: false, error: { kind, message } }`) で、例外を投げない
- `capacity(version, options?)`: 同じ長さのときの隅ごとの byte 数 (`unequal: true` で合計が最大の配分も)。`Result` で返す
- `toText(matrix, { quietZone, invert })`、`toSvg(matrix, { quietZone, scale })`: 依存の無い純粋関数。範囲外の option は `RangeError`
- `CORNERS` (割り当ての順) と `SUPPORTED_VERSIONS`

ライブラリの入口 (`src/index.ts`) はファイル・画像形式の符号化・外部の読み取り器に届かない。PNG の書き出しと読み取り器は CLI 側にある。層の分け方は [docs/STRUCTURE.md](docs/STRUCTURE.md)。

## 開発

- `just test`、`just check` (tsc + oxlint)、`just example`
- `verify` が使う読み取り器: `zxing-wasm` と `jsqr` (JS パッケージ)、`zbarimg` (`brew install zbar`)、OpenCV (`uv run --script scripts/read_opencv.py`)

## ライセンス

MIT License, Yoshiaki Kawazu (@kawaz)
