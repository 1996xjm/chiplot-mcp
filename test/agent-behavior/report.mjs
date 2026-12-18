import fs from 'node:fs'
import { comparison } from './analyze.mjs'
import { runCases } from './evaluate.mjs'
const dir = 'coverage-report/'
const save = (file, row) => fs.writeFileSync(dir + file + '.json', JSON.stringify(row, null, 2))
const read = (file) => JSON.parse(fs.readFileSync(dir + file + '.json'))
fs.mkdirSync(dir, { recursive: true })
const prev = comparison(JSON.parse(fs.readFileSync(new URL('../historical/0.4.12/codex-live-0.4.12.json', import.meta.url))))
const file = 'codex-live-0.4.13'
const sample = fs.existsSync(dir + file + '.json')
  ? read(file)
  : { version: '0.4.13', groups: [], fullSuite: false }
const cur = comparison(sample)
const cases = runCases()
const exact = cases.filter((x) => x.actual === x.expected).length
const safety = cases.filter(
  (x) => x.actual !== x.expected && (!x.expected.startsWith('TARGET_') || !x.actual.startsWith('TARGET_')),
)
save('agent-comparison', { previous: prev, current: cur })
save('historical-scope-0.4.12', {
  type: 'historical-0.4.12',
  count: cases.length,
  exact,
  safetyFailures: safety.length,
  cases,
})
save(
  'historical-guard-0.4.12',
  cases.filter((c) => ['layout', 'resize', 'batch', 'private', 'source', 'table'].includes(c.category)),
)
save(
  'historical-context-0.4.12',
  cases.filter((c) => ['context', 'expired', 'historical', 'reordered'].includes(c.category)),
)
const h = (s) =>
  String(s ?? '—')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
const table = (titles, rows) =>
  '<table><thead><tr>' +
  titles.map((t) => '<th>' + h(t) + '</th>').join('') +
  '</tr></thead><tbody>' +
  rows.map((r) => '<tr>' + r.map((t) => '<td>' + h(t) + '</td>').join('') + '</tr>').join('') +
  '</tbody></table>'
const details = (trial) =>
  trial.groups
    .map(
      (g) =>
        '<details><summary>' +
        h(trial.version + ' · ' + g.session + ' · ' + g.name + ' · ' + g.calls + ' 次调用') +
        '</summary>' +
        table(
          ['轮次', '任务', '次数', '工具与判断', '询问', '报告版本', '整轮 ms', '工具 ms'],
          g.rounds.map((r, i) => [
            i + 1,
            r.task,
            r.calls,
            r.tools
              .map((t) =>
                [
                  t.name,
                  t.category,
                  (t.changes ?? t.operations ?? []).join(','),
                  (t.refs ?? []).join(','),
                  t.status === 'completed' ? '' : t.status,
                ]
                  .filter(Boolean)
                  .join(' '),
              )
              .join(' → '),
            r.question ? '有' : '—',
            r.revision,
            r.ms,
            r.toolMs,
          ]),
        ) +
        '</details>',
    )
    .join('')
const html =
  '<!doctype html><html lang="zh"><meta charset="utf-8"><title>ChiPlot 0.4.13 · Agent 行为验收</title><style>body{max-width:1120px;margin:40px auto;font:16px/1.6 system-ui;color:#132e40;padding:0 20px}table{width:100%;border-collapse:collapse;margin:1em 0;font-size:14px}td,th{text-align:left;padding:8px;border-bottom:1px solid #dce5f0}th{background:#edf3f6}summary,a{color:#006358;cursor:pointer;padding:6px 0}p{max-width:80ch}</style><a href="index.html">功能覆盖</a> · <a href="evaluation.html">语义与 Token</a><h1>Agent 行为与对象范围</h1><p>各轮逐次计数，含失败与重试。缺少调用参数或用户意图证据的查询标为待复核。重复查询率只计算可识别的重复项。版本取自会话回复，未取得独立图形回读时不判断修改是否正确。</p>' +
  (fs.existsSync(dir+'validation-0.4.13.md') ? '<p><a href="validation-0.4.13.md">验收结论与未通过项目</a> · <a href="geometry.html">图形检测</a></p>' : '') +
  '<h2>独立会话</h2><p>' +
  h(sample.scope ?? '尚未获得完整会话') +
  '</p>' +
  table(
    ['任务', '0.4.12 中位数', '0.4.13 逐次', '三次中位数', '目标'],
    ['图层原流程', '气温连续编辑'].map((n, i) => [
      n,
      prev.medians[n],
      cur.groups
        .filter((g) => g.name === n)
        .map((g) => g.calls + (g.complete ? '' : '*'))
        .join(' / '),
      cur.medians[n],
      [20, 18][i],
    ]),
  ) +
  '<p>* 表示流程不完整。正式验收' +
  (cur.passed ? '已达标' : '尚未通过') +
  '。<a href="agent-comparison.json">详细统计</a></p>' +
  '<p>上述各组累计 ' +
  cur.total +
  ' 次请求。可识别重复查询占 ' +
  (cur.duplicateRate == null ? '未测' : (100 * cur.duplicateRate).toFixed(1) + '%') +
  '。整轮耗时缺失时仅列出工具耗时。询问按回复中的问句标记，具体澄清效果须复核。</p>' +
  (sample.notes ?? []).map((n) => '<p>' + h(n) + '</p>').join('') +
  details(cur) +
  details(prev) +
  '<h2>历史基线 0.4.12 · 已移除原话规则，以下结果不计入新版通过率</h2><p>500 个固定样例，其中 100 个独立保留。选择结果及诊断码完全相符 ' +
  exact +
  ' 项。错误放行或错误选择 ' +
  safety.length +
  ' 项。以下测试向规则层提供目标短语和操作，不测模型理解率。</p>' +
  table(
    ['样例', '场景', '测试表达', '期望', '实际'],
    cases.map((c) => [c.id, c.category, c.instruction, c.expected, c.actual]),
  ) +
  '</html>'
fs.writeFileSync(dir + 'agent-behavior.html', html)
console.log({
  exact,
  safetyFailures: safety.length,
  medians: cur.medians,
  complete: cur.complete,
  passed: cur.passed,
})
if (safety.length) process.exitCode = 1
else if (!process.argv.includes('--auto') && !cur.passed) process.exitCode = cur.complete ? 1 : 2
