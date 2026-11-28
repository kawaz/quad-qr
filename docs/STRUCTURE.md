# リポジトリの構成

依存は下の層から上の層へ向かない (コア ← ライブラリ ← CLI)。src は scripts を import しない。向きは tests/api.test.ts が検査する。層の分け方の判断は docs/decisions/DR-0010-interface.md。

```
quad-qr/
  README.md / README-ja.md
  LICENSE
  package.json              exports "." = src/index.ts、bin quad-qr = src/cli/main.ts
  justfile                  test / check / example と push
  src/
    index.ts                ライブラリの入口 (公開するものの一覧)。I/O に届く import を持たない
    generate.ts             ライブラリ: generate (隅への割り当て、version、Result)
    render.ts / render/     ライブラリ: 行列を SVG (render.ts) と text (render/text.ts) に描く純粋関数
    qr/                     コア: 通常の QR の部品 (version 5-9・L の表、Reed-Solomon の符号化、配置、mask、format / version 情報、byte モードの内容)
    quad/                   コア: 4 frame の幾何 (指先の円、固定する module)、GF(2) の連立方程式、探索 (EC は L、mask を 8 通り、誤りを置く codeword を矛盾から足す)
    cli/                    CLI: コマンド表 (help・completion・parser の元) と generate
  tests/
    qr.test.ts              QR の部品 (ISO の定数、Reed-Solomon、表と配置の整合、内容の bit)
    quad.test.ts            4 frame のモデルと探索 (どの塗り方でも自前のデコーダで読める)
    api.test.ts             ライブラリ (循環割り当て、version、失敗の値、層の向き)
    render.test.ts          text / SVG / 測定用の PNG と指先の塗りが行列をそのまま運ぶこと
    cli.test.ts             CLI を子プロセスで実行 (形式・エラー文言、help・completion・parser の整合)
    decode.ts               テスト用の自前のデコーダ
  scripts/                  測定用 (docs/findings/ の表を作る)
    read-covers.ts          generate の json を、指先の円を塗り・ずらして各読み取り器で読む
    capacity.ts             version ごとに入る byte/隅と margin
    read_opencv.py          OpenCV の 2 つの detector で読む (uv で実行)
    lib/                    PNG の書き出しと指先の塗り、外部の読み取り器
  docs/
    ROADMAP.md
    STRUCTURE.md
    decisions/              DR と INDEX.md (archive/ に退避した DR)
    findings/               実測の記録
    research/               発想・容量の見積り
    issue/                  local-issue の issue と INDEX.md
```

## 層ごとの責務

- **コア** (src/qr、src/quad): 内容から行列を作る計算だけをする。ファイル・画像形式・外部の読み取り器・CLI を知らない
- **ライブラリ** (src/index.ts、src/generate.ts、src/render.ts、src/render): コアの上に、内容・隅・version の語彙の関数を置く。generate は失敗を `Result` で返す
- **CLI** (src/cli): ライブラリを呼び、引数の解釈と標準出力への書き出しを受け持つ
- **測定** (scripts): 画像・外部の読み取り器・デコーダを使い、記号が読めるかを確かめる。製品の経路 (src) からは使わない
