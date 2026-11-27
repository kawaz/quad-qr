# DR-0010: 公開する IF は内容・version・出力形式だけにし、画像と読み取り器は測定用の scripts に置く

- Status: Active
- Date: 2026-11-27

## Context

利用者は内容 (1-4 個の短い URL) を渡して記号を得るだけで、設定を変えない (DR-0009)。作り方の調整 (隠す範囲の大きさ、margin、EC レベル、info copy の扱い、探索の回数、乱数の種) は測定のための部品で、利用者が選ぶ理由が無い。PNG と外部の読み取り器は、記号が読めるかを確かめる測定にだけ要る。

## Decision

3 層に分け、依存は上から下への一方向にする (tests/api.test.ts が検査する)。

- **コア** (src/qr、src/quad): QR の部品と 4 frame の方程式・探索。I/O に依存しない
- **ライブラリ** (src/index.ts が入口、実装は src/api と src/render): package.json の `exports` は `.` だけ。依存は valibot だけ
- **CLI** (src/cli): ライブラリの上の引数の解釈と標準出力

公開するもの:

- `generate(contents, { version? })`: 内容 1-4 個を隅 bottom-right, top-right, top-left, bottom-left の順に繰り返して割り当てる (1 個: 1111、2 個: 1212、3 個: 1231、4 個: 1234)。2 個のとき向かい合う隅が同じ内容になる。version は 5-9 (既定 9)。返り値は `Result` (`{ ok: true, value: { version, margin, matrix, corners } }` か `{ ok: false, error: { kind, message } }`)。入りきらないことは普通に起きるので例外にしない
- `toText(matrix, { invert? })`、`toSvg(matrix)`: 依存の無い純粋関数。quiet zone は 4 module、SVG は 1 module 8 px に固定する
- `CORNERS`、`DEFAULT_VERSION`、型 (`Corner`、`GenerateOptions`、`QuadSymbol`、`QuadError`、`Result`、`Matrix`、`TextOptions`)

CLI は `generate [--version N] [--format text|svg|json] [--invert] TEXT...` と `completion zsh`。標準出力に 1 形式を出し、診断 (version、margin、隅ごとの内容) は標準エラーに出す。help・completion・parser は 1 つのコマンド表 (src/cli/spec.ts) から作る。

除くもの (理由):

- **PNG の出力 (ライブラリ・CLI)**: SVG と text で画像として足りる。PNG の書き出しと指先の塗り (scripts/lib/png.ts) は、読み取り器に画像を渡す測定にだけ使う
- **verify / capacity / encode のコマンド**: verify は PNG と外部の読み取り器を要する測定で、scripts/read-covers.ts に置く。capacity は測定 (scripts/capacity.ts)。encode (通常の QR) は比較用で、利用者の用途に無い。通常の QR の符号化器も一緒に無くす
- **`--out DIR`、manifest.json、`--covers`、隠した隅ごとの行列**: 1 形式を標準出力に出せば足りる (`> file.svg`)。隠した見た目は測定側で塗る
- **margin・EC・cover scale・seed と探索の調整 (error-policy、format-copies、version-copies、repair-rounds、shared-ec)**: 既定の 1 組で対象が読める (DR-0009)。利用者が変える理由が無く、公開すると作り方を変えるたびに IF が変わる
- **隅ごとの指定 (`{ "bottom-right": ... }` の形)**: 4 個の内容でどの割り当ても書ける
- **renderer の quiet zone と scale**: quiet zone は読み取り器が期待する 4 で、SVG は拡大しても滲まない
- **自前のデコーダ**: 記号を作るのに要らない。テストと測定が使うので scripts/lib/decode.ts に置く
- **依存の jsqr・pngjs**: jsQR は version 2 以上の 4 隅 QR を構造上読めない (測定でもすべて 0)。pngjs は jsQR に画像を渡すためだけに使っていた。zxing-wasm は測定用なので devDependencies に置く

`--invert` は残す: 黒地の端末では text の明暗が反転し、反転した QR を読まないカメラがある。

## Alternatives Considered

- version も公開しない: 既定の 9 で対象は入る。短い内容を大きい module で作る場合 (version 5 は 13 byte/隅) のために残した
- 全関数を `Result` にそろえる: toText / toSvg は失敗しないので、分岐を書かせるだけになる

## Consequences

- ライブラリだけを使う場合の依存は valibot だけ
- 読めるかを確かめるには scripts/read-covers.ts を、zbar (`brew install zbar`) と uv (OpenCV) のある環境で走らせる

## 関連

- DR-0009 (記号の作り方)
- docs/STRUCTURE.md
