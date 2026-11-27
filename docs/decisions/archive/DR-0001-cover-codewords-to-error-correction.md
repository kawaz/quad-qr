# DR-0001: 隠す範囲は隅の finder の中心を中心とする円 (直径は finder の対角線の R 倍) とし、そこに触れる codeword はすべて誤り訂正に任せる

- Status: Superseded by DR-0009
- Date: 2026-11-27

## Context

読む人は 1 つの隅の finder の四角を指先で隠す。隠れる範囲は指先の大きさで決まり、狙うのは finder (version によらず 7x7 module) なので、QR 全体の大きさではなく finder に対する大きさで表せる。細かい QR (version 10 は 57 module 四方) では隅の近くだけが隠れる。指先の形は円に近く、指の下は白とは限らない (肌色・影・指の輪郭で値は決まらない)。

隠れた範囲は frame の配置順の先頭にあたる。隠れた cell を方程式で縛ると、読み取り器がそこに見る値を仮定することになる。

## Decision

- **隠す範囲**: frame の右下 (M では隠す隅) の finder の中心 (隅から縦横 3.5 module) を中心とする閉じた円盤で、直径は finder の対角線 7√2 (約 9.9 module) の R 倍。円に少しでも触れる module (縁が掠るだけのものも) を隠れた cell とする。R の既定は 1.3 (直径 12.9、半径 6.4 module、95 module が隠れる)。隠れた cell は隅からの相対位置で決まるので、どの version・どの frame でも同じ 95 module になる
  - R の下限は 1 (finder 全体が隠れる最小の円。R = 1 で 74 module、separator の内側の角が縁に接するので finder と separator の 8x8 は全部隠れる)
  - R の上限は version ごとに、円が frame の他の finder・timing・format / version 情報に触れる手前 (version 2 で 2.52、version 10 で 8.99 まで)。既定の 1.3 はどの version でも収まる
  - ライブラリは `coverScale`、CLI は `--cover-scale R`。隠す範囲を決める公開 option はこの 1 つ
- **隠れた cell の集合は任意の形を受け取る**: コアは隠れた cell を「隅からの相対位置の集合」(`CoverArea`、src/quad/geometry.ts) で受け、円 (`discCover(R)`) はその 1 つ。測定と探索のテストでは finder と separator の 8x8 (`squareCover(8)`) も使う。集合は隅の finder を全部含み、frame の data・remainder・隅の alignment pattern だけに触れること (`quadGeometry` が検査し、外れれば `RangeError`)
- **隠れた cell の値は仮定しない**: 隠れた範囲に 1 bit でも触れる codeword (data も EC も) は、frame k では全部「読み違えてよい codeword の集合 E」に入れる。E の data codeword は真の値を新しい未知数にし (Reed-Solomon が直す)、E の EC codeword は方程式を立てない。これで frame k の方程式は隠れた cell を 1 つも読まない (読むと model が例外を投げる)。他の frame から見れば隠れた cell は普通の M の cell で、その frame の方程式に縛られる
- **E の大きさ**: block ごとに floor(EC 符号語数 / 2) - margin まで。隠れた codeword が block の枠を超える EC レベルは、探索の前に候補から外す (version 2 は 44 codeword のうち 11 が隠れ、L の枠 5 を超えるので L が使えない)
- **隠れていない separator**: R が 1 より小さい集合 (内部 IF でだけ作れる) で separator の一部が見えていると、frame k はそこを M の finder の白として読む。他 frame の timing と同じく定数として扱い、内容 bit と食い違う codeword は E に入れる (DR-0004 の必須の codeword)
- **隠れた隅の alignment pattern**: version 2 以上の右下の alignment pattern は、どの version でも隅から 6 module の位置に中心があり、内側の 3x3 が M の finder と重なる (finder の輪と値が食い違うので、隠さなくても描けない)。R が 1 以上の円は必ずこれに触れる。円に触れた alignment pattern は、見えている部分も含めてその frame の function pattern として M に固定しない (固定しても読み取りの助けにならず、他の frame がその cell を data や info copy に使える)。R = 1.3 では 5x5 全体が隠れる。他の alignment pattern は上限未満の円に届かず、4 frame で同じ cell に固定する
- E の残りの枠は、frame どうしの要求が同じ cell でぶつかる codeword に使う (選び方は DR-0004)

`--error-policy` は 3 つ: `max` (既定。訂正上限 - margin まで E を使う)、`cover` (隠れた codeword だけを E にする)、`none` (E を空にする。隠れた cell の値を仮定しない限り解が無い)。

コアの model は、隠れた cell を白と仮定する扱い (`fill: "white"`、隠れた内容 bit が白 XOR mask と一致すれば E に入れなくてよい) も持つ。finder の 8x8 を白とみなす段階 3-4 の測定 (scripts/capacity.ts 等) と探索のテストが使う。指先の下を白と仮定する根拠は無いので、ライブラリと CLI の option には出さない。

## Alternatives Considered

- 隠す範囲を辺に比例させる (辺の 30% の正方形): 指先が狙うのは finder で、finder は version によらず 7 module なので、比例させると細かい version ほど finder の何倍もの範囲を隠す前提になる。隠れる codeword が stream の 10-13% に張り付いて L が使えず、5-25 byte の内容に version 14-17 が要った (この前提での測定は docs/findings/2026-11-27-cover-size.md)
- 隅からの正方形で数える: 円に外接する正方形 (R = 1.3 で一辺 10 module、100 module) との差は 5 module で容量はほぼ同じだが、指先の大きさを直径で表せず、R を変えた時に隅の外側の角まで隠れたとみなす分が増える
- 縁が掠るだけの module を数えない (中心が円の中にある module だけ): 掠った module は一部が隠れ、読み取り器がどちらの値に読むか決まらない。数えておけば、どの値に読まれても計画した誤りの数を超えない
- ずれを見込んで円を広げて数える: 指の位置のずれは margin で吸う。margin ごとに読めるずれの量は docs/findings/2026-11-27-cover-disc.md
- 隠す範囲を finder の 8x8 に固定し、白く読まれると仮定する: 指先の下を読み取り器が白以外で読むと、計画した誤りの数を超えうる

## Consequences

- 隠れる codeword (R = 1.3) は version とともに割合が下がる: version 2 で 11/44 (25%)、5 で 11/134 (8.2%)、7 で 12/196 (6.1%)、9 で 12/292 (4.1%)、10 で 12/346 (3.5%)。version 5 以上は L が使え (version 5 は L の 1 block の訂正 13 に隠れる 11)、frame はほぼ L になる。version 2-3 は 1 byte も入らない (どの EC レベルも、隠れた codeword が block の枠を超えるか数え上げで足りない)。version 4 は M で 2 byte (margin 0)
- 4 隅同じ長さの byte の内容で、version 5 の margin 2 は 13 byte/隅、version 8 は 24、version 9 は 32 (docs/findings/2026-11-27-cover-disc.md)
- 隠れた codeword が E の枠を使うので、margin の余地はその残り。読み取りの余裕の取り方は DR-0007
- 隠れた cell は frame k の方程式に入らないので、どの値で読まれても計画した誤りの数を超えない。測定 (src/quad/capacity.ts) は白・黒・2 通りの乱数で塗って自前のデコーダで読み戻して確かめる
- 画像 (CLI の `--covers` と verify) は円盤を画素単位で塗る。塗る画素は隠れた cell の中に収まる (tests/render.test.ts)。円の縁の外の module は見えるので、読み取り器によっては縁の外の模様を隠れた alignment と取り違える (zbar、docs/findings/2026-11-27-cover-disc.md)

## 関連

- DR-0004 (E の残りの選び方)
- DR-0007 (読み取りの余裕を優先する既定)
- docs/findings/2026-11-27-cover-disc.md
- docs/findings/2026-11-27-stage1-2-reader-matrix.md
