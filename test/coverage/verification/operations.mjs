import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { plain, main, set, orientation, layered, block } from '../fixtures/bar.mjs'
import { statOf } from '../inventory/controls.mjs'
import { geometry, png, screenshot } from '../renderers/svg.mjs'
import { privateExport } from './figureExport.mjs'
import { privateResult } from './scenarios.mjs'

const action = (id, related, run) => [id, 'operation', 'actions', related, run]
const layer = (id, related, run) => [id, 'operation', 'layers', related, run]
const blocks = (s, axis = 'x') =>
  s.page.locator('#svg rect[class^="color-block-rect-color-block-of-' + axis + 'Axis-"]')
const targetColors = async (s, axis) =>
  blocks(s, axis).evaluateAll((elements) =>
    elements.filter((el) => el.__data__.name === 'Treatment').map((el) => getComputedStyle(el).fill),
  )
const shape = (page) =>
  page.locator('#svg .bar-rect-style').evaluateAll((nodes) =>
    nodes.map((el) => {
      const { x, y, width, height } = el.getBBox()
      return {
        x,
        y,
        width,
        height,
        fill: getComputedStyle(el).fill,
        transform: el.parentElement.getAttribute('transform'),
      }
    }),
  )
const op = (s, i, op, extra) => ({ op, layerId: s.meta.layers[i].layerId, ...extra })
const drawingKey = ({ originalData, figureData, styleData, layer }) => ({
  originalData,
  figureData,
  styleData,
  layer,
})
const equal = (a, b, msg) => assert(isDeepStrictEqual(a, b), msg)
export function operations(s, r, opt, session) {
  const { page } = s
  const change = set('bar', 'Pure color', 'fill', '#118855')
  const data = () => s.get('manage_layers', { action: 'list' })
  const handle = page.locator('.agent-handle')
  const panel = page.locator('#agent-panel')
  const click = (selector) =>
    page
      .locator(selector)
      .first()
      .evaluate((el) => el.click())
  const open = async () => {
    const toggle = page.locator('#plot-workbench-control-toggle')
    if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click()
  }
  const cases = [
    layer(
      'layers.lifecycle',
      [
        'layers.add',
        'layers.update',
        'layers.rename',
        'layers.hide',
        'layers.show',
        'layers.delete',
        'layers.columns',
      ],
      async () => {
        await s.draw(layered())
        const first = s.meta.layers[0].layerId
        await s.apply(
          [{ op: 'add', ...block('Tissue', 'groups') }],
          [{ role: 'layer', name: 'groups', file: main.file, sheet: 'Groups' }],
        )
        assert.equal(s.meta.layers.length, 2)
        assert.equal(await blocks(s).count(), 7)
        assert((await s.request('manage_layers', { action: 'describe', layerId: first })).isError)
        const old = statOf(await s.native(), 1)
        await s.apply([
          op(s, 0, 'update', {
            colors: { Treatment: '#d9534f' },
            changes: [set('block', 'text', 'switch', true), set('block', 'text', 'font-size', 6, 'pt')],
          }),
          op(s, 0, 'rename', { name: 'Study' }),
        ])
        assert.equal(s.meta.layers[0].name, 'Study')
        equal(statOf(await s.native(), 1), old, '第二层被修改')
        assert.deepEqual(await targetColors(s, 'x'), ['rgb(217, 83, 79)'])
        const labels = await geometry(page, 'text[class*="color-block-text"]')
        assert(labels.length === 3 && labels.every((t) => t.size === 8))
        await s.apply([op(s, 1, 'hide')])
        assert.equal(await blocks(s).count(), 3)
        assert(!s.meta.layers[1].visible)
        await s.apply([op(s, 1, 'show')])
        assert.equal(await blocks(s).count(), 7)
        const table = s.meta.tables.find((t) => t.columns.includes('Tissue'))
        await s.apply([op(s, 0, 'delete')])
        assert.equal(s.meta.layers[0].name, 'Tissue')
        assert.equal(await blocks(s).count(), 4)
        const add = {
          op: 'add',
          ...block('Treatment'),
          source: { key: 'Sample', columns: ['Treatment'], tableId: table.tableId },
        }
        assert(
          (
            await s.request('manage_layers', {
              action: 'apply',
              baseRevision: s.meta.revision,
              operations: [add],
            })
          ).isError,
        )
        add.source.tableId = s.meta.tables.find((t) => t.columns.includes('Tissue')).tableId
        await s.apply([add])
        assert.equal(await blocks(s).count(), 7)
      },
    ),
    layer('layers.migrate', ['main.bar.orientation', 'layers.legend.drag'], async () => {
      // Raw table replacement preserves manual alignment. The screenshot fixture uses the default.
      await s.draw({ ...layered(), layers: [block('Treatment'), block('Tissue')],
        changes: [set('yAxis', 'Text style', 'text-anchor', 'auto'),
          set('canvas','Margin','right',175), set('canvas','Margin','bottom',80)] })
      await s.apply([
        op(s, 0, 'update', {
          colors: { Treatment: '#345678' },
          changes: [
            set('block', 'text', 'switch', true),
            set('legend', 'Legend title', 'text', 'Study'),
            set('legend', 'Position', 'x', 266),
            set('legend', 'Position', 'y', 22),
            set('block','text','y',12),
          ],
        }),
      ])
      const initial=await s.native()
      const risks=(await s.get('get_canvas')).geometry.issues
      assert(risks.some(i=>i.a?.kind==='block' && i.b.kind==='block'))
      await s.apply([op(s,1,'update',{changes:[set('block','block','y',50),
        set('legend','Position','x',266),set('legend','Position','y',110)]})])
      const before = await s.native()
      assert.equal(statOf(before).controlData.block.block.y.value,statOf(initial).controlData.block.block.y.value)
      assert.equal(statOf(before).legendDragData.x, 266)
      await s.apply([op(s,0,'update',{changes:[set('block','block','y',24)]})])
      for (const axis of ['y', 'x']) {
        await s.change([orientation(axis === 'x' ? 'vertical' : 'horizontal')])
        const state = await s.native()
        assert.deepEqual(
          s.meta.layers.map((x) => x.name),
          ['Treatment', 'Tissue'],
        )
        assert(s.meta.layers.every((x) => x.axis === axis))
        assert.equal(await blocks(s, axis).count(), 7)
        const stat = statOf(state)
        equal(state.data, before.data, '迁移改变数据')
        assert.equal(stat.controlData.legend['Legend title'].text.value, 'Study')
        assert(stat.controlData.block.text.switch.value)
        assert.deepEqual(await targetColors(s, axis), ['rgb(52, 86, 120)'])
        const rects = await geometry(page, 'rect[class*="color-block-rect"]')
        const key = axis === 'x' ? 'y' : 'x',
          size = axis === 'x' ? 'h' : 'w'
        const positions = [...new Set(rects.map((rect) => rect[key]))]
        assert(
          positions.length === 2 &&
            Math.abs(positions[0] - positions[1]) >= Math.min(...rects.map((rect) => rect[size])) - 0.1,
          '色带重叠',
        )
        await screenshot(s, r, 'layers-' + axis)
      }
    }),
    layer('layers.partial', ['data.import.csv'], async () => {
      for (const source of [
        {
          data: [
            ['Sample', 'Treatment'],
            ['S1', 'X'],
            ['S4', 'Y'],
          ],
        },
        { file: 'partial.csv' },
      ]) {
        await s.draw({
          tables: [main, { role: 'layer', name: 'part', ...source }],
          layers: [block('Treatment', 'part')],
        })
        assert.equal(await blocks(s).count(), 2)
        assert.equal((await geometry(page, '.bar-rect-style')).length, 6)
      }
    }),
    action(
      'files.json',
      ['data.import.excel', 'data.restore', 'export.json', 'data.replace', 'layout.create'],
      async () => {
        await s.draw({ ...layered(), layers: [block('Treatment'), block('Tissue')] })
        await s.apply([op(s, 0, 'update', { colors: { Control: '#345678' } })])
        await s.change([change, orientation('horizontal')])
        const { connectionId, revision } = s.meta
        const { drawing, drawingFile } = await s.save()
        assert(!/layerId|tableId|connectionId|#chiplot=/.test(JSON.stringify(drawing)))
        const layout = await s.invoke('create_layout', { baseRevision: revision })
        assert.equal(layout.content.length, 1)
        assert.equal(layout.structuredContent.sharePreview, true)
        assert.match(
          layout.content[0].text,
          /^https:\/\/chiplot\.online\/figure_layout\.html\?figureProject=[\w-]+$/,
        )
        assert.equal(s.meta.revision, revision)
        const svg = await shape(page)
        await session(async (fresh) => {
          assert.notEqual(fresh.meta.connectionId, connectionId)
          await fresh.draw({ drawingFile })
          equal(drawingKey((await fresh.save()).drawing), drawingKey(drawing), '新画布 JSON 恢复状态不一致')
          assert.deepEqual(await shape(fresh.page), svg)
          assert.equal(await blocks(fresh, 'y').count(), 7)
          await fresh.change([orientation('vertical')])
          assert.equal(await blocks(fresh).count(), 7)
        })
      },
    ),
    [
      'history.layers',
      'restore',
      'layers',
      ['history.restore', 'layers.delete'],
      async () => {
        const before = await s.draw(layered())
        const { revision } = s.meta
        const state = await s.native()
        await s.apply([op(s, 0, 'delete')])
        const after = await s.edit('restore_revision', { revision })
        equal(await s.native(), state, '历史恢复原生状态不一致')
        assert(before.content[0].data === after.content[0].data, '恢复后 PNG 改变')
        await png(page, after)
      },
    ],
    action('errors.atomic', [], async () => {
      await s.draw(layered())
      const { revision, versions } = s.meta
      const before = await s.native(),
        svg = await geometry(page, '.bar-rect-style')
      const cases = [
        ...[
          set('bar', 'Bar style', 'padding', 1.1),
          set('xAxis', 'Text style', 'rotate', '45'),
          set('xAxis', 'Text style', 'rotate', 2, 'mm'),
          orientation('bad'),
          set('bar', 'Bar style', 'bad', 1),
          set('bar', 'Color set', 'color', []),
          set('bar', 'Bar text', 'switch', 1),
          set('yAxis', 'Axis break', 'weights', [0]),
          set('yAxis', 'Axis break', 'intervals', [[3, 1]]),
          set('bar', 'Bar text', 'value-format', '..'),
          set('bar', 'Pure color', 'fill', 'bad-color'),
        ].map((invalid) => ['update_controls', { changes: [change, invalid] }]),
        ['restore_revision', { revision: revision + 1 }],
        [
          'draw_chart',
          {
            chartType: 'barPlot',
            ...plain([
              ['k', 'v'],
              ['A', 'not-number'],
            ]),
          },
        ],
        ['update_controls', { connectionId: randomUUID(), changes: [change] }],
        ['update_controls', { baseRevision: revision - 1, changes: [change] }],
        [
          'manage_layers',
          {
            action: 'apply',
            operations: [
              op(s, 0, 'hide'),
              op(s, 0, 'update', { changes: [set('block', 'block', 'height', -5)] }),
            ],
          },
        ],
      ]
      for (const [name, args] of cases) {
        const resp = await s.request(name, { baseRevision: revision, ...args })
        assert(resp.isError, '非法请求被接受 ' + JSON.stringify(args).slice(0, 126))
        equal(await s.native(), before, '失败后原生状态改变')
        equal(await geometry(page, '.bar-rect-style'), svg, '失败后图形改变')
        const status = await s.get('get_canvas')
        assert.equal(status.revision, revision)
        assert.deepEqual(status.versions, versions)
      }
    }),
  ]
  if (opt.quick) return cases
  return [
    ...cases,
    action('manual.style', [], async () => {
      await s.draw(plain())
      await open()
      await page.locator('.plot-control-tab').getByText('xAxis', { exact: true }).click()
      const rotate = page.locator('[id="xAxisText stylerotate"]')
      const baseRevision = s.meta.revision
      await rotate.fill('15')
      await rotate.press('Tab')
      const res = await s.invoke('update_controls', {
        baseRevision,
        onConflict: 'retry_latest',
        changes: [change],
      })
      assert.equal(res.structuredContent.revision, baseRevision + 2)
      assert.equal(Number((await s.native()).figure.xAxis['Text style'].rotate.value), 15)
      const { drawing } = await s.save()
      drawing.originalData.mainDataArr[0].fileData = drawing.originalData.mainDataArr[0].fileData.replace(
        'Plum',
        'Different',
      )
      await page.evaluate((obj) => {
        window.showOpenFilePicker = async () => [
          {
            getFile: async () => new File([JSON.stringify(obj)], 'changed.json', { type: 'application/json' }),
          },
        ]
      }, drawing)
      await page
        .locator('.plot-control-tab')
        .getByText('data', { exact: true })
        .evaluate((el) => el.click())
      await page
        .locator('.plot-control-group')
        .filter({ hasText: 'Restore drawing state' })
        .locator('.plot-control-row button')
        .first()
        .evaluate((el) => el.click())
      await page.locator('#svg').getByText('Different', { exact: true }).waitFor()
      const stale = await s.request('update_controls', {
        baseRevision: s.meta.revision,
        onConflict: 'retry_latest',
        changes: [change],
      })
      assert.equal(stale.structuredContent.code, 'REVISION_CONFLICT')
      await s.get('get_canvas')
    }),
    layer('manual.layers', [], async () => {
      await open()
      await s.draw({ tables: [main] })
      await page.evaluate(() => {
        window.showOpenFilePicker = async () => [
          { getFile: async () => new File(['Sample\tTreatment\nS1\tA\nS2\tB'], 'groups.tsv') },
        ]
      })
      await click('#load-data-box .cuIcon-roundadd')
      await page
        .locator('.layer-file-row-name-box')
        .filter({ hasText: 'groups.tsv' })
        .waitFor({ state: 'attached' })
      await data()
      await click('#add-layer-btn')
      await page.waitForFunction(
        () =>
          document.querySelector('#layer-data-choose-box select')?.selectedOptions[0]?.text ===
          'color block of xAxis',
      )
      await click('#layer-data-table-box input')
      await click('.layer-data-choose-btn-box .mybutton')
      await blocks(s).first().waitFor({ state: 'attached' })
      const [item] = (await data()).layers
      await s.apply([{ op: 'update', layerId: item.layerId, colors: { A: '#345678' } }])
      assert.equal((await blocks(s).first().getAttribute('fill')).toLowerCase(), '#345678')
      await s.draw(layered())
      const stale = op(s, 0, 'hide')
      await click('.layer-row-box .cuIcon-deletefill')
      const result = await s.request('manage_layers', {
        action: 'apply',
        baseRevision: s.meta.revision,
        operations: [stale],
      })
      assert.equal(result.structuredContent.code, 'REVISION_CONFLICT')
      assert.equal((await data()).layers.length, 0)
    }),
    action('privacy.off', [], async () => {
      await s.get('get_canvas')
      await s.draw(layered())
      if (!(await panel.isVisible())) await handle.click()
      const box = panel.locator('input[type=checkbox]')
      await box.uncheck()
      try {
        const current = await s.get('get_canvas')
        assert.equal(current.sharePreview, false)
        const list = await data()
        assert(!list.tables && !list.layers)
        const result = await s.invoke('update_controls', { baseRevision: s.meta.revision, changes: [change] })
        assert(!result.isError)
        privateResult(result)
        const denied=await s.request('manage_layers',{action:'list_tables'})
        assert(denied.isError)
        privateResult(denied)
        privateResult(await s.invoke('draw_chart',{chartType:'barPlot',mode:'refresh',baseRevision:s.meta.revision}))
        await privateExport(s)
        privateResult(await s.request('get_preview'))
        assert((await s.request('inspect_table', { file: main.file })).isError)
      } finally {
        await box.check()
        await s.get('get_canvas')
      }
    }),
    action('connection.refresh', [], async () => {
      const { instance, revision, connectionId } = await s.get('get_canvas')
      await page.reload()
      await handle.filter({ hasText: 'v' + revision }).waitFor()
      await handle.click()
      await panel.locator('select').selectOption(instance.id)
      await panel.getByRole('button', { name: '连接', exact: true }).click()
      await panel.getByRole('button', { name: '断开连接' }).waitFor()
      assert.notEqual((await s.get('get_canvas')).connectionId, connectionId)
      const expired=await s.request('draw_chart',{chartType:'barPlot',mode:'refresh',baseRevision:revision})
      assert.equal(expired.structuredContent.code,'DATA_SOURCE_UNBOUND')
      const invalid = await s.request('update_controls', {
        connectionId,
        baseRevision: revision,
        changes: [change],
      })
      assert.equal(invalid.structuredContent.code, 'CONNECTION_CHANGED')
    }),
  ]
}
