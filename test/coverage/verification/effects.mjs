import assert from 'node:assert/strict'
import { plain, set, orientation, basic, temperature, rows } from '../fixtures/bar.mjs'
import { geometry, expectFill, png, screenshot } from '../renderers/svg.mjs'
import { controls } from '../discovery/controls.mjs'
import { matches, checkValue } from './parameters.mjs'
import { leaves, indexByPath, pathKey } from '../inventory/controls.mjs'

export function effects(s, r, opt) {
  const page = s.page,
    bars = () => geometry(page, '.bar-rect-style')
  const style = (k, v, u) => set('bar', 'Bar style', k, v, u)
  const text = (k, v, u) => set('bar', 'Bar text', k, v, u)
  const tick = (k, v) => set('yAxis', 'Tick', k, v)
  const check = (id, paths, run) => ['svg.' + id, 'render', 'controls', paths, run]
  const draw = async (changes) => s.draw(plain(basic, changes))
  const fill = set('bar', 'Pure color', 'fill', '#345678')
  const color = [fill.path]
  const custom = ['bar', 'Bar color', '{category}']
  const labels = () => geometry(page, '.bar-text-style')
  const cases = [
    check(
      'size',
      [
        ['canvas', 'Canvas scale', 'width'],
        ['canvas', 'Canvas scale', 'height'],
      ],
      async () => {
        await draw([
          set('canvas', 'Canvas scale', 'width', 80, 'mm'),
          set('canvas', 'Canvas scale', 'height', 60, 'mm'),
        ])
        const dims = await page
          .locator('#svg')
          .evaluate((svg) => [svg.width.baseVal.value, svg.height.baseVal.value])
        assert(
          dims.every((v, i) => Math.abs(v - ([80, 60][i] * 96) / 25.4) < 0.01),
          'SVG 尺寸 ' + dims,
        )
      },
    ),
    check('margin', [['canvas', 'Margin', 'left']], async () => {
      await draw()
      const before = await bars()
      await s.change([set('canvas', 'Margin', 'left', 68)])
      const after = await bars()
      assert(after[0].x > before[0].x && after[0].w < before[0].w)
    }),
    check('fill', color, async () => {
      await draw()
      const edited = await s.change([fill])
      await png(page, edited)
      expectFill(await bars(), 'rgb(52, 86, 120)')
      await screenshot(s, r, 'solid')
    }),
    check('single', [custom], async () => {
      await draw([fill])
      await s.change([set('bar', 'Bar color', 'Orange', '#ff0000')])
      assert.deepEqual(
        (await bars()).map((b) => b.fill),
        ['rgb(52, 86, 120)', 'rgb(255, 0, 0)', 'rgb(52, 86, 120)'],
      )
    }),
    check('padding', [style('padding').path], async () => {
      await draw()
      const before = await bars()
      await s.change([style('padding', 0.6)])
      const after = await bars()
      assert(
        before[0].w > after[0].w &&
          before[1].x - before[0].x - before[0].w < after[1].x - after[0].x - after[0].w,
      )
    }),
    check('stroke', [style('stroke').path, style('stroke-width').path], async () => {
      await draw([style('stroke', '#345678'), style('stroke-width', 0.75, 'pt')])
      assert((await bars()).every((b) => b.line === 1 && b.stroke === 'rgb(52, 86, 120)'))
    }),
    check('labels', [text('switch').path, text('value-format').path], async () => {
      await draw([text('switch', true), text('value-format', '.2f')])
      assert.deepEqual(
        (await labels()).filter((t) => t.visible).map((t) => t.text),
        ['23.00', '32.00', '18.00'],
      )
    }),
    check('font', [text('font-size').path, ['export', 'Global font style', 'font-family']], async () => {
      await draw([text('switch', true), text('font-size', 7, 'pt')])
      const before = await labels()
      await s.change([set('export', 'Global font style', 'font-family', 'Times New Roman')])
      const after = await labels()
      assert(
        after.length === 3 &&
          after.every(
            (t, i) =>
              Math.abs(t.size - 28 / 3) < 0.01 &&
              t.size === before[i].size &&
              t.font.includes('Times New Roman'),
          ),
        JSON.stringify(after[0]),
      )
    }),
    check(
      'ticks',
      [
        ['xAxis', 'Text style', 'rotate'],
        ['xAxis', 'Text style', 'font-size'],
        ['yAxis', 'Tick', 'stroke-width'],
      ],
      async () => {
        await draw([
          set('xAxis', 'Text style', 'rotate', 45),
          set('xAxis', 'Text style', 'font-size', 6, 'pt'),
          set('yAxis', 'Tick', 'stroke-width', 0.5, 'pt'),
          set('xAxis', 'Label', 'font-size', 7, 'pt'),
        ])
        assert(
          (await geometry(page, '.xAxis-tick-text')).filter(
            (t) => t.transform?.includes('rotate(45') && t.size === 8,
          ).length === 3,
        )
        const fig = (await s.native()).figure
        assert(
          matches(fig.yAxis.Tick['stroke-width'].value, 2 / 3) &&
            matches(fig.xAxis.Label['font-size'].value, 28 / 3),
        )
      },
    ),
    check('range', [tick('max-value').path], async () => {
      await draw()
      const before = await bars()
      await s.change([tick('max-value', 80), tick('tickValues', '0,40,80')])
      assert((await bars())[0].h < before[0].h)
      assert.deepEqual(
        (await geometry(page, '.yAxis-tick-text')).map((t) => Number(t.text)),
        [0, 40, 80],
      )
    }),
    check('grid', [['xAxis', 'Grid', 'switch']], async () => {
      await draw([set('xAxis', 'Grid', 'switch', true)])
      assert((await geometry(page, '.xAxis-grid-line')).some((l) => l.visible && l.h > 20))
    }),
    check('break', [['yAxis', 'Axis break', 'switch']], async () => {
      await draw()
      const h = (await bars())[0].h
      await s.change([
        set('yAxis', 'Axis break', 'start', 3),
        set('yAxis', 'Axis break', 'end', 7),
        set('yAxis', 'Axis break', 'switch', true),
      ])
      assert((await bars())[0].h !== h && (await page.locator('#svg clipPath').count()) > 0)
    }),
    check('log', [['yAxis', 'Axis', 'scale-type']], async () => {
      await draw([
        tick('min-value', 1),
        tick('max-value', 100),
        tick('tickValues', '1,10,100'),
        set('yAxis', 'Axis', 'scale-type', 'log10'),
      ])
      const ticks = await geometry(page, '.yAxis-tick-text')
      assert(ticks.length === 3 && Math.abs(ticks[0].y + ticks[2].y - 2 * ticks[1].y) < 1)
      assert((await bars()).every((b) => b.h > 0))
    }),
    check('orientation', [orientation().path], async () => {
      await draw()
      const before = await bars()
      await s.change([orientation('horizontal')])
      const after = await bars()
      assert(
        before[0].x < before[1].x &&
          after[0].x === after[1].x &&
          after[0].y !== after[1].y &&
          after[0].w < after[1].w,
      )
    }),
    check('title', [['title', 'Title text', 'text']], async () => {
      await draw([
        set('title', 'Title text', 'text', 'Research'),
        set('title', 'Title text', 'fill', '#345678'),
      ])
      const [t] = await geometry(page, '.title-text-style')
      assert(t.visible && t.text === 'Research' && t.fill === 'rgb(52, 86, 120)' && t.y < (await bars())[0].y)
    }),
    check('signed', [], async () => {
      await s.draw(
        plain([
          ['Label', 'V'],
          ['A', -5],
          ['B', 8],
          ['C', 0],
        ]),
      )
      const [n, p, z] = await bars()
      assert(n.h > 0 && p.h > 0 && z.h === 0 && Math.abs(p.y + p.h - n.y) < 1)
    }),
  ]
  const samples = {
    temperature,
    special: [
      ['分类', '数值'],
      ['A / B', 11],
      ['A & B', 5],
      ['中文 (1)', 9],
    ],
    numeric: [
      ['ID', 'V'],
      ['1', 2],
      ['2', 5],
    ],
    long: [
      ['Label', 'V'],
      ['Long treatment label 01', 21],
      ['Long treatment label 02', 18],
    ],
    dense: rows(50),
    large: rows(2000),
  }
  for (const [name, data] of Object.entries(samples)) {
    if (opt.quick && name !== 'temperature') continue
    cases.push(
      check('dynamic.' + name, [custom], async (details) => {
        const total = data.length - 1
        await s.draw(plain(data, total >= 50 ? [set('xAxis', 'Text style', 'switch', false)] : []))
        const group = { tab: 'bar', group: 'Bar color' }
        const all = await controls(s, null, group)
        const keys = all.map((x) => x.path[2]).filter((k) => k !== 'switch')
        assert.deepEqual(
          [...keys].sort(),
          data
            .slice(1)
            .map((row) => row[0])
            .sort(),
        )
        const sample = total >= 50 ? [0, Math.floor(total / 2), total - 1] : keys.map((_, i) => i)
        Object.assign(details, {
          total,
          queried: keys.length,
          sampled: sample.length !== total,
          indices: sample,
          verified: 0,
        })
        for (const i of sample) {
          const path = ['bar', 'Bar color', data[i + 1][0]]
          await s.change([{ path, value: '#345678' }])
          const current = indexByPath(leaves(await s.native())).get(pathKey(path))
          const [read] = await controls(s, null, { ...group, field: path[2] })
          checkValue('#345678', current.value, read.value)
          expectFill([(await bars())[i]], 'rgb(52, 86, 120)')
          details.verified++
        }
        await draw()
        const bad = await s.request('update_controls', {
          baseRevision: s.meta.revision,
          changes: [set('bar', 'Bar color', keys[0], '#fa4523')],
        })
        assert(bad.isError)
      }),
    )
  }
  return cases
}
