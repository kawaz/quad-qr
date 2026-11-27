# DR-0001: 隠した隅の codeword は誤り訂正に任せ、それ以外を方程式で満たす

- Status: Active
- Date: 2026-11-27

## Context

隠した隅は frame の右下 8x8 で、配置順の先頭にあたる。白く読まれるので、そこの data bit は mask の値に決まる。誤りなし (全 codeword を方程式で満たす) で解くと、message の先頭 codeword が mask の模様になり、version 1-10 のどの mask でも byte・英数字の header にならない (docs/findings/2026-11-27-stage1-2-reader-matrix.md)。

## Decision

各 frame に「読み取り器が誤って読んでよい codeword の集合 E」を持たせる (block ごとに floor(EC 符号語数 / 2) 以下)。E の codeword は方程式から外し、data codeword なら真の値を新しい未知数にする (Reed-Solomon が直す)。

policy (`--error-policy`) は 3 つ:

- `max` (既定): 訂正上限 - margin まで E を使う。選び方は DR-0004
- `cover`: 隠した隅にかかる codeword だけを E にする (段階 3 の「隠した隅以外は誤りなし」)
- `none`: E を空にする (誤りなしの定式化。内容が空でない限り解が無い)

`--margin` で block ごとに使わない余裕を残せる。

## Alternatives Considered

- 誤りなしの定式化 (`none`): 内容が空でない限り解が無いので既定にしない
- 隠した隅の codeword だけを E にする (`cover`): 他 frame の timing や format にかかる内容 codeword も誤りなしで読む必要があり、version 2-5・10 では 1 byte も入らない (findings 2026-11-27-stage3-4-capacity)。比較用に残す

## Consequences

- E を上限まで使うと、印刷・撮影の誤りに回す余裕がなくなる。実機で読むときは `--margin` で余裕を残す
- どの codeword を E に入れるかが容量を決める (DR-0004)

## 関連

- DR-0004
- docs/findings/2026-11-27-stage1-2-reader-matrix.md
- docs/findings/2026-11-27-stage3-4-capacity.md
