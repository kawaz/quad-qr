# DR-0001: 隠した隅の codeword は誤り訂正に任せ、それ以外を方程式で満たす

- Status: Active
- Date: 2026-11-27

## Context

隠した隅は frame の右下 8x8 で、配置順の先頭にあたる。白く読まれるので、そこの data bit は mask の値に決まる。誤りなし (全 codeword を方程式で満たす) で解くと、message の先頭 codeword が mask の模様になり、version 1-10 のどの mask でも byte・英数字の header にならない (docs/findings/2026-11-27-stage1-2-reader-matrix.md)。

## Decision

各 frame に「読み取り器が誤って読んでよい codeword の集合 E」を持たせる (block ごとに floor(EC 符号語数 / 2) 以下)。E の codeword は方程式から外し、data codeword なら真の値を新しい未知数にする (Reed-Solomon が直す)。E は既定で次の順に選ぶ (policy `max`)。

1. 定数として読まれる bit (隠した隅、他 frame の timing) を含み、内容を運ぶ codeword
2. 同じく定数を含む残りの codeword
3. 容量が余れば EC codeword を block の後ろから

`--margin` で block ごとに使わない余裕を残せる。

## Alternatives Considered

- 誤りなしの定式化: 内容が空でない限り解が無いので不採用。段階 3 では「隠した隅以外を誤りなし」として扱う
- 隠した隅の codeword だけを E にする (policy `forced`): 解けるが、残りの訂正能力を使わない分だけ容量が小さい。比較用に残す

## Consequences

- E を上限まで使うと、印刷・撮影の誤りに回す余裕がなくなる。実機で読むときは `--margin` で余裕を残す
- どの codeword を E に入れるかが容量を決める。今の選び方は決め打ちで、段階 4 で探索に置き換える

## 関連

- docs/findings/2026-11-27-stage1-2-reader-matrix.md
