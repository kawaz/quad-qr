# DR-0007: 既定は読み取りの余裕を優先する (margin 2 を保てる最小の version、そこで入る最大の margin、最小 bit の segment)

- Status: Active
- Date: 2026-11-27

## Context

想定する使い方は、短い内容 (claude.ai、openai.com、gemini.google.com、x.com のような 5-25 byte の URL 風の文字列) を隠す隅で出し分ける遊びで、長いデータは運ばない。合計容量の最大化は目的でなく、大きく隠されても (DR-0001、辺の 30%) 実機のカメラで確実に読めることを優先する。

隠れた codeword が誤り訂正の枠を使う (version 9 で block あたり 11 のうち 7) ので、余った枠をどう配るかが読みやすさを決める。読み取り器の実測 (docs/findings/2026-11-27-cover-size.md) では、zxing-cpp と zbar は margin 0 でも読むが、OpenCV (Aruco の detector) は margin 0 の version 13-14 で 0/4、margin 1 で 4/4 になる (OpenCV の v7 以上の取り出しが数 codeword を余分に壊す、docs/findings/2026-11-27-stage4-reader-compat.md)。カメラの撮影の誤りにも同じ余裕が要る。

## Decision

**version と margin の選び方** (ライブラリの `generate` と CLI の `generate` で同じ):

1. margin の目標は、指定があればその値、無ければ 2。指定した margin は最低限の値として扱う
2. version を小さい方から試し、目標の margin で入る最初の version を取る。その version で margin を 1 ずつ上げ、入らなくなる手前の margin にする
3. margin の指定が無く、どの version も 2 に届かなければ、margin 1、0 の順にどれかの version で入る最大の margin を取る (version はその中で最小)。指定があって届かなければ失敗を返す
4. `version` を固定した場合は、その version で 2 と 3 の margin の規則だけを使う

`capacity` は測定用なので margin を指定どおり (余裕をその値ちょうど) に使う。

**内容の segment**: 内容を数字・英数字・byte の segment に分け、bit 数が最小になる分け方を取る (mode の切り替えには header がかかるので、短い数字の並びは byte のままにする)。内容は書き換えない。英数字モードは大文字だけなので、URL を大文字で書くと (`HTTPS://CLAUDE.AI`、scheme とホスト名は大文字小文字を区別しない) bit が減るが、それは利用者が決める。help と README で案内する。

## Alternatives Considered

- 入りきる最小の version (margin 0): 最小の模様になるが、OpenCV が読めない version が多く、撮影の誤りの余裕も無い
- margin を最大にする version を全 version から探す: 大きい version ほど margin が増えるので、毎回最大の version (20) になる。模様が細かくなり、撮る距離と解像度の余裕を失う。探索にも 1 回 10 秒前後かかる
- margin の目標を 3 にする: 8-17 byte の内容でも version 17 以上が要る (version 14 の margin 3 は 2 byte)。zxing-cpp と OpenCV Aruco は margin 1 から読めているので、2 で足りると判断した
- 内容を自動で大文字にする: 利用者の指定を変える。path や query は大文字小文字を区別するので、書き換えると別の URL になりうる

## Consequences

- 4 つのサイト名 (claude.ai 他、5-17 byte) は version 14・margin 2 (約 2 秒)、`https://` 付き (13-25 byte) は version 17・margin 2 (約 20 秒) になる
- 目標に届く version が大きいほど探索が遅い (version 14 で 1 回 1-2 秒、17 で 10-30 秒、20 で 7-9 秒)。目標を下げたい場合は `--margin 0` / `--margin 1`
- 「最小の version」は探索が見つけた範囲での最小 (DR-0004 の repair は局所探索)

## 関連

- DR-0001 (隠す範囲)
- DR-0006 (CLI)
- DR-0008 (version の範囲)
- docs/findings/2026-11-27-cover-size.md
