import { readFileSync } from 'node:fs'
import { z } from 'zod'
import manifest from '../registry/manifest.json' with { type: 'json' }
const cache = new Map(),
  exactIndex = new Map()
export const norm = (s) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s_.-]+/gu, '')
export function dictionary(chart) {
  if (cache.has(chart)) return cache.get(chart)
  if (!Object.hasOwn(manifest.hashes, chart)) return []
  const records = JSON.parse(readFileSync(new URL('../registry/' + chart + '.index.json', import.meta.url)))
  const index = new Map()
  for (const r of records) {
    r.terms.forEach((term, i) => {
      const key = r.layer + ':' + norm(term)
      const ids = index.get(key) ?? new Set()
      ids.add(r)
      index.set(key, ids)
    })
  }
  exactIndex.set(chart, index)
  cache.set(chart, records)
  return records
}
// Query-only vocabulary. These hints can rank a suggestion but never authorize a write.
const hints = {
  'layer.legend.items.size':['图例文字字号','图例里各行文字字号','图例字体大小'],
  'bar.labels.size':['柱顶数字字号'],
  'bar.rx': ['柱子圆角', 'bar corner radius'],
  'bar.fill': ['柱子颜色', '柱体填色', '柱子变色'],
  'bar.labels.visible': ['柱顶标注', '柱上标数'],
  'bar.strokeWidth': ['柱子边框宽度','边框线宽', '柱子去边框'],
  'axis.y.ticks.size': ['纵轴刻度字号'],
  'axis.x.ticks.size': ['横轴刻度字号'],
  'axis.x.ticks.rotation': ['横轴刻度旋转'],
  'axis.y.ticks.rotation': ['纵轴刻度旋转'],
}
function words(s) {
  return norm(s)
    .replace(/的/g, '')
    .replace(/(变|改成)(浅|深)?[蓝红绿灰黄]色?/g, '颜色')
    .replace(/字重|粗体/g, '加粗')
    .replace(/名称/g, '名字')
    .replace(/旋转角度/g, '旋转')
    .replace(/竖轴|纵轴/g, 'y轴')
    .replace(/底轴|横轴/g, 'x轴')
    .replace(/字体大小|文字大小|字体尺寸|字号|fontsize/gu, 'size')
    .replace(/纵坐标/g, 'y轴')
    .replace(/横坐标/g, 'x轴')
    .replace(/刻度文字|数字/g, '刻度')
}
function similarity(a, b) {
  if (!a || !b) return 0
  if (a === b) return 90
  if (b.includes(a)) return 72 + (a.length / b.length) * 5
  if (a.includes(b) && b.length > 1) return 62 + (b.length / a.length) * 5
  const pairs = (s) => Array.from(s.slice(1), (_, i) => s.slice(i, i + 2))
  const hits = pairs(a).filter((k) => b.includes(k)).length
  return hits >= Math.min(2, a.length - 1) ? (55 * 2 * hits) / (a.length + b.length) : 0
}
export function search(chart, q, layer = false) {
  const k = norm(q),
    v = words(q),
    proposal = suggest(q, layer)
  return dictionary(chart)
    .filter((r) => r.layer === layer)
    .map((r) => {
      const exact = r.terms.findIndex((s) => norm(s) === k)
      const score =
        exact === 0
          ? 120
          : exact > 0
            ? 100
            : r.id === proposal
              ? 96
              : Math.max(
                  ...[...r.terms, ...(hints[r.id] ?? []), r.path.join(' ')].map((t) =>
                    similarity(v, words(t)),
                  ),
                )
      return { ...r, score }
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
}
export function resolve(chart, q, layer = false) {
  dictionary(chart)
  const matches = exactIndex.get(chart)?.get(layer + ':' + norm(q))
  if (matches?.size === 1) return matches.values().next().value
  const found = search(chart, q, layer)

  throw Object.assign(Error('Use an exact control ID or unique alias.'), {
    candidates: found.map((r) => r.id),
  })
}
export const edit = z.strictObject({
  id: z.string().trim().min(1).max(200).optional(),
  path: z.array(z.string().min(1).max(200)).length(3).optional(),
  key: z.string().min(1).max(200).optional(),
  target: z.string().optional(),
  targets: z.array(z.string()).min(1).max(64).optional(),
  op: z.enum(['set', 'step', 'add', 'multiply', 'copy', 'reset']).default('set'),
  from: z.string().optional(),
  value: z.unknown().optional(),
  unit: z.enum(['px', 'pt', 'mm']).optional(),
})
export function compile(chart, inputs, session, layer = false) {
  if (!Array.isArray(inputs) || !inputs.length || inputs.length > 2500) throw Error('Invalid changes.')
  const out = []
  for (const input of inputs) {
    let { id, path, target, targets, key, op, from, value, unit } = edit.parse(input)
    if (
      (target !== undefined && !target) ||
      targets?.some((t) => !t) ||
      (from !== undefined && !from) ||
      !!id === !!path ||
      (target !== undefined && targets) ||
      (layer && (target !== undefined || targets)) ||
      (op === 'copy') !== (from !== undefined) ||
      (['reset', 'copy'].includes(op) !== (value === undefined) && !(op === 'step' && value === undefined)) ||
      (unit && op !== 'set' && op !== 'add')
    )
      throw Error('Invalid operation fields.')
    if (id === 'last') {
      const last = session.recent()
      if (!last || target || targets || key || !['step', 'add', 'multiply'].includes(op))
        throw Error('Specify a current unique control.')
      ;({ id, target } = last)
    }
    const isLayer = layer || !!target || !!targets
    const rule = id ? resolve(chart, id, isLayer) : undefined
    if (rule) path = [...rule.path]
    if ((path[2] === '{category}') !== (key !== undefined) || key === 'switch')
      throw Error('Use a valid category key.')
    if (key) path[2] = key
    if (op === 'step') value ??= 1
    if (op === 'reset' || op === 'copy') value = 'auto'
    if (from && !isLayer) throw Error('Copy requires two layer references.')
    for (const t of targets ?? [target]) {
      const change = {
        path,
        value,
        unit,
        op,
        id: rule?.id,
        role: rule?.role,
        layerId: t === undefined ? undefined : session.expand(t, 'L'),
        from: from ? session.expand(from, 'L') : undefined,
      }
      out.push(change)
      if (out.length > 2500) throw Error('Too many edits.')
    }
  }
  return out
}

// Interpret object and property together only for ranking. Never turn
// contextual or relative language into an executable command here.
function suggest(q, layer) {
  const x = words(q)
    .replace(/(x|y)axis/g, '$1轴')
    .replace(/(value|numeric)axis/g, '数值轴')
    .replace(/categor(y|ical)axis/g, '分类轴')
    .replace(/tick(labels?)?/g, '刻度')
    .replace(/align(ment)?/g, '对齐')
    .replace(/rotat(e|ion)|tilt/g, '旋转')
    .replace(/max(imum)?/g, '最大')
    .replace(/min(imum)?/g, '最小')
    .replace(/grid(line)?/g, '网格')
    .replace(/legend/g, '图例')
    .replace(/title|题目/g, '标题')
    .replace(/bold|weight/g, '加粗')
    .replace(/nodes?|vertices/g, '节点')
    .replace(/(edges?|links?)/g, '连线')
    .replace(/bars?/g, '柱子')
    .replace(/labels?/g, '标签')
    .replace(/colou?r|fill/g, '颜色')
    .replace(/outline|border|stroke/g, '边框')
    .replace(/opacity/g, '透明度')
    .replace(/background/g, '背景')
    .replace(/larger|bigger|smaller/g, 'size')
  if (/间隙|空隙|留白|留出|留点|留些|空白|再空|边距|margin|多留/.test(x) && !/柱/.test(x)) {
    for (const [side, re] of Object.entries({
      left: /左|left/,
      right: /右|right/,
      top: /上|顶|top/,
      bottom: /下|底|bottom/,
    }))
      if (re.test(x)) return 'canvas.margin.' + side
  }
  if (/画布|整图|整张图|图尺寸|图左右|图上下|canvas|figure/.test(x)) {
    if (/横向|左右|宽|width|wider/.test(x)) return 'canvas.width'
    if (/纵向|上下|高|height|taller/.test(x)) return 'canvas.height'
  }
  if (/所有字|统一|同一|全图/.test(x) && /字体|字形/.test(x))
    return /所有字|开关|启用/.test(x) ? 'font.visible' : 'font.family'
  if (/连线|连接线|边线/.test(x)) return /颜色|色/.test(x) ? 'edge.color' : 'edge.width'
  if (/柱/.test(x) && /纯色|一种颜色|统一颜色|单色/.test(x)) return 'bar.pure'
  if (/圆角|角圆/.test(x)) return 'bar.rx'
  const prop = /颜色|(?<!色)色(?!带)|变蓝|变红|着色|填充/.test(x)
    ? 'fill'
    : /字重|粗|加黑/.test(x)
      ? 'weight'
      : /斜|角度|旋转|转动/.test(x)
        ? 'rotation'
        : /对齐|居中|正中/.test(x)
          ? 'anchor'
          : /size|大|小|字号|号|醒目/.test(x)
            ? 'size'
            : undefined
  if (layer) {
    if (/图例|图注|说明框/.test(x)) {
      if (!prop) return 'layer.legend.visible'
      return 'layer.legend.' + (/标题|表头|最上面/.test(x) ? 'title' : 'items') + '.' + prop
    }
    if (/带|组名|处理名/.test(x)) return 'layer.labels.' + (prop ?? 'visible')
  }
  if (/图题|标题/.test(x) && !/轴|坐标|图例|图注/.test(x)) return 'title.' + (prop ?? 'text')
  if (/底色|背景/.test(x)) return 'background.Background.fill'
  if (/轴|坐标|刻度|类别名/.test(x)) {
    if (/截断|断轴|跳过/.test(x)) return 'axis.y.break.visible'
    const axis = /分类|类别/.test(x)
      ? 'category'
      : /数值/.test(x)
        ? 'value'
        : /y轴|左边/.test(x)
          ? 'y'
          : /x轴|水平|底部|底下/.test(x)
            ? 'x'
            : null
    if (!axis) return
    const prefix = 'axis.' + axis + '.'
    if (/网格|参考线/.test(x)) return prefix + 'grid.visible'
    if (/下限|最小|从零/.test(x)) return prefix + 'min'
    if (/最大|上限/.test(x)) return prefix + 'max'
    if (/轴名|标题|轴名字/.test(x)) return prefix + 'title.' + (prop ?? 'text')
    if (prop) return prefix + 'ticks.' + prop
  }
  if (/边框|描边|外沿|轮廓|圈线/.test(x))
    return (
      (/节点|点/.test(x) ? 'node.' : 'bar.') +
      (/细|粗|宽|去掉|width|remove/.test(x) ? 'strokeWidth' : 'stroke')
    )
  if (/柱/.test(x)) {
    if (/透明|透一点/.test(x)) return 'bar.opacity'
    if (/横|竖|躺|放倒/.test(x)) return 'bar.orientation'
    if (/柱顶|数字|刻度|柱上|数值|标签/.test(x)) return 'bar.labels.' + (prop ?? 'visible')
    if (/间距|距离|靠近|离近|gap|spacing/.test(x)) return 'bar.gap'
    if (prop === 'fill') return 'bar.fill'
  }
  if (/节点|顶点/.test(x)) {
    if (/字号|字体|文字/.test(q)) return 'node.labels.size'
    if (/标签|旁边|名字/.test(x)) return 'node.labels.' + (prop ?? 'visible')
    if (prop) return 'node.' + prop
  }
  if (/连线|连接线|边/.test(x)) return prop === 'fill' ? 'edge.color' : 'edge.width'
}
