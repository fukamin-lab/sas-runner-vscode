# SAS Runner for VS Code 0.4.0

SASプログラムをVS Code、Node CLI、Pythonから同じSASPy runnerで実行する軽量ツールです。SAS本体・ライセンス・接続先・認証情報は含みません。SAS公式製品ではありません。

対象は **Windows 11 x64 / ローカルVS Code Desktop**。元ログと結果を保持し、SAS ERROR、通信・入力・後始末の失敗を分けて表示します。毎回独立セッションのため、WORKデータ・マクロ・オプションは次回へ引き継がれません。保存、起動、設定変更による自動実行はありません。

## 最初の実行まで

1. Python、Java、SASPyと、利用を許可されたSAS IOM接続先を用意します。[SASPy設定手順](docs/SASPY_ONDEMAND_SETUP.md)を確認してください。既存環境を使う場合、設定を作り直す必要はありません。
2. VS Codeの「Extensions → … → Install from VSIX」で、生成した **sas-runner-vscode-0.4.0.vsix** を選びます。拡張IDは従来の local-dev.sas-runner-vscode です。
3. 「SAS Runner: 設定を開く (Open Settings)」で、SASPyを入れた **Python実行fileの絶対path** と **cfgname** を指定します。複数のPythonがある場合は必ず区別してください。cfgfileは必要な場合だけ絶対pathで指定します。資格情報は設定欄に入力しません。
4. 「SAS Runner: 設定を確認 (Check Setup)」で不足項目を確認します。これはローカル確認で、SASへ接続しません。OKでも接続・認証・業務利用許諾の証明にはなりません。
5. [example.sas](programs/example.sas)を開き、「SAS Runner: ファイルを実行 (Run Current File)」を実行します。SAS文書、ローカルfile、信頼済みworkspaceが必要です。
6. Outputの状態を見て「元ログを開く (Show Log)」「結果を開く (Show Results)」へ進みます。成功の通知ポップアップは出しません。

詳細は[操作ガイド](docs/USER_GUIDE.md)。この版の試験結果と未確認事項は開発用の docs/VERIFICATION.md にまとめています（VSIXには含めません）。

## 使える範囲

- file全体、または1つの選択範囲を実行。未保存fileは保存完了を確認してから実行します。自動保存をOFFにしたdirty fileは実行を拒否します。
- 日本語を含むUTF-8／BOM、明示指定したCP932のfileに対応。stdinはUTF-8固定です。推測変換やdecode時の置換はしません。
- 英語と日本語のERROR／WARNING、番号付き診断、継続行を解析し、SASのSYSCCでも異常を確認します。ソース行を特定できないためProblemsはfile単位です。
- 1ウィンドウ1処理。停止・時間上限・後始末失敗を成功と区別します。ローカル子プロセスを停止しても、リモートSASの停止確認は別に必要です。
- 元ログ／listingは改変せず直近3件をメモリで保持。出力全体16 MiB、要約表示128 Ki文字の上限を明示し、自動保存はしません。元ログと結果のコマンドは直近の実行を開きます。
- HTML結果は読み取り専用のテキストとして開きます。HTMLを実行したり外部ブラウザを開いたりしません。

Windows ARM64、macOS、Linux、WSL、SSH、Dev Containers、Web版VS Codeはこの拡張の対象外です。動的なPython設定、Java IOM以外の接続方式、永続セッションはこの版では扱いません。

## CLI / Python

~~~powershell
node bin/sas-runner.js doctor --json --cfgname YOUR_CONFIG
node bin/sas-runner.js run programs/example.sas --json --cfgname YOUR_CONFIG
python python/sas_runner.py run programs/example.sas --json --cfgname YOUR_CONFIG
~~~

Node CLIのPythonはSAS_RUNNER_PYTHONで明示できます。未指定時はPATHのpythonから探し、起動後の設定不足を理由に別のPythonへ切り替えません。拡張でも明示指定が優先です。PATHやJAVA_HOME等の全体設定を書き換えません。

~~~powershell
# このPowerShellプロセスだけに適用。実際のPythonに置き換えます。
$env:SAS_RUNNER_PYTHON = 'C:\path\to\python.exe'
node bin/sas-runner.js run programs/example.sas --json --cfgname YOUR_CONFIG --encoding utf-8 --timeout 180
~~~

runの終了コード: **0=成功、1=SAS ERRORまたはfail-on-warning、2=入力・環境・通信・後始末・protocol失敗**。JSONのokと合わせて確認します。制御可能な失敗はJSONを1回返します。doctorは通常モードが0、--strictでは不足時1（runner障害は2）です。非strictの終了コード0だけで正常と判断しません。--helpは通常のヘルプ文字列です。

stdinの日本語は送信元もUTF-8である必要があります。Windows PowerShell 5.1の既定pipeはrunnerに届く前に文字を失うことがあるため、日本語はUTF-8 fileかVS Code選択実行を推奨します。PowerShell 7でpipeを使う場合も送信側の文字コードを確認してください。

## 開発とVSIX生成

~~~powershell
npm ci --ignore-scripts
npm run check
npm run package
npm run test:extension
~~~

パッケージは dist/sas-runner-vscode-0.4.0.vsix に生成します。npm testは外部SASに接続しません。test:extensionは普段のVS Codeと別のuser-data-dir／extensions-dirを作り、生成VSIXを導入して試験します。

VSIX生成用にVSCE 4.0.0を固定採用しています（Microsoft、MIT）。lockfileで推移依存も固定し、実行時依存は0です。Extension Host試験はインストール済みVS Codeの標準CLIから起動し、Workspace Trustとsandboxを維持します。開発用Nodeは22以上が必要です。Java／SASPy／SAS資格情報／第三者JAR／開発ログはVSIXに入りません。[VSIXの標準導入方法](https://code.visualstudio.com/api/working-with-extensions/publishing-extension#packaging-extensions)

## 利用条件

SAS OnDemand for Academicsは[教育・学習向けのサービス](https://www.sas.com/en_us/software/on-demand-for-academics.html)です。接続成功を業務利用許可とみなしません。会社データの利用には端末規程、外部送信規程、SAS契約と承認済み接続先の確認が必要です。試験は合成データだけで行います。

[SAS公式VS Code拡張](https://sassoftware.github.io/vscode-sas-extension/)とは役割が異なり、この製品は共有CLI／Python coreを使う軽量runnerです。同じsas language IDを使いますが、command IDはsasRunner.*で、既定keybindingは追加していません。公式拡張との同時動作は未確認です。
