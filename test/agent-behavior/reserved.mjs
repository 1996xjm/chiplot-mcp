// Frozen after the initial 400 development probes. These fixed targets do
// not depend on the production vocabulary, dictionary or returned candidates.
const requests = [
  ['2', '第二个图例'],
  ['13', '第一组和第三组图例'],
  ['4', '第四条色带'],
  ['12', '显示出来的图例'],
  ['234', '除了春季，其他图例都'],
  ['134', '除了夏季之外都隐藏'],
  ['1', '春季的图例'],
  ['23', '第二条和第三条色带'],
  ['34', '所有隐藏图例'],
  ['3', '秋季 图例'],
  ['1234', '全部图层'],
  ['124', '可见的色带'],
  ['TARGET_COUNT_MISMATCH', '两条色带都'],
  ['TARGET_AMBIGUOUS', '图例里的文字'],
  ['2', 'second legend'],
  ['13', 'first and third band'],
  ['1234', 'all layers'],
  ['TARGET_COUNT_MISMATCH', 'both legends'],
  ['4', '冬季 legend'],
  ['2', '第二个 legend'],
]
const actions = [
  ['字体再小一点', 'a little smaller', 'size', 'step', -1],
  ['字号增加 1 pt', 'one point larger', 'size', 'add', 1],
  ['换成浅蓝字', 'change text to light blue', 'fill', 'set', 'light blue'],
  ['字号精确设为 6.5 pt', 'set text to 6.5 pt', 'size', 'set', 6.5],
  ['字用黑色', 'use black lettering', 'fill', 'set', 'black'],
]
export const reserved = requests.flatMap(([expect, scope], i) =>
  actions.map(([zh, en, prop, op, value], j) => {
    const legend = /图例|legend/.test(scope)
    const object = legend ? 'legend' : 'layer'
    const language = i < 14 ? 'zh' : i < 18 ? 'en' : 'mixed'
    return {
      id: 'H' + (i * 5 + j + 1),
      category: 'reserved',
      language,
      split: 'reserved',
      instruction: scope + (language === 'en' ? ' — ' + en : '，' + zh),
      scope,
      object,
      property: 'layer.' + (legend ? 'legend.items.' : 'labels.') + prop,
      op,
      value,
      expect,
      names: ['春季', '夏季', '秋季', '冬季'],
    }
  }),
)
