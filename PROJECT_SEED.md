# SAS Runner for VS Code Project Seed

## Idea Summary

VS Code、Codex、Claude Code、スクリプトから共通のSASPy runnerを通じてSASプログラムを実行するためのローカル開発ツール。

## Why It Might Matter

SAS実行の接続・ログ解析・JSON結果形式を一箇所に集約し、エディタやAIごとの独自実装を避けられる。

## Target User

SAS OnDemandまたはSAS 9.4環境を既に設定したふかみん。初期対象はローカル開発環境に限定する。

## Observed Pain

VS Code、CLI、AIからSASを実行すると、接続設定、標準出力、エラー解析がそれぞれ異なり、再利用や自動判定が難しい。

## Proposed Solution

`python/sas_runner.py`を実行コアにし、VS Code拡張とNode CLIを薄い利用者として統一する。機械利用ではJSON結果を標準にする。

## Current Assumptions

- SAS、Java、SASPy、SAS OnDemand設定は利用者の既存環境にある。
- `_authinfo`、`.authinfo`、`sascfg_personal.py`などの資格情報はrepo外に置き、Gitへ保存しない。
- 各実行はSASPy sessionを開閉し、外部SAS環境への接続を伴う。

## Decisions

- SAS実行ロジックはPython側に集約し、VS Code拡張は薄いUIに保つ。
- 自動利用では `--json` を必須とし、stdoutをJSONだけにする。
- 変更時は `npm run check` を基本検証とする。

## Open Questions

- ローカルSASとSAS OnDemandの設定差をどこまで吸収するか。
- VS Code diagnosticsの行番号精度を上げる方法。

## Research Needed

- 実SASプロジェクトでのCLI・VS Code双方の利用性。

## Suggested Next Mode

資格情報を露出しないローカルのdoctor／合成SAS検証。実SAS実行や外部設定変更は所有者の明示許可後に進める。
