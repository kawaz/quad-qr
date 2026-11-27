# DR-0005: コア・ライブラリ・CLI の 3 層に分け、ライブラリの公開 IF は行列・text・svg までにする

- Status: Superseded by DR-0010
- Date: 2026-11-27

## Context

段階 1-4 で、QR の符号化 (src/qr)、4 frame の方程式と探索 (src/quad)、PNG の書き出し、外部の読み取り器、CLI が育った。PNG のファイル書き出しが src/quad にあり (探索の層がファイル I/O に依存していた)、外から使う入口は CLI だけだった。プログラムから使うときに、探索の部品 (誤りを置く codeword の選び方、info copy の扱い等) を知らずに済む入口が要る。

## Decision

3 層に分け、依存は上から下への一方向にする。

- **コア** (src/qr、src/quad): QR の符号化と 4 frame のモデル・探索。I/O に依存しない
- **ライブラリ** (src/index.ts が入口、実装は src/api と src/render): コアの上に、利用者の語彙 (内容・隅・version・margin・指先の大きさ) の関数を置く。package.json の `exports` は `.` (src/index.ts) だけ
- **CLI** (src/cli): ライブラリの上の、ファイル・標準出力・PNG・外部の読み取り器を扱う層

公開するもの:

- `generate(contents, options?)`: 内容 1-4 個 (隅へ循環割り当て) か隅ごとの指定。option は `version`、`margin` (最低限残す余裕)、`coverScale` (隅を隠す指先の円の大きさ、DR-0001)、`ec`、`seed`。version と margin の選び方は DR-0007
- `capacity(version, options?)`
- `toText(matrix, options?)`、`toSvg(matrix, options?)`: 依存の無い純粋関数
- 型と定数: `Contents`、`GenerateOptions`、`QuadSymbol`、`CornerView`、`Capacity`、`CapacityOptions`、`Result`、`QuadError`、`Corner`、`CORNERS`、`SUPPORTED_VERSIONS`、`Matrix`、`EcLevel`

失敗の返し方は 2 通りにして、関数ごとに 1 つに固定する。

- generate / capacity は失敗を `Result` (`{ ok: false, error: { kind, message } }`) で返し、例外を投げない。内容が入りきらないことは普通の使い方で起きる。同じ呼び出しで渡す option の範囲外も同じ値で返す (呼び出し側の分岐を 1 つにするため)
- toText / toSvg は、行列に依らない失敗 (quietZone が負、scale が 0 等) しか持たないので `RangeError` を投げる。返り値を `Result` にすると、失敗しない通常の呼び出しのたびに分岐を書かせることになる

探索の調整 (`--error-policy`、`--format-copies`、`--version-copies`、`--repair-rounds`、`--shared-ec`) は公開しない。CLI は src/api の内部関数 (`generateTuned` / `capacityTuned`) から使う。

PNG はライブラリに含めず CLI 側 (src/cli/png.ts) に置く。SVG があれば画像として足り、PNG の符号化 (zlib) を公開経路に持ち込まずに済む。CLI の `--format png` は verify と、SVG を直接扱えない場面のために残す。

## Alternatives Considered

- 探索の調整もライブラリの option にする: 段階 3・4 の測定用の部品で、利用者が選ぶ理由が無い。公開すると内部の構成を変えるたびに公開 IF が変わる
- 全関数を `Result` にそろえる: toText / toSvg の失敗は呼び出し側の誤りだけで、毎回の分岐が無駄になる
- generate / capacity も例外にそろえる: 入りきらないことが普通に起きる関数で、型に現れない失敗を作る
- PNG もライブラリに出す (`quad-qr/png` のような別の入口): SVG で用が足りるので、公開 IF を増やす理由が無い
- src/qr と src/quad を src/core/ の下へ移す: 層の区切りは STRUCTURE.md と依存の向きのテスト (tests/api.test.ts) で保てるので、深さを増やさなかった

## Consequences

- 層の向きはテストで検査する: src/index.ts から辿れる import は自前のソースと valibot だけ、src/quad はライブラリ・renderer・CLI を import しない
- verify が使う読み取り器 (zxing-wasm、jsqr、pngjs) は package.json の dependencies に残る。ライブラリだけを使う場合も入る (公開するときに分けるかを決める)
- generate の version の自動選択 (DR-0007) は、version を小さい方から順に探索して最初に解けたものを取る。探索が解けなかった version に解が無いとは限らない (DR-0004 の repair は局所探索) ので、「最小の version」は探索が見つけた範囲での最小

## 関連

- DR-0006 (CLI の入力と出力)
- docs/STRUCTURE.md
