---
title: 指先の円の縁の外の模様で、読み取り器が隠れた隅を読めないことがある
status: open
category: bug
created: 2026-11-27
---

# 指先の円の縁の外の模様で、読み取り器が隠れた隅を読めないことがある

既定の隠し方 (隅の finder の中心の円、R = 1.3) で作った記号を、その円のとおりに塗っても (ずれなし)、読めない隅が出る (docs/findings/2026-11-27-cover-disc.md)。

- https:// 付き、version 8、margin 2、黒で塗る: zxing-cpp 1/4。同じ記号で、隠れた cell を module 単位で黒く塗ると 4/4、円を R = 1.6 で塗ると 4/4
- サイト名、version 5、margin 2、白で塗る: zbar は右下の隅だけ読めない。module 単位の白塗りと R = 1.5 の円では読める
- ずれなしの合計で zxing-cpp 87-100%、zbar 58-99% (塗り方による)。辺の 30% の正方形で隠した測定では zxing-cpp は全件読めた

計画した誤りの数の範囲では自前のデコーダが読めるので、codeword の誤りではなく、読み取り器の検出の段階の問題と考えられる。R = 1.3 の縁は隠れた隅の alignment pattern の予想位置から 2-3 module の所を通り、読み取り器が alignment を探す範囲に見えている data が入る。そこで alignment を取り違えるという仮説 (未検証)。

## 調べること

- zxing-cpp の detector が選んだ alignment の位置を出して、仮説を確かめる (zxing-wasm の結果の position、または zxing-cpp を直接)
- 確かめられたら、探す範囲に見える cell (frame k から見て隅から 7-10 module) を alignment に見えない値にできるか。その cell は他の frame の separator・format copy・data で、M の自由度で選べる部分は少ない
- iPhone のカメラで同じ現象が出るか (artifacts の phone/)
