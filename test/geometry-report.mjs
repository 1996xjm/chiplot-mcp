import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
const dir = 'coverage-report/'
const read = (name) => JSON.parse(readFileSync(dir + name + '.json'))
const { shots } = read('geometry')
const bar = read('performance-bar')
const performance = [...bar.report, ...read('performance-network').report]
const cases = read('geometry-cases')
assert(cases.length + bar.cases.length >= 500 && cases.filter((t) => t.split === 'reserved').length >= 100)
assert.equal(shots.at(-1).summary.issueCount, 0)
const esc = (value) => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const panels = shots
  .map(({ objects, filename, summary, issues }, i) => {
    assert(/^geometry-[a-z]+\.png$/.test(filename))
    const rects = objects
      .filter((o) => o.visible && o.bounds)
      .map((o) => {
        const { x, y, width, height } = o.bounds
        const risk = issues.some((v) => [v, v.a, v.b].some((t) => t?.ref === o.ref && t.kind === o.kind))
        return (
          '<rect stroke="' +
          (risk ? '#d02c21' : o.kind === 'plot' ? '#144dc8' : '#087d79') +
          '" x="' +
          x +
          '" y="' +
          y +
          '" width="' +
          width +
          '" height="' +
          height +
          '"><title>' +
          esc(o.ref + ' ' + o.kind + ' ' + JSON.stringify(o.bounds)) +
          '</title></rect>'
        )
      })
      .join('')
    return (
      '<section><h2>' +
      ['初始布局', '图例越界', '显式定位后'][i] +
      ' · ' +
      summary.issueCount +
      ' 项风险</h2><svg viewBox="-2 -2 116 85"><image width="90" height="73" href="' +
      filename +
      '"/><g fill="none" stroke-width=".24"><rect width="90" height="73" stroke="#15213c"/>' +
      rects +
      '</g></svg><details><summary>边界与风险明细</summary><pre>' +
      esc(JSON.stringify({ summary, objects, issues }, null, 2)) +
      '</pre></details></section>'
    )
  })
  .join('')
writeFileSync(
  dir + 'geometry.html',
  '<!doctype html><meta charset="utf-8"><title>ChiPlot · 图形感知</title><style>body{font:16px system-ui;color:#15213c;background:#f2f5f9;margin:4%}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(360px,100%),1fr));gap:16px}section{background:white;padding:14px;min-width:0}pre{overflow:auto}h2{font-size:18px}svg{width:100%}input:not(:checked)~main g{display:none}</style><a href="index.html">功能覆盖</a><h1>ChiPlot 0.4.13 · 图形感知</h1><p>固定画布 90 × 73 mm。红框标出存在风险的对象，蓝框表示绘图区。边界相交仅表明可能遮挡。</p><p>浏览器测量 P95 · ' +
    performance.map((p) => esc(p.name) + ' ' + p.p95.toFixed(2) + ' ms').join('　') +
    '</p><input id="bbox" type="checkbox" checked><label for="bbox">显示测量边界</label><main>' +
    panels +
    '</main>',
)
