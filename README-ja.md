# quad-qr

> [English](./README.md) | 日本語

4 隅すべてに位置検出パターン (finder) を置いた QR コードの生成ツール。どの隅の finder を指先で隠すかで読み取りの向きが変わり、隠した隅ごとに別の内容が読める。`https://claude.ai` / `https://openai.com` / `https://gemini.google.com` / `https://x.com` のような短い URL を隅ごとに出し分け、スマホのカメラで読んで遊ぶためのもの。

**状況**: 生成は動く。指先を塗った円で真似て、zxing-cpp・zbar・OpenCV (Aruco と classic) で読み、指が finder から 0.5-1 module ずれた場合も測った。スマホのカメラでは未確認。測定: [docs/findings/2026-11-27-diet-readers.md](docs/findings/2026-11-27-diet-readers.md)、判断: [docs/decisions/](docs/decisions/INDEX.md)。

## CLI

```sh
bun src/cli/main.ts generate https://claude.ai https://openai.com https://gemini.google.com https://x.com              # 端末に表示
bun src/cli/main.ts generate https://claude.ai https://openai.com --format svg > quad.svg
```

`generate` は内容を 1-4 個受け、隠す隅 右下・右上・左上・左下 の順に繰り返して割り当てる。隅の内容は、その隅を隠している間に読み取り器が出す内容。

| 内容 | 右下 | 右上 | 左上 | 左下 |
|---|---|---|---|---|
| `A` | A | A | A | A |
| `A B` | A | B | A | B |
| `A B C` | A | B | C | A |
| `A B C D` | A | B | C | D |

- 内容はそのまま (byte モード) 入れる。1 つあたり 29 byte 程度まで
- `--format text|svg|json` (既定 `text`: Unicode の半ブロック。黒地の端末では `--invert`)。`json` は結果の記述 (version、margin、0/1 の行の行列、隅ごとの内容)
- `--version N` (5-9、既定 9)。低い version は module が大きく、入る量が少ない (version 5 は 13 byte/隅)
- version、margin (指のずれとカメラの誤りのために残した block あたりの訂正の余裕、2 以上)、隅ごとの内容を標準エラーに出す

`bun src/cli/main.ts --help` でコマンドと option、`bun src/cli/main.ts completion zsh` で zsh の補完。

## ライブラリ

```ts
import { generate, toSvg, toText } from "quad-qr";

const r = generate(["https://claude.ai", "https://openai.com", "https://gemini.google.com", "https://x.com"]);
if (!r.ok) throw new Error(r.error.message); // kind: invalid-contents | invalid-option | no-symbol
const { version, margin, matrix, corners } = r.value; // corners["top-right"] === "https://openai.com"
const svg = toSvg(matrix); // quiet zone 込み、module の境界がにじまない
process.stdout.write(toText(matrix, { invert: false }));
```

- `generate(contents, { version? })`: 1-4 個の文字列 (CLI と同じ規則)。`Result` を返し、例外を投げない
- `toText(matrix, { invert? })`、`toSvg(matrix)`: 純粋関数
- `CORNERS` (割り当ての順)、`DEFAULT_VERSION`

ライブラリの依存は valibot だけ。層の分け方は [docs/STRUCTURE.md](docs/STRUCTURE.md)。

## 開発

- `just test`、`just check` (tsc + oxlint)、`just example` (4 サイトを生成し、指先を塗って読む)
- 測定: `bun scripts/read-covers.ts OUT SYMBOL.json...` (`generate --format json` の出力を、読み取り器 x 塗り方 x 指のずれで読む)、`bun scripts/capacity.ts` (version ごとの byte/隅)
- 測定が使う読み取り器: `zxing-wasm` (devDependencies)、`zbarimg` (`brew install zbar`)、OpenCV (`uv run --script scripts/read_opencv.py`)

## ライセンス

MIT License, Yoshiaki Kawazu (@kawaz)
