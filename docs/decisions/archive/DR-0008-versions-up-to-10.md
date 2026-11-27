# DR-0008: version は 10 まで扱う

- Status: Superseded by DR-0009
- Date: 2026-11-27

## Context

想定する内容は 5-25 byte の URL 風の文字列で (DR-0007)、指先が隠すのは隅の finder とその周りの version によらない 95 module (DR-0001、R = 1.3)。隠れる codeword の割合は細かい version ほど下がり、version 5 以上で L が使える。実測では、サイト名 4 つ (claude.ai 他) と大文字の `HTTPS://` 付きは version 5、小文字の `https://` 付きは version 8 で margin 2 を保てる。margin 3 でもそれぞれ version 8・9・9 で入る (docs/findings/2026-11-27-cover-disc.md)。

version 11 以上は alignment pattern が増え (14 以上は 4 x 4 の格子)、位置 p と辺 - 1 - p が対にならない version (15、16、18、19) では、4 frame の alignment が M の別の cell に落ちる。

## Decision

- 4 隅 QR の version は 2-10 (`QUAD_MAX_VERSION`、src/quad/geometry.ts)。version 1 は自由 cell が足りず、どの内容も入らない
- ISO/IEC 18004 の表 (誤り訂正の block 構成、alignment の位置) も version 10 まで持つ (src/qr/tables.ts)。使わない行を持つと、確かめていないデータになる。通常の QR の `encode` も 1-10
- version 2-10 の alignment の位置は 90 度回転で自分に重なる (tests/quad.test.ts が検査する)。4 frame の alignment はどれも M の同じ cell に揃う

## Alternatives Considered

- version 20 まで扱い、alignment が揃う version (2-14、17、20) だけを使う: 想定する内容は version 10 以下で margin 3 まで入るので、使う場面が無い。version 11 以上は探索が遅く (1 回数秒から数十秒)、模様も細かくなる。揃わない version を除く規則と、その説明も要らなくなる
- version 9 で止める: version 10 は byte モードの文字数が 16 bit になる以外の差が無く、表も確かめてある。margin 2 でずれへの耐性が最も大きかった (docs/findings/2026-11-27-cover-disc.md) ので残す

## Consequences

- 長い内容 (version 10 の margin 0 で 23 byte/隅を超えるもの) は作れない。失敗の文言で内容を短くするか cover scale を小さくすることを案内する
- 探索は 1 回 1 秒前後に収まる (version 10 で 0.5-1 秒)
- 版を上げて容量を増やす必要が出たら、表を足し、alignment の対称性の検査と読み取り器での確認をやり直す

## 関連

- DR-0001 (隠す範囲)
- DR-0007 (version と margin の選び方)
- docs/findings/2026-11-27-cover-disc.md
