# 段階 3・4: 4 frame 合計の容量と、誤りを置く codeword の探索

- Date: 2026-11-27
- 前提: 隠す範囲は finder と separator の 8x8 で、そこは白く読まれるとみなす (`--cover-size 8 --cover-fill white`)。指で辺の 30% を隠し、隠れた cell の値を仮定しない既定の容量は docs/findings/2026-11-27-cover-size.md

## 判明した事実

- **version 9 で同じ長さ 37 byte x 4 = 148 byte** (長さを変えると 38+37+37+37 = 149)。元記事の 116 文字の 1.28 倍、同じ大きさの通常の QR (version 9-L、230 byte) の 0.64 倍。margin 1 で 140、margin 2 で 116 byte
- **上限は「frame 数 x 残す方程式数」で決まり、通常の 1 枚には届かない**。M の自由 cell (version 9 で 2,300) から info 行 (108) と、4 frame が残す EC の方程式 (8 x 訂正上限を超える EC 符号語数 = 240 本/frame) を引いた残りが内容に回る。version 9 で 36 byte/frame が数え上げの上限で、実測 37 はこれを 1 byte 超える (内容 bit が定数の cell に乗り、値がたまたま一致すると方程式を消費しないため)
- **version 7 が解けなかった原因**: frame k+1 の version copy 0 が frame k の format copy 0 の 6 cell に重なり、両方を厳密に描くと version 7・8・10 では一致する (EC, mask) が無い (version 9 は H / mask 7 だけ)。version copy 0 を自由・copy 1 を 3 bit まで違ってよいにして解消 (DR-0003)。version 7 は 21 byte/frame
- **version 2-3 が near で解けなかった原因**: 隠した隅の直後の内容 codeword (block 0 の 3 番目) が、向かいの frame の format copy 0 の cell に乗る。4 frame が同じ format 語を使う (2 つ目の copy を near にするとそうなる) と、その 2 bit が内容と食い違う。この codeword を E に入れれば解ける。version 2 は 1 byte、version 3 は 4 byte/frame で、どちらも数え上げの上限どおり
- **E の選び方は、決め打ちの規則より「矛盾した行から直す」(repair、DR-0004) が効く**。repair 無しは version 9 で 3-7 byte/frame、repair 有りで 37。貪欲の順序 (tail / pressure) の差は repair を入れるとほぼ消える
- **EC レベルは全 frame 共通 (L) に揃う**。frame ごとに選ばせても、同じ長さの最大はすべて全 frame 同じ EC・同じ mask になった。隣の frame の format copy が重なるので、違う語は copy 1 の不一致が 3 bit を超える
- **E を隠した隅の codeword だけにする (段階 3 の定義) と、ほぼ入らない**: version 6 で 8 byte、7-9 で 2-3 byte、ほかは 0。内容が他 frame の timing・format・内容と同じ cell に乗る codeword も誤りなしで読む必要があり、その一致は mask 頼みになる
- version 10 は 4 block に分かれ、block 0 の codeword が interleave で 4 倍に散らばる。内容が他 frame の timing 列・内容と重なる codeword が block 0 の枠 (9) を超え、数え上げの上限 (42) の手前の 25 byte で止まる

## version ごとの合計容量 (byte モード、各 frame の byte 数 x 4)

`bun scripts/capacity.ts <version> <config...>` の実測。どの値も 4 frame を自前デコーダで読み戻し、各 block の誤りが訂正上限 - margin 以下であることを確かめている。

| version | 数え上げの上限 | E 最小 (cover) | E 最大 (max) | 長さを変えた合計 | margin 1 | margin 2 | margin 3 | 通常の QR (L) |
|---|---|---|---|---|---|---|---|---|
| 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 17 |
| 2 | 1 x 4 | 0 | 1 x 4 = 4 | 7 | 0 | 0 | 0 | 32 |
| 3 | 4 x 4 | 0 | 4 x 4 = 16 | 20 | 16 | 12 | 8 | 53 |
| 4 | 10 x 4 | 0 | 10 x 4 = 40 | 43 | 36 | 32 | 28 | 78 |
| 5 | 15 x 4 | 0 | 15 x 4 = 60 | 62 | 56 | 52 | 48 | 106 |
| 6 | 19 x 4 | 8 x 4 = 32 | 19 x 4 = 76 | 79 | 68 | 52 | 48 | 134 |
| 7 | 23 x 4 | 2 x 4 = 8 | 21 x 4 = 84 | 84 | 76 | 56 | 52 | 154 |
| 8 | 30 x 4 | 3 x 4 = 12 | 26 x 4 = 104 | 111 | 100 | 96 | 80 | 192 |
| 9 | 36 x 4 | 3 x 4 = 12 | 37 x 4 = 148 | 149 | 140 | 116 | 112 | 230 |
| 10 | 42 x 4 | 0 | 25 x 4 = 100 | 104 | 68 | 56 | 52 | 271 |

- 数え上げの上限: floor(((自由 cell - info 行の rank - 4 x EC 方程式数) / 4 - header と終端) / 8)。EC は L、margin 0
- E 最小は全 frame 共通 EC、E 最大は EC を frame ごとに選ばせた結果 (全 frame 共通にしても同じ値)
- 長さを変えた合計: 同じ長さの最大から 1 frame ずつ 1 byte 伸ばせる限り伸ばした結果 (例: version 8 は 31+27+27+26)
- 測定は上向きの走査で 2 回続けて失敗したら止める。repair は局所探索で長さに対して単調でないので、表の値は下限 (例: version 6 の margin 1 は 17 だが上限は 17、margin 2 は 13 だが上限は 15)
- 通常の QR は同じ version の L が運べる byte 数 (byte モードの header を除く)

### version 9 の比較

| | 合計 | 通常の 1 枚に対する比 |
|---|---|---|
| 通常の QR (version 9-L) | 230 byte | 1.00 |
| 本リポ (同じ長さ、margin 0) | 37 x 4 = 148 byte | 0.64 |
| 本リポ (長さを変える) | 38+37+37+37 = 149 byte | 0.65 |
| 本リポ (margin 1 / 2 / 3) | 140 / 116 / 112 byte | 0.61 / 0.50 / 0.49 |
| 数え上げの上限 (margin 0) | 36 x 4 = 144 byte (+ 定数との偶然の一致) | 0.63 |
| 元記事 | 29 x 4 = 116 文字 | 0.50 |

上限を上げるには、4 frame が残す EC の方程式 (version 9 で 4 x 240 = 960 本) を減らすしかない。これは訂正上限まで誤りを使い切った後の値なので、EC の仕組みの中では動かせない。他に残っているのは M に固定している cell (timing 4 x 37、alignment 105) を自由にすることで、読み取り器が timing・alignment をどこまで使うか次第 (未検証)。

## 貪欲の選択基準の比較 (同じ長さの最大、byte/frame)

| version | tail、repair 0 | pressure、repair 0 | tail、repair 8 | pressure、repair 8 (既定) |
|---|---|---|---|---|
| 4 | 2 | 2 | 10 | 10 |
| 5 | 4 | 4 | 15 | 15 |
| 6 | 17 | 17 | 19 | 19 |
| 7 | 2 | 3 | 21 | 21 |
| 8 | 9 | 9 | 26 | 26 |
| 9 | 3 | 7 | 37 | 37 |
| 10 | 8 | 11 | 20 | 25 |

- tail: 定数を含む codeword、次に EC を後ろから。pressure: 他 frame が固定する cell にかかる bit が多い順、次に EC を後ろから。どちらも必須 (定数と食い違う内容 codeword) は先に入れる
- repair 0 で EC が M に落ちる行は、L の組がどれも矛盾して M に逃げた結果

## info copy の扱い (同じ長さの最大、byte/frame)

| version | format exact,near / version free,near (既定) | format near,near | version near,near |
|---|---|---|---|
| 2 | 1 | 2 | 1 |
| 3 | 4 | 5 | 4 |
| 6 | 19 | 17 | 19 |
| 7 | 21 | 21 | 21 |
| 9 | 37 | 37 | 8 |
| 10 | 25 | 25 | 11 |

- format copy 0 を near にすると小さい version で 1 byte 増えるが、zxing-cpp が「2 つの copy にそれぞれ 3 bit の誤り」の標準 QR を読めない (下の耐性表) ので採らない (DR-0002)
- version を両方 near にすると、version 9・10 で L の組が info 行だけで矛盾し、M に落ちる

### 読み取り器の耐性 (標準 QR を加工)

`tmp.local` 下で標準 QR の info copy の cell を反転して読んだ結果 (反転 9 bit = 読めない copy)。

| 加工 | zxing-cpp | jsQR | zbar | opencv | opencv-aruco |
|---|---|---|---|---|---|
| version copy 0 を 9 bit 反転 (version 7-L / 9-L / 10-M) | OK | OK | OK | 9・10 は OK (7-L は加工前から NG) | OK |
| version copy 1 を 9 bit 反転 | OK | OK | OK | 同上 | OK |
| version の両 copy を 9 bit 反転 | NG | NG | NG | 9・10 は OK | OK |
| version の各 copy に 3 bit の誤り | OK | OK | OK | 同上 | OK |
| format の各 copy に 3 bit の誤り | 9・10 で NG | OK | OK | 同上 | OK |
| format copy 1 と version copy 0 を壊す | OK | OK | OK | 同上 | OK |

## 実用的な示唆

- 実機向けには margin を残す。version 9 なら margin 1 で 35 byte/frame、margin 2 で 29
- 内容を非対称にしても合計はほぼ増えない (1-7 byte)。合計を決めるのは数え上げの上限で、frame 間の配分は自由に近い。`quad-qr capacity --version N --unequal` が配分の一例を出す
- version 10 以上で容量を伸ばすには、block 0 に集中する内容 codeword の衝突を減らす工夫 (内容の配置、mask の選び方) が要る

## 検証の詳細

再現:

- 容量: `bun scripts/capacity.ts <version> cover max shared tail-0 pressure-0 tail-8 margin-1 margin-2 margin-3 format-near version-near unequal`
- 数え上げの上限の内訳 (version 9): 自由 cell 2,300、info 行の rank 108 (format copy 0 の 4 x 15 と version copy 1 の 4 x 18 から、重なる 4 x 6 を引いた数)、EC 方程式 4 x 240 = 960。残り 1,232 bit を 4 frame で割り、header 12 bit と終端 4 bit を引く
- version 7 の衝突: frame k+1 の version copy 0 の bit 2, 5, 8, 11, 14, 17 が frame k の format copy 0 の bit 14-9 と同じ cell。この 6 bit が version 語と一致する format 語は version 7・8・10 に無く、9 は H / mask 7 だけ
