# DR-0003: version 情報は copy 0 を自由、copy 1 を 3 bit まで違ってよいにする

- Status: Superseded by DR-0009
- Date: 2026-11-27

## Context

version 7 以上の frame は version 情報 (18 bit) を 2 か所に持つ。4 隅 QR では frame k+1 の copy 0 (右上 finder の左) が frame k の format copy 0 の 6 cell に、frame k-1 の copy 1 (左下 finder の上) が別の 6 cell に重なる。format copy 0 と version copy 0 を両方厳密に描くと、その 6 cell で format 語と version 語が一致する (EC, mask) が version 7・8・10 には無く、version 9 は H / mask 7 だけになる。version 7 が 1 byte も解けなかったのはこのため。

読み取り器は version 情報をどちらか一方の copy から読めればよい。標準 QR の片方の copy を 9 bit 壊しても zxing-cpp・jsQR・zbar・OpenCV は読み、両方壊すと zxing-cpp・jsQR・zbar が読めない (findings 2026-11-27-stage3-4-capacity)。

## Decision

version copy 0 は描かずに他 frame に任せ、copy 1 は 3 bit まで違ってよい柔らかい方程式にする (`--version-copies free,near`、既定)。解いた後、自由にした copy が他の version 語 (や format 語) に 3 bit 以内で読めてしまわないか検査し、読めるなら自由な cell を引き直す (16 回まで)。

## Alternatives Considered

- 両方 near (`near,near`): 解はあるが、version 9 で L が使えず (info 行だけで矛盾)、同じ長さの最大が v9 で 10 byte に落ちる。copy が 2 つ残る分、M の cell も 48 本多く使う
- copy 0 near・copy 1 free (`near,free`): version 10 で L が使えない
- format copy 0 を near にして衝突を format 側で吸う: zxing-cpp が読めなくなる組み合わせがある (DR-0002)

## Consequences

- version 7 以上は version 情報の copy が 1 つしか正しくない。どちらの copy を先に読む読み取り器でも、もう一方で読み直せることを前提にしている。iPhone のカメラ等で確かめるまで、この前提は 4 種の読み取り器の実測だけに基づく
- 自由にした copy の検査は自前で持つ語の一覧 (version 7-40、format 32 語) に対する距離で行う

## 関連

- DR-0002
- docs/findings/2026-11-27-stage3-4-capacity.md
