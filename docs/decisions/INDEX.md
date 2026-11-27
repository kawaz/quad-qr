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
| [DR-0009](DR-0009-symbol-construction.md) | ✅ 実装済 | 記号の作り方: 指先の円 (finder の対角線の 1.3 倍) に触れる codeword は誤り訂正に任せ、EC は L、4 frame で 1 つの mask、誤りを置く codeword は矛盾から足す、margin 2 以上、byte モード、version 5-9 (既定 9) |
| [DR-0010](DR-0010-interface.md) | ✅ 実装済 | 公開する IF は内容・version・出力形式 (text / svg / json) だけにし、PNG・読み取り器・デコーダは測定用の scripts に置く |

退避した DR: [archive/INDEX.md](archive/INDEX.md)
