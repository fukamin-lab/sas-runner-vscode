# SAS Runner 操作ガイド（0.4.0）

## 導入・更新・戻し方

拡張IDは local-dev.sas-runner-vscode。VS Code Desktopの「Install from VSIX」で sas-runner-vscode-0.4.0.vsix を導入し、Reload Windowを実行します。新しい版に更新する場合も同じIDです。前の版へ戻す場合は保存してある以前のVSIXを同じ操作で導入してください。認証情報やPython設定を消す必要はありません。

試験用の導入は普段のprofileと分離します。CLIを使う場合の例:

~~~powershell
code --user-data-dir C:\path\to\trial-user --extensions-dir C:\path\to\trial-extensions --install-extension C:\path\to\sas-runner-vscode-0.4.0.vsix
~~~

削除はそのprofileのExtensionsからSAS RunnerだけをUninstallします。通常profileへの導入は最終確認後に本人が行ってください。

## 設定確認

「SAS Runner: 設定を開く (Open Settings)」で必要な設定を指定します。設定は対象SAS文書のURIから解決するので、multi-rootでは各folderに別設定を置けます。folderなしでもユーザー設定を利用できます。

| 設定 | 用途 |
|---|---|
| pythonPath | SASPyを導入したPythonの実行file。明示指定が壊れていても他の環境へ切り替えません |
| cfgname | SASPy設定名。複数ある場合は明示が必要 |
| cfgfile | 信頼できる設定fileの絶対path。空ならSASPy install場所、次にホームの .config/saspy を探索 |
| runnerPath | 空なら同梱runner。互換runnerでもJSON契約は厳格に検証 |
| encoding | fileの文字コード（既定utf-8）。BOMは先頭だけ除去。cp932は明示 |
| results | TEXT（推奨）／HTML（ソーステキストとして表示） |
| failOnWarning | trueならWARNINGも終了コード1 |
| autoSaveBeforeRun | trueなら保存完了後に実行。falseのdirty文書は拒否 |
| timeoutSeconds | 全体の時間上限。既定180秒、1〜86400 |
| extraArgs | 互換用。cfgname、cfgfile、encoding、submit-timeoutだけを各1回。専用設定との重複は不可 |

Pythonはisolated mode (-I)で起動します。PYTHONPATH、CWD、PythonユーザーsiteをSASPyの探索に使いません。SASPyは選択したPython環境またはvenvに導入してください。設定fileはリテラルと先に定義した定数の代入に対応し、import、関数呼出、任意の動的コードは拒否します。cfgfileはSASPy接続時にPython設定として読み込むため、信頼できるものだけを指定します。

「設定を確認 (Check Setup)」はPython、SASPy import、設定名、Java、認証entryとJARの存在を別々に示します。資格情報の値は表示しません。実SAS接続は未実施です。表示するpathはローカル診断用なので、共有前に内容を確認してください。

## file実行と選択実行

SAS fileを開いて「ファイルを実行 (Run Current File)」。保存取消や失敗なら実行しません。「選択範囲を実行 (Run Selection)」は画面上の1つの選択範囲をUTF-8 stdinで送ります。空選択・複数選択を連結して実行することはありません。

**毎回新しいセッションです。** 1回目の選択実行で作ったWORKデータを2回目から参照できません。必要なDATA/PROC/マクロ定義を同じ選択に含めます。[日本語の選択例](../programs/selection-example.sas)は全体を選択してください。

ローカルPCのfile pathとSASサーバー上のpathは別です。SAS OnDemandからC:\等を直接読み込めません。小さな合成例はdatalines等を使い、大きなデータ転送はこの製品の範囲外です。

## 状態・元ログ・結果

下部のSASステータスとOutputで確認します。「接続・実行中」は両段階をまとめた状態で、割合や接続完了を推測表示しません。

| 状態 | 意味・次の操作 |
|---|---|
| 成功 | SAS ERRORなし、失敗条件なし、endsasが例外なく戻り、所有Javaプロセスの終了コード0を確認 |
| 警告あり | WARNINGあり。元ログを確認 |
| 失敗 | SAS ERROR、入力、設定、protocol等。原因と詳細を確認 |
| 停止要求中 | 所有するローカルprocess treeへ停止を要求 |
| タイムアウト・停止確認不能 | 時間上限。SAS側の処理停止は未確認 |
| 停止確認不能 | 後始末失敗・停止要求等。SAS側の状態を確認するまで再実行しない |

「元ログを開く (Show Log)」「結果を開く (Show Results)」は読み取り専用です。取得した改行・空白・文字化けを含む内容を保持します。取得前にSASPy等で失われたbytesを復元する機能ではありません。HTMLはテキストなのでscriptや外部通信を実行しません。

通常終了でもリモートSASの停止状態を別経路で照会しているわけではありません。後始末のJSONにはこの区別を記録します。強制停止・異常終了時はリモート停止を不明として再実行前に確認を求めます。

保持は直近3件・メモリのみです。各結果にRun ID、開始・終了時刻、対象、内容hashと文書versionを関連付けます。表示要約が128 Ki文字を超える場合は省略を明示し、元ログ／結果で全文を確認できます。stdout+stderrが16 MiBを超える場合は取得を中断して失敗とし、完全な結果は保持できません。

実行中に編集・closeされた文書や、読込内容hashが違う文書に古いProblemsを付けません。タブ切替だけなら元のfileへ診断します。SASログ内の行番号はソース行とは限らず、Problemsはfile全体に対する診断です。診断のRun IDから元ログを開けます。

## 停止

「SAS Runner: 停止 (Stop)」を実行します。名前によるPython/Javaの一括終了はしません。SAS側の停止を確認できない場合、次の実行前にその確認を求めます。自動再送や自動再実行はありません。ローカル終了がリモートの更新処理や課金等の取消しを保証するものではありません。

## 困ったとき

- Python/SASPy不足: pythonPathが目的のPythonか確認し、そのPythonにSASPyを導入します。
- cfgname不足: doctorに出る設定候補から承認済みの設定を指定します。複数の候補から勝手に選びません。
- Java/JAR不足: 実効Javaのpathと公式配布物を確認。[セットアップ](SASPY_ONDEMAND_SETUP.md)へ。
- 認証不足: ホームのauthinfoに選んだ設定のentryがあるか確認。値をこの拡張やチャットへ貼らないでください。
- 接続失敗: 接続先、ネットワーク、資格情報を確認。失敗後は状態を確認して手動で再実行します。
- decode失敗: 元fileの文字コードを確認してencodingを明示。自動変換はしません。
- ログ形式不一致: TEXTログが必要です。英語／日本語以外は未検証。HTML色付きログを成功判定には使いません。
- 未信頼／remote: 信頼済みのローカルWindows x64環境が対象です。信頼確認や会社の制限を回避しないでください。

他者に状況を伝える場合は、拡張・Python・SASPy・Javaのversion、失敗段階、Run IDを最初に確認してください。raw log／ソース／結果には機密が含まれ得ます。この製品は自動送信せず、すべての秘密を自動除去できるとも保証しません。

## 受入の3シナリオ

1. example.sasで正常実行し、元ログと結果を開く。
2. intentional-error.sasで失敗になり、ERRORから元ログを確認できることを見る。
3. selection-example.sasを全選択して実行する。停止操作の手触りは合成の試験用環境で確認する。

失敗した場合は「どのシナリオ、表示状態、Run ID、失敗段階」をまとめて伝えてください。資格情報や業務データの貼付けは不要です。
