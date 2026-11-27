# 単純な探索 (version 9) と前の探索 (version 8) の容量と読み取り

- Date: 2026-11-27
- 前提: 指先は隅の finder の中心の円 (直径は finder の対角線の 1.3 倍、95 module)。円に触れる codeword はすべて誤り訂正に任せる。読み取り器は zxing-cpp (zxing-wasm)、zbar、OpenCV の QRCodeDetector (classic) と QRCodeDetectorAruco

## 判明した事実

- **探索の凝った部分 (圧の順の E の初期値、衝突を空きの多い側に付ける、満杯の block での入れ替え、EC レベルの組み合わせの探索) を除いても、対象の内容は同じ margin で入る**: 矛盾した行の codeword を E に足して解き直すだけで、version 8 は 3 組とも margin 2、version 9 は 3 組とも margin 4 (前の探索と同じ)。行を frame ごとでなく 4 frame で交互に入れることが要る (frame ごとだと最後の frame に E が偏り、1 つの内容を 4 隅に置くと version 8 で解けず version 9 で margin 2)
- **E を足す段階を除くと、どの version でも解けない** (前の探索で repair を 0 回にした場合も、EC を後ろから詰める決め打ちでも同じ)
- **EC は L だけでよい**: M はどの version (5-9) でも対象の内容を解けない
- **mask で margin が変わる**: version 9 の 4 サイトで mask ごとに margin 3 / - / 4 / 4 / - / 3 / 3 / -。8 通り試して最大を取る
- **info copy の扱いは前のまま要る**: format copy 1 を厳密にすると mask 0 でしか解けない。version 情報は copy 0 を自由・copy 1 を near (3 bit まで) 以外の組み合わせ (片方厳密、両方 near) では version 8-10 のどれも解けない
- **読み取りは探索の方法より version で変わる**: 同じ version 8・margin 2 なら単純な探索と前の探索はほぼ同じ (下の表)。version 9 では zxing-cpp が大きく上がり、zbar は暗い色の指とずれで下がる
- **同じ方法でも、空いた cell の埋め方で読み取りがぶれる**: version 9・margin 4 の別の乱数で作った記号では、ずれなしの zxing-cpp が 96% (下の表の 83% と違う)、zbar が 83%。1 組 3 記号の比較なので、数 point の差は誤差の範囲

## 容量 (単純な探索)

`bun scripts/capacity.ts` の実測。4 隅同じ長さの byte の内容 (小文字の URL 風の文字列) で、margin 2 以上で入る最長。

| version | 辺 | byte/隅 | 25 byte のときの margin |
|---|---|---|---|
| 5 | 37 | 13 | - |
| 6 | 41 | 11 | - |
| 7 | 45 | 11 | - |
| 8 | 49 | 20 | - |
| 9 | 53 | 29 | 4 |

前の探索 (局所探索の repair) は version 8 で 24、version 9 で 32 byte/隅 (margin 2) だった。対象の最長 (`https://gemini.google.com`、25 byte) は単純な探索では version 9 にだけ入る。

## 読み取り: 前 (version 8、margin 2) と後 (version 9、margin 4)

`bun scripts/read-covers.ts OUT SYMBOL.json...` の実測。内容は 3 組: 4 サイト (`https://claude.ai` `https://openai.com` `https://gemini.google.com` `https://x.com`)、2 個 (`https://claude.ai` `https://gemini.google.com`、1212)、1 個 (`https://gemini.google.com`、1111)。各記号の 4 隅を、円 (R = 1.3) を白・肌色 (縁 1 module に影)・黒・赤で塗り、円の中心を finder の中心から 0、0.5、1 module (8 方向) ずらして読んだ (scale 6 px/module、quiet zone 4)。前の記号は前の CLI の既定 (`generate` の json)、後は今の既定。

合計 (3 記号 x 4 塗り方。ずれ 0 は 48 枚、0.5 と 1 は 384 枚):

| ずれ | zxing-cpp 前 → 後 | zbar 前 → 後 | OpenCV classic 前 → 後 | OpenCV Aruco 前 → 後 |
|---|---|---|---|---|
| 0 | 60% → 83% | 92% → 92% | 94% → 100% | 100% → 100% |
| 0.5 | 75% → 84% | 93% → 77% | 87% → 95% | 100% → 100% |
| 1 | 84% → 95% | 89% → 73% | 72% → 72% | 100% → 99% |

塗り方ごと (3 記号の合計、ずれ 0 / 0.5 / 1):

| 塗り方 | zxing-cpp 前 | zxing-cpp 後 | zbar 前 | zbar 後 |
|---|---|---|---|---|
| 白 | 12/12, 95/96, 93/96 | 12/12, 92/96, 96/96 | 12/12, 96/96, 96/96 | 12/12, 95/96, 96/96 |
| 肌色 | 9/12, 54/96, 79/96 | 12/12, 73/96, 96/96 | 12/12, 96/96, 94/96 | 12/12, 93/96, 92/96 |
| 黒 | 4/12, 70/96, 75/96 | 8/12, 78/96, 87/96 | 10/12, 82/96, 75/96 | 10/12, 56/96, 49/96 |
| 赤 | 4/12, 70/96, 75/96 | 8/12, 78/96, 87/96 | 10/12, 82/96, 75/96 | 10/12, 53/96, 45/96 |

同じ version 8・margin 2 での方法だけの比較 (合計、ずれ 0 / 0.5 / 1): 前の探索 zxing-cpp 60/75/84%・zbar 92/93/89%、単純な探索 52/70/82%・96/92/90%。

## 実用的な示唆

- 一般の人が遊ぶ場面で、指は finder の中心から 1 module 程度ずれる。zxing-cpp は後の方が全部のずれで上、OpenCV は同等以上、zbar は暗い指とずれで下がる。スマホのカメラ (iPhone の Vision、Android の ML Kit) がどれに近いかは未確認
- 暗い色の指を真上に置いたときに zxing-cpp が読めない隅が残る (後でも 8/12)。読み取り器が隠れた隅の alignment を、円の縁の外の模様と取り違える仮説 (docs/issue/2026-11-27-disc-rim-alignment.md) で、探索の方法には依らない
- jsQR は version 2 以上の 4 隅 QR を構造上読めない (すべて 0) ので、測定から外した

## 検証の詳細

再現 (OUT は一時ディレクトリ):

```sh
bun src/cli/main.ts generate https://claude.ai https://openai.com https://gemini.google.com https://x.com --format json > OUT/4.json
bun scripts/read-covers.ts OUT OUT/4.json
bun scripts/capacity.ts
```

前の記号は `generate` の json を前の commit の CLI で作った。単純な探索の試作 (info copy の組み合わせ、EC レベル、行の入れ方、mask ごとの margin) は前の model の部品を使う一時的なスクリプトで測った (リポには残していない)。
