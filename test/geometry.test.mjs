import { webProject, webRoot } from './web-project.mjs'
import path from 'node:path'
import assert from 'node:assert/strict'
import test from 'node:test'
import { writeFileSync } from 'node:fs'
import { fixture } from './agent-behavior/fixture.mjs'
import { geometry } from '../geometry/queries.mjs'
import { select } from '../targets/selectors.mjs'
import { reserved } from './geometry-holdout.mjs'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
const geometrySource = webRoot && readFileSync(path.join(webProject().vue, 'src/agent/geometry/bounds.ts'), 'utf8')
const math = geometrySource
  ? await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(geometrySource)).toString('base64'))
  : {}
const options = webRoot ? {} : { skip: 'Set CHIPLOT_WEB_ROOT to run geometry tests against the website source.' }
const { project, intersection, analyze, space, displacement } = math
const tests = []
const check = (category, input, fn, split = 'development') => {
  fn()
  tests.push({ category, input, split })
}
test('0.4.13 structural, coordinate, privacy and recovery matrices', options, () => {
  const rect = { x: 1, y: 2, width: 12, height: 8 }
  for (let n = 1; n <= 10; n++) {
    const rows = Array.from({ length: n + 1 }, (_, i) => ({ ref: 'L' + (2 * i + 1), visible: i % 2 === 0 }))
    const ids = rows.map((r) => r.ref)
    for (const [input, expected] of [
      [{ select: { all: true, count: n + 1 } }, ids],
      [{ select: { order: [n + 1, 1] } }, [ids[n], ids[0]]],
      [{ select: { all: true, visible: true } }, ids.filter((_, i) => i % 2 === 0)],
      [{ select: { all: true, exclude: [ids[n]] } }, ids.slice(0, n)],
      [{ targets: [ids[n], ids[0]] }, [ids[n], ids[0]]],
    ])
      check('targets', { n, input }, () => assert.deepEqual(select(rows, input), expected))
    for (const angle of [0, 45, 90, -30, 180]) {
      const sin = Math.sin((angle * Math.PI) / 180),
        cos = Math.cos((angle * Math.PI) / 180)
      check('bounds', { angle, n }, () => {
        const out = project(rect, { a: cos * n, b: sin * n, c: -sin * n, d: cos * n, e: 3, f: 5 })
        assert(Math.abs(out.width - (12 * Math.abs(cos) + 8 * Math.abs(sin)) * n) < 1e-8)
        assert(Math.abs(out.height - (8 * Math.abs(cos) + 12 * Math.abs(sin)) * n) < 1e-8)
      })
    }
    for (const [side, position] of Object.entries({
      left: { x: -n },
      top: { y: -n },
      right: { x: 88 + n },
      bottom: { y: 92 + n },
    }))
      check('overflow', { side, n }, () => {
        const box = { ...rect, ...position }
        const g = analyze([{ kind: 'legend', boxes: [box] }], 100, 100, () => false)
        assert.equal(g.total, 1)
        assert.equal(g.issues[0].side, side)
        assert.equal(g.issues[0].distance, n)
        assert.equal(space(box, 100, 100)[side], -n)
      })
    for (const [x, y, hit] of [
      [13 + n, 2, false],
      [13 - n, 2, true],
      [1, n + 10, false],
      [1 + n, 3, true],
    ])
      check('overlap', { x, y }, () => assert.equal(!!intersection(rect, { ...rect, x, y }), hit))
    for (const [anchor, origin] of [
      ['topLeft', 1],
      ['bottomRight', 13],
    ])
      for (const unit of ['mm', 'px'])
        check('placement', { n, anchor, unit }, () =>
          assert(
            Math.abs(
              displacement(rect, { x: n, unit, anchor }, 'x') + origin - n * (unit === 'px' ? 1 : 96 / 25.4),
            ) < 1e-9,
          ),
        )
    for (const unit of ['px', 'mm'])
      check('placement', { n, unit, anchor: 'center', axis: 'y' }, () => {
        assert(
          Math.abs(
            displacement(rect, { y: -n, unit, anchor: 'center' }, 'y') +
              6 +
              n * (unit === 'px' ? 1 : 96 / 25.4),
          ) < 1e-9,
        )
      })
    for (const dpr of [1, 1.5, 2])
      check('canvas', { dpr, n }, () => {
        const out = project(rect, { a: dpr, b: 0, c: 0, d: dpr, e: n * dpr, f: 2 * n * dpr }, dpr)
        assert.deepEqual([out.x, out.y, out.width, out.height], [1 + n, 2 + 2 * n, 12, 8])
      })
    for (const mode of ['expired', 'renew', 'disconnect', 'history', 'manual'])
      check('recovery', { n, mode }, () => {
        const { s, state } = fixture()
        const saved = s.base
        s.last = { at: Date.now(), control: { id: 'layer.labels.size', target: 'L2' } }
        if (mode === 'expired') s.last.at -= 600000 + n
        if (mode === 'renew') s.sync({ ...state, connectionId: crypto.randomUUID() })
        if (mode === 'disconnect') s.sync({ connected: false })
        if (mode === 'manual' || mode === 'history') {
          const revision = state.revision + n
          s.sync({
            ...state,
            revision,
            versions: mode === 'history' ? [state.revision, revision] : [revision],
          })
        }
        assert.equal(s.recent(), undefined)
        if (mode === 'history' || mode === 'expired') assert.equal(s.stamp(saved).baseRevision, 8)
        else assert.throws(() => s.stamp(saved))
      })
    for (const mode of ['summary', 'objects', 'issues'])
      check('privacy', { n, mode }, () => {
        const { s, state } = fixture()
        s.sync({ ...state, sharePreview: false, geometry: { total: n } })
        assert.throws(() => geometry(s, { geometry: mode }), { code: 'SHARING_DISABLED' })
        assert.equal(s.active.size, 0)
      })
  }
  reserved((c, v, f) => check(c, v, f, 'reserved'), math)
  assert.equal(tests.length, 450)
  assert.equal(new Set(tests.map((v) => JSON.stringify(v))).size, 450)
  assert.equal(tests.filter((v) => v.split === 'reserved').length, 100)
  writeFileSync('coverage-report/geometry-cases.json', JSON.stringify(tests, null, 1))
  for (const [file, categories] of Object.entries({
    'object-scope': ['targets'],
    context: ['recovery'],
    'edit-guard': ['privacy', 'placement'],
  }))
    writeFileSync(
      'coverage-report/' + file + '.json',
      JSON.stringify(
        tests.filter((t) => categories.includes(t.category)),
        null,
        1,
      ),
    )
})
test('rotated polygons can have overlapping envelopes and separate text', options, () => {
  const m = { a: 1, b: 1, c: -1, d: 1, e: 0, f: 0 },
    a = { x: 0, y: 0, width: 10, height: 1 }
  assert(!intersection(project(a, m), project({ ...a, y: 2 }, m)))
})
test('density caps report incomplete comparisons', options, () => {
  const { total, complete, issues } = analyze(
    [{ kind: 'text', boxes: Array(501).fill({ x: 0, y: 0, width: 10, height: 10 }) }],
    20,
    20,
    () => true,
  )
  assert(total > 500 && !complete && issues.length === 500)
})
