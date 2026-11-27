# CLI の既定 (version の自動選択) と、4 隅同じ内容の読み取り

- Date: 2026-11-27
- 前提: version の自動選択は「入りきる最小の version、margin 0」、隠す範囲は finder の 8x8 での測定。現在の既定 (DR-0001、DR-0007) での測定は docs/findings/2026-11-27-cover-size.md

## 判明した事実

- **version の自動選択は速い**: 2 から 10 まで順に探索しても、どれでも解けない内容 (60 byte x 4) で約 0.25 秒、version 9 で解ける内容 (30 byte x 4) で約 1.1 秒 (version 8 の失敗に 0.6 秒)
- **自動選択した version 5 (margin 1) は、4 つの隅とも zxing-cpp・zbar・OpenCV (classic / Aruco) で読める** (jsQR は version 2 以上を構造上読めない、docs/findings/2026-11-27-stage1-2-reader-matrix.md)。4 個の内容でも 2 個 (1212) でも同じ
- **4 隅が同じ内容でも、何も隠さない 1 枚は読み取り器によって読めない**。finder が 4 つあると、どの 3 つを取るかが読み取り器ごとに違う。version 3 は 5 種すべてが読めず、version 5・9 は zxing-cpp と zbar (と一部 Aruco) だけが読む。隠せばどの隅でも同じ内容が読める
- **1 個の内容は 4 隅に同じ長さで入るので、合計で見ると 4 倍の長さを運ぶのと同じ version が要る**: 20 byte の URL 1 個は margin 1 で version 7 になった。version 7 の margin 0-1 は zxing-cpp と OpenCV が読めない frame が多い (docs/findings/2026-11-27-stage4-reader-compat.md) ので、実際にも zxing-cpp は 4 隅とも検出できなかった。margin 3 にすると version 8 になり、zxing-cpp・OpenCV は 4 隅とも、zbar は 3 隅読めた

## 実用的な示唆

- 実機で読ませるなら margin 2-3 を付ける。自動選択は margin を含めて入りきる最小の version を取るので、margin を上げると version も上がる
- 「1 個なら通常の QR のように読める」とは言えない。言えるのは「どの隅を隠しても同じ内容」まで

## 検証の詳細

再現 (出力先は任意):

```sh
bun src/cli/main.ts generate "https://example.com/north" east south west --margin 1 --out OUT/four --covers && bun src/cli/main.ts verify OUT/four
bun src/cli/main.ts generate "https://example.com/" secret --margin 1 --out OUT/two --covers && bun src/cli/main.ts verify OUT/two
bun src/cli/main.ts generate "https://example.com/" --margin 1 --out OUT/one --covers && bun src/cli/main.ts verify OUT/one
bun src/cli/main.ts generate "https://example.com/" --margin 3 --out OUT/one-m3 --covers && bun src/cli/main.ts verify OUT/one-m3
```

| 内容 | margin | 選ばれた version (EC / mask) | 隠さない 1 枚 | 4 隅 zxing-cpp | zbar | OpenCV | OpenCV Aruco |
|---|---|---|---|---|---|---|---|
| 4 個 (25, 4, 5, 4 byte) | 1 | 5 (L / 4) | - | 4/4 | 4/4 | 4/4 | 4/4 |
| 2 個 (20, 6 byte、1212) | 1 | 5 (L / 0) | - | 4/4 | 4/4 | 4/4 | 4/4 |
| 1 個 (20 byte) | 1 | 7 (L / 6) | zxing-cpp・Aruco が読む | 0/4 | 4/4 | 1/4 | 1/4 |
| 1 個 (20 byte) | 3 | 8 (L / 0) | zxing-cpp・zbar・Aruco が読む | 4/4 | 3/4 | 4/4 | 4/4 |

4 隅同じ内容の、何も隠さない 1 枚 (`hello`、margin 0、version を固定):

| version | zxing-cpp | jsQR | zbar | OpenCV | OpenCV Aruco |
|---|---|---|---|---|---|
| 3 | NG | NG | NG | NG | NG |
| 5 | OK | NG | OK | NG | OK |
| 9 | OK | NG | OK | NG | NG |

自動選択の走査時間 (searchQuad を version 2 から順に、policy max):

| 内容 | 解けた version | 合計 |
|---|---|---|
| `hello` x 4 | 3 | 80 ms |
| 1 byte x 4 | 2 | 14 ms |
| 15 byte x 4 | 5 | 89 ms |
| 30 byte x 4 | 9 | 1,114 ms |
| 60 byte x 4 | なし | 240 ms |
