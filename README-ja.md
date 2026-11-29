# quad-qr

> [English](./README.md) | 日本語

4 隅すべてに位置検出パターン (finder) を置いた QR コードの生成ツール。どの隅の finder を指先で隠すかでスマホのカメラが検出する向きが変わり、隠した隅ごとに別の内容が読める。

`https://claude.ai` / `https://openai.com` / `https://gemini.google.com` / `https://x.com` のような短い文字列 (スキーム付き、通常の大文字小文字) を想定している。TypeScript だけで書かれ、実行時の依存は無い。

デモページ: https://kawaz.github.io/quad-qr/

## インストール

```sh
npm install @kawaz/quad-qr
```

ビルド済みの ESM (`.js`) と型宣言 (`.d.ts`) を配るので、Node・Bun・ブラウザ向けのバンドラ (Vite など) から import できる。CLI は `quad-qr` として入る (`npx @kawaz/quad-qr` / `bunx @kawaz/quad-qr` でも実行できる)。

## CLI

```sh
quad-qr [options] [--] DATA1 [DATA2] [DATA3] [DATA4]
```

```sh
quad-qr https://claude.ai https://openai.com https://gemini.google.com https://x.com
quad-qr --format svg https://claude.ai https://openai.com https://gemini.google.com https://x.com > quad.svg
quad-qr --qr-version 9 https://x.com
```

内容を 1-4 個渡すと、隠す隅に読む順 `tl` (左上)・`tr` (右上)・`bl` (左下)・`br` (右下) で繰り返して割り当てる:

| 内容 | `tl` (左上) | `tr` (右上) | `bl` (左下) | `br` (右下) |
|---|---|---|---|---|
| `A` | A | A | A | A |
| `A B` | A | B | A | B |
| `A B C` | A | B | C | A |
| `A B C D` | A | B | C | D |

オプション:

- `--version`: quad-qr の version を表示する
- `--qr-version N`: QR の version (`5`-`9`) を固定する。内容が入りきらなければ、大きい version に変えずにエラーにする
- `--format FORMAT`: `text` (既定。明るい背景向けの Unicode の半ブロック)、`svg` (1 module 8 px)、`json` (`qrVersion`、`margin`、`mask`、`size`、`tl`・`tr`・`bl`・`br` の順の隅ごとの内容 `corners`、最後に行列の `0`/`1` の行 `matrix`) のどれか 1 つ
- `--help`: 使い方を表示する

QR の version (`5`-`9`) は既定では自動で選ぶ。読み取りの余裕 (margin) を保てる最小の version なので、短い内容ほど module が大きくなる。出力は外側に 4 module の余白を付けて標準出力に出す。ファイルに保存するときはリダイレクトする。QR の version、margin、mask、隅ごとの内容 (`tl`・`tr`・`bl`・`br` の順) は標準エラーに出す。不正な引数は標準エラーにメッセージを出して終了コード `2` で終わる。

## ライブラリ

```ts
import { generate, toSvg, toText } from "@kawaz/quad-qr";

const r = generate([
  "https://claude.ai",
  "https://openai.com",
  "https://gemini.google.com",
  "https://x.com",
]);
if (!r.ok) throw new Error(r.error.message);

const svg = toSvg(r.value.matrix);
process.stdout.write(toText(r.value.corners.tr.covered));
```

- `generate(contents, { qrVersion? })`: 1-4 個の文字列 (`tl`・`tr`・`bl`・`br` に繰り返して割り当てる) か、隅ごとに 1 つの文字列を持つオブジェクト `{ tl, tr, bl, br }` を受ける。`qrVersion` (`5`-`9` の整数) で QR の version を固定できる。省略すると読み取りの余裕を保てる最小の version を選ぶ。返り値は `{ ok: true, value }` か、内容が入りきらない (どの version にも、または指定した version に) ときの `{ ok: false, error }`。`error.kind` は `too-long` で、message は何をすればよいかを書いた短い文言。長さが 1-4 でない contents の配列は `TypeError`、範囲外の `qrVersion` は `RangeError` を投げる (描画の option と同じく、呼び出し側の誤りとして扱う)。引数は宣言した型どおりと信じ、実行時に確かめるのはこの個数と範囲だけ
- `value` は `qrVersion`、`margin`、`mask`、`corners[corner]` = `{ content, covered }`、`matrix` を持つ。`covered` はその隅の finder を白で塗った行列
- `toSvg(matrix, { scale?, padding? })` (既定は 1 module 8 px、外側の余白 4 module) と `toText(matrix, { padding? })` (既定 4): 副作用のない描画関数。範囲内の整数でない option (`scale` は 1 以上、`padding` は 0 以上) には `RangeError` を投げる
- `CORNERS` (割り当て順の隅の名前 `["tl", "tr", "bl", "br"]`) と `SUPPORTED_QR_VERSIONS` (`[5, 6, 7, 8, 9]`)

## 作り方

各隅は finder の中心を中心とする直径 `1.3 × 7√2` (約 12.9 module、どの version でも 95 module) の円で隠れるものとし、円に触れる codeword はすべて Reed-Solomon の誤り訂正に任せる。内容は UTF-8 の byte モード、誤り訂正レベルは `L`、mask は 4 つの向きで共通の 1 つ。block ごとに誤り訂正の codeword を 3 個空けておくことを目標にする。これらを選んだ理由は [docs/DESIGN.md](docs/DESIGN.md)、ファイル構成は [docs/STRUCTURE.md](docs/STRUCTURE.md) にある。

## 開発

- `just test`: テストを実行する (`bun test`)
- `just check`: 型検査 (`tsc`) と lint (`oxlint`)
- `just build`: npm パッケージに入れる `dist/` (ESM の `.js` と `.d.ts`) を作る。`prepublishOnly` で `just check`・`just test`・`just build` が走る
- `bun src/cli/main.ts ARGS...`: ソースから CLI を実行する
- `bun scripts/verify.ts [TEXT...]`: 隠した状態の PNG を一時ディレクトリに描き (指先の色を数種類、ずれ 0 と 1 module)、`zxing-cpp`・`zbarimg`・OpenCV (`scripts/read_opencv.py`、`uv` で実行) で読む

## License

MIT License, Yoshiaki Kawazu (@kawaz)
