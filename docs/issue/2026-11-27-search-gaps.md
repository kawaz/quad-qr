---
title: 探索の取りこぼし (version 7 が解けない、version 2-3 が near で解けない)
status: resolved
close_reason: version 7 は version copy 0 と format copy 0 の衝突 (DR-0003)、version 2-3 は cover 隣の内容 codeword が向かいの frame の format copy 0 に乗ること (DR-0004 の repair で E に入る)。docs/findings/2026-11-27-stage3-4-capacity.md
category: bug
created: 2026-11-27
---

# 探索の取りこぼし (version 7 が解けない、version 2-3 が near で解けない)

`searchQuad` (policy `max`、`--second-copy near`) の実測で、次が解けなかった (docs/findings/2026-11-27-stage1-2-reader-matrix.md)。

- version 7: 1 文字ずつでも解が無い。version 6 は 17 文字ずつ解けるので、version 情報 (18 bit x 2 copy) の方程式か、version 7 の alignment pattern の扱いが疑わしい。`frameEquations` の version 情報の行と、`quadGeometry` が固定する alignment cell を読み、どの方程式で矛盾するか (`SearchResult.conflicts`) から調べる
- version 2・3: 2 つ目の copy を自由にすれば解けるが、near だと内容 1 文字で解けない。数の見積り (各 frame が M に残す方程式 8 x ceil(EC / 2)) では version 3 は数文字入るはず

誤りを置く codeword の選び方が決め打ち (DR-0001) なのが共通の疑い。段階 4 で E を探索するときに合わせて確かめる。

## 結果

- version 7: frame k+1 の version copy 0 が frame k の format copy 0 の 6 cell に重なり、両方を厳密に描ける (EC, mask) が version 7・8・10 に無かった。version copy 0 を自由・copy 1 を near にして 21 byte/frame (DR-0003)
- version 2・3: 隠した隅の直後の内容 codeword が向かいの frame の format copy 0 に乗り、4 frame が同じ format 語だと 2 bit 食い違っていた。repair がこの codeword を E に入れ、version 2 で 1 byte、3 で 4 byte/frame (数え上げの上限どおり)
