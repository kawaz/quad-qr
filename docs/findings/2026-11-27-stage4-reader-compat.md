# 段階 4 の読み取り器別の実測 (version 4-10 x margin 0-3)

前提: 隠す範囲は finder と separator の 8x8 を白で塗ったもの (`scripts/stage4-readers.ts`)。指で辺の 30% を隠し、肌色・黒等で塗った場合は docs/findings/2026-11-27-cover-size.md。

再現: `bun scripts/stage4-readers.ts <出力先> 4 10 0,1,2,3` (約 2.5 分。読み取り器は zxing-cpp / jsQR / zbar / OpenCV classic / OpenCV Aruco)。各 version・margin で 4 frame すべてを読んだ枚数 (/4) を数えた。

## 結果 (jsQR は全件 0/4)

| version | margin 0 (zxing / zbar / opencv) | margin 1 | margin 2 | margin 3 |
|---|---|---|---|---|
| 4 | 4 / 3 / 4 | 4 / 3 / 4 | 4 / 1 / 4 | 4 / 1 / 4 |
| 5 | 4 / 3 / 4 | 4 / 2 / 4 | 4 / 4 / 4 | 4 / 2 / 4 |
| 6 | 4 / 3 / 4 | 4 / 2 / 4 | 4 / 4 / 3 | 4 / 4 / 4 |
| 7 | 2 / 4 / 0 | 0 / 3 / 0 | 4 / 3 / 3 | 4 / 4 / 4 |
| 8 | 4 / 4 / 1 | 4 / 3 / 4 | 4 / 4 / 4 | 4 / 3 / 4 |
| 9 | 4 / 4 / 0 | 0 / 4 / 1 | 2 / 4 / 1 | 4 / 4 / 4 |
| 10 | 4 / 4 / 0 | 4 / 4 / 4 | 4 / 2 / 4 | 4 / 4 / 4 |

zxing-cpp・zbar・OpenCV (classic と Aruco はほぼ同じ) の 3 系統が全 frame 4/4 で読めたのは version 6 margin 3、7 margin 3、8 margin 2、9 margin 3、10 margin 3。

## 原因 (読み取り器ごとに別)

- **誤りが訂正上限に近いこと自体は、zbar と zxing-cpp では原因でない。** zbar は上限いっぱい (10/10、15/15) まで訂正できる
- **zbar**: 推定 version が 2 以上のとき、右下の予想位置の周り 4 module 以内で alignment pattern を探し、25 cell 中の不一致 6 以下を採用する。本物は隠れているので、採用されるのは必ず data の模様で、座標変換が狂う。隠れた alignment を描くと、読めなかった 22 frame すべてが読めた。不一致数を再現する予測器は zbar の NG を全件当てた (112 frame 中 103 件が一致、外れ 9 件は予測 NG・実際 OK)
- **OpenCV (v7 以上)**: `extractCodewords` が version 情報領域を規格より 1 module ずれた位置で除外し、数 codeword を余分に壊す。普通の QR でも、v7-L の誤り 9・10、v8-L の 12、v9-L の 14・15、v10-L の 9 で読めない (zxing-cpp・jsQR・zbar は読める)。OpenCV 側の不具合で、除外位置を規格に直すと frame の誤り数のままになる
- **zxing-cpp (v7 以上)**: 検出の段階で捨てられる (decode に進まない)。pure 検出なら 16 枚すべて読める。隠れた alignment を描くと失敗 18 frame すべてが読める。捨てる箇所 (version 情報の読み取りか、alignment の偽検出か) は未確認
- **jsQR**: v2 以上は alignment の候補が 1 つでもあれば必ず使うので、4 隅 QR は構造上読めない

## 未確認

- OpenCV classic の v6 margin 2 の 1 枚と v10 margin 0 の検出失敗の仕組み
- zxing-cpp が検出を捨てる箇所
- 実機 (iPhone のカメラ)

## 取りうる改善 (未実装)

- 探索の制約に「右下の予想位置の周り約 4 module 以内に alignment に似た 5x5 (不一致 6 以下) を作らない」を入れる。zbar の NG は予測器で全件説明できたので効く見込み。zxing-cpp・jsQR への効果は未検証
- capacity の判定に OpenCV の読み方 (除外位置のずれ) の再現を加え、v7 以上でも OpenCV で読めることを生成時に保証する
