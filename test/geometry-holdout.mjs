// Frozen edge cases, independent expectations in CSS px.
import assert from 'node:assert/strict'
import { select } from '../targets/selectors.mjs'
export function reserved(check, { project, union, analyze, intersection, displacement }) {
  for (const n of [2, 3, 5, 6, 7, 8, 9, 11, 13, 17]) {
    const rows = Array.from({ length: n }, (_, i) => ({ ref: 'L' + (99 - i), visible: i === 1 }))
    check('targets', { n, only: n - 1 }, () =>
      assert.deepEqual(select(rows, { select: { order: [n - 1] } }), ['L' + (101 - n)]),
    )
    check('targets', { n, hidden: true }, () =>
      assert.throws(() => select(rows, { select: { all: true, visible: false, exclude: ['L98'] } })),
    )
    const a = { x: -n, y: n, width: n + 1, height: n }
    check('bounds', { a }, () =>
      assert.deepEqual(union([a, { x: 1, y: 0, width: 1, height: n }]), {
        x: -n,
        y: 0,
        width: n + 2,
        height: 2 * n,
      }),
    )
    check('bounds', { reflect: a }, () =>
      assert.equal(project(a, { a: -1, b: 0, c: 0, d: 1, e: n, f: 0 }).x, n - 1),
    )
    check('overflow', { a }, () => {
      const { issues } = analyze([{ kind: 'title', boxes: [a] }], 1, 2 * n, () => false)
      assert.deepEqual(
        issues.map((x) => [x.side, x.distance]),
        [['left', n]],
      )
    })
    check('overlap', { touch: n }, () => assert(!intersection(a, { ...a, x: 1 })))
    check('overlap', { inside: n }, () => assert.equal(intersection(a, { ...a, x: -1 }).width, 2))
    check('placement', { a }, () =>
      assert.equal(displacement(a, { anchor: 'bottomRight', y: 0, unit: 'mm' }, 'y'), -2 * n),
    )
    check('placement', { center: a }, () =>
      assert.equal(displacement(a, { anchor: 'center', x: 0, unit: 'px' }, 'x'), (n - 1) / 2),
    )
    check('canvas', { dpr: n }, () =>
      assert.equal(project(a, { a: n, b: 0, c: 0, d: n, e: 0, f: n }, n).y, n + 1),
    )
  }
}
