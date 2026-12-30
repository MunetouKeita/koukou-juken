# 高校入試ノート

高校入試の勉強用の静的サイトです。

- `content/subjects.json` に1行足すと科目が増えます。
- `content/<科目>/index.json` に単元と問題の一覧を書きます。
- `content/plan.json` に、試験ごとの進める順番を書きます(`main`=本筋、`side`=早めに進める分)。
- 問題は `common`(共通)・`a`(私立A)・`b`(私立B)・`koritsu`(公立)・`note`(まとめ)に分けています。
- 試験日は端末に保存します。このリポジトリには書きません。
- 問題は1題1ファイルのJSONです。
- `node tools/check.mjs` で問題データを点検できます。
- 手元で見るとき: `python -m http.server 8765 --bind 127.0.0.1`

古文の本文の出典とライセンスは `about.html` にあります。
