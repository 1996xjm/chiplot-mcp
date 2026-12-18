const names = {
  'font.visible': '全局字体开关|统一字体开关|开启全局字体|global font switch',
  'background.Background.fill': '背景颜色|背景色|画布背景颜色|background color',
  'title.fill': '标题颜色|标题文字颜色|主标题颜色|title color',
  'title.anchor': '主标题对齐|标题对齐|标题对齐方式|title alignment',
  'title.weight': '标题加粗|标题粗细|主标题字重|title weight',
  'bar.opacity': '柱子透明度|柱子填充透明度|柱状图透明度|bar opacity',
  'bar.pure': '纯色开关|柱子纯色|统一柱色|solid bars',
  'bar.rx': '柱子水平圆角|水平圆角半径|bar horizontal corner radius',
  'layer.legend.items.weight': '图例条目加粗|图例里的字加粗|图例条目粗细|legend item weight',
  'layer.legend.title.weight': '图例标题加粗|图例标题粗细|图例标题字重|legend title weight',
  'bar.fill': '柱子颜色|柱子填充|柱状图颜色|柱子填充色|bar color|bar fill',
  'bar.orientation': '柱子方向|横向|竖向|横着显示|水平|orientation|horizontal',
  'bar.gap': '柱间距|柱子间距|bar gap',
  'bar.stroke': '柱子边框颜色|柱子边框|柱子描边|bar border|bar stroke',
  'bar.strokeWidth': '柱子边框宽度|边框粗细|柱子描边宽度|bar border width',
  'bar.labels.visible': '显示数值|柱顶数字|柱子上的数字|柱顶数值标签|data labels|value labels|labels.visible',
  'bar.labels.size': '柱顶数字字号|数值标签字号|bar label font size',
  'bar.labels.fill': '柱子上的数字颜色|柱顶数字颜色|数值标签颜色|bar label color',
  'axis.y.break.visible': '断轴|坐标轴截断|轴中断|截断坐标轴|axis break|broken axis',
  'font.family': '全局字体|字体|font family',
  'canvas.width': '画布宽度|整张图宽度|图宽|figure width',
  'canvas.height': '画布高度|整张图高度|图高|figure height',
  'title.text': '主标题内容|标题内容|title text',
  'title.size': '标题字号|主标题字号|title font size',
  'node.fill': '节点颜色|节点填充|node color',
  'node.size': '节点大小|节点尺寸|node size',
  'node.stroke': '节点轮廓|节点描边|节点边框|node border',
  'node.strokeWidth': '节点边框宽度|节点描边粗细|节点描边宽度|node border width',
  'node.labels.visible': '显示节点标签|节点名称|node labels',
  'node.labels.size': '节点名字大小|节点标签字号|node label size',
  'edge.color': '连线颜色|边颜色|edge stroke|link color',
  'edge.width': '连线宽度|边宽|连线粗细|link width',
  'layer.labels.visible': '显示组名|显示分组名称|分组名字|组名显示|group labels',
  'layer.labels.size': '组名字号|分组名称字号|group label size',
  'layer.legend.visible': '图例显示|图例开关|legend.visible',
  'layer.legend.items.size': '图例条目字号|图例字号|legend.items.size|legend font size',
  'layer.legend.title.size': '图例标题大小|图例标题字号|legend title font size',
}
for (const [key, dir] of Object.entries({ left: '左', right: '右', top: '上', bottom: '下' }))
  names['canvas.margin.' + key] =
    dir + '边距|' + dir + '侧空白|' + dir + '边界留白|' + dir + '方留白|' + key + ' margin'
for (const [axis, noun] of Object.entries({
  x: '横坐标',
  y: '纵坐标',
  value: '数值轴',
  category: '分类轴',
})) {
  const words = [noun, ...(axis.length === 1 ? [axis + '轴'] : [])]
  for (const [field, syn] of Object.entries({
    'ticks.size': ['刻度字号', '文字大小', '数字大小', '刻度文字大小', '数字字号', '字号'],
    'ticks.anchor': ['文字对齐', '文字居中', '刻度对齐', '刻度文字对齐'],
    'ticks.rotation': ['标签旋转', '文字旋转', '数字旋转', '刻度旋转'],
    'ticks.fill': ['刻度颜色', '数字颜色'],
    'title.text': ['标题', '标题内容'],
    'title.size': ['标题字号', '标题大小'],
    'title.weight': ['标题加粗', '标题粗细'],
    'grid.visible': ['网格线'],
    max: ['最大值', '上限'],
    min: ['最小值', '下限'],
  }))
    names['axis.' + axis + '.' + field] = words.flatMap((w) => syn.map((s) => w + s)).join('|')
}
for (const axis of ['x', 'y', 'value', 'category']) {
  for (const [k, term] of Object.entries({
    'ticks.size': 'tick font size',
    'ticks.rotation': 'tick rotation',
    'ticks.anchor': 'tick alignment',
    'title.text': 'axis title',
    'title.size': 'axis title size',
    'title.weight': 'axis title weight',
    'grid.visible': 'axis grid',
  }))
    names['axis.' + axis + '.' + k] += '|' + axis + ' ' + term
}
export function recordsFor(controls) {
  const records = []
  for (const [id, c] of Object.entries(controls)) {
    const layer = c.feature.startsWith('layer.')
    const add = (key, role) =>
      records.push({ ...c, layer, id: key, role, terms: [key, ...(names[key]?.split('|') ?? [])] })
    add(id)
    if (id.startsWith('axis.y.') && controls[id.replace('axis.y.', 'axis.x.')]) {
      for (const role of ['value', 'category']) add(id.replace('axis.y.', 'axis.' + role + '.'), role)
    }
  }
  for(const [id,source] of Object.entries({
    'layer.legend.position.x':'legend.Position.x','layer.legend.position.y':'legend.Position.y',
    'layer.legend.columns':'legend.Layout.columns','layer.block.offset':'block.block.y',
    'layer.block.thickness':'block.block.height','layer.labels.offset':'layer.labels.y'
  })){
    const rule=records.find(r=>r.id===source)
    if(rule)records.push({...rule,id,terms:[id]})
  }
  return records
}
