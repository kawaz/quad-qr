# 退避した Decision Records

現役の DR に置き換えられた DR。番号はそのまま。

| DR | タイトル | 置き換え先 |
|---|---|---|
| [DR-0001](DR-0001-cover-codewords-to-error-correction.md) | 隠す範囲は隅の finder の中心を中心とする円 (直径は finder の対角線の R 倍) とし、そこに触れる codeword はすべて誤り訂正に任せる | DR-0009 |
| [DR-0002](DR-0002-second-format-copy-near.md) | format (version) 情報の 2 つ目の copy は 3 bit まで違ってよい | DR-0009 |
| [DR-0003](DR-0003-version-copy-0-free.md) | version 情報は copy 0 を自由、copy 1 を 3 bit まで違ってよいにする | DR-0009 |
| [DR-0004](DR-0004-error-codewords-by-repair.md) | 誤りを置く codeword は、矛盾した行から直す (repair) | DR-0009 |
| [DR-0005](DR-0005-layers-and-library-interface.md) | コア・ライブラリ・CLI の 3 層に分け、ライブラリの公開 IF は行列・text・svg までにする | DR-0010 |
| [DR-0006](DR-0006-cli-contents-and-output.md) | CLI は内容を位置引数で受けて隅へ循環割り当てし、出力は形式と出力先を別に選ぶ | DR-0010 |
| [DR-0007](DR-0007-robust-defaults.md) | 既定は読み取りの余裕を優先する (margin 2 を保てる最小の version、そこで入る最大の margin、最小 bit の segment) | DR-0009 |
| [DR-0008](DR-0008-versions-up-to-10.md) | version は 10 まで扱う | DR-0009 |
