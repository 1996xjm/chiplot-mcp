export const basic = [
  ['Label', 'Score'],
  ['Plum', 23],
  ['Orange', 32],
  ['Apple', 18],
]
export const temperature = [
  ['日期', '最高气温'],
  ...[22, 18.6, 22.2, 23.4, 23.3, 19.5, 19.4].map((v, i) => ['12月' + (10 + i) + '日', v]),
]
export const rows = (n) => [['ID', 'Value'], ...Array.from({ length: n }, (_, i) => ['K' + i, i + 1])]
export const main = {
  role: 'main',
  name: 'expr',
  file: 'bar_layers.xlsx',
  sheet: 'Expression',
  columns: { label: 'Sample', value: 'Expression' },
}
export const block = (name, table = 'expr') => ({
  type: 'categoryColorBlock',
  target: 'category',
  name,
  source: { table, key: 'Sample', columns: [name] },
})
export const plain = (data = basic, changes = []) => ({ tables: [{ role: 'main', data }], changes })
export const layered = (axis = 'x') => ({
  tables: [main],
  layers: [block('Treatment')],
  changes: axis === 'y' ? [orientation('horizontal')] : [],
})
export const set = (t, g, k, value, unit) => ({ path: [t, g, k], value, unit })
export const orientation = (value) => set('bar', 'Orientation', 'type', value)
