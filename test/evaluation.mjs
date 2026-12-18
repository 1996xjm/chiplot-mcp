import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import assert from 'node:assert/strict'
import pkg from '../package.json' with { type: 'json' }
const folder = 'coverage-report/'
const read = (f, optional = false) =>
  optional && !existsSync(folder + f + '.json') ? null : JSON.parse(readFileSync(folder + f + '.json'))
const prev = read('metrics-0.4.12', true),
  cur = read('metrics-' + pkg.version)
const summary = read('summary'),
  compat = read('compatibility'),
  tx = read('transactions')
const { results, rates } = read('natural-language')
const codex = read('codex-' + pkg.version, true),
  embedded = read('embedded-' + pkg.version, true)
const live = read('codex-live-' + pkg.version, true)
const manual = read('manual-' + pkg.version, true)
const ids = read('semantics'),
  registry = read('registry')
const h = (s) =>
  String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
const table = (titles, rows, attr = '') =>
  '<table ' +
  attr +
  '><thead><tr>' +
  titles.map((v) => '<th>' + h(v) + '</th>').join('') +
  '</tr></thead><tbody>' +
  rows.map((row) => '<tr>' + row.map((v) => '<td>' + h(v) + '</td>').join('') + '</tr>').join('') +
  '</tbody></table>'
const counts = (m) => [
  m.version,
  m.instructions.tokens,
  m.list.tokens,
  m.trace[1].response.tokens,
  m.trace.length,
  m.total,
  m.trace.filter((x) => x.image).length,
]
const links = [
  'registry',
  'semantics',
  'natural-language',
  'compatibility',
  'transactions',
  'metrics-' + pkg.version,
  'network-' + pkg.version,
  'codex-' + pkg.version,
  'codex-live-' + pkg.version,
  'drawings-' + pkg.version,
  'codex-pilot-' + pkg.version,
  'manual-' + pkg.version,
  'artifacts-' + pkg.version,
  'embedded-' + pkg.version,
  'scaling','agent-comparison','object-scope','context','edit-guard',
]
  .filter((f) => existsSync(folder + f + '.json'))
  .map((f) => '<a href="' + f + '.json">' + f + '</a>')
  .join(' · ')
const report = `<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ChiPlot · 语义与效率</title><style>
body{margin:auto;max-width:1100px;padding:24px;color:#183044;background:#f5f8fa;font:16px/1.65 system-ui}h2{margin-top:36px}table{border-collapse:collapse;background:white;width:100%;font-size:14px}th,td{padding:8px;text-align:left;border-bottom:1px solid #dce6ee;overflow-wrap:anywhere}th{color:white;background:#155760}a{color:#086366}input{font:inherit;padding:6px}details{margin-block:16px}section{overflow:auto}summary{cursor:pointer}</style>
<a href="index.html">← 原生功能覆盖</a> · <a href="agent-behavior.html">对象范围及真实会话复盘</a><h1>ChiPlot · 语义与效率 · ${pkg.version}</h1>
<p>${summary.charts} 种图表 / ${registry.pages.length} 个入口 / ${summary.registered} 个正式入口 / ${summary.gaps} 项缺口。原生能力回归使用内部 v3 测试，复合编辑与调用成本使用公开 SDK。</p>
<h2>原有 12 轮任务</h2><section>${table(['版本', '指令', '工具清单', '首个状态', '调用次数', '累计文本 Token', 'PNG 数'], [prev, cur].filter(Boolean).map(counts))}</section>
<p>使用 o200k_base，文本累计包含指令、工具清单和请求响应。图片与客户端注入的重复说明单列，未计入文本。</p>
<details><summary>逐次调用</summary>${table(
  ['工具', '版本', '毫秒', '输入 Token', '输出 Token', '图片字节'],
  cur.trace.map((t) => [t.name, t.revision, t.ms, t.request.tokens, t.response.tokens, t.image?.bytes]),
)}</details>
<h2>本地语义检索</h2><p>${ids.filter((x) => !x.role).length} 个控件绑定。开发集含常用短语、参与调试的口语表达及需 Agent 判断的任务。另有 125 条单独保留的表达。常用短语取 term 查询，保留集直接用原句。拒写检查验证精确解析器，无法证明模型必然澄清。</p>
${table(
  ['分组', '数量', '首选正确', '前三正确', '误写'],
  Object.entries(rates)
    .filter(([, r]) => r.total)
    .map(([k, r]) => [k, r.total, r.top1, r.top3, r.writes]),
)}
<h2>公开接口与真实会话</h2>
<p>SDK 柱状图事务 ${h(tx.status)}，主图和图层分别回读 ${tx.bindings?.get_controls} 和 ${tx.bindings?.manage_layers} 个控件实例。独立安装结果见验收记录。</p>
${table(
  ['工具或拒绝原因', '语义修改', '版本', '返回 Token'],
  tx.cases.map((c) => [c.name ?? c.rejected, c.ids?.join(', '), c.revision, c.tokens]),
)}
<p>内置浏览器脚本 ${embedded?.log.length ?? '未测'} 次调用。真实会话与脚本分开计量，详见对象范围及真实会话复盘。旧客户端快照缺少 ${h(compat.missing?.join(', ') || '无记录')}。</p>
${table(
  ['早期样本', '任务', '各轮调用数', '结果'],
  (codex?.sessions ?? []).map((s) => [s.id, s.tasks, s.logs.map((l) => l.length).join(' / '), s.outcome]),
)}
${live ? `<h2>Codex Desktop · 本机 ${h(live.port)}</h2>
<p>${h(live.scope)}</p>
<section>${table(['会话', '任务', '轮数', '实际调用', '目标', '工具耗时合计 ms', '结果'],
  live.groups.map(g=>[g.session,g.name,g.rounds.length,g.calls,g.target ?? '—',g.toolMs,g.outcome]))}</section>
${live.groups.map(g=>`<details><summary>${h(g.session)} · ${h(g.name)} · 逐轮记录</summary>${table(
  ['轮次','测试任务','调用','工具耗时 ms','工具顺序（* 为异常或预期拒绝）'],
  g.rounds.map((r,i)=>[i+1,r.task,r.calls,r.toolMs,r.tools.map(t=>t.name+(t.status==='completed'?'':'*')).join(' → ')]),
)}</details>`).join('')}
<ul>${live.notes.map(n=>'<li>'+h(n)+'</li>').join('')}</ul>` : ''}
${manual ? `<h2>macOS 系统窗口</h2><p>内置浏览器由 SDK 驱动，用户操作原生窗口。使用独立工作簿副本。</p>
${table(['测试','窗口次数','结果','核对'],[
  ['选择 Excel 后刷新',manual.picker,'通过','刷新提交到第 '+manual.refreshRevision+' 版'],
  ['自定义目录同名 SVG',manual.confirm,'通过',manual.files.join('、')]
])}` : ''}
<p>${links}</p>
<h2>指令明细</h2><input type="search" placeholder="按指令、目标、分组筛选"><label><input type="checkbox">只看首选未命中</label>
${table(
  ['组别', '测试指令', '目标', '实际候选顺序', '检索结果'],
  results.map((c) => [
    c.split,
    c.instruction,
    c.expected.target,
    c.actual.join(', '),
    c.metric === 'agentOnly'
      ? '待模型测试'
      : c.metric === 'rejectWrite'
        ? '拒写'
        : c.top1
          ? '首选'
          : c.top3
            ? '前三'
            : '未命中',
  ]),
  'id="items"',
)}
<script>const [q,t]=document.querySelectorAll('input');q.oninput=t.onchange=()=>{for(const row of document.querySelectorAll('#items tbody tr'))row.hidden=!row.textContent.toLowerCase().includes(q.value.toLowerCase())||t.checked&&!['前三','未命中'].includes(row.lastChild.textContent)}</script></html>`
writeFileSync(folder + 'evaluation.html', report)
assert.equal(summary.version, pkg.version)
assert.equal(summary.result, 'passed')
assert.equal(tx.status, 'passed')
assert(cur.trace.length <= 15 && cur.total <= 5800 && cur.trace[1].response.tokens <= 400)
assert.equal(results.length, 625)
