# quad-qr

> [English](./README.md) | 日本語

4 隅すべてに finder パターンを置いた QR コードを作る TypeScript ライブラリ (CLI 付き)。指先で隠す隅によってスマートフォンのカメラが検出する向きが変わり、隠した隅ごとに別の内容が読める。

デモページ: https://kawaz.github.io/quad-qr/

## インストール

```sh
npm install @kawaz/quad-qr
```

ESM (`.js`) と型宣言 (`.d.ts`) を同梱し、ランタイム依存はない。Node.js・Bun や、Vite などのブラウザ向けバンドラからそのまま import できる。

## 使い方

```ts
import { generate, toSvg, toText } from "@kawaz/quad-qr";

const result = generate([
  "https://claude.ai",
  "https://openai.com",
  "https://gemini.google.com",
  "https://x.com",
]);
if (!result.ok) throw new Error(result.error.message);

const svg = toSvg(result.value.matrix);
process.stdout.write(toText(result.value.corners.tr.covered));
```

### API

- `generate(contents, options?)`: URL のような短い文字列から QR コードを生成する (容量の上限は [docs/DESIGN.md](docs/DESIGN.md) を参照)。
  - `contents`: 1〜4 個の文字列配列、またはオブジェクト `{ tl, tr, bl, br }`。配列を渡すと読む順 `tl` (左上)・`tr` (右上)・`bl` (左下)・`br` (右下) に循環して割り当てる (`[A]` → `A, A, A, A`、`[A, B]` → `A, B, A, B`、`[A, B, C]` → `A, B, C, A`、`[A, B, C, D]` → `A, B, C, D`)。
  - `options.qrVersion`: QR バージョンを固定する省略可能な整数 (`5`〜`9`)。入りきらない場合は大きいバージョンに切り替えず失敗する。省略すると目標の読み取り margin を保てる最小のバージョンを自動で選ぶ。
  - `{ ok: true, value }` または `{ ok: false, error }` を返す。
    - `value`: `{ qrVersion, margin, mask, corners, matrix }`。`corners[corner]` は `{ content, covered }` (`covered` はその隅の 7×7 finder を白く塗った `matrix`)、`matrix` は `{ size, modules }`。
    - `error`: 内容が入りきらないときの `{ kind: "too-long", message }`。
  - `contents` の配列長が 1〜4 でない場合は `TypeError`、`qrVersion` が `5`〜`9` の整数でない場合は `RangeError` を投げる。
- `toSvg(matrix, options?)`: 副作用のない SVG 描画関数。オプション `{ scale?, padding? }` は `scale` が 1 module あたりの px 数 (1 以上の整数、既定 `8`)、`padding` が外側の余白の module 数 (0 以上の整数、既定 `4`)。範囲外や非整数には `RangeError` を投げる。
- `toText(matrix, options?)`: 明るい背景向けに Unicode 半ブロック文字で描画する副作用のないテキスト描画関数。オプション `{ padding? }` は外側の余白の module 数 (0 以上の整数、既定 `4`)。範囲外や非整数には `RangeError` を投げる。
- `CORNERS`: 割り当て順の隅の名前 `["tl", "tr", "bl", "br"]`。
- `SUPPORTED_QR_VERSIONS`: `[5, 6, 7, 8, 9]`。

## CLI

`quad-qr` コマンドも同梱しており、`npx` や `bunx` からも実行できる。

```sh
npx @kawaz/quad-qr https://claude.ai https://openai.com https://gemini.google.com https://x.com
quad-qr --format svg https://claude.ai https://openai.com https://gemini.google.com https://x.com > quad.svg
```

オプションや出力形式 (`text`・`svg`・`json`) の詳細は `quad-qr --help` で確認できる。

## 仕組み

4 隅のうち 1 つを隠すと finder パターンが 3 つだけ見えるので、普通の QR リーダーは隠した隅に応じて 90° ずつ回した 4 通りの向きのどれかで読む。各隅の内容は UTF-8 の byte モード、誤り訂正レベル `L`、4 方向で共通の mask で符号化する。指先で隠れる範囲に触れる codeword はすべて Reed-Solomon の誤り訂正に任せ、4 方向の制約をまとめて 1 つの GF(2) 連立一次方程式として解く。

設計判断の理由や容量の表は [docs/DESIGN.md](docs/DESIGN.md)、リポジトリのファイル構成は [docs/STRUCTURE.md](docs/STRUCTURE.md) にまとめている。

## 開発

- `just test`: ユニットテストを実行する (`bun test`)
- `just check`: 型チェック (`tsc`) と lint (`oxlint`)
- `just build`: npm パッケージ用の `dist/` (ESM の `.js` と `.d.ts`) をビルドする (`prepublishOnly` で `just check`・`just test`・`just build` を実行する)
- `just pages`: デモページを `pages/dist/` にビルドする (`bun pages/build.ts`)
- `just example` (または `bun scripts/verify.ts [TEXT...]`): 隅を隠した PNG を一時ディレクトリに生成し、`zxing-cpp`・`zbarimg`・OpenCV (`scripts/read_opencv.py`、`uv` で実行) で読み取り検証を行う
- `bun src/cli/main.ts ARGS...`: ソースから CLI を直接実行する

## License

[MIT License](./LICENSE) — Yoshiaki Kawazu (@kawaz)
