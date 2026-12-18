import { writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import pkg from '../../../package.json' with { type: 'json' }

export function clean(text) {
  return text
    .replace(/https?:[^\s"']*#chiplot=[^\s"']*/gi, '[private]')
    .replace(/[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}/gi, '[uuid]')
    .replace(/\/(?:Users|home|private|var|tmp)\/[^\s"'<>]*/g, '[local]')
    .replace(/data:image\/png;base64,[A-Za-z0-9+/=]+/g, '[PNG]')
}
const titles = {
  base: '三分类实例',
  x: 'X 色带实例',
  y: 'Y 色带实例',
  classified: '功能已分类',
  supported: 'Agent 支持',
  parameters: '参数读写',
  main: '主图参数',
  layers: '图层参数',
  render: '关键图形',
  formats:'导出格式', files_formats:'文件生成', files_dimensions:'文件尺寸', files_layers:'图层内容', files_safety:'导出安全',
  dataManagement: '数据管理与关联保护',
  operations: '操作及恢复',
}
const esc = (x) =>
  String(x).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
export function gaps(reports) {
  const groups = new Map()
  for (const r of reports) {
    if (!r.rates) continue
    for (const f of [...r.features, ...r.checks]) {
      const issue = f.evidence.find((e) => ['failed', 'blocked'].includes(e.status))
      if (!issue && !['missing', 'partial', 'unclassified'].includes(f.support)) continue
      const module =
        f.module ||
        (['main', 'layer.categoryColorBlock'].includes(f.scope)
          ? r.entry.chartType + '.' + f.scope
          : f.category || f.scope)
      const key = module + '.' + f.id
      if (!groups.has(key)) groups.set(key, { module, id: f.id, firstSeen: pkg.version, instances: [] })
      groups
        .get(key)
        .instances.push({
          page: r.entry.page,
          renderer: r.entry.renderer,
          support: f.support,
          reason:
            f.reason ||
            issue?.message ||
            (f.support === 'partial' ? '仅支持部分业务结果' : '无对应的正式 MCP 操作'),
          recommendedLayer: module.startsWith('export')
            ? '公共文件导出'
            : module.startsWith('layers')
              ? '共享图层运行时'
              : module.startsWith('barPlot')
                ? '原生图表与控件绑定'
                : '公共工作台',
          evidence: issue || f.nativePath || f.origins,
          command: command(r, f),
        })
    }
  }
  return [...groups.values()]
}
const command = (r, f) =>
  'npm run coverage -- --chart ' + r.entry.chartType + " --feature '" + f.id.replaceAll("'", "'\\''") + "'"
function table(r) {
  const label = {
    direct: '直接支持',
    equivalent: '等效支持',
    partial: '部分支持',
    missing: '尚未接入',
    manual: '人工操作',
    unclassified: '待分类',
    scenario: '场景',
  }
  const rows = [...r.features, ...r.checks]
    .map((f) => {
      const scope = f.scope.startsWith('layer') ? 'layers' : f.scope
      const status = [...new Set(Object.values(f.verification))].join(' ')
      return (
        '<details data-scope="' +
        esc(scope) +
        '" data-support="' +
        esc(f.support || 'scenario') +
        '" data-status="' +
        esc(status) +
        '"><summary>' +
        '<b>' +
        esc(f.nativePath ? f.nativePath.join(' / ') : f.id) +
        '</b><span>' +
        esc(label[f.support || 'scenario']) +
        '</span>' +
        ['write', 'render', 'operation', 'restore']
          .map(
            (k) =>
              '<span class="' +
              esc(f.verification[k]) +
              '">' +
              esc(
                { passed: '通过', failed: '失败', blocked: '阻塞', not_run: '未测' }[f.verification[k]] || '—',
              ) +
              '</span>',
          )
          .join('') +
        '</summary><pre>' +
        esc(command(r, f)) +
        '\n' +
        esc(JSON.stringify(f, null, 2)) +
        '</pre></details>'
      )
    })
    .join('')
  return (
    '<section id="' +
    r.entry.key +
    '"><h2>' +
    esc(r.entry.name) +
    ' · ' +
    r.entry.renderer +
    ' · ' +
    r.result +
    '</h2>' +
    (r.rates
      ? '<div class="rates">' +
        Object.entries(r.rates)
          .map(
            ([key, { passed, total }]) =>
              '<div>' +
              titles[key] +
              '<strong>' +
              passed +
              ' / ' +
              total +
              '</strong><progress value="' +
              passed +
              '" max="' +
              Math.max(total, 1) +
              '"></progress></div>',
          )
          .join('') +
        '</div>'
      : '<p>跨图抽查，不纳入正式覆盖率</p><pre>' + esc(JSON.stringify(r.sample, null, 2)) + '</pre>') +
    '<pre class="failed">' +
    esc([...r.errors, ...r.issues].join('\n')) +
    '</pre>' +
    (rows
      ? '<summary><b>功能或场景</b><span>支持状态</span><span>写入</span><span>图形</span><span>操作</span><span>恢复</span></summary>' +
        rows
      : '') +
    (r.nativeControls
      ? '<details><summary>原生参数和图层</summary><pre>' +
        esc(JSON.stringify({ controls: r.nativeControls, types: r.layerTypes }, null, 2)) +
        '</pre></details>'
      : '') +
    '</section>'
  )
}
function html(summary, reports, sub = false) {
  const base = sub ? '../' : ''
  const figures = reports
    .flatMap((r) => r.images)
    .map(
      (i) =>
        '<figure>' +
        esc(i.file) +
        ' · ' +
        i.result +
        ' ' +
        (i.result === 'candidate' ? ['actual'] : ['expected', 'actual', 'diff'])
          .map(
            (folder) =>
              '<a href="' + base + 'screenshots/' + folder + '/' + esc(i.file) + '">' + folder + '</a>',
          )
          .join(' · ') +
        '</figure>',
    )
    .join('')
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>ChiPlot Agent Coverage</title>
<style>
body{background:#f3f6f8;color:#163340;font:14px system-ui;margin:auto;padding:36px;max-width:1280px}
h1{font-size:30px;letter-spacing:-1px}h2{font-size:18px}a{color:#006e73}nav,section{padding:18px;background:white;border:1px solid #e3eaef;border-radius:12px;margin:16px 0}
.rates{display:flex;gap:24px;flex-wrap:wrap;color:#45717e}strong{display:block;font-size:22px;color:#15323c}progress{width:120px;accent-color:#15867c}summary{cursor:pointer;display:grid;grid-template-columns:minmax(180px,3fr) 120px repeat(4,65px);padding:10px;border-top:1px solid #eaf0f4;overflow-wrap:anywhere}summary:hover{background:#eaf8f6}pre{white-space:pre-wrap;overflow-wrap:anywhere}input,select{font:inherit;margin:3px;padding:6px}.failed,.blocked,[data-support=missing] span:first-of-type{color:#ba4432}.passed{color:#007b60}section{overflow:auto}[hidden]{display:none!important}summary .partial,summary .missing{color:#ad542d}details[open]>summary{background:#eaf8f6}pre{max-height:500px;overflow:auto}nav{position:sticky;top:0}figure{margin:6px 0}</style>
<h1>ChiPlot Agent Coverage · ${pkg.version}</h1>
<p>${esc(summary.mode)} · ${esc(summary.result)} · ${summary.charts} 种图表 · ${summary.pages} 个入口 · ${summary.registered} 个正式接入 · ${summary.gaps} 项待办</p>
<p>参数按功能归并。实例单列，抽样范围见场景明细。支持率表示接口映射情况，验证结果单列。</p>
<a href="${base}geometry.html">图形感知与定位</a> · <a href="${base}agent-behavior.html">对象范围与 Agent 行为</a> · <a href="${base}evaluation.html">语义、事务与调用成本</a> · <a href="${base}inventory.json">入口清单</a> · <a href="${base}gaps.md">缺口</a> · <a href="${base}regression.json">差异</a> · <a href="${base}coverage.json">原始报告</a>
<pre class="failed">${esc(summary.errors.join('\n'))}</pre>
<nav><input id="query" placeholder="搜索功能"><select id="charts"><option value="">所有图表</option>${reports.map((r) => '<option>' + esc(r.entry.key) + '</option>').join('')}</select>
${Object.entries({
  scope: ['main', 'layers', 'actions', 'data', 'action', 'controls'],
  support: ['direct', 'equivalent', 'partial', 'manual', 'missing', 'unclassified', 'scenario'],
  status: ['failed', 'passed', 'blocked', 'not_run'],
})
  .map(
    ([id, values]) =>
      '<select id="' +
      id +
      '"><option value="">' +
      { scope: '全部模块', support: '支持情况', status: '验证状态' }[id] +
      '</option>' +
      values.map((v) => '<option>' + v + '</option>').join('') +
      '</select>',
  )
  .join('')}</nav>
${figures}${reports.map(table).join('')}
<script>
const value=id=>document.getElementById(id).value
document.querySelector('nav').oninput=()=>{
for(const s of document.querySelectorAll('section'))s.hidden=!!value('charts')&&s.id!==value('charts')
for(const el of document.querySelectorAll('[data-scope]'))el.hidden=['scope','support','status'].some(k=>value(k)&&!el.dataset[k].split(' ').includes(value(k)))||!el.textContent.toLowerCase().includes(value('query').toLowerCase())
}</script></html>`
}
export async function report(dir, inv, reports, mode, errors, issues) {
  await mkdir(path.join(dir, 'charts'), { recursive: true })
  const todo = gaps(reports)
  const summary = {
    version: pkg.version,
    mode,
    charts: inv.charts,
    pages: inv.pages.length,
    registered: inv.pages.filter((e) => e.agentRegistered).length,
    result: errors.length ? 'incomplete' : issues.length ? 'failed' : mode === 'full' ? 'passed' : 'limited',
    gaps: todo.length,
    errors,
    issues,
    reports: reports.map((r) => ({
      key: r.entry.key,
      result: r.result,
      rates: r.rates,
      durationMs: r.durationMs,
    })),
  }
  const save = (name, value) =>
    writeFile(
      path.join(dir, name),
      clean(typeof value === 'string' ? value : JSON.stringify(value, null, 2)) + '\n',
    )
  for (const r of reports) {
    delete r.baseline
    delete r.output
  }
  await save('inventory.json', inv)
  await save('coverage.json', reports)
  await save('summary.json', summary)
  await save('regression.json', { errors, issues, changes: reports.flatMap((r) => r.changes) })
  await save('gaps.json', todo)
  await save(
    'gaps.md',
    '# ChiPlot Agent ' +
      pkg.version +
      '\n\n' +
      todo
        .map(
          (g) =>
            '## ' +
            g.id +
            ' · ' +
            g.module +
            '\n\n' +
            g.instances
              .map(
                (i) =>
                  i.page +
                  ' · ' +
                  (i.support || 'failed') +
                  ' · ' +
                  i.recommendedLayer +
                  ' · ' +
                  i.reason +
                  '\n\n    ' +
                  i.command,
              )
              .join('\n'),
        )
        .join('\n\n'),
  )
  await save('index.html', html(summary, reports))
  for (const r of reports) await save('charts/' + r.entry.key + '.html', html(summary, [r], true))
  console.log(JSON.stringify(summary, null, 2))
}
