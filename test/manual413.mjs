import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { startClient } from './client.mjs'

const directory = process.env.CHIPLOT_DIALOG_DIR
const testWorkbook = path.join(directory, 'CP413-refresh.xlsx')
const outputDir = path.join(directory, 'manual-export')
const { client, call } = await startClient(directory, 'http://127.0.0.1:4183', {
  internal: false,
  nativeDialogs: true,
})
try {
  let base
  async function run(name, args = {}) {
    const result = await call(name, { ...(base && { base }), ...args })
    assert(!result.isError, name + ' ' + result.structuredContent?.code)
    base = result.structuredContent?.base ?? base
    return result
  }
  const opened = await run('open_canvas', { chartType: 'barPlot', target: 'embedded' })
  console.log(opened.content[0].text)
  const state = await run('get_canvas', { detail: 'standard', waitMs: 10000 })
  assert.equal(state.structuredContent.webVersion, '0.4.13')
  const selected = { pick: true, format: 'xlsx', key: 'workbook' }
  const drawn = await run('draw_chart', {
    tables: [
      {
        role: 'main',
        name: 'expression',
        sheet: 'Expression',
        file: selected,
        columns: { label: 'Sample', value: 'Expression' },
      },
      { role: 'layer', name: 'groups', sheet: 'Groups', file: selected },
    ],
    layers: [
      {
        type: 'categoryColorBlock',
        name: 'Treatment',
        target: 'category',
        source: { table: 'groups', key: 'Sample', columns: ['Treatment'] },
      },
    ],
  })
  const initial = await readFile(testWorkbook)
  assert(initial.equals(await readFile('examples/bar_layers.xlsx')))
  await writeFile(testWorkbook, await readFile('examples/bar_layers_updated.xlsx'))
  const refreshed = await run('draw_chart', { mode: 'refresh' })
  assert.equal(refreshed.structuredContent.revision, drawn.structuredContent.revision + 1)
  assert(refreshed.content.some((item) => item.type === 'image'))
  const files = []
  for (let i = 0; i < 2; i++) {
    const result = await run('export_figure', {
      outputDir,
      fileName: 'ChiPlot-0413-manual',
      outputs: [{ format: 'svg' }],
    })
    const file = result.content.find((item) => item.type === 'text' && item.text.endsWith('.svg')).text
    assert.equal(path.dirname(file), outputDir)
    assert((await readFile(file, 'utf8')).includes('<svg'))
    files.push(path.basename(file))
  }
  assert.notEqual(...files)
  await writeFile(
    'coverage-report/manual-0.4.13.json',
    JSON.stringify(
      {
        kind: 'SDK + Codex embedded + macOS native dialogs',
        version: '0.4.13',
        sitePort: 4183,
        picker: 1,
        confirm: 1,
        refreshRevision: refreshed.structuredContent.revision,
        files,
      },
      null,
      2,
    ),
  )
  console.log('Native Excel picker, refresh and directory grant reuse passed')
} finally {
  await client.close()
}
