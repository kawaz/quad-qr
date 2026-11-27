# ROADMAP

ゴール: 4 隅に finder を置き、隠す隅で読める内容が変わる QR コードを生成するツールを仕上げる。スキーム付きの短い URL (13-25 byte) を隅ごとに出し分け、何も知らない人が指先で隅の finder を隠したとき (finder の中心の円、直径は finder の対角線の約 1.3 倍) にスマホのカメラで安定して読めることを優先する (背景と見積りは docs/research/2026-11-27-approach.md、作り方の判断は docs/decisions/DR-0009-symbol-construction.md)。

## 段階

1. **生成器と測定**: 4 隅 finder の QR を生成し、指先を塗った画像を外部の読み取り器 (zxing-cpp、zbar、OpenCV) で読む。実装済み (docs/findings/2026-11-27-diet-readers.md)
2. **スマホのカメラでの読み取り**: 既定の記号を画面表示・印刷して、iPhone と Android のカメラで 4 隅とも、指で隠して読めるか確かめる
3. **暗い色の指で読めない隅**: 円の縁の外の模様で読み取り器が alignment を取り違える仮説を確かめ、対処する (docs/issue/2026-11-27-disc-rim-alignment.md)
