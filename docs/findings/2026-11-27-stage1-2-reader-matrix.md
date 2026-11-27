# 段階 1・2: 4 隅 finder の生成と読み取りの実測

- Date: 2026-11-27

## 判明した事実

- 自前エンコーダの標準 QR (version 1・2・7) は 5 つの読み取り器すべてで読める (OpenCV の旧来 detector だけ version 2-L の 1 枚を検出できなかった。同じ画像を OpenCV の Aruco detector は読む)
- **version 1 は解が無い**。誤り訂正の上限まで誤りを許しても、各 frame は M に 8 x ceil(EC 符号語数 / 2) 本以上の parity 方程式を残す (version 1-L で 32、4 frame で 128)。M の自由 cell は 165 で、そのうち 60 は 4 frame の format 1 つ目の copy に固定されるので、残り 105 では足りない。solver も全 policy で不成立を返す
- **誤りなしの定式化は、内容が空でない限りどの version でも成立しない**。隠した隅 (frame の右下 8x8) は配置順の先頭にあたり、message の先頭 codeword を「白 XOR mask」に固定する。8 通りの mask で出る mode 指示子は FNC1 / kanji / terminator / ECI / numeric (文字数が容量超え) / 未定義のどれかで、byte・英数字の header は 1 つも出ない (version 1-10 全部、`just probe-cover`)
- そこで隠した隅の codeword を「誤り訂正に任せる符号語」に入れる (DR-0001)。さらに format の 2 つ目の copy を 3 bit まで違ってよいことにする (DR-0002) と、**version 4 から 4 frame とも 4 つの読み取り器で読める** (2 文字ずつ)。version 5 で 4 文字、version 6 で 17 文字ずつ見つかった
- **jsQR は version 2 以上の 4 隅 QR をどれも読めない**。jsQR は version 2 以上で右下の alignment pattern の候補を必ず 1 つ選ぶ (候補が 1 つでもあれば予想位置で代用しない)。4 隅 QR では右下の alignment pattern は隠した finder に重なって描けないので、近くの data の模様を選んで座標変換が狂う。version 1 だけは予想位置を使うが、version 1 は上のとおり解が無い
- 2 つ目の format copy を自由にする (乱れたまま) と zbar と OpenCV が落ちる。どの読み取り器も、1 つの copy に 3 bit の誤りがあっても読める
- version 7 は 1 文字でも解が見つからなかった (原因未調査、docs/issue/2026-11-27-search-gaps.md)

## 実用的な示唆

- 段階 3 の「誤りなし」は、隠した隅の codeword を誤り訂正に任せる前提でしか意味を持たない。誤りなしにするのは隠した隅以外、と読み替える
- 容量を決めるのは「各 frame が M に残す parity 方程式の本数」で、誤り訂正の余裕は 1 codeword あたり 8 本を消す。誤りを置く codeword の選び方 (段階 4) がそのまま容量になる
- 読み取り器の目標から jsQR は外すか、version 1 に限る。最終目標の iPhone カメラは別途確かめる

## 検証の詳細

再現: `bun scripts/stage2-matrix.ts <OUT_DIR> 2 7` (読み取り器の導入は本文末尾)。

### 読み取り器 x 画像

| image | expected | zxing-cpp | jsqr | zbar | opencv | opencv-aruco |
|---|---|---|---|---|---|---|
| standard v1-Q mask 6 | HELLO WORLD | OK | OK | OK | OK | OK |
| standard v2-L mask 2 | quad-qr sanity | OK | OK | OK | NG (not detected) | OK |
| standard v7-M mask 0 | The quick brown fox jumps over the lazy dog | OK | OK | OK | OK | OK |
| quad v4 cover bottom-right M/mask 0 | n0 | OK | NG | OK | OK | OK |
| quad v4 cover top-right M/mask 0 | e1 | OK | NG | OK | OK | OK |
| quad v4 cover top-left M/mask 0 | s2 | OK | NG | OK | OK | OK |
| quad v4 cover bottom-left M/mask 0 | w3 | OK | NG | OK | OK | OK |
| quad v5 cover bottom-right M/mask 1 | n012 | OK | NG | OK | OK | OK |
| quad v5 cover top-right M/mask 1 | e123 | OK | NG | OK | OK | OK |
| quad v5 cover top-left M/mask 1 | s234 | OK | NG | OK | OK | OK |
| quad v5 cover bottom-left M/mask 1 | w345 | OK | NG | OK | OK | OK |
| quad v6 cover bottom-right L/mask 1 | n0123456789abcdef | OK | NG | NG | OK | OK |
| quad v6 cover top-right L/mask 1 | e123456789abcdefg | OK | NG | OK | OK | OK |
| quad v6 cover top-left L/mask 1 | s23456789abcdefgh | OK | NG | NG | OK | OK |
| quad v6 cover bottom-left L/mask 1 | w3456789abcdefghi | OK | NG | OK | OK | OK |

quad の各 frame は 4 frame とも同じ EC・mask になった (隣の frame の format copy が重なるため、DR-0002)。誤りを置いた codeword 数は version 4-M で 18 (2 block x 9 = 上限いっぱい)、version 5-M で 24、version 6-L で 18。2 つ目の format copy の不一致は 1-2 bit。NG はすべて「not decoded」。

### version ごとの最長内容 (誤り policy max、2 つ目の copy は 3 bit まで)

| version | 見つかった最長 (各 frame の文字数) | 最初に失敗した長さ |
|---|---|---|
| 2 | 0 | 1 |
| 3 | 0 | 1 |
| 4 | 2 | 3 |
| 5 | 4 | 5 |
| 6 | 17 | 18 |
| 7 | 0 | 1 |

2 つ目の copy を自由にすると version 2 で 1 文字、version 3 で 4 文字、version 4 で 6 文字が解けるが、zbar と OpenCV が一部の frame を読めない。探索は誤りを置く codeword を決め打ちの規則で選んでいるので、表の値は上限ではない。

### 隠した隅が強制する先頭 16 bit (`just probe-cover` の抜粋)

| version | mask 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
|---|---|---|---|---|---|---|---|---|
| 1, 4, 7, 10 | FNC1 (2nd) | 未定義 | terminator | 未定義 | 未定義 | terminator | ECI | terminator |
| 2, 5, 8 | FNC1 (2nd) | 未定義 | 未定義 | kanji | FNC1 (2nd) | 未定義 | 未定義 | kanji |
| 3, 6, 9 | FNC1 (2nd) | 未定義 | FNC1 (1st) | numeric | structured append | 未定義 | 未定義 | numeric |

numeric の文字数欄は 512 以上になり、version 3・6 では容量を超える。複数 block の version では先頭 16 bit のうち後半は 2 番目の block の先頭 codeword で、message の 2 byte 目ではない (mode 指示子の判定には影響しない)。

隠した隅にかかる codeword は version 1 で 8 個 (64 bit がちょうど 8 codeword に揃う)、version 2 以上は alignment pattern と重なる 16 cell を除く 48 bit が 6-7 個にかかる。

### 読み取り器の耐性 (標準 QR を加工して確かめた)

| 加工 | zxing-cpp | jsqr | zbar | opencv | opencv-aruco |
|---|---|---|---|---|---|
| 右下 8x8 を白 (version 3-L、誤り 7 = 上限) | OK | NG | NG | OK | OK |
| 右下 8x8 を白 (version 3-H / 7-H / 9-M / 10-M) | OK | NG | OK | OK | OK |
| alignment pattern を乱す (version 3 / 4 / 9) | OK | NG | NG | 9 で NG | OK |
| 2 つ目の format copy を乱す (version 3 / 4) | OK | OK | 3 で NG | 4 で NG | 4 で NG |
| 1 つの format copy に 1-3 bit の誤り (version 3 / 4 / 5) | OK | OK | OK | OK | OK |

### 読み取り器の導入

- zxing-cpp: npm の `zxing-wasm` (3.1.8)
- jsQR: npm の `jsqr` (1.4.0)、PNG は `pngjs` で読む
- zbar: `brew install zbar` (0.23.95) の `zbarimg`
- OpenCV: `uv run --script scripts/read_opencv.py` が `opencv-python-headless` を入れて `QRCodeDetector` と `QRCodeDetectorAruco` の両方で読む
