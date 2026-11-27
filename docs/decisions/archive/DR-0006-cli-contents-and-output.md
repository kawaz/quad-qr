# DR-0006: CLI は内容を位置引数で受けて隅へ循環割り当てし、出力は形式と出力先を別に選ぶ

- Status: Superseded by DR-0010
- Date: 2026-11-27

## Context

`generate` は 4 つの隅の内容を `--bottom-right` 等の 4 つの option で全部受け、version の指定を必須にし、出力は PNG のファイル群だけだった。試すだけでも version を選び 4 つの内容を書く必要があった。

## Decision

内容は位置引数で 1-4 個受け、隅 bottom-right, top-right, top-left, bottom-left の順に繰り返して割り当てる (1 個: 1111、2 個: 1212、3 個: 1231、4 個: 1234)。ライブラリの `generate` と同じ規則。この順は frame の番号 (M を時計回りに k 回まわした frame k、src/quad/geometry.ts) の順で、2 個のとき向かい合う隅が同じ内容になる。

隅ごとの `--bottom-right` 等は残さない。

- 4 個の位置引数でどの割り当ても書ける。option を残すと、位置引数との優先や、option だけで一部の隅を指定したときの残りの隅の扱いを決めて help・completion・テストに載せる必要がある
- どの隅に何が入ったかは、実行時に標準エラーへ隅ごとに出し、manifest.json と `--format json` にも残る

version は `--version` を省けば DR-0007 の規則で選ぶ (margin 2 を保てる最小の version、そこで入る最大の margin)。どれでも解けなければ、内容の byte 数・探索した範囲・margin・cover scale と、内容を短くする (margin を指定していれば下げる、cover scale を小さくする) 対処をエラーにする。

出力は形式 (`--format text|svg|png|json`、カンマ区切りで複数) と出力先 (`--out DIR` か標準出力) を別に選ぶ。

- 既定の形式は出力先で決める: 標準出力なら text (端末でそのまま見える)、`--out DIR` なら png (verify が読む)
- 標準出力に出すのは 1 形式だけ。PNG は出力先が端末なら拒否する (リダイレクトか `--out` を促す)
- `--out DIR` は view ごと・形式ごとに 1 ファイル (`quad.<ext>`、`cover-<corner>.<ext>`) と、verify が読む manifest.json を書く
- 隠した隅ごとの view は `--covers` を付けたときだけ出す。主な成果物は隠さない 1 枚で、隠した view は確かめるためのもの。text は 1 つの出力に 5 枚を見出し付きで並べ、json は文書の中に入れる。svg・png を標準出力に 5 枚出す形は無いので `--out` を求める
- json は結果の記述 (version、margin、行列を 0/1 の文字列の行で、隅ごとの内容・EC・mask) で、ほかの道具に渡すための形式
- 診断 (選んだ version、隅ごとの EC・mask、書いたファイル) は標準エラーに出し、標準出力には頼まれた出力だけを出す

`encode` (通常の QR) も同じ出力の option にそろえ、`verify` は manifest.json の PNG で期待値のあるものを読む。4 隅が同じ内容のときは、隠さない 1 枚にも期待値を付けて verify に読ませる。

## Alternatives Considered

- 隅の option を残して位置引数の上書きにする: 4 個の位置引数で足り、優先の規則を増やすだけになる
- 形式を出力先によらず text に固定する: `--out DIR` で毎回 `--format png` を書かせることになる。verify とつなぐ使い方が一番多い
- `--covers` を `--out` のとき既定で有効にする: 出力先で変わる既定がもう 1 つ増える。verify のエラー文言で `--covers` を案内する
- 形式の複数指定を option の繰り返し (`--format png --format svg`) にする: 既存の `--ec L,M` とそろえてカンマ区切りにした
- version の自動選択で読み取り器の相性まで見る: 外部の読み取り器を生成のたびに走らせることになる。相性は margin でおおむね決まる (docs/findings/2026-11-27-cover-disc.md) ので、margin を保つ規則 (DR-0007) で代える

## Consequences

- 内容が `--` で始まるときは `--` の後に書く (help に書いた)
- 4 隅が同じ内容でも、何も隠さない 1 枚が読めるかは読み取り器による (docs/findings/2026-11-27-cli-defaults-readers.md)。「どの隅を隠しても同じ内容が読める」までが保証
- 自動選択は version を小さい方から試すので、どの version にも入らない内容は全 version の探索 (30 byte x 4 で約 1 秒) の後に失敗する

## 関連

- DR-0005 (層とライブラリの公開 IF)
- docs/findings/2026-11-27-cli-defaults-readers.md
- docs/findings/2026-11-27-stage4-reader-compat.md
