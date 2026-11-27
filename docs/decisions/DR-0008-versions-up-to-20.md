# DR-0008: version は 20 まで扱い、4 frame の alignment pattern が同じ cell に揃う version だけを使う

- Status: Active
- Date: 2026-11-27

## Context

隠す範囲を辺の 30% にすると (DR-0001)、隠れる codeword は version によらず stream の 10-13% で、version を上げても隠れる割合は下がらない。一方で frame ごとに運べる byte 数は version とともに増え、margin を保てる長さも伸びる。version 10 までだと、margin 2 で運べるのは version 10 の 3 byte までで、5-25 byte の URL 風の内容 (DR-0007) は margin 0 でしか入らないか、入らない。

version 11 以上は alignment pattern が増える (14 以上は 4 x 4 の格子)。4 frame は M を 90 度ずつ回した向きなので、alignment pattern の位置 p が辺 - 1 - p と対になっていないと、frame ごとの alignment が M の別の cell に落ちる。

## Decision

- ISO/IEC 18004 の表 (誤り訂正の block 構成、alignment の位置) を version 20 まで持つ。各行は、layout の codeword 数の一致 (tests/qr.test.ts) と、通常の QR を全 version・EC で作って外部の読み取り器で読むこと (zxing-cpp・jsQR・zbar・OpenCV Aruco が 40 枚すべて読めた) で確かめた
- 4 隅 QR に使う version は、alignment の位置が 90 度回転で自分に重なるものだけ: 2-14、17、20
  - 15、18: 回した alignment が 2 module ずれて重なり、値が食い違う (M の同じ cell を 2 つの frame が別の値に固定する)
  - 16、19: 4 module ずれて、食い違いはしないが、各 frame の alignment の隣に別の frame の alignment が描かれる。読み取り器は予想位置の周り数 module で alignment を探す (zbar は 4 module 以内) ので、取り違えの元になる
- version の自動選択 (DR-0007) は 2 から 20 までの使える version を順に試す

## Alternatives Considered

- version 10 で止める: 5-25 byte の内容に margin を残せない (version 10 の margin 1 は 8 byte、2 は 3 byte)
- 15、16、18、19 で、揃わない alignment を描かずに空ける: frame が自分の alignment を持たない (読み取り器が alignment で座標を補正できない) ので、大きい version ほど撮影のゆがみに弱くなる。使える version が 1 つ飛ぶだけなので除いた
- version 21 以上: 4 frame の連立方程式が大きくなり、1 回の探索が数十秒を超える (version 17 で 10-30 秒)。5-25 byte の内容は version 17 の margin 2 で入る

## Consequences

- 探索の時間は version とともに増える: version 14 で 1 回 1-2 秒、17 で 10-30 秒、20 で 7-9 秒 (17 は 1 frame が 11 block、20 は 16 block で、block が多いと解きやすくなる組み合わせがある)
- version 10 以上は byte モードの文字数が 16 bit になる (表の範囲内は 10-26 の値)
- 使える version の一覧は src/quad/geometry.ts の `QUAD_VERSIONS` が表から計算する

## 関連

- DR-0001 (隠す範囲)
- DR-0007 (version と margin の選び方)
- docs/findings/2026-11-27-cover-size.md
