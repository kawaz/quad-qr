# 指で隠す範囲 (cover size) ごとの容量と、塗り方ごとの読み取り

- Date: 2026-11-27
- 前提: 隠す範囲を隅から一辺 N module の正方形とし、N を辺の 30% (round(0.3 x 辺)) とした測定。隠れた cell の値は仮定せず、触れる codeword はすべて誤り訂正に任せる。version は 20 まで。現在の既定 (指先の円、DR-0001) での測定は docs/findings/2026-11-27-cover-disc.md

## 判明した事実

- **辺の 30% を隠すと、隠れる codeword は version によらず stream の 10-13%** (version 7-20)。version を上げても割合は下がらない (隠す範囲を辺に比例させたので、面積の割合は一定で、codeword の境界で余分に数える分も同じ程度)
- **その割合は L の訂正上限 (codeword の 7-10%) を超える**: 既定の N では version 6 を除き L が使えず、frame は M になる。Q と H は EC の方程式だけで M の自由 cell を超える (数え上げ) ので、どの version・N でも使えない。M は frame あたり L の 2 倍前後の方程式を M に残すので、容量は finder の 8x8 を白とみなした場合 (docs/findings/2026-11-27-stage3-4-capacity.md) の 3 分の 1 前後になる: version 9 で 148 → 44 byte
- **隠す範囲が辺の 25-27% 以下なら L が使える** version が多い (version 9 は N = 14 まで)。version 9 の N = 14 は margin 0 / 1 / 2 で 14 / 13 / 3 byte/隅 (N = 16 では 11 / 6 / 1)。margin 2 では差が小さい (version 14 の N = 18 は 11 byte/隅で M、N = 22 で 10)
- **finder の 8x8 でも、白と仮定しないと version 2-3 は 0 byte** (白と仮定すると 1 / 4 byte/隅)。隠れた内容 bit が白 XOR mask と偶然一致することに頼っていた。version 4 以上は N = 8 なら白の仮定の有無でほぼ同じで、違うのは margin 3 (version 4 で 0 と 7、6 で 11 と 12、7 で 12 と 13 byte/隅)
- **margin 1 あたりの費用は block 数に比例する**: margin を 1 上げると frame ごとに block 数 x 8 本の方程式が増える。version 12-13 (M が 8-9 block) は version 11 (5 block) より margin 2 の容量が小さい
- **読み取り器**: 既定で生成した 4 つのサイト名 (version 14、margin 2) と https:// 付き (version 17、margin 2) は、5 通りの塗り方 x 正方形・四半円のすべてで zxing-cpp と OpenCV Aruco が 4/4、zbar が 4/4 (サイト名の肌色の正方形だけ 3/4)
- **zxing-cpp は塗り方・version・margin によらず全件読めた** (version 9-14、margin 0-2、3 種の内容)
- **OpenCV (Aruco の detector) は margin 0 だと version 9-14 でほぼ読めず、margin 1 で 4/4** (version 11 の margin 1 は 1-3/4)。OpenCV の v7 以上の取り出しが数 codeword を余分に壊すため (docs/findings/2026-11-27-stage4-reader-compat.md)。DR-0007 の margin 2 の目標の根拠
- **OpenCV classic の detector は、白以外の塗り方でほぼ検出できない** (白なら margin 1 以上で 4/4、肌色・黒・赤・ノイズは 1/4 前後)。margin に依らないので検出の段階の問題。同じ decoder の Aruco detector は読む
- **zbar はノイズで正方形に塗ると落ちることがある** (1-3/4)。四半円のノイズや他の塗り方ではほぼ 4/4。隠れた alignment の予想位置の周りでノイズを alignment と取り違えると考えられる (未確認)
- **四半円で塗っても、正方形とほぼ同じに読める** (正方形は四半円を含むので、正方形で作れば四半円でも読める)。差は zbar の数行 (ノイズ・肌色) の 1-2 隅で、どちらが良いかは行による
- **jsQR はほぼ 0/4** (version 2 以上は構造上読めない、docs/findings/2026-11-27-stage1-2-reader-matrix.md)。ノイズの塗りでだけ 1-2/4 読めた行が 5 つある (version 9 の margin 0 の正方形、version 14 の margin 1-2 の四半円)。ノイズの中の alignment に似た模様が予想位置の近くで選ばれたと考えられる (未確認)
- **version 11-20 の表**: 通常の QR を全 version・EC (40 枚) で作り、zxing-cpp・jsQR・zbar・OpenCV Aruco がすべて読めた (OpenCV classic は 10 枚で検出できない)。4 隅 QR に使えるのは alignment の位置が回転で揃う 2-14、17、20 (DR-0008)
- **探索の時間**: 1 回の探索は version 14 で 1-2 秒、17 で 10-30 秒、20 で 7-9 秒。失敗する探索も長い (version 11-13 で 9-15 秒)。既定 (DR-0007) のサイト名 4 つは全体で約 2 秒、https:// 付きは約 21 秒

## 隠れる codeword の割合 (既定の N)

`coverCodewords` / `coveredPerBlock` (src/quad/search.ts) の値。block あたりは「隠れる codeword の最大 / 訂正上限 floor(EC/2)」。

| version | 辺 | N | 隠れる codeword | L | M | Q | H |
|---|---|---|---|---|---|---|---|
| 2 | 25 | 8 | 7/44 (15.9%) | 7/5 | 7/8 | 7/11 | 7/14 |
| 3 | 29 | 9 | 10/70 (14.3%) | 10/7 | 10/13 | 6/9 | 6/11 |
| 4 | 33 | 10 | 12/100 (12.0%) | 12/10 | 6/9 | 6/13 | 4/8 |
| 5 | 37 | 11 | 15/134 (11.2%) | 15/13 | 8/12 | 4/9 | 4/11 |
| 6 | 41 | 12 | 17/172 (9.9%) | 9/9 | 5/8 | 5/12 | 5/14 |
| 7 | 45 | 14 | 24/196 (12.2%) | 13/10 | 7/9 | 5/9 | 5/13 |
| 8 | 49 | 15 | 32/242 (13.2%) | 16/12 | 8/11 | 6/11 | 6/13 |
| 9 | 53 | 16 | 32/292 (11.0%) | 16/15 | 7/11 | 4/10 | 4/12 |
| 10 | 57 | 17 | 38/346 (11.0%) | 10/9 | 9/13 | 6/12 | 6/14 |
| 11 | 61 | 18 | 40/404 (9.9%) | 11/10 | 9/15 | 6/14 | 5/12 |
| 12 | 65 | 20 | 51/466 (10.9%) | 15/12 | 8/11 | 6/13 | 5/14 |
| 13 | 69 | 21 | 58/532 (10.9%) | 16/13 | 7/11 | 6/12 | 5/11 |
| 14 | 73 | 22 | 63/581 (10.8%) | 17/15 | 9/12 | 5/10 | 5/12 |
| 17 | 85 | 26 | 88/815 (10.8%) | 17/14 | 9/14 | 7/14 | 6/14 |
| 20 | 97 | 29 | 111/1085 (10.2%) | 15/14 | 8/13 | 7/15 | 6/14 |

Q と H は block に収まっても、4 frame の EC の方程式が M の自由 cell を超える (version 9 の Q: 自由 cell 2,300 に対し 4 x 8 x 10 x 8 = 2,560 本)。

## 隅ごとの容量 (byte モード、4 隅同じ長さ、x 4 が合計)

`bun scripts/cover-capacity.ts VERSION SIZES MARGINS [white]` の実測。どの値も 4 frame を、隠れた範囲を白・黒・2 通りの乱数で塗って自前のデコーダで読み戻し、各 block の誤りが訂正上限 - margin 以下であることを確かめている。括弧は使った EC レベル。

| version | N | margin 0 | margin 1 | margin 2 | margin 3 |
|---|---|---|---|---|---|
| 2 | 8 (既定)、11、16 | 0 | 0 | 0 | 0 |
| 3 | 8、9 (既定)、11、16 | 0 | 0 | 0 | 0 |
| 4 | 8 | 10 (L) | 9 (L) | 8 (L) | 0 |
| 4 | 10 (既定) | 1 (M) | 0 | 0 | 0 |
| 4 | 11 | 2 (M) | 0 | 0 | 0 |
| 5 | 8 | 15 (L) | 14 (L) | 13 (L) | 12 (L) |
| 5 | 11 (既定) | 4 (M) | 2 (M) | 0 | 0 |
| 6 | 8 | 19 (L) | 17 (L) | 13 (L) | 11 (L) |
| 6 | 11 | 11 (L) | 10 (L) | 0 | 0 |
| 6 | 12 (既定) | 11 (L) | 1 (M) | 0 | 0 |
| 7 | 8 | 21 (L) | 19 (L) | 14 (L) | 12 (L) |
| 7 | 11 | 11 (L) | 10 (L) | 0 | 0 |
| 7 | 14 (既定) | 7 (M) | 3 (M) | 0 | 0 |
| 7 | 16 | 4 (M) | 0 | 0 | 0 |
| 8 | 8 | 26 (L) | 25 (L) | 24 (L) | 20 (L) |
| 8 | 11 | 20 (L) | 14 (L) | 13 (L) | 12 (L) |
| 8 | 15 (既定)、16 | 10 (M) | 6 (M) | 2 (M) | 0 |
| 9 | 8 | 37 (L) | 35 (L) | 29 (L) | 28 (L) |
| 9 | 11 | 36 (L) | 34 (L) | 29 (L) | 16 (L) |
| 9 | 14 | 14 (L) | 13 (L) | 3 (L) | - |
| 9 | 16 (既定) | 11 (M) | 6 (M) | 1 (M) | 0 |
| 10 | 8 | 25 (L) | 17 (L) | 14 (L) | 13 (L) |
| 10 | 11 | 20 (L) | 17 (L) | 14 (L) | 7 (L) |
| 10 | 16 | 12 (M) | 8 (M) | 3 (M) | 0 |
| 10 | 17 (既定) | 13 (M) | 8 (M) | 3 (M) | 0 |
| 11 | 18 (既定) | 18 (M) | 13 (M) | 8 (M) | 3 (M) |
| 12 | 17 | - | - | 7 (L) | - |
| 12 | 20 (既定) | 19 (M) | 12 (M) | 4 (M) | 0 |
| 13 | 21 (既定) | 25 (M) | 16 (M) | 7 (M) | 0 |
| 14 | 18 | - | - | 11 (M) | - |
| 14 | 22 (既定) | 29 (M) | 19 (M) | 10 (M) | 2 (M) |
| 17 | 26 (既定) | 36 (M) | 29 (M) | 18 (M) | 7 (M) |

- 白と仮定した N = 8 (`--cover-fill white`) は version 2: 1 / 0 / 0 / 0、3: 4 / 4 / 3 / 2、4 以上は上の N = 8 の行と同じで、margin 3 だけ version 4: 7、6: 12、7: 13
- 容量 0 の理由: version 2-3 は既定の N で、L が block の上限を超え (version 2: 隠れる 7 > 上限 5)、M は数え上げで足りない (version 2 の M: 自由 cell 333 から EC の方程式 4 x 64 = 256 と format の行 (最大 60) を引くと、内容の header にも足りない)。margin 3 の 0 は M の上限 - margin が隠れる codeword の数を下回るか (version 9: 11 - 3 = 8 > 7 は収まるが、衝突を吸う枠が 1 しかない)、数え上げで足りない
- version 20 の測定は時間がかかる (同じ長さの走査 1 回で数十回の探索) ため未完了。DR-0007 の既定で使った https:// 付きの内容 (13-25 byte) は version 20 の margin 2 で解けた (1 回 7-9 秒)
- 表の値は上向きの走査で 2 回続けて失敗したら止めた下限 (DR-0004 の repair は局所探索)

## 読み取り器 x 塗り方

`bun scripts/cover-readers.ts OUT VERSIONS MARGINS [内容...]` の実測。生成した 1 枚を、隅ごとに隠す範囲を塗って (scale 6、quiet zone 4。正方形は隠す範囲とその外の quiet zone、四半円は隅を中心に半径 N) 読んだ。値は 4 隅のうち読めた数。塗り方は white (白)、skin (肌色、縁 1 module に影、少しのノイズ)、black、red、noise (半 module ごとの乱数の灰色)。

### 既定の生成 (DR-0007) をそのまま読んだ結果

`generate ... --covers --cover-style white,skin,black,red,noise --cover-shape square,circle` と `verify`。

| 内容 | version / margin / N | zxing-cpp | zbar | OpenCV classic | OpenCV Aruco | jsQR |
|---|---|---|---|---|---|---|
| claude.ai, openai.com, gemini.google.com, x.com | 14 / 2 / 22 | 40/40 | 39/40 (肌色の正方形で 3/4) | 白 8/8、他 1-2/4 | 40/40 | 0/40 |
| https:// 付きの同じ 4 つ | 17 / 2 / 26 | 40/40 | 40/40 | 白 8/8、他 1/4 | 40/40 | 0/40 |
| HTTPS:// 付き、大文字 | 17 / 2 / 26 | 40/40 | 40/40 | 0/40 | 40/40 | 0/40 |
| サイト名、`--margin 0` | 8 / 0 / 15 | 4/4 (白) | 4/4 (白) | 0/4 (白) | 0/4 (白) | 0/4 |

### version と margin を変えた結果 (サイト名 4 つ)

列は white / skin / black / red / noise の順に「正方形, 四半円」。

| version / margin | zxing-cpp | zbar | OpenCV Aruco | OpenCV classic |
|---|---|---|---|---|
| 9 / 0 | すべて 4 | すべて 4 | 0,0 / 0,0 / 0,0 / 0,0 / 1,1 | ほぼ 0 |
| 10 / 0 | すべて 4 | ノイズの四半円 3、他 4 | すべて 0 | すべて 0 |
| 11 / 0 | すべて 4 | 肌色の正方形 3、ノイズの正方形 2、他 4 | 0-1 | すべて 0 |
| 11 / 1 | すべて 4 | ノイズの正方形 2、他 4 | すべて 1 | 白 1、他 0 |
| 12 / 0 | すべて 4 | 肌色の四半円 3、ノイズの正方形 1、他 4 | すべて 1 | すべて 1 |
| 12 / 1 | すべて 4 | ノイズの正方形 2、他 4 | すべて 4 | 0-1 |
| 13 / 0 | すべて 4 | 肌色 3、他 4 | すべて 0 | すべて 0 |
| 13 / 1 | すべて 4 | 肌色 3、他 4 | すべて 4 | 白 4、他 1-2 |
| 14 / 0 | すべて 4 | ノイズ 2-3、他 4 | すべて 0 | すべて 0 |
| 14 / 1 | すべて 4 | ノイズ 3、他 4 | すべて 4 | 白 4、他 1-2 |
| 14 / 2 | すべて 4 | ノイズの正方形 3、他 4 | すべて 4 | 白 4、他 1-2 |

大文字の https:// 付き (version 11-14) と小文字の https:// 付き (version 12-14) も同じ傾向: zxing-cpp はすべて 4、OpenCV Aruco は margin 0 で多くが 0-2 (小文字の version 12 だけ 4)、margin 1 で 4 (大文字の version 11 の margin 1 だけ 2-3)。

## 実用的な示唆

- 実機で読ませるなら margin 1 以上 (OpenCV 系)、撮影の誤りの余裕も含めて 2 を目標にする (DR-0007 の既定)
- 5-25 byte の URL 風の内容は version 14-17 になる。サイト名だけなら version 14
- 指で隠す範囲が辺の 25% 程度に収まるなら、`--cover-size` を下げると margin を多く取れる (version 9 で margin 1 の容量が 6 → 13 byte)
- 隠す範囲を正方形で作れば、指の形 (円に近い) でも読める
- iPhone のカメラが OpenCV 型 (margin が要る) か zxing 型 (margin 0 でも読む) かは未確認。artifacts の phone/ に既定の例と `--margin 0` の例を置いた

## 検証の詳細

再現には、正方形の隠し方を測るスクリプトと CLI (`--cover-size`、`--cover-shape`、version 20 までの表) が要る。それらは jj の change `vkktrwzm` (git commit 76c6e71) にある。その版で:

- 容量: `bun scripts/cover-capacity.ts 9 8,11,16,default 0,1,2,3` (白の仮定は末尾に `white`)
- 読み取り器: `bun scripts/cover-readers.ts OUT 9,10,11,12,13,14 0,1,2,3 claude.ai openai.com gemini.google.com x.com`
- 既定の生成: `bun src/cli/main.ts generate claude.ai openai.com gemini.google.com x.com --out OUT --covers --cover-style white,skin,black,red,noise --cover-shape square,circle && bun src/cli/main.ts verify OUT`
- 通常の QR (version 11-20): 各 version・EC で容量いっぱいの byte の内容を `encode` し、scale 4 で書いて `verify` と同じ読み取り器で読んだ
