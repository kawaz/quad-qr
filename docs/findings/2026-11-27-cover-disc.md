# 指先の円で隠す範囲 (cover scale) ごとの容量と、塗り方・ずれごとの読み取り

- Date: 2026-11-27
- 前提: 隠す範囲は隅の finder の中心を中心とする円で、直径は finder の対角線 (7√2 module) の R 倍。円に触れる module をすべて隠れた cell とし、その値は仮定しない (DR-0001)。既定は R = 1.3。version は 2-10 (DR-0008)

## 判明した事実

- **隠れる module の数は version によらない**: R = 1 で 74、1.3 で 95、1.6 で 132、2 で 173 module。R = 1 でも finder と separator の 8x8 は全部隠れる
- **隠れる codeword の割合は細かい version ほど下がる**: R = 1.3 で version 2 は 25%、5 は 8.2%、9 は 4.1%、10 は 3.5% (下の表)。version 5 以上で L が使え、測った frame はすべて L になった
- **5-25 byte の内容は version 10 以下で margin 2 を保てる**: サイト名 4 つと大文字の `HTTPS://` 付きは version 5、小文字の `https://` 付きは version 8。どれも 1 秒未満で生成できる (下の表)
- **読み取りは、円の縁の外に見える模様の影響を受ける**: ずれなしで塗っても、zxing-cpp は 87-100%、zbar は 58-99% しか読めない (塗り方による)。module 単位で隠れた cell を塗った画像、または円を少し大きく (R = 1.6) 塗った画像は、同じ記号でも全部読める例がある (https 付き、version 8、margin 2、黒: 円 1.3 は zxing-cpp 1/4、隠れた cell を module 単位で黒く塗ると 4/4、円 1.6 で 4/4)。R = 1.3 の縁は隠れた隅の alignment pattern の予想位置から 2-3 module の所を通り、読み取り器が alignment を探す範囲 (予想位置の周り数 module) に見えている data が入る。そこで alignment を取り違えると考えられる (未検証。辺の 30% の正方形で隠した測定 docs/findings/2026-11-27-cover-size.md では、探す範囲がほぼ隠れていて zxing-cpp は全件読めた)
- **OpenCV は version 7-9 で margin 3 が要る**: version 9 のサイト名は margin 0-1 で 0/4、margin 2 で 2/4、margin 3 で 4/4 (Aruco の detector も同じ)。Aruco は version 5-6 で margin 0 から、10 で margin 1 からほぼ 4/4。classic の detector は version 5-6 を白以外の塗り方でまったく読めない
- **ずれの許容量は小さい**: 円の中心を finder の中心から 1 module ずらすだけで、margin 0-2 では読めない隅が出る (8 方向 x 肌色・黒・ノイズの全部で 4/4 を保てたのは、zxing-cpp で version 10 の margin 1-2 (1-2 module)、Aruco で margin 2-3 の一部 (1-2 module) だけ)。読めた割合は margin とともに上がる (下の表)。内側へのずれ (finder の外側の角が見える) が最も弱く、外側へのずれは zxing-cpp で 96% 読める
- **jsQR はどれも 0/4** (version 2 以上は構造上読めない、docs/findings/2026-11-27-stage1-2-reader-matrix.md)
- **探索の時間**: version 5 で 1 回 0.1 秒以下、8 で 0.2-0.8 秒、10 で 0.5-1 秒前後。容量の測定 (同じ長さの走査) は version 10 で 1 margin あたり 6-10 秒

## 隠れる codeword と隅ごとの容量

`bun scripts/cover-capacity.ts VERSIONS 1,1.3,1.6,2 0,1,2,3` の実測。隠れる codeword は `coverCodewords` (src/quad/search.ts)、block あたりは「隠れる最大 / 訂正上限 floor(EC/2)」。容量は byte モードで 4 隅同じ長さの byte/隅 (x 4 が合計)。どの値も 4 frame を、隠れた cell を白・黒・2 通りの乱数で塗って自前のデコーダで読み戻し、各 block の誤りが訂正上限 - margin 以下であることを確かめている。値は上向きの走査で 2 回続けて失敗したら止めた下限 (DR-0004 の repair は局所探索)。括弧は使った EC レベル。

R = 1.3 (既定):

| version | 辺 | 隠れる codeword | L | M | margin 0 | margin 1 | margin 2 | margin 3 |
|---|---|---|---|---|---|---|---|---|
| 2 | 25 | 11/44 (25.0%) | 11/5 | 11/8 | 0 | 0 | 0 | 0 |
| 3 | 29 | 11/70 (15.7%) | 11/7 | 11/13 | 0 | 0 | 0 | 0 |
| 4 | 33 | 11/100 (11.0%) | 11/10 | 6/9 | 2 (M) | 0 | 0 | 0 |
| 5 | 37 | 11/134 (8.2%) | 11/13 | 6/12 | 16 (L) | 14 (L) | 13 (L) | 0 |
| 6 | 41 | 11/172 (6.4%) | 6/9 | 4/8 | 17 (L) | 17 (L) | 11 (L) | 10 (L) |
| 7 | 45 | 12/196 (6.1%) | 6/10 | 3/9 | 19 (L) | 12 (L) | 11 (L) | 10 (L) |
| 8 | 49 | 12/242 (5.0%) | 6/12 | 4/11 | 28 (L) | 26 (L) | 24 (L) | 14 (L) |
| 9 | 53 | 12/292 (4.1%) | 6/15 | 3/11 | 39 (L) | 37 (L) | 32 (L) | 30 (L) |
| 10 | 57 | 12/346 (3.5%) | 4/9 | 3/13 | 23 (L) | 17 (L) | 14 (L) | 14 (L) |

R ごとの margin 2 の容量 (byte/隅、括弧は隠れる codeword の割合):

| version | R = 1 | R = 1.3 | R = 1.6 | R = 2 |
|---|---|---|---|---|
| 4 | 0 (10.0%) | 0 (11.0%) | 0 (16.0%) | 0 (21.0%) |
| 5 | 13 (7.5%) | 13 (8.2%) | 0 (11.9%) | 0 (15.7%) |
| 6 | 11 (5.8%) | 11 (6.4%) | 0 (9.3%) | 0 (12.2%) |
| 7 | 12 (4.6%) | 11 (6.1%) | 10 (7.7%) | 0 (11.7%) |
| 8 | 24 (3.7%) | 24 (5.0%) | 14 (6.2%) | 2 (M) (9.5%) |
| 9 | 32 (3.1%) | 32 (4.1%) | 32 (5.1%) | 13 (7.9%) |
| 10 | 14 (2.6%) | 14 (3.5%) | 14 (4.3%) | 2 (M) (6.6%) |

- version 2-3 はどの R でも 0: L・M は隠れた codeword が block の枠を超えるか、数え上げで足りない (version 3 の M は枠 13 に 11 で収まるが、4 frame の EC の方程式が自由 cell を超える)
- version 10 が 9 より小さいのは、L が 4 block に分かれて margin 1 あたりの方程式が 9 の 2 倍になるため (margin を 1 上げると frame ごとに block 数 x 8 本増える)
- R = 2 では隠れる codeword が L の枠に近づき、M に落ちる version が出る

## 短い URL の既定の生成 (DR-0007)

`bun src/cli/main.ts generate ...` (margin 2 を保てる最小の version、そこで入る最大の margin)。時間はコマンド全体。

| 内容 | byte | version | margin | EC / mask | 計画した誤り | 時間 |
|---|---|---|---|---|---|---|
| claude.ai, openai.com, gemini.google.com, x.com | 9, 10, 17, 5 | 5 | 2 | L / 0 | 11 codeword/frame | 0.1 秒 |
| https:// 付き | 17, 18, 25, 13 | 8 | 2 | L / 1 | 20 | 0.8 秒 |
| HTTPS:// 付き、大文字 | 17, 18, 25, 13 | 5 | 2 | L / 0 | 11 | 0.1 秒 |

margin ごとの最小の version (searchQuad を version 2 から順に): サイト名は margin 0-2 で 5、3 で 8。https:// 付きは 0-2 で 8、3 で 9。大文字は 0-2 で 5、3 で 9。

## 読み取り器 x 塗り方 x ずれ

`bun scripts/cover-readers.ts OUT VERSIONS MARGINS [内容...]` の実測。生成した 1 枚を、隅ごとに R = 1.3 の円で塗って (scale 6、quiet zone 4) 読んだ。塗り方は white、skin (肌色、縁 1 module に影、少しのノイズ)、black、red、noise (半 module ごとの乱数の灰色)。ずれは円の中心を finder の中心から 1-3 module、8 方向 (内側斜め、外側斜め、縦・横の内外、縦内横外、縦外横内) に動かし、skin・black・noise で塗った。測った記号: サイト名 version 5-10 の margin 0-3、https:// 付き version 8-9、大文字 version 5・9 (入らない組み合わせを除く 24 枚)。

### ずれなし、塗り方ごと (4 隅のうち読めた数、white / skin / black / red / noise の順)

| 内容 | version / margin | zxing-cpp | zbar | OpenCV classic | OpenCV Aruco |
|---|---|---|---|---|---|
| サイト名 | 5 / 2 (既定) | 4 4 4 4 4 | 3 3 2 2 2 | 4 0 0 0 0 | 4 4 4 3 4 |
| サイト名 | 5 / 0 | 4 4 4 4 4 | 4 4 3 3 3 | 4 0 0 0 0 | 4 4 4 4 4 |
| サイト名 | 8 / 2 | 4 3 3 3 3 | 4 4 3 2 3 | 4 4 4 4 4 | 4 4 4 4 4 |
| サイト名 | 9 / 0 | 4 4 4 4 3 | 4 3 2 2 2 | 0 0 0 0 0 | 0 0 0 0 0 |
| サイト名 | 9 / 2 | 4 4 3 3 3 | 4 4 3 3 2 | 2 2 2 2 2 | 2 2 2 2 2 |
| サイト名 | 9 / 3 | 4 4 4 4 4 | 4 4 4 4 3 | 4 4 4 4 4 | 4 4 4 4 4 |
| サイト名 | 10 / 2 | 4 4 4 4 4 | 4 4 4 4 3 | 4 4 4 4 4 | 4 4 4 4 4 |
| https:// 付き | 8 / 2 (既定) | 4 3 1 1 3 | 4 4 3 3 3 | 4 4 4 4 4 | 4 4 4 4 4 |
| https:// 付き | 9 / 3 | 4 4 4 3 4 | 4 4 3 3 3 | 4 4 4 4 4 | 4 4 4 4 4 |
| 大文字 | 5 / 2 (既定) | 4 4 4 4 4 | 4 3 1 1 1 | 4 0 0 0 0 | 4 4 4 3 4 |
| 大文字 | 9 / 3 | 4 4 4 4 4 | 4 4 3 3 3 | 4 4 4 4 4 | 4 4 4 4 4 |

全 24 枚の合計 (読めた割合): white は zxing-cpp 100%・zbar 99%・Aruco 58%、skin・black・red・noise は zxing-cpp 87-95%、zbar 58-92%、Aruco 56-60%、classic 24-26%。

### margin x ずれの量 (全記号・8 方向・skin / black / noise の読めた割合)

| margin | ずれ | zxing-cpp | zbar | OpenCV classic | OpenCV Aruco |
|---|---|---|---|---|---|
| 0 | 0 | 92% | 73% | 0% | 38% |
| 0 | 1 | 63% | 44% | 0% | 25% |
| 0 | 2 | 57% | 44% | 0% | 22% |
| 0 | 3 | 40% | 29% | 0% | 15% |
| 1 | 0 | 92% | 72% | 18% | 55% |
| 1 | 1 | 89% | 61% | 8% | 45% |
| 1 | 2 | 79% | 56% | 7% | 38% |
| 1 | 3 | 62% | 38% | 3% | 28% |
| 2 | 0 | 89% | 69% | 38% | 71% |
| 2 | 1 | 93% | 62% | 26% | 70% |
| 2 | 2 | 88% | 67% | 22% | 61% |
| 2 | 3 | 78% | 53% | 14% | 46% |
| 3 | 0 | 89% | 75% | 83% | 100% |
| 3 | 1 | 96% | 70% | 61% | 100% |
| 3 | 2 | 94% | 73% | 60% | 94% |
| 3 | 3 | 96% | 64% | 36% | 73% |

margin 3 の行は version 8-9 の記号だけ、margin 0-2 は version 5-10 を含む (version による差が混ざっている)。同じ version 9 のサイト名では、ずれ 1 module で 4/4 を保てた読み取り器は margin 3 の Aruco だけ。version 10 の margin 2 では zxing-cpp と Aruco が 2 module まで全方向で 4/4。

ずれ 1 module の方向ごと (全 margin): 内側斜めが最も弱く (zxing-cpp 62%、Aruco 41%)、外側斜めが最も強い (zxing-cpp 96%、Aruco 59%)。縦・横の片方だけのずれはその間 (zxing-cpp 79-91%)。

## 実用的な示唆

- 指先が finder だけを隠す使い方なら、短い URL は version 5-8 の margin 2 で作れる。模様は 37-49 module 四方で、辺の 30% を隠す前提 (version 14-17) より粗い
- 読み取り器による差が大きい。zxing-cpp 型は margin 0 でもほぼ読むが、OpenCV 型は version 7-9 で margin 3 が要る。zbar は円の縁の外の模様で落ちやすい
- 指を finder の中心に合わせることが前提で、1 module のずれで読めない隅が出る。指を外側 (隅の外) に寄せる方が、内側に寄せるより安全
- iPhone のカメラがどの型かは未確認。artifacts の phone/ に既定の 3 組を置いた

## 検証の詳細

再現:

- 隠れる cell と codeword: `discCover`、`coverScaleLimit` (src/quad/geometry.ts)、`coverCodewords`、`coveredPerBlock` (src/quad/search.ts)
- 容量: `bun scripts/cover-capacity.ts 2,3,4,5,6,7,8,9,10 1,1.3,1.6,2 0,1,2,3`
- 読み取り器: `bun scripts/cover-readers.ts OUT 5,6,7,8,9,10 0,1,2,3` (サイト名)、`bun scripts/cover-readers.ts OUT 8,9 0,1,2,3 https://claude.ai https://openai.com https://gemini.google.com https://x.com`、`bun scripts/cover-readers.ts OUT 5,9 0,1,2,3 HTTPS://CLAUDE.AI HTTPS://OPENAI.COM HTTPS://GEMINI.GOOGLE.COM HTTPS://X.COM`
- 既定の生成: `bun src/cli/main.ts generate claude.ai openai.com gemini.google.com x.com --out OUT --covers --cover-style white,skin,black,red,noise && bun src/cli/main.ts verify OUT`
