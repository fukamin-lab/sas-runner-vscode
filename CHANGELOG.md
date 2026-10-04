# Changelog

## 0.4.0 — 2026-10-05

- 番号付き／日本語SAS診断、継続行とSYSCCを確認。入力・設定・通信・後始末の失敗をJSON／終了コードに反映。
- UTF-8 stdin、BOM、明示CP932、型と件数が一致する厳格な結果契約。壊れた明示Pythonを別環境で代替しない。
- 元ログ・listingの行や空白を削除しない。以前の「文字化け行を消す」テストを情報保全の回帰テストへ変更。
- 1ウィンドウ1処理、保存成否確認、停止・時間上限、文書version/hashで古い診断を抑止。
- 信頼済みローカルWindows x64に限定。設定はresource URIで解決し、doctorはローカル前提と実接続未確認を分離。
- VSCEを固定。VSIXはallowlistで生成し、第三者JARと個人・開発用ファイルを除外。Extension Host試験は標準CLIでtrustとsandboxを維持。
- 互換変更: dirty文書の自動保存OFF時は拒否。noisy JSONは拒否。動的SASPy設定とJava IOM以外は未対応。最低Python 3.10、実行全体は既定180秒。

## 0.3.0

- Shared SASPy runner、Node CLI、VS Code file／選択実行の初期版。
