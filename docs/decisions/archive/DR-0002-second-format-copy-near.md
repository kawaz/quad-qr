# DR-0002: format (version) 情報の 2 つ目の copy は 3 bit まで違ってよい

- Status: Superseded by DR-0009
- Date: 2026-11-27

## Context

4 隅 QR では、frame k の 2 つ目の format copy の cell が、隣の frame の 1 つ目の copy、他 frame の timing、data に重なる。2 つとも厳密に描くと version 1-6 のほぼ全部で解が無い。2 つ目を自由にすると解けるが、zbar と OpenCV が読めなくなる。どの読み取り器も、1 つの copy に 3 bit の誤りがあっても読める (findings の耐性表)。

## Decision

1 つ目の copy (frame の左上 finder の周り) は厳密に描く。2 つ目の copy は「3 bit まで違ってよい」柔らかい方程式にする (`--format-copies exact,near`、既定)。BCH(15,5) の最小距離は 7、version 情報の BCH(18,6) は 8 なので、3 bit 違いの copy は自分の語にだけ復号され、他の語とは取り違えない。

探索では (EC, mask) の組を選ぶ段階で、全 frame の固い info 行の後に柔らかい行を入れ、矛盾した行を落とす (copy ごとに 3 本まで)。矛盾は方程式を足しても消えないので、途中の frame でも数え、超えた枝を切る。内容と EC の行はその後に入れる。

## Alternatives Considered

- 2 つとも厳密 (`exact`): version 1-6 でほぼ解が無いので不採用
- 2 つ目を自由 (`free`): zbar・OpenCV が読めない frame が出るので不採用 (比較用に残す)
- 1 つ目も near (`near,near`): zxing-cpp が、2 つの copy にそれぞれ 3 bit の誤りがある標準 QR (version 9-L、10-M) を読めない (findings 2026-11-27-stage3-4-capacity)。容量も増えない

## Consequences

- 隣の frame の copy が重なるので、4 frame が同じ EC・mask を選ぶと 2 つ目の不一致は timing に重なる bit だけになる。実測でも 4 frame は同じ EC・mask に揃った。frame ごとに EC レベルを変える余地は小さい
- 3 bit の余裕を使い切ると format 側に撮影の誤りを吸う余裕がなくなる

## 関連

- DR-0001
- DR-0003 (version 情報の copy)
- docs/findings/2026-11-27-stage1-2-reader-matrix.md
