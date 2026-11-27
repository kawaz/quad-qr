# DR-0009: 記号の作り方 (指先の円、EC は L、1 つの mask、誤りを置く codeword は矛盾から足す、version 9)

- Status: Active
- Date: 2026-11-27

## Context

何も知らない一般の人が、スマホのカメラで読み、指先で 1 つの隅の finder を隠して別の内容を読ませて遊ぶ。内容はスキーム付き・通常の大文字小文字の短い URL (`https://claude.ai`、`https://gemini.google.com` = 25 byte 等)。利用者は設定を変えない。目標は「指先で 1 隅を隠したとき、スマホのカメラで安定して読める」ことで、容量の最大化や厳密な最適は目標でない。

4 隅 QR は 1 つの行列 M を 4 向きに読む。frame k (M を k 回右に回したもの) は右下の隅を指で隠され、残る 3 つの finder で通常の QR として読まれる。4 frame の条件は GF(2) の連立一次方程式になる (src/quad/model.ts)。隠れた cell は値が決まらない (肌・影・指の輪郭) ので、そこに触れる codeword は誤り訂正に任せる。4 frame の要求が同じ cell でぶつかる codeword も誤り訂正に任せる必要がある。

## Decision

各項目は、残す・決め打ちにする理由を測定とともに書く (測定は docs/findings/2026-11-27-diet-readers.md)。

- **指先の円 (決め打ち、公開しない)**: 隠す範囲は隅の finder の中心を中心とする円で、直径は finder の対角線 7√2 の 1.3 倍 (12.9 module)。円に少しでも触れる module (95 個、version によらない) を隠れた cell とし、その値を仮定しない。指先は finder を狙うので QR 全体でなく finder に対する大きさで表す。大きさを変える option は無くす (利用者が指の大きさを測って渡すことはない)
- **隠れた隅の alignment pattern は描かない**: 内側の 3x3 が M の finder と重なり描けないので、frame の function pattern として M に固定せず、他の frame が使う。円はその 5x5 を全部隠す
- **EC は L だけ**: 隠れた codeword (version 9 で block あたり 6) を訂正に任せても余る枠が最も大きい。M は version 5-9 のどれでも対象の内容を解けなかった。EC レベルの組み合わせの探索は無くす
- **4 frame で 1 つの mask、8 通り試して margin の最大を取る**: mask で margin が 0-4 変わる (version 9 の 4 サイトで 3 / - / 4 / 4 / - / 3 / 3 / -)。frame ごとに mask を変える探索は無くす (隣の frame の format copy が重なり、同じ語の方が合う)
- **format 情報**: copy 0 (frame の左上 finder の周り) は厳密、copy 1 は 3 bit まで違ってよい (near)。copy 1 は他の frame の timing と copy 0 に重なる。厳密にすると mask 0 でしか解けない。copy 1 を自由にすると容量は同じだが、zbar・OpenCV が読めない frame が出る。BCH(15,5) の最小距離 7 なので 3 bit 違いは自分の語にだけ復号される
- **version 情報 (version 7 以上)**: copy 0 は描かず他の frame に任せ、copy 1 は near。frame k+1 の copy 0 は frame k の format copy 0 に重なり、両方を厳密に描ける (EC, mask) がほぼ無い。他の組み合わせ (片方厳密、両方 near) は version 8-10 のどれも解けなかった。読み取り器はどちらかの copy が読めれば version を得る。自由にした copy が別の語に 3 bit 以内で読めてしまう場合は、空いた cell を別の乱数で埋め直す (16 回まで)
- **誤りを置く codeword E**: frame ごとに、指先の円に触れる codeword と、内容の bit が他の frame の固定 module (timing 等) と食い違う codeword から始める。内容の行、次に EC の行を 4 frame 交互に入れ、矛盾した行の codeword を E に足して作り直す。E は増えるだけなので、矛盾が無くなる (記号ができる) か、block が「訂正の上限 - MIN_MARGIN」を超える (失敗) まで繰り返す。前の作り方の凝った部分 (圧の順に E を先に埋める、衝突を空きの多い側に付ける、満杯の block で入れ替える、2 回減らなければ止める) は無くす: 対象の 3 組で version 8・9 の margin が前と同じで、読み取りも同じ version なら同等だった。4 frame 交互に入れることは残す: frame ごとに入れると最後の frame に E が偏り、1 つの内容を 4 隅に置くと version 9 で margin 2 に落ちる
- **margin**: 訂正の上限から E を引いた残り (block あたり、frame と block の最小)。指のずれとカメラの誤りを吸う。2 未満の記号は作らない (`MIN_MARGIN`)。ずれ 1 module で margin 0 の記号は読めない隅が多い (前の測定で zxing-cpp 63%)
- **内容は byte モードだけ**: 内容は小文字とスキームを含む普通の URL で、数字・英数字モードの区間はほとんど生じない。数字・英数字・byte の混在の最適化と、それを読む側の実装は無くす
- **version は 5-9、既定 9**: 既定は対象の最長 (25 byte) が余裕込みで入る version 9 (margin 4、margin 2 なら 29 byte/隅)。単純な作り方で 25 byte が入るのは version 9 だけ (version 8 は 20 byte/隅)。version 10 は L が 4 block に分かれ、どの margin でも version 9 より入らない (14 byte/隅) ので扱わない。version 4 以下は margin 2 で 1 byte も入らない。5-8 は短い内容を大きい module で作りたい場合のために残す (version 5 は 13 byte/隅)。表 (ISO/IEC 18004 の誤り訂正 block と alignment の位置) は 5-9 の L だけを持つ。version の自動選択 (margin を保てる最小の version を探し、そこで margin を上げる) は無くす

## Alternatives Considered

- 前の作り方を残す: version 8 に 24 byte/隅、9 に 32 byte/隅入る (単純な作り方より多い)。対象は 25 byte までなので容量の差は使われない。探索の部品 (圧・衝突の付け替え・入れ替え・枝刈り) がコードの大半だった
- version 8 を既定にする (前の既定): 模様が粗い (49 module) が、単純な作り方では 25 byte が入らない。読み取りも、zxing-cpp がずれ 0 で 60% と弱い (version 9 は 83%)
- E を円に触れる codeword だけに固定して 1 回解く: どの version でも矛盾が残り解けない
- 余った訂正の枠を決め打ちの順 (EC を後ろから) で E に詰めて 1 回解く: 同じく解けない

## Consequences

- 対象の 3 組 (4 サイト、2 個、1 個) は version 9・margin 4 で 1 秒未満に作れる (mask 8 通りを試す)
- 読み取り (前の version 8・margin 2 と比べて): zxing-cpp と OpenCV は同等以上、zbar は暗い色の指とずれで下がる (ずれ 1 module で 89% → 73%)。スマホのカメラの読み取り器がどれに近いかは確かめていない
- 30 byte 前後を超える内容は作れない。失敗の文言で内容を短くすることを案内する
- 作り方は E を増やすだけの局所的な手順なので、内容の長さに対して単調でない (L で作れて L - 1 で作れないことがある)。scripts/capacity.ts は上向きに走査して 2 回続けて失敗したら止める

## 関連

- DR-0010 (公開する IF と CLI)
- docs/findings/2026-11-27-diet-readers.md
- docs/research/2026-11-27-approach.md (発想と容量の上限)
