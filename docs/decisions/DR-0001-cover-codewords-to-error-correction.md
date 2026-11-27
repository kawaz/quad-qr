# DR-0001: 隠す範囲は隅から一辺 N module の正方形とし、そこに触れる codeword はすべて誤り訂正に任せる

- Status: Active
- Date: 2026-11-27

## Context

読む人は指で隅を隠す。実機では隠れる範囲は finder と separator の 8x8 より大きく、version 9 (53 module) で隅から 15-16 module 四方 (辺の約 30%) になり、隅の alignment pattern と周りの data も隠れる。指の下は白とは限らず、肌色・影・指の輪郭で値は決まらない。

隠れた範囲は frame の配置順の先頭にあたる。隠れた cell を方程式で縛ると、読み取り器がそこに見る値を仮定することになる。

## Decision

- **隠す範囲**: frame の右下 (M では隠す隅) から一辺 N module の正方形。N の既定は round(0.3 x 辺)、8 未満なら 8 (version 2: 8、5: 11、9: 16、10: 17、14: 22、20: 29)。N は 8 (finder と separator) 以上、辺 - 9 以下 (それより大きいと frame の他の finder・timing・format 情報に届く)。ライブラリは `coverSize`、CLI は `--cover-size`。指の形は円に近いが、正方形はそれを含むので保守的
- **隠れた cell の値は仮定しない**: 隠れた範囲に 1 bit でも触れる codeword (data も EC も) は、frame k では全部「読み違えてよい codeword の集合 E」に入れる。E の data codeword は真の値を新しい未知数にし (Reed-Solomon が直す)、E の EC codeword は方程式を立てない。これで frame k の方程式は隠れた cell を 1 つも読まない (読むと model が例外を投げる)。他の frame から見れば隠れた cell は普通の M の cell で、その frame の方程式に縛られる
- **E の大きさ**: block ごとに floor(EC 符号語数 / 2) - margin まで。隠れた codeword が block の枠を超える EC レベルは、探索の前に候補から外す (version 9 の L は 16 個が隠れて枠 15 なので使えない)
- **隠れた隅の alignment pattern**: 5x5 が隠す範囲に触れる alignment pattern は、その frame の function pattern として M に固定しない (見えないので固定しても読み取りの助けにならない)。他の frame では、その cell は data か別の function pattern として扱う
- E の残りの枠は、frame どうしの要求が同じ cell でぶつかる codeword に使う (選び方は DR-0004)

探索の調整として、隠れた cell を白と仮定する扱い (`--cover-fill white`) を残す。隠れた内容 bit が白 XOR mask と一致すれば E に入れなくてよい。比較の測定用で、ライブラリの option には出さない。

`--error-policy` は 3 つ: `max` (既定。訂正上限 - margin まで E を使う)、`cover` (隠れた codeword だけを E にする)、`none` (E を空にする。隠れた cell の値を仮定しない限り解が無い)。

## Alternatives Considered

- 隠す範囲を finder の 8x8 に固定し、白く読まれると仮定する: 実機の隠し方 (指で 30% 前後) では、隠れた alignment pattern と data を読み取り器が白以外で読むので、計画した誤りの数を超えうる。比較用の `--cover-size 8 --cover-fill white` で残す
- 円 (四半円) の範囲で数える: 円は正方形に含まれるので、正方形で作れば円でも読める。円で数えると、指の位置がずれた時の余裕がなくなる
- 隠す範囲の既定を module 数で固定する: 表示の大きさに合わせて拡大縮小して見るので、指が隠すのは module 数でなく辺に対する割合で決まる

## Consequences

- 辺の 30% を隠すと、隠れた codeword は version 7-20 で stream の 10-13% になる。L の訂正上限 (codeword の 7-10%) を超えるので、version 6 を除き frame は M になる。M は frame ごとに残す EC の方程式が L より多く、容量は 8x8 を白とみなした場合の 3 分の 1 前後になる (docs/findings/2026-11-27-cover-size.md)
- 隠れた codeword が E の枠を使うので、margin の余地も小さい。読み取りの余裕の取り方は DR-0007
- 隠れた cell は frame k の方程式に入らないので、どの値で読まれても計画した誤りの数を超えない。測定 (src/quad/capacity.ts) は白・黒・2 通りの乱数で塗って自前のデコーダで読み戻して確かめる

## 関連

- DR-0004 (E の残りの選び方)
- DR-0007 (読み取りの余裕を優先する既定)
- docs/findings/2026-11-27-cover-size.md
- docs/findings/2026-11-27-stage1-2-reader-matrix.md
