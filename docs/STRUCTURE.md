# リポジトリの構成

依存は下の層から上の層へ向かない (コア ← ライブラリ ← CLI)。向きは tests/api.test.ts が検査する。層の分け方の判断は docs/decisions/DR-0005-layers-and-library-interface.md。

```
quad-qr/
  README.md / README-ja.md
  LICENSE
  package.json              exports "." = src/index.ts、bin quad-qr = src/cli/main.ts
  justfile                  test / check / example / probe-cover と push
  src/
    index.ts                ライブラリの入口 (公開するものの一覧)。I/O に届く import を持たない
    api/                    ライブラリ: 利用者の語彙の関数 (generate / capacity)、Result、隅への割り当て、version の自動選択
    render/                 ライブラリ: 行列を text (Unicode の半ブロック) と SVG に描く純粋関数
    qr/                     コア: 通常の QR の符号化・復号 (表、Reed-Solomon、配置、mask、segment)
    quad/                   コア: 4 frame の幾何 (隠す範囲の cell 集合と指先の円、使える version)、GF(2) の連立方程式、探索 (誤りを置く codeword の選び方)、容量の測定
    cli/                    CLI: コマンド表 (help・completion・parser の元)、出力 (形式・出力先・manifest)、PNG の書き出しと隠す円の塗り、外部の読み取り器 (verify)
  tests/
    qr.test.ts              通常の QR の符号化 (ISO の定数、全 version・EC の往復)
    quad.test.ts            4 frame のモデルと探索
    api.test.ts             ライブラリ (循環割り当て、version の自動選択、失敗の値、層の向き)
    render.test.ts          text / SVG / PNG が行列をそのまま運ぶこと
    cli.test.ts             CLI を子プロセスで実行 (形式・出力先・エラー文言、help・completion・parser の整合)
  scripts/                  測定用 (docs/findings/ の表を作る)。コアと CLI の部品を直接使う。cover-capacity.ts / cover-readers.ts が既定の隠し方 (指先の円)、それ以外は finder の 8x8 を白とみなす測定
  docs/
    ROADMAP.md
    STRUCTURE.md
    decisions/              DR と INDEX.md
    findings/               実測の記録
    research/               発想・容量の見積り
    issue/                  local-issue の issue と INDEX.md
```

## 層ごとの責務

- **コア** (src/qr、src/quad): 内容と設定から行列を作る計算だけをする。ファイル・画像形式・外部の読み取り器・CLI を知らない
- **ライブラリ** (src/index.ts、src/api、src/render): コアの上に、内容・隅・version・margin の語彙の関数を置く。失敗は `Result` で返す (renderer は範囲外の option で `RangeError`)。探索の調整は公開しない
- **CLI** (src/cli): ライブラリを呼び、引数の解釈、ファイル・標準出力への書き出し、PNG、verify を受け持つ。探索の調整 option は src/api の内部関数から使う
