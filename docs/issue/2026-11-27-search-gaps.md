---
title: 探索の取りこぼし (version 7 が解けない、version 2-3 が near で解けない)
status: open
category: bug
created: 2026-11-27
---

# 探索の取りこぼし (version 7 が解けない、version 2-3 が near で解けない)

`searchQuad` (policy `max`、`--second-copy near`) の実測で、次が解けなかった (docs/findings/2026-11-27-stage1-2-reader-matrix.md)。

- version 7: 1 文字ずつでも解が無い。version 6 は 17 文字ずつ解けるので、version 情報 (18 bit x 2 copy) の方程式か、version 7 の alignment pattern の扱いが疑わしい。`frameEquations` の version 情報の行と、`quadGeometry` が固定する alignment cell を読み、どの方程式で矛盾するか (`SearchResult.conflicts`) から調べる
- version 2・3: 2 つ目の copy を自由にすれば解けるが、near だと内容 1 文字で解けない。数の見積り (各 frame が M に残す方程式 8 x ceil(EC / 2)) では version 3 は数文字入るはず

誤りを置く codeword の選び方が決め打ち (DR-0001) なのが共通の疑い。段階 4 で E を探索するときに合わせて確かめる。
