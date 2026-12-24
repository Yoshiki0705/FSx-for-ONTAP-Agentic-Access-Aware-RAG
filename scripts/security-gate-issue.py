#!/usr/bin/env python3
"""main のセキュリティゲートの結果を、追跡用の Issue 1 件に反映する。

- FAIL: タイトル固定の open な Issue があればコメントを追記し、無ければ作る
- PASS: open な Issue があれば resolved コメントを付けて close する

入力は環境変数（ワークフローの ${{ }} をスクリプト本文に展開しないため）:
  GATE_STATUS      PASS | FAIL
  RUN_URL          実行 URL
  REPORT_PATH      dependency-audit-report.txt（無ければ要約と実行 URL だけ）
  EVENT_NAME       schedule / workflow_dispatch / push
  GH_TOKEN, GH_REPO  gh CLI 用
使用方法: python3 scripts/security-gate-issue.py [--dry-run]
--dry-run は gh を呼ばず、実行する操作を表示する（一覧は ISSUES_JSON で与える）。
"""
from __future__ import annotations

import datetime as dt
import json
import os
import subprocess
import sys

TITLE = '🚨 main のセキュリティゲートが失敗しています'
MARKER = '<!-- security-gate-tracking -->'
SECTIONS = ('### 許容されていない critical / high', '### 許容期限切れ')
MAX_FINDINGS = 6000


def findings(path: str) -> str:
    """レポートから許容外の critical / high と期限切れの節を取り出す。"""
    try:
        lines = open(path, encoding='utf-8').read().splitlines()
    except OSError:
        return ''
    out: list[str] = []
    take = False
    for line in lines:
        if line.startswith('### '):
            take = line.startswith(SECTIONS)
            if take:
                out.append(line)
            continue
        if take and line.startswith('  '):
            out.append(line)
        elif take and not line.strip():
            continue
        elif take:
            take = False
    return '\n'.join(out)[:MAX_FINDINGS]


def now() -> str:
    return dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%d %H:%M UTC')


def body(run_url: str, event: str, report: str, status: str) -> str:
    detail = findings(report)
    if detail:
        block = f'```text\n{detail}\n```'
    else:
        block = ('依存関係の許容外 critical / high は取り出せませんでした。'
                 '静的解析の失敗、またはレポートの欠落です。実行 URL を確認してください。')
    return (f'{MARKER}\n**判定**: {status}\n**日時**: {now()}\n'
            f'**契機**: {event}\n**実行**: {run_url}\n\n{block}\n')


def gh(args: list[str], dry: bool, stdin: str | None = None) -> str:
    if dry:
        print('DRY-RUN gh ' + ' '.join(args))
        if stdin:
            print(stdin)
        return ''
    proc = subprocess.run(['gh', *args], input=stdin, text=True,
                          capture_output=True, check=False)
    if proc.returncode != 0:
        print(proc.stderr, file=sys.stderr)
        raise SystemExit(proc.returncode)
    return proc.stdout


def open_issue(dry: bool) -> int | None:
    if dry:
        listed = json.loads(os.environ.get('ISSUES_JSON', '[]'))
    else:
        listed = json.loads(gh(['issue', 'list', '--state', 'open', '--limit', '100',
                                '--search', f'"{TITLE}" in:title',
                                '--json', 'number,title'], dry) or '[]')
    for issue in listed:
        if issue['title'] == TITLE:
            return int(issue['number'])
    return None


def main() -> int:
    dry = '--dry-run' in sys.argv
    status = os.environ['GATE_STATUS']
    run_url = os.environ['RUN_URL']
    event = os.environ.get('EVENT_NAME', '')
    report = os.environ.get('REPORT_PATH', 'dependency-audit-report.txt')
    number = open_issue(dry)
    if status == 'FAIL':
        text = body(run_url, event, report, status)
        if number is None:
            gh(['issue', 'create', '--title', TITLE, '--body-file', '-'], dry, text)
        else:
            gh(['issue', 'comment', str(number), '--body-file', '-'], dry, text)
    elif status == 'PASS' and number is not None:
        text = f'✅ resolved: ゲートが PASS に戻りました（{now()}）。\n実行: {run_url}\n'
        gh(['issue', 'comment', str(number), '--body-file', '-'], dry, text)
        gh(['issue', 'close', str(number), '--reason', 'completed'], dry)
    else:
        print('追跡用の Issue はありません。何もしません。')
    return 0


if __name__ == '__main__':
    sys.exit(main())
