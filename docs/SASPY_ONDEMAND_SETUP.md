# SASPy / Java IOM の準備

この製品はSASPyのJava IOM設定を利用します。SASの契約・接続先・認証情報を別途用意してください。今回の製品試験は合成データだけを対象にします。

## 依存の選択

この版のPython要求は3.10以上。実際にテストしたversionは docs/VERIFICATION.md に記録します。古い最小versionを安全な推奨版とみなさず、利用先の規程と[SASPy公式資料](https://sassoftware.github.io/saspy/configuration.html)に合わせて保守されるPython／Javaを選んでください。JRE、SASPy、SASはVSIXに含みません。

~~~powershell
C:\path\to\python.exe -m pip install saspy
~~~

グローバル設定の変更は不要です。専用venvを使う場合はそのpython.exeをpythonPathに指定します。isolated modeのため、pip --userで入れたSASPyは見つかりません。Python 3.11と3.14を同一の環境と扱わないでください。

## 既存設定を使う

[SASPy本体の探索順](https://sassoftware.github.io/saspy/configuration.html)にはCWDとPython pathも含まれます。本製品は意図しないコードの実行を避けるため、明示cfgfile、SASPy install directory、ホームの .config/saspy/sascfg_personal.py に限定します。採用したfileをcfgfileとしてSASPyへ明示して実行とdoctorを揃えます。

複数cfgnameがある場合は自動選択しません。doctorの候補と承認済み接続先を照らし合わせ、cfgnameを指定してください。doctorは接続せず、設定をASTで静的に確認します。リテラルまたは前の定数を使った代入に対応し、動的なPython式やautoexecは拒否します。

設定の形（接続先は実際に許可された値に置き換えてください）:

~~~python
SAS_config_names = ['approved']
approved = {
    'java': r'C:\path\to\java.exe',
    'iomhost': 'YOUR_APPROVED_SAS_HOST',
    'iomport': 8591,
    'authkey': 'approved',
    'encoding': 'utf-8',
}
~~~

encodingはSASセッションの実際の文字コードと一致させます。ローカルSAS fileのencoding、stdin UTF-8、JSON UTF-8とは別です。日本語がSASPy到達前に壊れる場合、このrunnerでは復元できません。Javaの文字コード設定を変更する必要があるかは既存接続先で確認してください。

Windowsではホームの _authinfo にentryを置きます。資格情報の値はrepo、拡張設定、command line、ログ共有に含めません。SASPy設定へID/passwordを直書きする方式も推奨しません。IWAはauthinfoを一律必須としませんが、実接続は未確認です。

## JAR

SAS IOMクライアントの配布物は[SAS公式取得先](https://support.sas.com/downloads/package.htm?pid=2494)で条件を確認して取得します。ODAの追加JARは以下です。

- sas.rutil.jar
- sas.rutil.nls.jar
- sastpj.rutil.jar

対象は選択したPythonのSASPy内 java/iomclient です。リポジトリ内のthird_party資産は残していますが、再配布条件を確認できないためVSIXから除外しています。このrepoのMITライセンスは第三者JARの再配布許諾ではありません。

## 段階を分けて確認

~~~powershell
node bin/sas-runner.js doctor --json --strict --cfgname approved
~~~

Python、SASPy、設定、Java、認証entry、JARがすべてokでも、接続はnot_testedです。使用許可を確認した後でexample.sasを実行してください。認証promptは無効にし、接続・実行・終了は既定180秒の上限内で扱います。

SAS OnDemand for Academicsは[教育・学習向け](https://www.sas.com/en_us/software/on-demand-for-academics.html)。会社のデータ送信・業務利用可否は別途の契約と規程で判断します。
