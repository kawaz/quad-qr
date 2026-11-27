---
title: 指先の円の縁の外の模様で、読み取り器が隠れた隅を読めないことがある
status: open
category: bug
created: 2026-11-27
---

# 指先の円の縁の外の模様で、読み取り器が隠れた隅を読めないことがある

既定の隠し方 (隅の finder の中心の円、R = 1.3) で作った記号を、その円のとおりに塗っても (ずれなし)、読めない隅が出る (docs/findings/2026-11-27-diet-readers.md)。

- version 9・margin 4 (今の既定) の 3 記号を黒か赤で塗ると、zxing-cpp は 12 隅のうち 8 しか読めない。白と肌色は 12/12。version 8・margin 2 では黒・赤で 4/12
- zbar は暗い色で塗って円を 0.5-1 module ずらすと 47-58% に落ちる (version 8 では 78-85%)
- 自前のデコーダは計画した誤りの数の範囲で読めるので、codeword の誤りではなく、読み取り器の検出の段階の問題と考えられる。円の縁は隠れた隅の alignment pattern の予想位置から 2-3 module の所を通り、読み取り器が alignment を探す範囲に見えている data が入る。そこで alignment を取り違えるという仮説 (未検証)

## 調べること

- zxing-cpp の detector が選んだ alignment の位置を出して、仮説を確かめる (zxing-wasm の結果の position、または zxing-cpp を直接)
- 確かめられたら、探す範囲に見える cell (frame k から見て隅から 7-10 module) を alignment に見えない値にできるか。その cell は他の frame の separator・format copy・data で、M の自由度で選べる部分は少ない
- スマホのカメラ (iPhone、Android) で同じ現象が出るか (artifacts の phone/)
