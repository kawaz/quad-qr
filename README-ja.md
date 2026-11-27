# quad-qr

> [English](./README.md) | 日本語

4 隅すべてに位置検出パターンを置いた QR コードの生成ツール。どの隅を指で隠すかで読み取りの向きが変わり、隠した隅ごとに別の内容が読める。`claude.ai` / `openai.com` / `gemini.google.com` / `x.com` のような短い URL を隅ごとに出し分ける遊び用。

**状態**: [ROADMAP](docs/ROADMAP.md) の段階 1-4。1 つの隅の finder を指先で隠す使い方を想定し、指先を finder の中心を中心とする円 (直径は finder の対角線の 1.3 倍、version によらず 95 module) とみなす。指の下に何が見えても (肌色・影・黒・ノイズ) 読めるように、円に触れる codeword はすべて誤り訂正に任せる。隅ごとに 4 隅同じ長さで、余裕 margin 2 のとき version 5 で 13 byte、8 で 24 byte、9 で 32 byte 入る。生成した画像を隅ごとに円で塗って、zxing-cpp・zbar・OpenCV (Aruco) で読み、読めない隅が出る条件 (margin、塗り方、指のずれ) も測った。jsQR は構造上読めない。iPhone のカメラは未確認。容量と読み取りの実測は [docs/findings/2026-11-27-cover-disc.md](docs/findings/2026-11-27-cover-disc.md)、判断は [docs/decisions/](docs/decisions/INDEX.md)。

## CLI

```sh
bun src/cli/main.ts generate claude.ai openai.com gemini.google.com x.com     # 端末に表示する
bun src/cli/main.ts generate https://claude.ai https://openai.com https://gemini.google.com https://x.com --out out/ --covers
bun src/cli/main.ts verify out/                                               # out/ の PNG を全読み取り器で読む
bun src/cli/main.ts capacity --version 14 --margin 2                          # 何 byte 入るか
```

`generate` は内容を 1-4 個受け、隠す隅 bottom-right (右下)、top-right (右上)、top-left (左上)、bottom-left (左下) の順に繰り返して割り当てる。隅の内容は、その隅を隠したときに読める内容。

| 内容 | bottom-right | top-right | top-left | bottom-left |
|---|---|---|---|---|
| `A` | A | A | A | A |
| `A B` | A | B | A | B |
| `A B C` | A | B | C | A |
| `A B C D` | A | B | C | D |

内容が 1 個なら、どの隅を隠しても同じ内容が読める。何も隠さずに読めるかは読み取り器による。長さは隅ごとに変えてよい。

- **隠す範囲**: `--cover-scale R` は隅を隠す指先の大きさ。隅の finder の中心を中心とする円で、直径は finder の対角線 (約 9.9 module) の R 倍 (既定 1.3 で直径 12.9 module、1 以上)。円に少しでも触れる module が隠れたとみなされ、そこは何に見えてもよい。module 数で決まるので、細かい version ほど隠れる割合は小さい
- **version と margin**: margin は block ごとに印刷・撮影の誤りのために残す訂正能力 (codeword 数)。既定では margin 2 を保てる最小の version を選び、その version で入る最大の margin にする。どの version でも 2 に届かなければ、入る最大の margin を取る。`--margin N` は最低限の margin、`--version N` は version の固定 (2-10)。サイト名 4 つと大文字の `HTTPS://` 付きは version 5・margin 2、小文字の `https://` 付きは version 8・margin 2 になる (どれも 1 秒未満)
- **内容の詰め方**: 数字・英数字・byte の segment に分け、bit が最小になる分け方を取る。内容は書き換えない。英数字は大文字だけなので、URL を大文字で書くと (`HTTPS://CLAUDE.AI`。scheme とホスト名は大文字小文字を区別しない) 少なく済む
- **出力**: `--format text|svg|png|json`。`--out` が無ければ 1 形式を標準出力に出す (既定は `text`。Unicode の半ブロックで、背景が暗い端末なら `--invert`)。`--out DIR` ならカンマ区切りで複数の形式を DIR に書く (既定は `png`)。ファイルは `quad.<ext>`、`--covers` で隅を 1 つずつ隠した `cover-<corner>.<ext>`、`verify` が読む `manifest.json`。`json` は結果の記述 (version、margin、cover scale、0/1 の行で表した行列、隅ごとの内容・EC・mask)
- **隠し方の見本**: `--covers` の PNG は既定で隠す円を白で塗る。`--cover-style white,skin,black,red,noise` で、肌色 (縁に影)・黒・赤・ノイズで塗った `cover-<corner>-<style>.png` を書き、`verify` で読める
- 診断 (選んだ version と理由、margin、隠す円の大きさと module 数、隅ごとの EC・mask、書いたファイル) は標準エラーに出す

コマンドとオプションの一覧は `bun src/cli/main.ts --help` (コマンドごとは `generate --help`)、zsh の補完は `bun src/cli/main.ts completion zsh`。`encode` は比較用の通常の (finder 3 つの) QR を同じ出力の option で書く。

## ライブラリ

```ts
import { generate, toSvg, toText } from "quad-qr";

const r = generate(["claude.ai", "openai.com", "gemini.google.com", "x.com"]); // { "bottom-right": ..., ... } でもよい
if (!r.ok) throw new Error(r.error.message); // kind: invalid-contents | invalid-option | no-symbol
const symbol = r.value; // version, margin, coverScale, matrix, corners[隅] = { content, ec, mask, plannedErrorCodewords, covered }
const svg = toSvg(symbol.matrix); // quiet zone 込み、module の境界がにじまない
process.stdout.write(toText(symbol.corners["top-right"].covered));
```

- `generate(contents, options?)`: 内容は 1-4 個の文字列 (CLI と同じ規則) か隅ごとの指定。option は `version`、`margin` (最低限の margin)、`coverScale` (指先の円の大きさ、既定 1.3)、`ec` (frame が使ってよい EC レベル)、`seed`。version と margin の選び方は CLI と同じ。結果は `Result` (`{ ok: true, value }` か `{ ok: false, error: { kind, message } }`) で、例外を投げない
- `capacity(version, options?)`: 同じ長さのときの隅ごとの byte 数 (margin は指定どおり、`unequal: true` で合計が最大の配分も)。`Result` で返す
- `toText(matrix, { quietZone, invert })`、`toSvg(matrix, { quietZone, scale })`: 依存の無い純粋関数。範囲外の option は `RangeError`
- `CORNERS` (割り当ての順) と `SUPPORTED_VERSIONS`

ライブラリの入口 (`src/index.ts`) はファイル・画像形式の符号化・外部の読み取り器に届かない。PNG の書き出しと読み取り器は CLI 側にある。層の分け方は [docs/STRUCTURE.md](docs/STRUCTURE.md)。

## 開発

- `just test`、`just check` (tsc + oxlint)、`just example`
- `verify` が使う読み取り器: `zxing-wasm` と `jsqr` (JS パッケージ)、`zbarimg` (`brew install zbar`)、OpenCV (`uv run --script scripts/read_opencv.py`)
- 測定: `bun scripts/cover-capacity.ts VERSIONS SCALES MARGINS` (cover scale ごとの容量)、`bun scripts/cover-readers.ts OUT VERSIONS MARGINS [内容...]` (読み取り器 x 塗り方 x 指のずれ)

## ライセンス

MIT License, Yoshiaki Kawazu (@kawaz)
