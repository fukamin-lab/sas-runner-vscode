function formatProcessResult(result) {
  const p = result.payload;
  const lines = [];
  if (!p) {
    lines.push('状態: 失敗（結果を確認できません）');
  } else if (p.checks && !p.source) {
    lines.push('設定確認: ' + (p.ok ? 'ローカル前提を確認' : '不足・未確認あり'));
    for (const [name, check] of Object.entries(p.checks)) {
      lines.push(name + ': ' + (check.ok ? 'OK' : '要確認') + '\n' + JSON.stringify(check, null, 2));
    }
    lines.push('実SAS接続: 未確認（doctorは接続しません）');
  } else {
    lines.push('状態: ' + (p.ok ? (p.warning_count ? '警告あり' : '成功') : '失敗'));
    if (p.run_id) lines.push('Run ID: ' + p.run_id);
    if (p.error) lines.push(p.error, p.hint || '');
    if (p.error_count !== undefined) lines.push('ERROR: ' + p.error_count + ' / WARNING: ' + p.warning_count);
    if (p.cleanup) lines.push('後始末: ' + p.cleanup.status);
    if (p.log !== undefined) lines.push('\n[SAS LOG / 取得した元ログ]\n' + p.log);
    if (p.listing !== undefined) lines.push('\n[SAS LISTING / 取得した結果]\n' + p.listing);
  }
  if (result.stderr) lines.push('\n[runner stderr]\n' + result.stderr);
  if (p?.failure_stage === 'protocol' && result.stdout) lines.push('\n[不正なstdout / 成功判定には使用しません]\n' + result.stdout);
  if (result.truncated) lines.push('出力は上限に達して中断されました。保持内容は一部です。');
  return lines.join('\n');
}
module.exports = { formatProcessResult };
