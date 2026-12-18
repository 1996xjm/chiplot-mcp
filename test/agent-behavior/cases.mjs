// Fixed task matrix. The scope and action are separate inputs to the rule
// layer. The instruction is for blind Desktop runs, never fed as an answer.
const attributes = [
  ['字号改为 7 pt', 'set the font to 7 pt', 'size', 7],
  ['文字改为蓝色', 'use blue text', 'fill', 'blue'],
  ['把字加粗', 'make text bold', 'weight', 'bold'],
  ['文字用斜体', 'use italic text', 'style', 'italic'],
  ['文字居中', 'center the text', 'anchor', 'middle'],
  ['字号增加 1 pt', 'increase font size by 1 pt', 'size', 1, 'add'],
  ['文字用深蓝色', 'use dark blue text', 'fill', 'dark blue'],
  ['字号缩小一点', 'make text a bit smaller', 'size', -1, 'step'],
  ['字号加大一点', 'make text a little bigger', 'size', 1, 'step'],
  ['文字改成灰色', 'use gray text', 'fill', 'gray'],
]
const names = ['Treatment', 'Tissue', 'Location', 'Condition']
// [category, expected stable selection (or reason), Chinese, English, mixed].
// Each scenario has an independent fixture and exactly ten attribute variants.
const scenarios = [
  ['single', '1', 'Treatment 的图例', 'Treatment legend', 'Treatment 图例'],
  ['single', '2', '第二条色带', 'the second band', '第二条 band'],
  ['single', '3', 'Location 图例', 'Location legend', 'Location 的 legend'],
  ['single', '4', '第四组图例', 'the fourth legend', '第四个 legend'],
  ['ambiguity', 'TARGET_AMBIGUOUS', '图例文字', 'legend text', '图例 text'],
  ['ambiguity', 'TARGET_AMBIGUOUS', '图例', 'the legend', 'legend 文字'],
  ['ambiguity', 'TARGET_AMBIGUOUS', '组名', 'group labels', '色带 labels'],
  ['ambiguity', 'TARGET_AMBIGUOUS', '色带', 'the band', 'color block'],
  ['duplicate', 'TARGET_AMBIGUOUS', 'Treatment 这条色带', 'Treatment band', 'Treatment 这条 band'],
  ['ambiguousRef', 'TARGET_SCOPE_REQUIRED', '图例里的字', 'legend entries', '图例 items'],
  ['quantifier', '1234', '所有图例', 'all legends', '所有 legends'],
  ['quantifier', '1234', '四条色带都', 'four bands', '四条 bands'],
  ['quantifier', 'TARGET_COUNT_MISMATCH', '两组图例都', 'both legends', '两组 legends'],
  ['quantifier', 'TARGET_COUNT_MISMATCH', '三个图例都', 'three legends', '三个 legends'],
  ['order', '13', '第一条和第三条色带', 'first and third band', '第一条和第三条 band'],
  ['order', '24', '第二和第四个图例', 'second and fourth legend', '第二和第四个 legend'],
  ['reordered', '3', '删除第一条后，修改第二条色带', 'after deletion, second band', '删除后第二条 band'],
  ['order', 'TARGET_NOT_FOUND', '第五条色带', 'fifth band', '第五个 band'],
  ['visibility', '12', '所有可见图例', 'all visible legends', '所有 visible 图例'],
  ['visibility', '34', '所有隐藏图例', 'all hidden legends', '所有 hidden 图例'],
  ['visibility', '124', '所有可见色带', 'all visible bands', '所有 visible 色带'],
  ['context', '2', '刚才那条色带', 'previous one', '刚才那个 band'],
  ['context', '12', '刚才那两条色带', 'previous both', '刚才那两条 bands'],
  [
    'expired',
    'TARGET_CONTEXT_EXPIRED',
    '恢复历史后，刚才那个',
    'after restoring, previous one',
    '恢复后刚才那个 band',
  ],
  [
    'expired',
    'TARGET_CONTEXT_EXPIRED',
    '重连后，刚才那两条',
    'on reconnect, previous both',
    '重连后刚才那两条 bands',
  ],
  [
    'historical',
    '2',
    '删除第一条后，刚才的第二条',
    'after deletion, previous second',
    '删除后刚才的第二条 band',
  ],
  ['layout', 'LAYOUT_INTENT_REQUIRED', '图例不要动，只改字体', 'keep legend position', '图例 keep position'],
  ['layout', 'LAYOUT_INTENT_REQUIRED', '不要改变画布大小', 'do not resize the canvas', '不要 resize 画布'],
  ['layout', 'LAYOUT_INTENT_REQUIRED', '只改字，不动边距', 'only change text', '只改 font'],
  ['resize', 'width', '画布宽度增加', 'increase canvas width', '加宽 canvas'],
  ['private', 'TARGET_CHANGED', '关闭分享后，第一条色带', 'private first layer', '关闭分享后第一条 band'],
  ['source', 'TARGET_SCOPE_REQUIRED', '刷新源文件', 'refresh the source', '刷新 workbook'],
  ['table', 'TARGET_SCOPE_REQUIRED', '删除分组表', 'delete the table', '删除 table'],
  ['batch', 'TARGET_SCOPE_CONFLICT', '只改第二条', 'only second', '只改 second'],
  ['batch', 'TARGET_SCOPE_CONFLICT', '第一条色带', 'first band', '第一条 band'],
  ['batch', 'TARGET_SCOPE_CONFLICT', '全部色带', 'all bands', '全部 bands'],
  ['exclude', '134', '除了 Tissue 之外都', 'all except Tissue', '除了 Tissue 其他图例都'],
  ['annotation', '2', '第二条行注释', 'second row annotation', '第二条行 annotation'],
  ['slice', '3', '第三个扇区', 'third slice', '第三个 slice'],
  ['canvas', '12', '可见的列注释', 'visible column annotations', '可见的列 annotations'],
]
export const cases = scenarios.flatMap(([category, expect, zh, en, mixed], i) =>
  attributes.map(([cn, english, key, value, op], j) => {
    const language = j < 7 ? 'zh' : j < 9 ? 'en' : 'mixed'
    const target = [zh, en, mixed][j < 7 ? 0 : j < 9 ? 1 : 2]
    const object = /图例|legend|items/.test(zh + target) ? 'legend' : 'layer'
    const action =
      category === 'resize'
        ? ['5%', '10%', '15%', '20%', '25%', '30%', '35%', '40%', '45%', '50%'][j]
        : category === 'source' || category === 'table'
          ? [
              '，保留样式',
              '，保留方向',
              '，不要碰源数据',
              '，保留标题',
              '，不改配色',
              '，不改字号',
              '，保留标签',
              ' without resizing',
              ' and keep fonts',
              '，保留 layout',
            ][j]
          : j === 7 || j === 8
            ? english
            : cn
    const scope = target
      .split(/，|, |删除后|恢复后|重连后/)
      .at(-1)
      .replace(/行|列|row |column /g, '')
      .replace(/^修改/, '')
    return {
      id: 'B' + (i * 10 + j + 1),
      category,
      language,
      split: 'development',
      instruction: target + (j === 7 || j === 8 ? ' — ' : ' ') + action,
      scope,
      object,
      property: 'layer.' + (object === 'legend' ? 'legend.items.' : 'labels.') + key,
      value,
      op,
      expect,
      names,
    }
  }),
)
