# 0.4.0 監査・検証記録

2026-10-05 JST更新。**実装・Windowsでの自動試験・VSIX導入試験に加え、oda_apで実SASの基本検証も完了。** 本人の「全部試して」の承認を受け、既存3設定を逐次確認しました。oda_us / oda_euは接続段階で失敗し、未対応の環境まで動作確認済みとは扱いません。

## 変更と根拠

| 優先テーマ | 修正前の問題／修正 | 回帰・実機確認 |
|---|---|---|
| P0 成功判定・契約 | 番号付きERROR、空／不正JSON、null終了、後始末失敗を成功へ進めない。Pythonに診断・SYSCCを集約し、Nodeで型・件数・終了コードも照合 | Python診断/lifecycle、Node protocol/process、実Extension Hostエラー/警告 |
| P0 情報保全 | 入力読込失敗もJSON化。UTF-8 stdin、BOM、明示CP932。文字化け行・表の区切り・成功時ログを削除しない | Python入力、Node分割UTF-8/formatter、実画面の日本語・raw listing |
| P0 停止・古い結果 | 一操作に制限、保存成否確認、出力/時間上限、所有process treeだけ停止。リモート停止不明を表示。URI/version/hashとタブcloseで古い診断を抑止 | 実Windows所有外process保護/Job Object、Extension Hostの重複・編集・タブ切替/close・deactivate |
| P1 設定・信頼 | CLIと拡張のPython/Java解決を共通化。明示Pythonの勝手な代替を廃止。設定AST検査、isolated Python、doctorと接続を分離 | CWD/PYTHONPATH混入、設定候補/IWA、実Restricted Mode直接コマンド拒否、実multi-root設定 |
| P1 配布・導線 | ID維持で0.4.0、VSCE固定、allowlist VSIX。Output/read-only editor、合成サンプル、既存ガイド更新 | 実アーカイブ展開・読戻し、隔離導入/再インストール/再起動/削除、連続スクリーンショット |

修正前の回帰はPython 5件中1件PASS・3件FAIL・1件ERROR、Node 2件FAIL。旧formatterの行削除を正解とするテストは、元情報を保持する要件に合わせて置換しました。証拠は `dist/verification/regressions-before-*.txt`。

独立Astraレビューは契約・停止・設定境界に限定してread-onlyで実施。protocol異常後の再実行確認不足、stdin指定の引数順序、SASPy内部で握り潰されるendsas失敗の3件を修正。対象差分の再確認でも未解決指摘なし。親側でも該当回帰を含むテストを実行しています。追加の実Extension Host試験で、タブclose後もVS Codeが文書を保持するケースを検出・修正しました（`tab-close-before.txt`）。

## 検証環境・結果

| 項目 | 実測 |
|---|---|
| OS / CPU | Windows 11 x64、build 26200 |
| VS Code | 1.134.0、commit 110a328ea54b42367b803ec53ee0bf52ef26b419 |
| 宣言する最低VS Code | 1.95.0。最低版での実行は未確認 |
| Node / packaging | Node 22.14.0 / @vscode/vsce 4.0.0、runtime依存0 |
| 自動試験Python | 3.14.7。SASPy未導入をdoctorが正しく報告 |
| 実SAS環境 | Python 3.11.9 / SASPy 5.104.0 / Java 17.0.19 / oda_ap・Java IOM。CLIとインストール済み拡張から実行確認 |

| 実行した確認 | 結果 | 証拠（repoのdist/verification内） |
|---|---|---|
| npm ci --ignore-scripts | PASS、115 packages、audit 0 vulnerabilities | npm-ci.txt |
| npm run check | PASS、JS構文19ファイル、Node 21件、Python 18件、FAIL 0 | check.txt |
| 非strict doctor | 終了0・ok=false。PATH PythonのSASPy不足等を表示。正常環境の証拠には算入しない | check.txt |
| Python 3.11 doctor --strict --cfgname oda_ap | 終了0・前提6項目ok、connection=not_tested | doctor-python311-local.json |
| npm run package / verify-vsix.py | PASS、24ファイル・展開CRC/内容/ID/version検査 | package.txt / vsix.json |
| 最終VSIX実Extension Host | PASS 22件（通常16、再起動3、未信頼multi-root 3）、FAIL 0 | extension-verified.jsonが最終証拠folderを指す |
| 実VSIX操作 | fresh profile導入、0.4.0再インストール、再起動、削除後一覧から消失。全コマンド終了0 | 上記folderのextension-installation.json |
| 実SAS接続候補 | oda_ap PASS、oda_us / oda_eu 接続失敗（終了2）。各設定1回。日本語と42の実listingを読戻し | live-latest.jsonが接続確認の証拠folderを指す |
| 実SAS Extension Host | PASS 6件（導入等3、実SAS3）。選択実行と日本語、同一警告コードの設定差、構文エラー→診断→raw log一致 | live-extension-verified.jsonが証拠folderを指す |
| デモ | 実VS Codeを観察し3枚保存。fake SASPy、SAS未接続 | demo-verified.json / docs/demo |
| git diff --check | PASS。改行変換のGit警告のみ | diff-check.txt |

Extension Hostは生成VSIXのインストール先から本体を読み込み、試験用ハーネスのみ開発拡張として起動。標準CLIの `--extensionTestsPath` を使用し、Workspace Trust / Electron sandboxは無効化していません。VS Code API経由で設定・実行・編集・close・deactivateを試験しています。通常の22件はSAS通信だけをfakeへ置換し、Node/Pythonの起動・UTF-8・JSON・UIは実経路。追加6件はfakeBackend=false、同梱runnerから実SASへ接続しました。

保存取消/保存例外・remote拒否はVS Code境界のunit test。実Extension Hostではdirty保存成功、autoSave OFFの拒否、ユーザー入力によるraw editorの編集拒否を確認。reloadの代わりに本体deactivateを実際の読込モジュールで呼び、別プロセス起動で再起動を確認しています。OSによる強制終了や、すべてのremote環境を実機試験したものではありません。

途中の失敗記録も残しています。Windowsパスの大文字小文字により別moduleを読むdeactivateテストを修正し、WorkspaceEditとユーザー入力の違いを区別しました。1 byteごとのタイマーで試験自体が時間切れになるfixtureは、日本語文字の途中を3chunkに分割する試験へ修正。これらを最終FAILに混ぜたり、実SASの証明に使ったりしていません。

## 成果物と再現

- branch: `codex/productization-0.4.0`
- 検証開始時のbase: `4c583543293124aec310a355bf3e30c1c8218d7f`。0.4.0の実装・検証をこのbaseに追加。Marketplaceへの公開は行っていません。
- VSIX: `dist/sas-runner-vscode-0.4.0.vsix`、41,543 bytes、ID `local-dev.sas-runner-vscode`
- SHA-256: `de53ce1050e6cd54ef14c4236f4c4e81e58172959e4d39c30aadd5750b746256`
- 実装: python/sas_runner.py、bin、src。検証: scripts、tests、package-lock.json。説明: README、既存docs、CHANGELOG。
- 元からのAGENTS.md変更とCLAUDE.md削除を保全。AGENTS.md SHA-256は開始時と同じ `F8A87F77E6FE1EB12419897EFB5D60D7D45F08E79C6AF5B04E387A4525572C9C`。

~~~powershell
npm ci --ignore-scripts
npm run check
npm run package
python scripts/verify-vsix.py dist/sas-runner-vscode-0.4.0.vsix
npm run test:extension
~~~

この端末のnpm.ps1経由ではnested nodeが見つからない既存環境問題があったため、実際のnpm呼出は以下を使いました。全体PATH・npm設定は変更していません。

~~~powershell
& 'C:\Program Files\nodejs\node.exe' 'C:\Program Files\nodejs\node_modules\npm\bin\npm-cli.js' run check
~~~

試験は新規user-data-dir/extensions-dirをOS一時領域に作ります。通常profileへの導入や上書きはしません。作成記録、絶対path、中身、reparse pointと残存processを確認してから、本taskの試験用folderだけを通常削除しました。証拠と納品VSIXは保存対象です（cleanup-results.json）。

VSIXはallowlistの24ファイルを実際に展開して読戻し、authinfo・個人設定・JAR・raw log・テスト秘密値・agents/workspace識別情報・node_modules・別VSIXを含めていません。第三者JARの再配布権は未確認のため除外し、既存資産は変更していません。導入/戻し方は[操作ガイド](USER_GUIDE.md)を参照。

## デモ（fake SASPy / 実SAS未接続）

[1. 成功表示](demo/01-success-fake.png) → [2. 日本語・表・置換文字を保持した元結果](demo/02-listing-fake.png) → [3. 意図的エラー・失敗表示](demo/03-error-fake.png)。実VS Code画面を取得・目視確認して保存しました。架空画面の生成や編集はしていません。対象ウィンドウにはユーザー名・個人path・資格情報が表示されていないことを確認しました。

## 残る確認と受入

- **実SASの承認待ちは解消**。2026-10-05 08:09〜08:13 JSTに、既存3設定を各1回、その後oda_apの実拡張試験を3回実施。計6接続試行のうち4回実行完了、2回接続段階で失敗。小さな合成データだけを用い、並列接続・自動再送・認証情報/通常profile/既存接続設定の書換えはなし。
- **oda_apの実測**: 正常例は終了0、日本語と42を保持。選択範囲外の不正コードは送られず、送信hashが選択内容と一致。同一のSAS警告（未定義変数のDROP、SYSCC=4）は既定で終了0、failOnWarning=trueで終了1。意図的な構文エラーはERROR 22-322、SYSCC=1012、終了1となり、Problemsと取得済み元ログが一致。全4実行で所有Javaの終了コード0も確認。
- **oda_us / oda_euは接続失敗のまま**。Python/Java/設定/認証entry/JARのローカル前提は両方PASSですが、実接続でSASIOConnectionTerminated。認証・ネットワーク・接続先側のどれが原因かは確定していません。失敗後、oda_apで実拡張から実行できることを確認。これをUS/EU自体の復旧とは扱いません。
- **SKIP: 最低VS Code 1.95、旧0.3.0からの版間更新、公式SAS拡張との共存**。実測は1.134.0、0.4.0同版の再インストール。Windows ARM64/macOS/Linux/WSL/SSH/Containers/Webは対象外として拒否する設計。
- 接続後もJava正常終了だけでリモートの停止を別経路で証明したとは扱いません。停止負荷試験はfakeに限定。業務利用は端末規程・データ送信規程・SAS契約・承認済み接続先が別途必要。

この環境ではcfgname=oda_apと、SASPyを導入済みのPython 3.11を使用します。Ownerに接続先選びや原因調査をお願いする必要はなくなりました。最終受入は[3シナリオ](USER_GUIDE.md#受入の3シナリオ)（安全な正常例、ERROR→元ログ、選択/停止の使い勝手）。問題時はシナリオ・表示状態・Run ID・失敗段階を一度に返し、秘密や業務データを貼る必要はありません。

実SAS Extension Hostの再現は、承認済み接続先だけを明示して以下を実行します。通常のnpm test / test:extensionは引き続き外部SASへ接続しません。

~~~powershell
node scripts/test-extension.js --live-config oda_ap --live-python C:\path\to\saspy-python.exe
~~~

最終点検: 失敗を成功扱いしないことは契約/異常系と実SAS・実UI、情報非欠落はraw文字列一致と画面、導入説明は隔離VSIXと不足Python試験で確認。新規PCでの依存導入・本人の操作感・リモート強制停止の独立確認は未確認として残します。

適用した共通手順: fukamin-lab/agent-skills @ dcc806700eae98342985b0b97c0fc278b02de64e の common-policy、fukamin-change-review、assess-oss-adoption、deliver-local-artifacts。手順の常設コピーは作っていません。
