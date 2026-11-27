# Decision Records 一覧

Status は各 DR ファイルの `Status:` 行が正本。

状態は絵文字とラベルだけ。日付・Phase・裁定の内訳は各 DR 本文に書く。

- `💭 提案`: Decision がまだ裁定されていない。実装に着手しない (本文の `Status: Proposed`)
- `✅ 実装済`: Decision の全部に実装エビデンスがある
- `🟡 部分実装`: 一部のみ実装
- `⬜ 未実装`: 裁定済みで設計のみ、実装エビデンスなし (着手してよい)
- `🚧 進行中`: 実装の途中
- `N/A`: 実装対象でない (命名・思想・プロセス等)
- `❌ 撤退`: 撤退判断済

| DR | 状態 | 説明 |
|---|---|---|
| [DR-0001](DR-0001-cover-codewords-to-error-correction.md) | ✅ 実装済 | 隠す範囲は隅から一辺 N module (既定は辺の 30%) の正方形とし、そこに触れる codeword はすべて誤り訂正に任せる |
| [DR-0002](DR-0002-second-format-copy-near.md) | ✅ 実装済 | format (version) 情報の 2 つ目の copy は 3 bit まで違ってよい |
| [DR-0003](DR-0003-version-copy-0-free.md) | ✅ 実装済 | version 情報は copy 0 を自由、copy 1 を 3 bit まで違ってよいにする |
| [DR-0004](DR-0004-error-codewords-by-repair.md) | ✅ 実装済 | 誤りを置く codeword は、矛盾した行から直す (repair) |
| [DR-0005](DR-0005-layers-and-library-interface.md) | ✅ 実装済 | コア・ライブラリ・CLI の 3 層に分け、ライブラリの公開 IF は行列・text・svg までにする |
| [DR-0006](DR-0006-cli-contents-and-output.md) | ✅ 実装済 | CLI は内容を位置引数で受けて隅へ循環割り当てし、出力は形式と出力先を別に選ぶ |
| [DR-0007](DR-0007-robust-defaults.md) | ✅ 実装済 | 既定は読み取りの余裕を優先する (margin 2 を保てる最小の version、そこで入る最大の margin、最小 bit の segment) |
| [DR-0008](DR-0008-versions-up-to-20.md) | ✅ 実装済 | version は 20 まで扱い、4 frame の alignment pattern が同じ cell に揃う version だけを使う |
