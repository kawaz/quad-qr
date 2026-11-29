# quad-qr

> [English](./README.md) | 日本語

4 つのデータが 1 つの QR コードに。隠す角を変えるたびに別のデータが読める、不思議な QR コードの作成ツールです。

4 つの角すべてに位置検出パターンがあり、指先でどれか 1 つを隠すと、カメラは隠した角に応じた向きで読みます。URL のような短い文字列 (1 つ 30 byte 程度まで) を想定しています。

デモ: https://kawaz.github.io/quad-qr/

## CLI

```sh
npx @kawaz/quad-qr https://claude.ai https://openai.com https://gemini.google.com https://x.com
```

端末に QR コードがそのまま表示されます。左上・右上・左下・右下を隠した時に読めるデータを、この順に渡します。SVG や JSON での出力、その他のオプションは `--help` を見てください。

## ライブラリ

```sh
npm install @kawaz/quad-qr
```

```ts
import { generate, toSvg } from "@kawaz/quad-qr";

const r = generate([
  "https://claude.ai",
  "https://openai.com",
  "https://gemini.google.com",
  "https://x.com",
]);
if (!r.ok) throw new Error(r.error.message); // データが長すぎて入らない時

const svg = toSvg(r.value.matrix);
```

- `generate(contents)`: 4 つの角に割り当てるデータを受け取ります。配列 (左上・右上・左下・右下の順) でも `{ tl, tr, bl, br }` でも渡せます。1〜3 個だけ渡すと繰り返して 4 つの角に割り当てます。
- `toSvg(matrix)` / `toText(matrix)`: できた QR コードを SVG / 端末向けの文字列にします。

Node.js、Bun、ブラウザで動きます。依存パッケージはありません。

## 仕組み

普通の QR コードは 3 つの角にしか位置検出パターンがなく、パターンの無い角を右下として読まれます。quad-qr は 4 つの角すべてにパターンを置き、指で 1 つ隠すと 4 通りの向きのどれかで読まれるようにしています。隠れた部分は QR コードの誤り訂正で補い、4 つの向きのどれで読んでも正しいデータになるように 1 つの図柄を計算します。詳しくは [docs/DESIGN-ja.md](docs/DESIGN-ja.md) にあります。

## 開発

- `just test`: テスト
- `just check`: 型チェックと lint
- `just build`: npm パッケージ用の `dist/` を作る
- `just pages`: デモページを `pages/dist/` に作る
- `just example`: 指で隠した画像を作り、いくつかの QR リーダーで読めるか確かめる

ファイル構成は [docs/STRUCTURE.md](docs/STRUCTURE.md) にあります。

## ライセンス

MIT License, Yoshiaki Kawazu (@kawaz)
