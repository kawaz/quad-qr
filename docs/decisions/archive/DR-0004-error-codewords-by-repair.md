# DR-0004: 誤りを置く codeword は、矛盾した行から直す (repair)

- Status: Superseded by DR-0009
- Date: 2026-11-27

## Context

E (誤って読んでよい codeword) の数は block ごとの訂正上限で決まり、Reed-Solomon が MDS なので、frame が M に残す方程式の数は E の中身によらない (8 x (EC 符号語数 - |E|) + 内容の bit 数)。容量の上限は数で決まるが、どの codeword を E に入れるかで連立方程式が矛盾するかどうかが変わる。決め打ちの規則 (隠した隅、次に EC codeword を後ろから) では version 9 で 3 byte しか入らなかった (この DR の数値は、隠す範囲を finder の 8x8 とし白く読まれるとみなした測定。docs/findings/2026-11-27-stage3-4-capacity.md)。

矛盾の大半は、1 つの cell を 2 か所が固定する衝突である。内容 bit と、他 frame の timing (定数)、他 frame の format copy 0、他 frame の内容 bit がぶつかる。複数 block の version では block 0 の codeword が interleave で 2-4 倍広く散らばるので、内容が他 frame の timing 列や内容に届きやすい。

## Decision

`--error-policy max` の E を次の手順で決める。

1. 必須: 隠れた範囲に触れる codeword すべて (DR-0001)。加えて、内容 bit が他 frame の timing (その frame が定数として読む値) と食い違う codeword。値が一致する定数は E に入れない (一致は解く前に確定できる)
2. 残りの枠を、他 frame が固定する cell (info copy・内容) にかかる bit が多い codeword から埋め、残りは EC codeword を後ろから入れる
3. repair: 内容行、次に EC 行を全 frame 分入れ、矛盾した行をその codeword に記録する。2 frame の内容 bit が同じ cell でぶつかった場合は、block の残り枠が多い側に記録する。記録した codeword を E に入れ (block が満杯なら、必須でも記録済みでもない最も圧の低い member と入れ替える)、一度記録した codeword は E から外さない。矛盾が無くなるか、2 回続けて減らなくなるまで繰り返す (既定 8 回)
4. 枝刈り: 内容と EC の方程式の合計が、M の自由 cell から info 行の rank を引いた数を 64 本超えたら、その (EC, mask) の組は解かない

## Alternatives Considered

- 決め打ちの規則だけ (repair 0 回): version 6 は同じ長さで 17 byte まで届くが、version 7-9 は 2-9 byte。比較の実測は findings 2026-11-27-stage3-4-capacity
- 2 の順序を「定数を含む codeword、次に EC を後ろから」にする (tail): repair を併用すれば容量はほぼ同じ。圧の順 (pressure) を既定にした
- 方程式の rank を最も下げる codeword を毎回選ぶ: 候補ごとに解き直すので 1 回あたり数百倍かかる。repair で数え上げの上限付近まで届いたので採らなかった

## Consequences

- repair は局所探索なので、内容の長さに対して単調でない (L で解けて L-1 で解けないことがある)。容量の測定は上向きに走査し、2 回続けて失敗したら止める
- 必須と記録済みの codeword が block の枠を超えると解けない。version 10 (4 block) はこれで数え上げの上限より手前で止まる

## 関連

- DR-0001
- docs/findings/2026-11-27-stage3-4-capacity.md
